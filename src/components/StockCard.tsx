import { useCallback, useEffect, useRef, useState } from "react";
import { Settings, StickyNote } from "lucide-react";
import { DiscTags } from "./DiscTags";
import { ValueupTags } from "./ValueupTags";
import { SeohakTag } from "./SeohakBox";
import { isSyncedHolding, linkedGroupByName } from "../lib/linkedGroups";
const fmtSyncedAt = (iso?: string) => iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
import type { Stock, Price, Investor, Consensus, Memo } from "../types";
import { twoDayTodayX, TWO_DAY_HALF, type PricePoint, type DaySeries } from "../lib/api";
import { formatSigned, signColor, formatVolume, isKrHoldingClosed, isEtfByName, etfActiveType, holdingYesterdayBaseSum, nowKstDateStr, krCloseTimeLabel, krCloseImminentMin, krFinalCloseHHMM, krSinglePriceSession, fmtAgo, marketOfSymbol, isUsExtendedTradingOpen, isQuoteStale, tradeSecOf, isEtfOrEtnByName, isKrAfterRegularClose, isMarketOpen } from "../lib/format";
import { getDimSleepingEnabled } from "../lib/proxyConfig";
import { useEtfCount } from "../lib/etfIndex";
import { memoTagClass } from "../lib/memoColor";
import { openTossStock, tossStockUrl } from "../lib/toss";
import { openGoogleAi, STOCK_ANALYSIS_PROMPT, aiNowStamp } from "../lib/googleAi";
import { canAnyStockInfo, openAnyStockInfo } from "../lib/foreignInfo";
import { Sparkline } from "./Sparkline";
import { useChartRange, pickCardChart } from "../lib/chartRange";
import { AuxIndicators } from "./AuxIndicators";
import type { LastTrade } from "../lib/tradeCalc";
import { Tooltip, ColorName } from "./Tooltip";
import { MarketAlertDialog } from "./MarketAlertDialog";
import { IntradayPatternDialog } from "./IntradayPatternDialog";
import { CommunityDialog } from "./CommunityDialog";
import { InvestorMatrixPanel } from "./InvestorMatrixPanel";
import { appConfirm } from "../lib/appDialog";

interface KrRegInfo {
  ticker: string;
  regularPrice: number;
  regularPct: number;
  marketState: string;
  tradingEnd?: string;
  nextTradingStart?: string;
  exchange?: string;
  fromYahoo?: boolean;   // regularPrice 가 야후 15:30 종가로 확인됨(아니면 토스 meta = NXT 섞인 값)
}
interface Props {
  stock: Stock;
  price?: Price;
  krReg?: KrRegInfo;        // Yahoo .KS 정규장 종가 — 책갈피 표시용
  investor?: Investor | null;
  investorHistory?: Investor[] | null;   // 60일 수급 (신호 계산용)
  consensus?: Consensus | null;
  sector?: string;
  market?: "KOSPI" | "KOSDAQ" | string;   // 거래소 — KSP/KSQ 책갈피
  warning?: string;
  loading?: boolean;
  chart?: number[];   // 비거래일 sparkline 용 일봉 종가 시계열 (3개월)
  dayChart?: DaySeries;   // 당일 10분봉(시간 축·어제 종가 포함) — 그래프 설정이 24시간이면 배경에 이걸 그린다
  priceHistory?: PricePoint[];  // OHLC 포함 — 가격 박스 hover tooltip 의 1개월 캔들차트용
  otherGroups?: string[];  // 같은 ticker 가 속한 다른 그룹 이름들 (현재 그룹 제외)
  heldGroups?: Set<string>;  // 그 중 보유수량>0 인 그룹들 (붉은색 표시용)
  longHistory?: Investor[] | null;  // 200일 long history — 그리드 행 tooltip 의 5/20/60/120/200일 누적용
  // 200일 history 는 종목당 ~270KB 라 전 종목을 처음부터 받으면 초기 로드가 통째로 밀린다.
  // 툴팁 전용 데이터이므로 카드에 마우스가 처음 올라올 때 부모에게 "이제 받아라"를 알린다.
  onNeedLongHistory?: () => void;
  // 카드가 화면(+여유분)에 처음 들어왔을 때 1회. 부모가 이 종목의 표시용 쿼리를 켠다.
  //  화면 밖 카드까지 수급·뱃지·차트를 받으면 비용이 카드 수에 정비례해 폴더 전체보기가 느려진다.
  onVisible?: () => void;
  memo?: Memo;                                       // 종목별 메모 (있으면)
  onOpenValuation?: (ticker: string) => void;
  onEdit?: (stock: Stock) => void;
  onDelete?: (stock: Stock) => void;
  onOpenMemo?: (ticker: string) => void;             // 메모 아이콘 클릭
  onOpenEtf?: (ticker: string, name: string) => void;  // ETF 책갈피 클릭 (정방향)
  onOpenEtfReverse?: (ticker: string, name: string) => void;  // 포함 ETF 책갈피 (역방향)
  // 가운데 통계 박스(원금·보유합계·전체수익·오늘 + 보조지표)를 통째로 뺀다.
  //   보유 수량이 없는 화면(눌림목 스크리너)에선 그 안이 전부 비어 폭만 잡아먹는다.
  //   ★ 이 화면 전용 옵션이다 — 기본값 false 라 다른 카드는 그대로다.
  hideStats?: boolean;
  // 이 종목의 마지막 매수·매도 — 부모가 거래로그에서 뽑아 내려준다(lastTradeOf).
  lastBuy?: LastTrade | null;
  lastSell?: LastTrade | null;
}

// 신호 — 최근 5거래일 동향 + 연기금 5/20/60일 매수일 비율 (또는 외인비율 20일 fallback)
interface PensionStats {
  d5: number; d5N: number;     // 5일 매수일 / 실제 데이터 일수
  d20: number; d20N: number;   // 20일
  d60: number; d60N: number;   // 60일
}
interface InvestorSignal {
  primary?: { label: string; tone: "bull" | "bear" | "warn" };
  secondary?: { label: string; tone: "up" | "down" | "pension_buy" | "pension_sell" };
  pension?: PensionStats;      // tooltip 용 5/20/60일 breakdown
}

function pensionDays(history: Investor[], n: number): { buy: number; sell: number; days: number } {
  const slice = history.slice(0, Math.min(n, history.length));
  let buy = 0, sell = 0;
  for (const d of slice) {
    if (d.연기금 > 0) buy += 1;
    if (d.연기금 < 0) sell += 1;
  }
  return { buy, sell, days: slice.length };
}

function computeSignal(history: Investor[] | null | undefined): InvestorSignal | null {
  if (!history || history.length < 3) return null;
  const last5 = history.slice(0, Math.min(5, history.length));
  let bothBuy = 0, support = 0, bothSell = 0;
  for (const d of last5) {
    if (d.외국인 > 0 && d.기관 > 0) bothBuy += 1;
    if (d.외국인 < 0 && d.개인 > 0) support += 1;
    if (d.외국인 < 0 && d.기관 < 0) bothSell += 1;
  }
  let primary: InvestorSignal["primary"];
  if (bothBuy >= 3) primary = { label: `외인+기관 매수 ${bothBuy}일`, tone: "bull" };
  else if (support >= 3) primary = { label: `개인 떠받치기 ${support}일`, tone: "bear" };
  else if (bothSell >= 3) primary = { label: `외인+기관 매도 ${bothSell}일`, tone: "warn" };

  // 연기금 5/20/60일 매수일 집계 (장기 자금 추세)
  const p5  = pensionDays(history, 5);
  const p20 = pensionDays(history, 20);
  const p60 = pensionDays(history, 60);
  const pension: PensionStats = {
    d5: p5.buy,    d5N: p5.days,
    d20: p20.buy,  d20N: p20.days,
    d60: p60.buy,  d60N: p60.days,
  };

  // 연기금 우선 (5일 강한 신호 기준) / fallback 외인비율 20일 추세
  let secondary: InvestorSignal["secondary"];
  if (p5.buy >= 3) {
    secondary = {
      label: `연기금 매수 ${p5.buy}일`,
      tone: "pension_buy",
    };
  } else if (p5.sell >= 3) {
    secondary = {
      label: `연기금 매도 ${p5.sell}일`,
      tone: "pension_sell",
    };
  } else if (history.length >= 20) {
    const today = history[0].외국인비율;
    const past = history[19].외국인비율;
    const delta = today - past;
    if (Math.abs(delta) >= 0.3) {
      secondary = {
        label: `외인비율 ${delta > 0 ? "+" : ""}${delta.toFixed(2)}%p (20일)`,
        tone: delta > 0 ? "up" : "down",
      };
    }
  }
  if (!primary && !secondary) return null;
  return { primary, secondary, pension };
}

// 긍정 신호 → 빨강 / 부정 신호 → 파랑 (한국 주식 색 관습)
const SIGNAL_TONE: Record<string, string> = {
  bull: "bg-rose-100 text-rose-700 border-rose-300",         // 외인+기관 매수 (긍정)
  bear: "bg-blue-100 text-blue-700 border-blue-300",         // 개인 떠받치기 (외인 이탈, 부정)
  warn: "bg-blue-100 text-blue-700 border-blue-300",         // 외인+기관 매도 (부정)
  up:   "bg-rose-50 text-rose-700 border-rose-200",          // 외인비율 ↑ (긍정)
  down: "bg-blue-50 text-blue-700 border-blue-200",          // 외인비율 ↓ (부정)
  pension_buy:  "bg-rose-100 text-rose-700 border-rose-300", // 연기금 매수 (긍정)
  pension_sell: "bg-blue-100 text-blue-700 border-blue-300", // 연기금 매도 (부정)
};
// 긍정 → 📈 / 부정 → 📉 / 경고 → ⚠️ / 연기금 → 🏦
// (한국 주식 색관습 — 빨강=긍정/파랑=부정 — 과 어긋나는 🟢/🔴 원 이모지 제거)
const SIGNAL_ICON: Record<string, string> = {
  bull: "📈",          // 외인+기관 매수 (긍정)
  bear: "📉",          // 개인 떠받치기 (부정 — 외인 이탈)
  warn: "⚠️",         // 외인+기관 매도 (부정)
  up:   "📈",          // 외인비율 ↑ (긍정)
  down: "📉",          // 외인비율 ↓ (부정)
  pension_buy:  "🏦",
  pension_sell: "🏦",
};

// 호버 툴팁 — 신호 뱃지 의미 설명
const SIGNAL_TIPS: Record<string, string> = {
  bull: "외국인 + 기관이 동반 매수한 일수가 최근 5거래일 중 3일 이상 — 긍정적 수급 시그널",
  bear: "외국인이 매도하는 동안 개인이 받아내는 패턴 — 외국인 이탈 신호 (보통 부정적)",
  warn: "외국인 + 기관이 동반 매도한 일수 — 약세 시그널",
  up:   "외국인 보유 비율이 20거래일 동안 상승 — 외인 유입 추세",
  down: "외국인 보유 비율이 20거래일 동안 하락 — 외인 이탈 추세",
  pension_buy:  "연기금이 최근 5거래일 중 3일 이상 순매수 — 보유 비중 증가, 장기 자금 유입 (강한 긍정 시그널)",
  pension_sell: "연기금이 최근 5거래일 중 3일 이상 순매도 — 보유 비중 축소, 장기 자금 이탈 (주의)",
};

// 호버 툴팁 — 경고 뱃지 의미 설명
const WARN_TIPS: Record<string, string> = {
  투자위험:     "단기 급등락 등으로 거래소가 가장 강한 단계로 지정 — 매매 신중",
  관리종목:     "재무·실적 부실로 상장폐지 위험 — 신중 검토",
  거래정지:     "거래소가 매매를 일시 중단 — 호가/체결 불가",
  투자경고:     "투기적 거래 우려 — 지정 후 1일 거래정지 가능",
  공매도과열:   "공매도 비중이 비정상 — 1일간 공매도 금지",
  단기과열:     "주가·거래량 단기 급등 — 3거래일간 단일가 매매",
  투자주의환기: "관리종목 지정 가능성 — 사전 경고 단계",
  투자주의:     "이상 거래 징후 — 가장 가벼운 단계",
};



const FLOW_FIELDS: { label: string; key: keyof Investor }[] = [
  { label: "외국인보유", key: "외국인비율" },
  { label: "개인", key: "개인" },
  { label: "외국인", key: "외국인" },
  { label: "기관", key: "기관" },
  { label: "연기금", key: "연기금" },
  { label: "금융투자", key: "금융투자" },
  { label: "투신", key: "투신" },
  { label: "사모", key: "사모" },
  { label: "보험", key: "보험" },
  { label: "은행", key: "은행" },
  { label: "기타금융", key: "기타금융" },
  { label: "기타법인", key: "기타법인" },
];

// 강조 행 (외국인/기관/연기금) — 라벨/배경/값 색은 부호에 따라 동적 결정
const HIGHLIGHT_LABELS = new Set(["외국인", "기관", "연기금"]);

// 거래량 압축 라벨 — formatVolume 과 동일 (만/억) 단, 천 단위는 K
function fmtVolShort(v: number): string {
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(1)}억`;
  if (v >= 10_000)      return `${Math.round(v / 10_000)}만`;
  if (v >= 1_000)       return `${(v / 1_000).toFixed(1)}K`;
  return `${v}`;
}

// 호버 툴팁용 미니 캔들차트 — OHLC + 거래량 + 우측 가격축 라벨 + 외인비율 라인.
// 양봉=빨강 / 음봉=파랑 (한국식). 평단가/목표가 점선 가로 기준선 옵션.
// foreignRatio: 날짜(YYYY-MM-DD) → 외인비율(%) Map. 보라 점선으로 오버레이.
function MiniCandleChart({
  prices, avgPrice, targetPrice, foreignRatio,
  width = 360, height = 150,
}: {
  prices: PricePoint[];
  avgPrice?: number;
  targetPrice?: number;
  foreignRatio?: Map<string, number>;
  width?: number;
  height?: number;
}) {
  if (prices.length < 2) {
    return <div style={{ width, height }} className="text-[10px] text-gray-400 flex items-center justify-center">차트 데이터 없음</div>;
  }
  const padX = 4, padTop = 4, padBottom = 14;  // padBottom 에 X축 월 라벨 공간 포함
  const padRight = 50;  // 우측 가격축 라벨 공간
  const innerW = width - padX - padRight;
  const innerH = height - padTop - padBottom;
  // 캔들/거래량 영역 분할 — 캔들 72% / gap 6% / 거래량 22%
  const candleH = innerH * 0.72;
  const gapH    = innerH * 0.06;
  const volumeH = innerH * 0.22;
  const candleTop = padTop;
  const candleBot = candleTop + candleH;
  const volumeTop = candleBot + gapH;
  const volumeBot = volumeTop + volumeH;
  // Y 범위 계산 — 모든 OHLC + 가로 기준선 포함
  const vals: number[] = [];
  for (const p of prices) {
    if (p.high  != null) vals.push(p.high);
    if (p.low   != null) vals.push(p.low);
    if (p.close != null) vals.push(p.close);
    if (p.open  != null) vals.push(p.open);
  }
  if (avgPrice && avgPrice > 0)       vals.push(avgPrice);
  if (targetPrice && targetPrice > 0) vals.push(targetPrice);
  if (vals.length < 2) {
    return <div style={{ width, height }} className="text-[10px] text-gray-400 flex items-center justify-center">OHLC 데이터 없음</div>;
  }
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min || 1;
  const yFor = (v: number) => candleTop + candleH - ((v - min) / range) * candleH;
  // 거래량 Y 범위
  const maxVol = Math.max(...prices.map(p => p.volume ?? 0), 1);
  const yVolFor = (v: number) => volumeBot - (v / maxVol) * volumeH;
  const slot = innerW / prices.length;
  const bodyW = Math.max(slot * 0.65, 1);
  // 우측 가격축 라벨 — 5 tick (min, 25%, 50%, 75%, max)
  const tickCount = 5;
  const ticks = Array.from({ length: tickCount }, (_, i) => min + (range * i) / (tickCount - 1));
  const labelX = width - padRight + 2;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}
         role="img" aria-label="캔들차트 + 거래량">
      {/* 가로 그리드 + 우측 가격 라벨 */}
      {ticks.map((t, ti) => {
        const y = yFor(t);
        return (
          <g key={`tick-${ti}`}>
            <line x1={padX} x2={width - padRight} y1={y} y2={y}
                  stroke="#f3f4f6" strokeWidth="0.5" />
            <text x={labelX} y={y + 3} fontSize="9" fill="#6b7280" textAnchor="start">
              {Math.round(t).toLocaleString()}
            </text>
          </g>
        );
      })}
      {/* 목표가 — amber 점선 (그리드 위) */}
      {targetPrice && targetPrice > 0 && (() => {
        const y = yFor(targetPrice);
        return (
          <g>
            <line x1={padX} x2={width - padRight} y1={y} y2={y}
                  stroke="#f59e0b" strokeWidth="0.8" strokeDasharray="3 2" />
            <text x={width - padRight - 2} y={y - 2} fontSize="9" fill="#b45309" textAnchor="end">
              목표 {targetPrice.toLocaleString()}
            </text>
          </g>
        );
      })()}
      {/* 평단가 — emerald 점선 */}
      {avgPrice && avgPrice > 0 && (() => {
        const y = yFor(avgPrice);
        return (
          <g>
            <line x1={padX} x2={width - padRight} y1={y} y2={y}
                  stroke="#10b981" strokeWidth="0.8" strokeDasharray="3 2" />
            <text x={padX + 2} y={y - 2} fontSize="9" fill="#047857">
              내 {avgPrice.toLocaleString()}
            </text>
          </g>
        );
      })()}
      {/* 캔들 */}
      {prices.map((p, i) => {
        if (p.open == null || p.high == null || p.low == null || p.close == null) return null;
        const xCenter = padX + slot * i + slot / 2;
        const wickHi = yFor(p.high);
        const wickLo = yFor(p.low);
        const bodyTop = yFor(Math.max(p.open, p.close));
        const bodyBot = yFor(Math.min(p.open, p.close));
        const isUp = p.close >= p.open;
        const c = isUp ? "#dc2626" : "#2563eb";
        return (
          <g key={p.date}>
            <line x1={xCenter} x2={xCenter} y1={wickHi} y2={wickLo}
                  stroke={c} strokeWidth="0.8" />
            <rect x={xCenter - bodyW / 2} y={bodyTop}
                  width={bodyW} height={Math.max(bodyBot - bodyTop, 0.5)}
                  fill={c} stroke={c} strokeWidth="0.4" />
          </g>
        );
      })}
      {/* 거래량 영역 분리선 */}
      <line x1={padX} x2={width - padRight} y1={volumeTop} y2={volumeTop}
            stroke="#e5e7eb" strokeWidth="0.5" />
      {/* 거래량 바 — 양봉색은 light red / 음봉색은 light blue */}
      {prices.map((p, i) => {
        const v = p.volume ?? 0;
        if (v <= 0) return null;
        const xCenter = padX + slot * i + slot / 2;
        const y = yVolFor(v);
        const h = Math.max(volumeBot - y, 0.5);
        const isUp = p.open != null && p.close != null ? p.close >= p.open : true;
        const c = isUp ? "#fecaca" : "#bfdbfe";
        return (
          <rect key={`vol-${p.date}`}
                x={xCenter - bodyW / 2} y={y}
                width={bodyW} height={h} fill={c} />
        );
      })}
      {/* 거래량 max 라벨 (우측) */}
      <text x={labelX} y={volumeTop + 8} fontSize="9" fill="#6b7280" textAnchor="start">
        {fmtVolShort(maxVol)}
      </text>
      {/* X축 월 라벨 — 달이 바뀌는 첫 거래일에 "N월" 표시 */}
      {(() => {
        const labels: { x: number; label: string }[] = [];
        let prevMonth = "";
        prices.forEach((p, i) => {
          if (!p.date || p.date.length < 7) return;
          const mm = p.date.slice(5, 7);
          if (mm !== prevMonth) {
            const x = padX + slot * i + slot / 2;
            labels.push({ x, label: `${Number(mm)}월` });
            prevMonth = mm;
          }
        });
        // 첫 라벨이 시작 너무 가깝거나 좌측 잘리면 제거
        return labels.map((l, idx) => (
          <text key={`xl-${idx}`} x={l.x} y={height - 3}
                fontSize="9" fill="#6b7280" textAnchor="middle">
            {l.label}
          </text>
        ));
      })()}
      {/* 외인비율 라인 — 보라 점선, 별도 Y 스케일 (캔들 영역에 오버레이) */}
      {(() => {
        if (!foreignRatio || foreignRatio.size === 0) return null;
        const ratios: { i: number; r: number }[] = [];
        prices.forEach((p, i) => {
          const r = foreignRatio.get(p.date);
          if (r != null && r > 0) ratios.push({ i, r });
        });
        if (ratios.length < 2) return null;
        const rMin = Math.min(...ratios.map(x => x.r));
        const rMax = Math.max(...ratios.map(x => x.r));
        const rRange = rMax - rMin || 1;
        // 캔들 영역의 80% 만 사용 (위/아래 여유 — 캔들과 겹침 줄이기)
        const ratioTop = candleTop + candleH * 0.1;
        const ratioH   = candleH * 0.8;
        const yRatio = (r: number) => ratioTop + ratioH - ((r - rMin) / rRange) * ratioH;
        const d = ratios
          .map((x, k) => {
            const cx = padX + slot * x.i + slot / 2;
            const cy = yRatio(x.r);
            return `${k === 0 ? "M" : "L"} ${cx.toFixed(2)} ${cy.toFixed(2)}`;
          })
          .join(" ");
        const lastR = ratios[ratios.length - 1].r;
        return (
          <g>
            <path d={d} fill="none" stroke="#7c3aed" strokeWidth="1.2"
                  strokeDasharray="2.5 2" strokeLinejoin="round" strokeLinecap="round" />
            {/* 외인비율 라벨 — 좌측 상단 작게 */}
            <text x={padX + 2} y={candleTop + 9} fontSize="9" fill="#7c3aed">
              외인 {lastR.toFixed(2)}%
            </text>
          </g>
        );
      })()}
    </svg>
  );
}


// 강조 행 폰트 사이즈
const HIGHLIGHT_SIZE: Record<string, string> = {
  외국인: "text-xs font-bold",
  기관: "text-xs font-bold",
  연기금: "text-[11px] font-medium",
};

function highlightStyles(value: number): { bg: string; color: string } {
  if (value > 0) return { bg: "bg-rose-50", color: "text-rose-700" };
  if (value < 0) return { bg: "bg-blue-50", color: "text-blue-800" };
  return { bg: "", color: "text-gray-500" };
}

// 토스 내부코드를 못 받은 미국 종목은 야후 폴백이라 값이 **달러**로 온다(currency="USD").
//   그런데 카드가 '원' 을 하드코딩하고 있어 $720 이 '720원' 으로 찍혔다(BWET 실측).
//   금액을 찍는 자리는 전부 이 함수를 거친다.
function money(v: number, currency?: string): string {
  return currency === "USD"
    ? `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `${v.toLocaleString()}원`;
}
function moneySigned(v: number, currency?: string): string {
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  return currency === "USD"
    ? `${sign}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : formatSigned(v) + "원";
}

const WARN_BG: Record<string, string> = {
  투자위험:     "bg-red-700",
  관리종목:     "bg-red-700",
  거래정지:     "bg-gray-500",
  투자경고:     "bg-orange-600",
  공매도과열:   "bg-orange-600",
  단기과열:     "bg-orange-600",
  투자주의환기: "bg-orange-600",
  투자주의:     "bg-amber-500",
};

// 손절 임계값 (데스크톱 v2 기본 -9.0%)
const STOP_LOSS_PCT = -9;

// 직전 틱 대비 화살표 — 데스크톱 v2 동일 (첫 전환 속빈, 연속 속찬)
type TickDir = "up" | "down" | undefined;
interface TickState { lastPrice?: number; dir: TickDir; arrow: string }
const TICK_INIT: TickState = { dir: undefined, arrow: "" };

export function StockCard({
  stock, price, krReg, investor, investorHistory, consensus, sector, market, warning, loading, chart, dayChart, priceHistory, longHistory, onNeedLongHistory, onVisible,
  memo, otherGroups, heldGroups, onEdit, onDelete, onOpenMemo, onOpenEtf, onOpenEtfReverse,
  hideStats, lastBuy, lastSell,
}: Props) {
  const [tick, setTick] = useState<TickState>(TICK_INIT);
  const [intradayOpen, setIntradayOpen] = useState(false);
  // 경고 뱃지 클릭 → 시장조치 공시 모달
  const [alertOpen, setAlertOpen] = useState(false);
  // 💬 → 토스·네이버 커뮤니티 팝업
  const [communityOpen, setCommunityOpen] = useState(false);
  // 포함 ETF 카운트 — 이 종목이 들어있는 ETF 개수 (역색인)
  const etfCount = useEtfCount(stock.ticker);

  // 뷰포트 진입 감지 — 화면(+여유분)에 처음 들어올 때 부모에게 1회 알린다.
  //  callback ref 로 둔 이유: 스켈레톤 <article> → 본 카드 <div> 로 루트가 바뀌어도
  //  새 노드에 자동으로 다시 붙는다 (useEffect 라면 떨어져 나간 노드를 관찰하게 됨).
  //  한 번 알린 뒤엔 관찰을 끊는다 — 정렬로 순서가 바뀌어도 쿼리를 껐다 켜지 않기 위함.
  const ioRef = useRef<IntersectionObserver | null>(null);
  const seenRef = useRef(false);
  const onVisibleRef = useRef(onVisible);
  // 렌더 중 ref 쓰기는 금지(react-hooks/refs) → 커밋 후 최신 콜백으로 동기화.
  // 첫 마운트 땐 useRef 초기값이 이미 최신이라 callback ref 가 먼저 실행돼도 안전하다.
  useEffect(() => { onVisibleRef.current = onVisible; });
  const visibilityRef = useCallback((el: HTMLElement | null) => {
    ioRef.current?.disconnect();
    ioRef.current = null;
    if (!el || seenRef.current || !onVisibleRef.current) return;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      seenRef.current = true;
      io.disconnect();
      ioRef.current = null;
      onVisibleRef.current?.();
    }, { rootMargin: "800px 0px" });   // 화면 한 개 높이쯤 미리 준비 — 스크롤 시 빈 칸 방지
    io.observe(el);
    ioRef.current = io;
  }, []);

  useEffect(() => {
    const cur = price?.price;
    if (!cur) return;
    setTick(prev => {
      if (prev.lastPrice === undefined) {
        return { lastPrice: cur, dir: undefined, arrow: "" };
      }
      if (cur > prev.lastPrice) {
        return {
          lastPrice: cur, dir: "up",
          arrow: prev.dir === "up" ? "▲ " : "▵ ",
        };
      }
      if (cur < prev.lastPrice) {
        return {
          lastPrice: cur, dir: "down",
          arrow: prev.dir === "down" ? "▼ " : "▽ ",
        };
      }
      return prev;  // 변동 없음 — 화살표 그대로 유지
    });
  }, [price?.price]);

  const chartRange = useChartRange();   // 배경 그래프 기간(앱 전체 설정) — 훅이라 아래 조기 return 앞에

  if (loading || !price) {
    return (
      <article ref={visibilityRef} className="rounded-lg bg-white shadow-sm p-4 animate-pulse">
        <div className="h-6 bg-gray-200 rounded w-1/3 mb-2" />
        <div className="h-8 bg-gray-200 rounded w-1/2 mb-2" />
        <div className="h-4 bg-gray-200 rounded w-2/3" />
      </article>
    );
  }

  // 흐림(마감) 판정 — 토스 거래가능 플래그(KRX·NXT 둘 다 suspended = 마감) 기반.
  // 미국 보유 종목은 한국 세션이 아니라 미국 세션 기준으로 흐림 (지수창 dimNow 로직의 최소 형태).
  //   24h(Blue Ocean) 창이 열려있으면 밝게, 닫히거나(주말) 체결 정체(90분)면 흐림.
  const isUsHolding = marketOfSymbol(stock.ticker) === "US";
  // 증권사 연동으로 가져온 행 — 잠금(수정·삭제 숨김), 🔗 표시(사용자 결정 2026-10-26)
  const synced = isSyncedHolding(stock);
  const syncedAt = synced ? fmtSyncedAt(linkedGroupByName(stock.account)?.lastSyncAt) : "";
  // ETF·ETN 은 애프터마켓(16:00~20:00)에 참여하지 않는다 — 흐림 판정·마감 시각 양쪽에 쓰는 한 값.
  const noAfterHours = isEtfOrEtnByName(stock.name);
  const sleeping = isUsHolding
    ? (!isUsExtendedTradingOpen() || isQuoteStale(price.freshTime))
    : isKrHoldingClosed(krReg?.tradingEnd, krReg?.nextTradingStart, price.singlePrice, tradeSecOf(price.trade_dt),
                        noAfterHours);
  const dimmed = sleeping && getDimSleepingEnabled();
  // 애프터마켓 포함 최종 매매 마감 임박(기본 30분 이내) — 남은 분. 아니면 null.
  //   주식 20:00 / ETF·ETN 16:00. 거래소(exchange)가 아니라 ETF·ETN 여부로 갈린다(format.ts 주석).
  const closeImminentMin = !sleeping ? krCloseImminentMin(noAfterHours, krReg?.tradingEnd) : null;
  // 마지막 거래 시각 (잠자는 카드 갱신 책갈피용)
  const tradeSec = price.trade_dt ? Math.floor(Date.parse(price.trade_dt) / 1000) : undefined;
  const agoLabel = sleeping ? fmtAgo(tradeSec) : "";
  // 마감 책갈피(좌상단) 표시 여부 — 있으면 갱신 책갈피는 자리 양보
  //   ★ 흐릴 때만이 아니라 **정규장이 끝난 뒤 NXT 애프터 중(15:30~20:00)** 에도 — 그땐 카드가 안 흐려져
    //   오늘 정규장 종가가 어디에도 안 보였다(2026-10-19). 값이 같아도 띄운다(큰 숫자가 정규장 종가인지 NXT 인지 알 수 있게).
  //   ★ 정규장 종가는 **야후로 확인된 값**(fromYahoo)일 때만 믿는다 — 확인 못 하면 토스 meta 는 NXT 현재가라
  //   책갈피가 큰 숫자와 같은 값으로 따라 움직인다. 그땐 예전 규칙(흐림 + 값이 다를 때만)으로 물러선다.
  const showCloseTag = !!(krReg && price.price > 0 && Math.abs(krReg.regularPrice - price.price) / price.price < 0.15
    && (krReg.fromYahoo ? (sleeping || (!isUsHolding && isKrAfterRegularClose()))
                        : (sleeping && krReg.regularPrice !== price.price)));
  // 미국 보유 — 정규장 밖이면 업종 카드처럼: 노란 마감 꼬리표($정규장 종가·정규장 등락·지금 차이) + 큰 숫자 % = 정규장 전날 종가 대비(사용자 2026-12-02 "B로")
  //   그전엔 % 기준이 정규장 종가라(토스식) 정규장에서 +6% 오른 날 애프터·주간에 −1% 만 보였다. 손익 계산(price.base)은 그대로 — 화면 표시만.
  const usTag = isUsHolding && !isMarketOpen("US_INDEX") && (price.usRegClose ?? 0) > 0 && price.usRegPct != null && price.price > 0
    && Math.abs(price.usRegClose! - price.price) / price.price < 0.15
    ? { reg: price.usRegClose!, pct: price.usRegPct!, prior: price.usRegClose! / (1 + price.usRegPct! / 100),
        usd: price.currency === "KRW" && price.priceUsd != null && price.price > 0 ? price.usRegClose! * (price.priceUsd / price.price) : price.currency === "USD" ? price.usRegClose! : undefined }
    : null;
  const closeTag = usTag ? { reg: usTag.reg, pct: usTag.pct, usd: usTag.usd, yellow: true }
    : showCloseTag ? { reg: krReg!.regularPrice, pct: krReg!.regularPct, usd: undefined as number | undefined, yellow: false } : null;
  const dispBase = usTag ? usTag.prior : price.base, dispPrev = usTag ? usTag.prior : price.prevClose;

  // 어제보다 — base (비거래일엔 price 와 동일) 기반. UI 표시용
  const dayDiff = price.price - dispBase;
  const dayPct = dispBase > 0 ? (dayDiff / dispBase) * 100 : 0;
  // 색 결정용 — 직전 거래일 종가 대비 (장마감 기준).
  // 비거래일엔 dayDiff=0 이지만 색은 마지막 거래일의 실제 변화 반영.
  // (sparkline 색은 차트 자체 추세로 별도 자동 판정 — 가격 색과 분리)
  const colorDiff = price.price - (dispPrev || price.price);
  const colorPct = dispPrev > 0 ? (colorDiff / dispPrev) * 100 : 0;
  // 표시용 오늘 변동 — 거래일엔 base==prevClose 라 dayDiff==colorDiff.
  // 비거래일(자정 롤오버)엔 base 가 현재가로 리셋돼 dayDiff=0 → 마지막 거래일 변동(colorDiff)으로 '어제%' 유지.
  const dispDiff = dayDiff !== 0 ? dayDiff : colorDiff;
  const dispPct = dayDiff !== 0 ? dayPct : colorPct;
  // 기대가 도달 — 현재가가 기대가까지 떨어졌으면 (사용자 매수 의향 지점)
  // sparkline 의 기대가 선 색(#8b5cf6 = violet-500) 과 동일하게 강조
  const memoEntryReached =
    memo?.entryPrice != null && Number.isFinite(memo.entryPrice) &&
    price.price <= memo.entryPrice;
  const priceColorCls =
    memoEntryReached ? "text-violet-500"
    : colorDiff > 0 ? "text-rose-600"
    : colorDiff < 0 ? "text-blue-600"
    : "text-gray-900";
  // 현재가 호버 — 직전 거래일 종가 대비 현재 상태 + 결과 색
  const priceColorName = colorDiff > 0 ? "빨강" : colorDiff < 0 ? "파랑" : "검정";
  const priceTip = dispPrev > 0
    ? `직전 거래일 종가 ${Math.round(dispPrev).toLocaleString()}원 대비 ${formatSigned(colorDiff)}원 (${colorPct >= 0 ? "+" : ""}${colorPct.toFixed(2)}%) — 현재가 금액색은 ${priceColorName} 입니다`
    : "";

  // 메모 — 목표가/손절가 도달 여부 (현재가 ≥ 목표가 / 현재가 ≤ 손절가)
  const memoTargetReached =
    memo?.targetPrice != null && Number.isFinite(memo.targetPrice) &&
    price.price >= memo.targetPrice;
  const memoStopReached =
    memo?.stopPrice != null && Number.isFinite(memo.stopPrice) &&
    price.price <= memo.stopPrice;

  // 전체수익 (보유 종목만 — shares > 0)
  const hasPosition = stock.shares > 0 && stock.avg_price > 0;
  // 배경 그래프 — 앱 전체 설정(3개월 | 24시간). 24시간 시계열이 없으면 3개월.
  const bgIsDayRaw = chartRange === "day" && !!dayChart && dayChart.closes.length > 0;
  // 24시간 차트 — 시간 축·어제 종가선(위 빨강·아래 파랑)·정규장 시작선 + **끝에 지금 가격**(5초 폴링, 추가 호출 0).
  //   미국 종목 시계열은 달러라 지금 가격도 달러(priceUsd)로 붙인다. 오늘 차트이고 지금이 축 안·마지막 봉 뒤일 때만.
  const dayLive = (() => {
    if (!bgIsDayRaw || !dayChart?.xs?.length) return dayChart;
    const isUs = !/\d/.test(stock.ticker);
    const live = isUs ? price.priceUsd : price.price;
    if (!(live && live > 0)) return dayChart;
    const tz = isUs ? "America/New_York" : "Asia/Seoul";
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(new Date()).reduce<Record<string, string>>((a, p) => { a[p.type] = p.value; return a; }, {});
    if (`${parts.year}-${parts.month}-${parts.day}` !== dayChart.date) return dayChart;
    const mins = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
    const f = isUs ? mins / (24 * 60) : (mins - 8 * 60) / (12 * 60);
    const x = dayChart.rolling ? 1 : dayChart.twoDay ? twoDayTodayX(f) : f;   // 밀어 보기(rolling)면 오른쪽 끝 = 지금   // 어제+오늘 축이면 오늘은 오른쪽 절반
    // 토스 봉 시각은 '끝나는 시각' — 지금이 진행 중인 봉 안이면 그 봉 바로 뒤에 붙인다
    const lastX = dayChart.xs[dayChart.xs.length - 1];
    if (x > 1 || x < lastX - (dayChart.twoDay ? TWO_DAY_HALF : 1) * 10 / (isUs ? 24 * 60 : 12 * 60)) return dayChart;
    return { ...dayChart, closes: [...dayChart.closes, live], xs: [...dayChart.xs, Math.max(x, lastX + 0.002)] };
  })();
  // 오늘 봉 1개뿐이면 지금 가격을 붙여야 선이 된다 — 그래도 2점이 안 되면 3개월로
  const bgIsDay = bgIsDayRaw && !!dayLive && dayLive.closes.length > 1;
  const bgChart = bgIsDay ? dayLive!.closes : pickCardChart("all", chart ?? [], undefined);

  const pnl = hasPosition ? Math.round((price.price - stock.avg_price) * stock.shares) : 0;
  const pnlPct = hasPosition ? ((price.price - stock.avg_price) / stock.avg_price) * 100 : 0;

  // 구글 AI 분석 — 분석 지시 프롬프트 + 종목 컨텍스트(현재가·등락률·섹터·컨센서스)
  const buildAiQuery = (): string => {
    const ctx: string[] = [`${stock.name}(${stock.ticker})`];
    if (price?.price) {
      const chg = price.base > 0 ? ((price.price - price.base) / price.base) * 100 : null;
      ctx.push(`현재가 ${Math.round(price.price).toLocaleString()}원`
        + (chg != null ? `(${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%)` : ""));
    }
    if (sector) ctx.push(`섹터 ${sector}`);
    if (consensus?.opinion || consensus?.target) {
      ctx.push(`컨센서스 ${consensus.opinion ?? ""}`
        + (consensus.target ? `/목표가 ${consensus.target.toLocaleString()}원` : ""));
    }
    return `${STOCK_ANALYSIS_PROMPT}\n\n[기준시각] ${aiNowStamp()}\n[분석 대상] ${ctx.join(", ")}`;
  };

  // 손절 — 매수가 대비 -10% 이하 (보유 종목만)
  const isStop = hasPosition && pnlPct <= STOP_LOSS_PCT;

  // 카드 배경색/테두리 — 보유 종목의 손익에 따라 옅은 빨/파
  // (책갈피 pill 도 동일 색 사용 — 하나처럼 보임)
  const cardBg =
    hasPosition && pnl > 0 ? "bg-rose-50/70"
    : hasPosition && pnl < 0 ? "bg-blue-50/60"
    : "bg-white";
  const cardBorder =
    hasPosition && pnl > 0 ? "border-rose-200"
    : hasPosition && pnl < 0 ? "border-blue-200"
    : "border-gray-200";

  const sig = computeSignal(investorHistory);

  // 호버 캔들차트용 — 일봉 history 에 오늘 형성중 캔들(라이브 price)을 병합.
  // Yahoo 일봉은 장중 today 를 늦게/누락 반영 → 라이브 OHLC 로 today 를 덮어쓰거나 추가.
  const candlesWithToday: PricePoint[] = (() => {
    const base = priceHistory ? [...priceHistory] : [];
    if (!price.high || !(price.price > 0)) return base;   // 비거래일/무효 시세 → 그대로
    const today = nowKstDateStr();
    const todayCandle: PricePoint = {
      date: today,
      open: price.open || price.prevClose || price.price,
      high: price.high ?? price.price,
      low: price.low ?? price.price,
      close: price.price,
      volume: price.volume ?? 0,
    };
    if (base.length && base[base.length - 1].date === today) {
      base[base.length - 1] = todayCandle;   // Yahoo 의 지연된 today → 라이브로 덮어씀
    } else {
      base.push(todayCandle);                // today 없으면 추가
    }
    return base;
  })();


  // 시그널 톤 → 강조할 투자자 컬럼 매핑 (뱃지 호버 시 해당 컬럼 노랑 강조)
  const highlightForTone = (tone: string | undefined): keyof Investor | undefined => {
    switch (tone) {
      case "bull":         return "외국인";       // 외인+기관 동반매수 → 외국인 강조
      case "warn":         return "외국인";       // 외인+기관 동반매도 → 외국인 강조
      case "bear":         return "개인";         // 개인 떠받치기 → 개인 강조
      case "pension_buy":
      case "pension_sell": return "연기금";       // 연기금 강조
      case "up":
      case "down":         return "외국인비율";   // 외인비율 컬럼 강조
      default:             return undefined;
    }
  };

  // 전체 투자자 매트릭스 (그리드 행 tooltip) — 미니 수급 차트 + 투자자별 매수/매도 표.
  //   화면 자체는 InvestorMatrixPanel 이 그린다 (매매동향 탭의 종목 hover 와 공용).
  const allInvestorsTable = (highlightKey?: keyof Investor) => {
    if (!longHistory || longHistory.length === 0) return null;
    return <InvestorMatrixPanel history={longHistory} highlightKey={highlightKey}
                                ticker={stock.ticker} />;
  };

  return (
    <div ref={visibilityRef}
         className={`pg-card group ${dimmed ? "opacity-60" : ""} ${hideStats ? "h-full flex flex-col" : ""}`}
         onMouseEnter={onNeedLongHistory}>
      {/* 책갈피 — 종목명 + 섹터 + 위험 (좌) / 신호 + hover 버튼 (우) — 모두 책갈피 통일 */}
      <div className="flex items-end justify-between gap-1 mx-2">
        <div className="flex items-end gap-0.5 flex-wrap min-w-0">
          {warning && (
            <Tooltip content={
              <>
                <div className="font-bold text-amber-700 mb-1">⚠️ {warning}</div>
                <div className="mb-1">
                  <b>{stock.name}</b> 이(가) 거래소에 의해 지정되었습니다.
                </div>
                <div className="text-gray-600">{WARN_TIPS[warning] ?? warning}</div>
                <div className="text-blue-600 mt-1">👆 눌러서 시장조치 공시 보기</div>
              </>
            }>
              <button onClick={() => setAlertOpen(true)}
                      className={`inline-flex items-center px-2 py-0.5 rounded-t-md
                                text-white text-sm leading-none cursor-pointer active:opacity-80
                                ${WARN_BG[warning] ?? "bg-gray-500"}`}>
                {warning}
              </button>
            </Tooltip>
          )}
          <Tooltip content={
            <>
              <div className="font-bold mb-1">{stock.name} ({stock.ticker})</div>
              {price.prevClose > 0 && (
                <>
                  <div className="text-gray-600">직전 거래일 종가: <b className="text-gray-900">{price.prevClose.toLocaleString()}원</b></div>
                  <div className="text-gray-600">현재가: <b className="text-gray-900">{money(price.price, price.currency)}</b></div>
                  <div className="text-gray-600">변동: <b className={colorDiff > 0 ? "text-rose-600" : colorDiff < 0 ? "text-blue-600" : "text-gray-900"}>
                    {formatSigned(colorDiff)}원 ({colorPct >= 0 ? "+" : ""}{colorPct.toFixed(2)}%)
                  </b></div>
                  <div className="mt-1 text-gray-600">→ 금액색 <ColorName name={priceColorName} /></div>
                </>
              )}
              {/* 토스에 없는 종목(내부코드 미확보 미국 티커)은 야후로 간다 — 문구도 실제 행선지로 */}
              <div className="mt-2 text-emerald-700 text-[10px]">
                🔗 클릭 = {tossStockUrl(stock.ticker) ? "토스에서 보기" : "야후 파이낸스에서 보기"}
              </div>
            </>
          }>
            <button
              type="button"
              onClick={() => openTossStock(stock.ticker)}
              className={`inline-flex items-center px-2 py-0.5 rounded-t-md min-w-0 max-w-full
                          border-t border-l border-r ${cardBorder}
                          font-bold text-sm leading-none cursor-pointer
                          hover:brightness-95 transition
                          ${cardBg}
                          ${priceColorCls}`}>
              {sleeping && <span className="text-[10px] mr-1 opacity-70 shrink-0">z<sup>z</sup><sup>z</sup></span>}
              {/* 긴 이름은 줄바꿈 대신 … — 책갈피가 두 줄이 되면 카드 위가 어긋난다(전체는 호버 툴팁). */}
              <span className="truncate">{stock.name}</span>
            </button>
          </Tooltip>
          {/* 기업 밸류업 꼬리표(저PBR·고배당·밸류업 우수) — 거래소 KIND 명단 */}
          <ValueupTags code={stock.ticker} bookmark />
          {isUsHolding && <SeohakTag symbol={stock.ticker} bookmark />}
          {/* 최근 5거래일 공시 종류(실적·계약·합병·분할…) — 누르면 목록(사용자 2026-11-03) */}
          <span className="inline-flex items-end gap-0.5"><DiscTags code={stock.ticker} name={stock.name} size="sm" /></span>
          {/* 메모 태그 칩 — 태그 있을 때만, 클릭 시 메모 다이얼로그 열기 */}
          {memo?.tag && onOpenMemo && (
            <Tooltip content={
              <>
                <div className="font-bold mb-1 flex items-center gap-1">
                  <StickyNote size={12} strokeWidth={2} className="text-amber-500" />
                  메모
                </div>
                {memo.text && (
                  <div className="text-gray-700 whitespace-pre-wrap max-w-[280px] break-words mb-1">
                    {memo.text.length > 200 ? memo.text.slice(0, 200) + "…" : memo.text}
                  </div>
                )}
                <div className="text-emerald-700 text-[10px] mt-1">🔗 클릭 = 메모 열기</div>
              </>
            }>
              <button type="button"
                      onClick={() => onOpenMemo(stock.ticker)}
                      className={`inline-flex items-center px-2 py-0.5 rounded-t-md
                                  text-[10px] leading-none cursor-pointer
                                  hover:brightness-95 transition
                                  ${memoTagClass(memo.color)}`}>
                {memo.tag}
              </button>
            </Tooltip>
          )}
          {/* 수급 신호 — 외인+기관 동반매수 / 개인 떠받치기 / 외인비율 추세
              칩을 **누르면** 투자자 그리드와 같은 통합 표 + 미니차트(시그널 톤별 컬럼 강조) — 마우스 올림 → 클릭(2026-10-26) */}
          {sig?.primary && (
            <Tooltip click trigger="children" onOpen={onNeedLongHistory} content={
              <>
                <div className={`font-bold mb-1 ${
                  sig.primary.tone === "bull" ? "text-rose-700" : "text-blue-700"
                }`}>
                  {SIGNAL_ICON[sig.primary.tone]} {sig.primary.label}
                </div>
                <div className="text-gray-700">{SIGNAL_TIPS[sig.primary.tone]}</div>
                {allInvestorsTable(highlightForTone(sig.primary.tone))}
              </>
            }>
              <span className={`inline-flex items-center gap-0.5 px-2 py-0.5
                                rounded-t-md border-t border-l border-r
                                text-[10px] leading-none cursor-pointer
                                ${SIGNAL_TONE[sig.primary.tone]}`}>
                {SIGNAL_ICON[sig.primary.tone]} {sig.primary.label}
              </span>
            </Tooltip>
          )}
          {sig?.secondary && (
            <Tooltip click trigger="children" onOpen={onNeedLongHistory} content={
              <>
                <div className={`font-bold mb-1 ${
                  sig.secondary.tone === "pension_buy" || sig.secondary.tone === "up"
                    ? "text-rose-700" : "text-blue-700"
                }`}>
                  {SIGNAL_ICON[sig.secondary.tone]} {sig.secondary.label}
                </div>
                <div className="text-gray-700">{SIGNAL_TIPS[sig.secondary.tone]}</div>
                {allInvestorsTable(highlightForTone(sig.secondary.tone))}
              </>
            }>
              <span className={`inline-flex items-center gap-0.5 px-2 py-0.5
                                rounded-t-md border-t border-l border-r
                                text-[10px] leading-none cursor-pointer
                                ${SIGNAL_TONE[sig.secondary.tone]}`}>
                {SIGNAL_ICON[sig.secondary.tone]} {sig.secondary.label}
              </span>
            </Tooltip>
          )}
        </div>
        <div className="flex items-end gap-0.5 shrink-0">
          {/* 포함 ETF 배지 — 이 종목을 포함한 ETF 수. 클릭 시 역색인 다이얼로그 */}
          {etfCount > 0 && onOpenEtfReverse && (
            <button onClick={() => onOpenEtfReverse(stock.ticker, stock.name)}
                    title={`이 종목을 포함한 ETF ${etfCount}개`}
                    className="px-1 py-0 rounded text-[10px] font-bold leading-none self-center
                               text-amber-700 bg-amber-50 border border-amber-200
                               opacity-40 hover:opacity-100 transition tabular-nums">
              🍱{etfCount}
            </button>
          )}
          {/* 액션 버튼 — 항상 노출 (메모 있으면 전구 노랑/켜짐, 없으면 회색/꺼짐) */}
          {onOpenMemo && (
            <button
              type="button"
              onClick={() => onOpenMemo(stock.ticker)}
              title={memo ? "메모 보기/수정" : "메모 추가"}
              className={`group/lb px-0.5 transition inline-flex items-center
                          ${memo
                            ? "text-amber-500 drop-shadow-[0_0_3px_rgba(251,191,36,0.7)]"
                            : "text-slate-400 opacity-60 hover:opacity-100 hover:text-amber-500"}`}>
              <StickyNote size={16} strokeWidth={2.2}
                          fill={memo ? "currentColor" : "none"} />
            </button>
          )}
          {/^[\dA-Za-z]{6}$/.test(stock.ticker) && (
            <button
              type="button"
              onClick={() => setIntradayOpen(true)}
              title="시간대 패턴 (하루 중 매매 타이밍)"
              className="opacity-70 hover:opacity-100
                         text-xs leading-none px-0.5 transition-opacity">
              ⏰
            </button>
          )}
          {/* 📊 기업가치는 위 '📊종목정보' 팝업의 탭으로 들어갔다(2026-10-23) — 여기 버튼은 뺐다 */}
          {/^[\dA-Za-z]{6}$/.test(stock.ticker) && (
            <button
              type="button"
              onClick={() => setCommunityOpen(true)}
              title="토스·네이버 커뮤니티"
              className="opacity-60 hover:opacity-100
                         text-xs leading-none px-0.5 transition-opacity">
              💬
            </button>
          )}
          {synced && (
            <span title={`토스 연동 보유 — 토스 값으로 자동 갱신, 여기서 수정·삭제 불가${syncedAt ? ` (토스 기준 ${syncedAt})` : ""}`}
                  className="inline-flex items-center px-1 text-[10px] text-violet-700 cursor-help">🔗</span>
          )}
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(stock)}
              title={synced ? "거래 기록 / 그룹" : "수정"}
              className="opacity-60 hover:opacity-100 inline-flex items-center
                         text-slate-600 hover:text-slate-900
                         px-0.5 transition-opacity">
              <Settings size={14} strokeWidth={2.2} />
            </button>
          )}
          {onDelete && !synced && (
            <button
              type="button"
              onClick={async () => {
                if (await appConfirm(`${stock.name} 을(를) ${stock.account} 에서 삭제할까요?`)) {
                  onDelete(stock);
                }
              }}
              title="삭제"
              className="opacity-60 hover:opacity-100
                         text-xs leading-none px-0.5 transition-opacity">
              🗑
            </button>
          )}
          {/* 섹션 책갈피 — "철강/코스피", ETF 면 "ETF/코스피". 섹터/ETF 없으면 거래소만.
              ETF 는 클릭 시 구성종목 보기 (카드와 같은 색) */}
          {(() => {
            const isEtf = isEtfByName(stock.name);
            const head = isEtf ? "ETF" : sector;
            const etfActive = etfActiveType(stock.name);   // true=액티브 / false=패시브 / null=ETF 아님
            const typeSpan = etfActive != null
              ? <span className={`text-[8px] font-bold ${etfActive ? "text-violet-600" : "text-sky-600"}`}>{etfActive ? "액티브" : "패시브"}</span>
              : null;
            const mkt = market === "KOSPI" ? "코스피" : market === "KOSDAQ" ? "코스닥" : "";
            if (!head && !mkt) return null;
            const title = [head, etfActive != null ? (etfActive ? "액티브" : "패시브") : "", mkt].filter(Boolean).join(" ");
            const cls = `inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded-t-md
                         border-t border-l border-r ${cardBorder}
                         ${cardBg} text-[10px] text-gray-600 leading-none`;
            // 거래소(코스피/코스닥)는 더 작게 + 색 구분(코스피 파랑·코스닥 초록), 구분자 "/" 없이 띄어쓰기
            const mktSpan = mkt
              ? <span className={`text-[8px] ${market === "KOSPI" ? "text-blue-500" : "text-emerald-600"}`}>{mkt}</span>
              : null;
            if (isEtf && onOpenEtf) {
              // ETF 글자만 점선 밑줄 — 클릭(구성종목) 가능 신호.
              return (
                <button type="button" title="ETF 구성 종목 보기"
                        onClick={() => onOpenEtf(stock.ticker, stock.name)}
                        className={`${cls} cursor-pointer hover:brightness-95 transition`}>
                  <span className="underline decoration-dotted underline-offset-2">ETF</span>
                  {typeSpan}
                  {mktSpan}
                </button>
              );
            }
            return (
              <span title={title} className={cls}>
                {head && <span>{head}</span>}
                {typeSpan}
                {mktSpan}
              </span>
            );
          })()}
          {/* 📊 종목정보 — 실시간(체결·호가·거래원)·기업가치 탭 팝업. 국내 종목만(미국은 아래 🔍AI 만). 2026-10-23 ⚡체결+📊 통합 */}
          {canAnyStockInfo(stock.ticker) && (   /* 미국·일본도(사용자 2026-11-27) — 해외 종목정보 창 */
            <button onClick={() => openAnyStockInfo(stock.ticker, stock.name)}
                    title="종목정보 — 실시간 체결·호가·거래원 / 기업가치 (팝업)"
                    className="inline-flex items-center px-1.5 py-0.5 rounded-t-md text-[10px] font-bold leading-none
                               border-t border-l border-r border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100 transition">
              📊종목정보
            </button>
          )}
          {/* 🔍AI — 섹션 오른쪽 (모바일과 동일). 현재상태 구글 AI 분석 팝업 */}
          <button onClick={() => openGoogleAi(buildAiQuery())}
                  title="현재가·등락률·컨센서스로 구글 AI에 현재상태 분석 요청 (팝업)"
                  className="inline-flex items-center px-1.5 py-0.5 rounded-t-md text-[10px] font-bold leading-none
                             border-t border-l border-r border-blue-300 text-blue-700 bg-blue-50 hover:bg-blue-100 transition">
            AI
          </button>
        </div>
      </div>

      {/* 카드 본체 — 가격박스 / 통계박스 / 투자자 그리드 */}
      <article className={`rounded-lg border shadow-sm flex flex-row gap-2
                            items-stretch px-3 py-2
                            ${cardBg} ${cardBorder} ${hideStats ? "flex-1" : ""}
                            transition-opacity`}>
        {/* 가격 박스 — 고/현재가/저 (3/10). 비거래일엔 sparkline 워터마크.
            Tooltip 으로 감싸서 overflow-hidden 자식이라도 툴팁 영역은 잘리지 않음 */}
        <Tooltip click onOpen={onNeedLongHistory} content={
          <>
            {/* 캔들차트 — 최근 ~60 거래일 OHLC (3개월) + 오늘 형성중 캔들, 평단가/목표가 가로 점선 + 외인비율 보라 라인 */}
            {candlesWithToday.length > 1 && (() => {
              const ratioMap = new Map<string, number>();
              if (longHistory) {
                for (const d of longHistory) {
                  if (d.date && d.외국인비율 != null && d.외국인비율 > 0) {
                    ratioMap.set(d.date, d.외국인비율);
                  }
                }
              }
              return (
                <div className="mb-1.5">
                  <div className="font-bold mb-1 text-gray-900">최근 60일 캔들</div>
                  <MiniCandleChart
                    prices={candlesWithToday.slice(-60)}
                    avgPrice={hasPosition ? stock.avg_price : undefined}
                    targetPrice={consensus?.target && consensus.target > 0 ? consensus.target : undefined}
                    foreignRatio={ratioMap.size > 0 ? ratioMap : undefined}
                    width={620}
                    height={240}
                  />
                </div>
              );
            })()}
            {/* 3개 정보 박스 — 가로 배치 (보유 손익 / 현재가 색 / 3개월 추이) */}
            <div className={`flex gap-1.5 ${candlesWithToday.length > 1 ? "border-t border-gray-200 pt-1.5" : ""}`}>
              {/* 박스 1 — 보유 손익 상태 */}
              <div className="flex-1 min-w-0 border border-gray-200 rounded p-1.5 text-gray-700">
                <div className="font-bold mb-1 text-gray-900">{stock.name} ({stock.ticker})</div>
                {!hasPosition && (
                  <div>관심 종목 — 카드 배경 <ColorName name="흰색" /></div>
                )}
                {hasPosition && pnl > 0 && (
                  <>
                    <div>매수가: <b className="text-gray-900">{Math.round(stock.avg_price).toLocaleString()}원</b> × {stock.shares.toLocaleString()}주</div>
                    <div>전체수익: <b className="text-rose-600">{formatSigned(pnl)}원 ({pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(2)}%)</b></div>
                    <div>→ 익절 중 — 배경 <ColorName name="분홍" /></div>
                  </>
                )}
                {hasPosition && pnl < 0 && (
                  <>
                    <div>매수가: <b className="text-gray-900">{Math.round(stock.avg_price).toLocaleString()}원</b> × {stock.shares.toLocaleString()}주</div>
                    <div>전체수익: <b className="text-blue-600">{formatSigned(pnl)}원 ({pnlPct.toFixed(2)}%)</b></div>
                    <div>→ 손실 중 — 배경 <ColorName name="파랑" /></div>
                  </>
                )}
                {hasPosition && pnl === 0 && (
                  <div>본전 — 배경 <ColorName name="흰색" /></div>
                )}
              </div>
              {/* 박스 2 — 현재가 색 */}
              {priceTip && (
                <div className="flex-1 min-w-0 border border-gray-200 rounded p-1.5 text-gray-700">
                  <div className="font-bold mb-1 text-gray-900">현재가 색</div>
                  <div>직전 거래일 종가: <b className="text-gray-900">{price.prevClose.toLocaleString()}원</b></div>
                  <div>변동: <b className={colorDiff > 0 ? "text-rose-600" : colorDiff < 0 ? "text-blue-600" : "text-gray-900"}>
                    {formatSigned(colorDiff)}원 ({colorPct >= 0 ? "+" : ""}{colorPct.toFixed(2)}%)
                  </b></div>
                  <div>→ 금액색 <ColorName name={priceColorName} /></div>
                </div>
              )}
              {/* 박스 3 — 3개월 추이 */}
              {chart && chart.length > 1 && (
                <div className="flex-1 min-w-0 border border-gray-200 rounded p-1.5 text-gray-700">
                  <div className="font-bold mb-1 text-gray-900">3개월 추이</div>
                  {(() => {
                    const first = chart[0];
                    const last = chart[chart.length - 1];
                    const change = last - first;
                    const pct = first > 0 ? (change / first) * 100 : 0;
                    const colorName = change > 0 ? "빨강" : change < 0 ? "파랑" : "회색";
                    return (
                      <>
                        {/* 미니 스파크라인 — 3개월 종가 추이 + 평단/목표/기대가 가로선 */}
                        <Sparkline data={chart} width={200} height={48}
                                   className="w-full mb-1"
                                   avgPrice={hasPosition ? stock.avg_price : undefined}
                                   target={consensus?.target && consensus.target > 0 ? consensus.target : undefined}
                                   entry={memo?.entryPrice} />
                        <div>시작 → 끝: <b className="text-gray-900">{first.toLocaleString()}</b> → <b className="text-gray-900">{last.toLocaleString()}원</b></div>
                        <div>변동: <b className={change > 0 ? "text-rose-600" : change < 0 ? "text-blue-600" : "text-gray-900"}>
                          {pct >= 0 ? "+" : ""}{pct.toFixed(1)}%
                        </b></div>
                        <div>→ 그래프색 <ColorName name={colorName} /></div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </>
        } className={`${hideStats ? "basis-[45%]" : "basis-[30%]"} min-w-0`}>
        <div className="relative w-full h-full">
        {/* 책갈피 — 마감 종목: 마감가 / 거래중 종목: 마감 예정 시간(토스 tradingEnd).
            마감가는 15% 이상 차이면 잘못된 데이터로 판단해 숨김. */}
        {/* 갱신 책갈피 — 잠자는 종목 마지막 거래 상대시각. 좌상단(보유주수 대칭), 마감 책갈피 없을 때만 */}
        {agoLabel && !closeTag && (
          <div className="absolute -top-2 left-1 z-10 bg-white/70 border border-gray-200
                          rounded px-1.5 py-0.5 text-[10px] leading-tight whitespace-nowrap
                          text-gray-900">
            {agoLabel}
          </div>
        )}
        {/* 마감 책갈피는 보유 주수 상자(z-10) **위**(z-20)·불투명 — 좁은 카드에선 주수 상자를 가려도 된다(사용자 결정 2026-10-20) */}
        {closeTag && (
          <div className={`absolute -top-2 left-1 z-20 px-1.5 py-0
                           border rounded text-[10px] leading-tight whitespace-nowrap
                           ${closeTag.yellow ? "bg-yellow-50 border-yellow-400/60"
                             : closeTag.pct > 0 ? "bg-rose-50 border-rose-300/60"
                             : closeTag.pct < 0 ? "bg-blue-50 border-blue-300/60"
                             : "bg-white border-gray-300/60"}`}>
            <span className="text-gray-500">마감 </span>
            <span className="text-gray-800 tabular-nums">
              {closeTag.usd != null ? `$${closeTag.usd.toFixed(2)}` : Math.round(closeTag.reg).toLocaleString()}
            </span>
            <span className={`tabular-nums ml-1 font-bold
                              ${closeTag.pct > 0 ? "text-rose-600"
                                : closeTag.pct < 0 ? "text-blue-600"
                                : "text-gray-700"}`}>
              ({closeTag.pct >= 0 ? "+" : ""}{closeTag.pct.toFixed(2)}%)
            </span>
            {/* 정규장 종가 → 지금(큰 숫자) 차이 — NXT 애프터·다음 날 프리에서 얼마나 더 움직였나(사용자 요청 2026-10-20) */}
            {(() => {
              const gap = (price.price / closeTag.reg - 1) * 100;
              if (!Number.isFinite(gap) || Math.abs(gap) < 0.005) return null;
              return (
                <span className={`tabular-nums ml-1 font-bold text-white px-1 rounded ${gap > 0 ? "bg-rose-600/60" : "bg-blue-600/60"}`}
                      title="정규장 종가 대비 지금(큰 숫자) 차이">
                  {gap > 0 ? "+" : "−"}{Math.abs(gap).toFixed(2)}%
                </span>
              );
            })()}
          </div>
        )}
        {!sleeping && !showCloseTag && price.singlePrice && price.price > 0 && closeImminentMin == null && (
          <div className="absolute -top-2 left-1 z-10 px-1.5 py-0
                          border rounded text-[10px] leading-tight whitespace-nowrap
                          bg-yellow-100/30 border-yellow-300/30">
            {krSinglePriceSession() === "PRE" ? (
              <>
                <span className="text-gray-500">프리장 </span>
                <span className="text-gray-700 tabular-nums">09:00</span>
              </>
            ) : (
              <>
                <span className="text-gray-500">마감 </span>
                <span className="text-gray-700 tabular-nums">{krCloseTimeLabel(krReg?.tradingEnd)}</span>
              </>
            )}
            <span className="text-gray-500"> (단일가)</span>
          </div>
        )}
        {/* 보유주수 + 거래량 — 한 줄, 가격 블록 위로 빠져나오는 박스 */}
        {(stock.shares > 0 || price.volume > 0) && (
          <div className="absolute -top-2 right-1 z-10 bg-white/70 border border-gray-200
                          rounded px-1.5 py-0.5 text-[10px] leading-tight
                          flex items-baseline gap-1">
            {stock.shares > 0 && (
              <span className="font-bold text-gray-900">
                {stock.shares.toLocaleString()}주
              </span>
            )}
            {stock.shares > 0 && price.volume > 0 && (
              <span className="text-gray-300">·</span>
            )}
            {price.volume > 0 && (
              <span className="text-gray-900">
                {formatVolume(price.volume)}
              </span>
            )}
          </div>
        )}
        <div className="relative overflow-hidden border border-gray-200 rounded-md
                        bg-gray-50/60 px-2 py-1 space-y-0.5 w-full h-full
                        flex flex-col justify-center">
          {/* 배경 그래프 — 3개월 추이 또는 24시간(당일 10분봉, 앱 전체 설정). 색은 차트 자체 추세.
              24시간엔 목표가·평단 선을 뺀다 — 하루 폭이 좁아 선이 축을 넓히면 그래프가 납작해진다. */}
          {bgChart.length > 1 && (
            <Sparkline data={bgIsDay && dayLive ? dayLive.closes : bgChart} width={300} height={80}
                       xs={bgIsDay ? dayLive?.xs : undefined} baseline={bgIsDay ? dayLive?.base : undefined}
                       markIndex={bgIsDay ? dayLive?.openIdx : undefined}
                       closeIndex={bgIsDay ? dayLive?.closeIdx : undefined}
                       extraMarks={bgIsDay ? [dayLive?.prevOpenIdx, dayLive?.prevCloseIdx] : undefined}
                       markXs={bgIsDay ? dayLive?.markXs : undefined}
                       breakIndex={bgIsDay ? dayLive?.breakIdx : undefined}
                       prevBaseline={bgIsDay ? dayLive?.prevBase : undefined}
                       nextBaseline={bgIsDay ? dayLive?.nextBase : undefined}
                       target={bgIsDay ? undefined : consensus?.target}
                       avgPrice={!bgIsDay && hasPosition ? stock.avg_price : undefined}
                       entry={bgIsDay ? undefined : memo?.entryPrice}
                       className="absolute inset-0 w-full h-full opacity-20
                                  pointer-events-none" />
          )}
          {(() => {
            // 가격 행들을 배열로 만들고 목표를 가격 비교에 따라 적절한 위치에 삽입
            const rowHigh = price.high && price.high > 0 ? (() => {
              const hi = price.high;
              // 기준 - 현재가 → 고는 보통 + (위로 거리), 저는 - (아래 거리)
              const hiDiff = hi - price.price;
              const hiPct = price.price > 0 ? (hiDiff / price.price) * 100 : 0;
              return (
                <div key="high" className="text-xs text-gray-700">
                  <span className="text-[10px] text-gray-500">고 </span>
                  {hi.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(hiDiff)}`}>
                    ({formatSigned(hiDiff)}원, {hiPct >= 0 ? "+" : ""}{hiPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            const rowCur = (
              <div key="cur" className="relative z-10">
                <div className="flex items-baseline gap-2">
                  <span className={`text-xl font-bold leading-tight ${
                    tick.arrow
                      ? tick.dir === "up" ? "text-rose-600"
                        : tick.dir === "down" ? "text-blue-600"
                        : "text-gray-400"
                      : "invisible"
                  }`}>
                    {tick.arrow ? tick.arrow.trim() : "▲"}
                  </span>
                  <span className={`text-xl font-bold leading-tight ${priceColorCls} ${
                    memoEntryReached ? "bg-violet-100 rounded px-1" : ""
                  }`}>
                    {money(price.price, price.currency)}
                  </span>
                  {/* 달러 보조표기 — 미국 보유(토스 원화 환산분의 달러값). 지수창과 동일 패턴.
                      currency="USD" 면 위 숫자가 이미 달러라 겹쳐 찍지 않는다. */}
                  {price.currency === "KRW" && price.priceUsd != null && (
                    <span className="text-xs font-normal text-gray-500">
                      ${price.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  )}
                  {/* 메모 — 목표가/손절가 도달 인디케이터 */}
                  {memoTargetReached && (
                    <span title={`목표가 ${memo!.targetPrice!.toLocaleString()}원 도달`}
                          className="text-[10px] font-bold px-1 py-0.5 rounded
                                     bg-emerald-100 text-emerald-700 border border-emerald-300">
                      ▲ 목표
                    </span>
                  )}
                  {memoStopReached && (
                    <span title={`손절가 ${memo!.stopPrice!.toLocaleString()}원 도달`}
                          className="text-[10px] font-bold px-1 py-0.5 rounded
                                     bg-rose-100 text-rose-700 border border-rose-300">
                      ▼ 손절
                    </span>
                  )}
                </div>
                <div className={`flex items-baseline gap-1 pl-6 font-bold ${signColor(dispDiff)}`}>
                  <span className="text-lg leading-tight bg-yellow-100 rounded px-1">
                    {dispPct >= 0 ? "+" : ""}{dispPct.toFixed(2)}%
                  </span>
                  <span className="text-xs font-normal">({moneySigned(dispDiff, price.currency)})</span>
                </div>
              </div>
            );

            // 시간외 단일가 예상체결가 — 정규장 종가(price.price) 대비 등락. 현재가 바로 아래 고정.
            const rowAfter = price.afterSinglePrice && price.afterSinglePrice > 0 && price.price > 0 ? (() => {
              const ap = price.afterSinglePrice;
              const aDiff = ap - price.price;
              const aPct = (aDiff / price.price) * 100;
              return (
                <div key="after" className="text-xs text-gray-700">
                  <span className="text-[10px] text-gray-500">시간외 </span>
                  <span className={`font-bold ${signColor(aDiff)}`}>{ap.toLocaleString()}원</span>
                  <span className={`ml-1 text-[10px] ${signColor(aDiff)}`}>
                    ({formatSigned(aDiff)}원, {aPct >= 0 ? "+" : ""}{aPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            const rowLow = price.low && price.low > 0 ? (() => {
              const lo = price.low;
              const loDiff = lo - price.price;
              const loPct = price.price > 0 ? (loDiff / price.price) * 100 : 0;
              return (
                <div key="low" className="text-xs text-gray-700">
                  <span className="text-[10px] text-gray-500">저 </span>
                  {lo.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(loDiff)}`}>
                    ({formatSigned(loDiff)}원, {loPct >= 0 ? "+" : ""}{loPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            const rowTarget = consensus?.target && consensus.target > 0 ? (() => {
              const t = consensus.target;
              const tDiff = t - price.price;
              const tPct = price.price > 0 ? (tDiff / price.price) * 100 : 0;
              return (
                <div key="target" className="text-xs text-gray-700">
                  <span className="text-[10px] text-amber-600 font-medium">목 </span>
                  {t.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(tDiff)}`}>
                    ({formatSigned(tDiff)}원, {tDiff >= 0 ? "+" : ""}{tPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            // 메모 목표가 / 손절가 — 사용자 설정 (컨센서스 "목" 과 구분 — 초록/빨강 라벨)
            const rowMemoTarget = memo?.targetPrice && memo.targetPrice > 0 ? (() => {
              const t = memo.targetPrice;
              const tDiff = t - price.price;
              const tPct = price.price > 0 ? (tDiff / price.price) * 100 : 0;
              const reached = memoTargetReached;
              return (
                <div key="memoTarget" className="text-xs text-gray-700">
                  <span className={`text-[10px] font-bold ${reached
                      ? "bg-emerald-100 text-emerald-700 rounded px-1 mr-0.5"
                      : "text-emerald-600 mr-1"}`}>
                    내목
                  </span>
                  {t.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(tDiff)}`}>
                    ({formatSigned(tDiff)}원, {tDiff >= 0 ? "+" : ""}{tPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            const rowMemoStop = memo?.stopPrice && memo.stopPrice > 0 ? (() => {
              const s = memo.stopPrice;
              const sDiff = s - price.price;
              const sPct = price.price > 0 ? (sDiff / price.price) * 100 : 0;
              const reached = memoStopReached;
              return (
                <div key="memoStop" className="text-xs text-gray-700">
                  <span className={`text-[10px] font-bold ${reached
                      ? "bg-rose-100 text-rose-700 rounded px-1 mr-0.5"
                      : "text-rose-600 mr-1"}`}>
                    손절
                  </span>
                  {s.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(sDiff)}`}>
                    ({formatSigned(sDiff)}원, {sDiff >= 0 ? "+" : ""}{sPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            // 메모 기대가 — 사용자 매수 희망가 (violet, sparkline 선 색과 동일)
            const rowMemoEntry = memo?.entryPrice && memo.entryPrice > 0 ? (() => {
              const e = memo.entryPrice;
              const eDiff = e - price.price;
              const ePct = price.price > 0 ? (eDiff / price.price) * 100 : 0;
              const reached = memoEntryReached;
              return (
                <div key="memoEntry" className="text-xs text-gray-700">
                  <span className={`text-[10px] font-bold ${reached
                      ? "bg-violet-100 text-violet-700 rounded px-1 mr-0.5"
                      : "text-violet-600 mr-1"}`}>
                    기대
                  </span>
                  {e.toLocaleString()}원
                  <span className={`ml-1 text-[10px] ${signColor(eDiff)}`}>
                    ({formatSigned(eDiff)}원, {eDiff >= 0 ? "+" : ""}{ePct.toFixed(2)}%)
                  </span>
                </div>
              );
            })() : null;

            // 모든 가격 행을 금액순 (높은 → 낮은) 정렬하여 표시
            // 같은 가격이면 안정성을 위해 입력 순서 유지 (Array.sort 는 stable)
            const allRows: { price: number; el: React.ReactElement }[] = [];
            if (rowHigh && price.high) allRows.push({ price: price.high, el: rowHigh });
            allRows.push({ price: price.price, el: rowCur });
            // 현재가 바로 아래 고정 (실제 시간외가가 현재가보다 높아도 정렬상 현재 다음)
            if (rowAfter) allRows.push({ price: price.price - 0.5, el: rowAfter });
            if (rowLow && price.low) allRows.push({ price: price.low, el: rowLow });
            if (rowTarget && consensus?.target) allRows.push({ price: consensus.target, el: rowTarget });
            if (rowMemoTarget && memo?.targetPrice) allRows.push({ price: memo.targetPrice, el: rowMemoTarget });
            if (rowMemoStop && memo?.stopPrice) allRows.push({ price: memo.stopPrice, el: rowMemoStop });
            if (rowMemoEntry && memo?.entryPrice) allRows.push({ price: memo.entryPrice, el: rowMemoEntry });
            allRows.sort((a, b) => b.price - a.price);
            return <>{allRows.map(r => r.el)}</>;
          })()}
        </div>
        </div>
        </Tooltip>

        {/* 통계 박스 — 피크/투자원금/보유합계/전체수익/어제대비 (3/10) */}
        {!hideStats && (
        <div className="relative border border-gray-200 rounded-md bg-gray-50/60
                        px-2 py-1 basis-[40%] min-w-0 space-y-0.5
                        flex flex-col justify-start">
        {/* 다른 그룹 표시 — 같은 ticker 가 다른 account 에 속해 있는 경우, 현재 그룹 제외.
            회색 배경 알약으로 통계 박스 우측 상단에 부착 (좌측엔 보유종목 정보가 있음). */}
        {otherGroups && otherGroups.length > 0 && (() => {
          const shown = otherGroups.length > 3 ? otherGroups.slice(0, 3) : otherGroups;
          const more = otherGroups.length - shown.length;
          // 보유수량>0 그룹 = 붉은색, 0주(관심) = 그린
          const chipFor = (g: string) => heldGroups?.has(g)
            ? "bg-gradient-to-r from-rose-100/30 to-red-200/30 border border-rose-300/30 rounded px-1.5 py-0.5 text-rose-700 whitespace-nowrap"
            : "bg-gradient-to-r from-emerald-100/20 to-green-200/20 border border-emerald-300/20 rounded px-1.5 py-0.5 text-emerald-800 whitespace-nowrap";
          const tipChipFor = (g: string) => heldGroups?.has(g)
            ? "px-1.5 py-0.5 rounded text-[10px] font-bold leading-none bg-rose-100 text-rose-700 border border-rose-300"
            : "px-1.5 py-0.5 rounded text-[10px] font-bold leading-none bg-emerald-100 text-emerald-800 border border-emerald-300";
          return (
            <div className="absolute -top-2 right-1 z-10 flex items-baseline gap-1
                            text-[10px] leading-tight">
              {shown.map(g => (
                <span key={g} className={chipFor(g)}>{g}</span>
              ))}
              {more > 0 && (
                <Tooltip content={
                  <div className="flex flex-wrap gap-1 max-w-[200px]">
                    {otherGroups.slice(shown.length).map(g => (
                      <span key={g} className={tipChipFor(g)}>{g}</span>
                    ))}
                  </div>
                }>
                  <span className="bg-gray-100 border border-gray-300 rounded px-1.5 py-0.5 text-gray-600 whitespace-nowrap cursor-help font-bold">외 {more}건</span>
                </Tooltip>
              )}
            </div>
          );
        })()}

        {/* 마감 임박 — 애프터마켓 포함 최종 매매 마감(주식 20:00 / ETF·ETN 16:00)까지 30분 이내 강조.
            통계 박스 우상단. 다른그룹 칩(우상단)이 있으면 충돌 피해 좌상단으로. */}
        {closeImminentMin != null && (
          <div className={`absolute -top-2 z-20 px-1.5 py-0
                           border rounded text-[10px] leading-tight whitespace-nowrap
                           bg-amber-100 border-amber-400 animate-pulse
                           ${otherGroups && otherGroups.length > 0 ? "left-1" : "right-1"}`}>
            <span className="text-amber-700 font-bold tabular-nums">마감 {closeImminentMin}분전</span>
            <span className="text-gray-500 tabular-nums"> · {krFinalCloseHHMM(noAfterHours)}</span>
          </div>
        )}

        {/* 원금 (보유만) — shares × avg_price */}
        {hasPosition && (
          <div className="text-xs">
            <span className="text-[10px] text-gray-500">원금 </span>
            <span className="text-gray-700">
              {Math.round(stock.avg_price * stock.shares).toLocaleString()}원
            </span>
            <span className="text-[10px] text-gray-400"> ({Math.round(stock.avg_price).toLocaleString()}원)</span>
          </div>
        )}

        {/* 평가금액 줄들 — **금액 내림차순**으로 정렬한다(왼쪽 가격 박스와 같은 규칙).
            현재 + 내가 정한 값들(기대=살 값 · 내목=팔 값 · 손절=자를 값).
            라벨 색은 가격 박스의 같은 이름 줄과 맞췄고, 괄호는 **원금 대비** 손익이다.
            원금은 기준값이라 정렬에 넣지 않고 맨 위에 고정한다. */}
        {hasPosition && (() => {
          const cost = stock.avg_price * stock.shares;
          const rows: { total: number; el: React.ReactElement }[] = [];
          rows.push({
            total: price.price * stock.shares,
            el: (
              <div key="cur" className="text-xs">
                <span className="text-[10px] text-gray-500">현재 </span>
                <span className={`font-bold ${signColor(pnl)}`}>
                  {Math.round(price.price * stock.shares).toLocaleString()}원
                </span>
                <span className="text-[10px] text-gray-400"> ({Math.round(price.price).toLocaleString()}원)</span>
              </div>
            ),
          });
          for (const [label, unit, labelCls, valCls] of ([
            ["기대", memo?.entryPrice, "text-violet-600", "text-violet-700"],
            ["내목", memo?.targetPrice, "text-emerald-600", "text-emerald-700"],
            ["손절", memo?.stopPrice, "text-rose-600", "text-rose-700"],
          ] as [string, number | undefined, string, string][])) {
            if (unit == null || !(unit > 0)) continue;
            const total = unit * stock.shares;
            const diff = total - cost;
            const pct = cost > 0 ? (diff / cost) * 100 : 0;
            rows.push({
              total,
              el: (
                <div key={label} className="text-xs">
                  <span className={`text-[10px] font-bold ${labelCls}`}>{label} </span>
                  <span className={`font-bold ${valCls}`}>{Math.round(total).toLocaleString()}원</span>
                  <span className={`ml-1 text-[10px] ${signColor(diff)}`}>
                    ({formatSigned(Math.round(diff))}원, {pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
                  </span>
                </div>
              ),
            });
          }
          rows.sort((a, b) => b.total - a.total);
          return <>{rows.map(r => r.el)}</>;
        })()}

        {/* 전체 — 금액만 크게 / % 는 원래 / 손절 시 % 배경 강조 */}
        {hasPosition && (
          <div className="text-xs">
            <span className="text-[10px] text-gray-500">전체 </span>
            <span className={`text-base font-bold ${signColor(pnl)}`}>
              {formatSigned(pnl)}원
            </span>{" "}
            <span className={signColor(pnl)}>(</span>
            <span className={`font-bold rounded px-0.5
                              ${isStop ? "bg-rose-600 text-white"
                                : signColor(pnl)}`}>
              {pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(2)}%
            </span>
            <span className={signColor(pnl)}>)</span>
          </div>
        )}

        {/* 오늘 (보유만) — 보유분 어제대비 변동 (오늘 움직인 금액).
            오늘 매수분은 기준=매수단가, 그 외는 전일 종가. 합산(내주식)은 보유분별 분리 합산. */}
        {hasPosition && (() => {
          const yBase = holdingYesterdayBaseSum(stock, price);
          const dayAmount = yBase > 0 ? price.price * stock.shares - yBase : 0;
          const holdDayPct = yBase > 0 ? (dayAmount / yBase) * 100 : 0;
          // 전량 오늘 매수일 때만 (당일) — 합산은 todayShares, 일반행은 buy_date 기준
          const allToday = stock.todayShares != null && stock.todayShares >= stock.shares;
          return (
            <div className="text-xs">
              <span className="text-[10px] text-gray-500">오늘 </span>
              <span className={`font-bold bg-yellow-100 rounded px-1 ${signColor(dayAmount)}`}>
                {formatSigned(Math.round(dayAmount))}원
              </span>{" "}
              <span className={signColor(dayAmount)}>
                ({holdDayPct >= 0 ? "+" : ""}{holdDayPct.toFixed(2)}%)
              </span>
              {allToday && (
                <span className="ml-1 text-[9px] text-gray-400" title="오늘 매수 — 매수단가 기준">
                  (당일)
                </span>
              )}
            </div>
          );
        })()}

        {/* 최종 거래 — "마지막에 얼마에 샀더라 / 팔았더라". 평가금액 줄들과 성격이 달라
            (지금 값이 아니라 **과거 체결**) 배경색으로 떼어 놓고 금액 정렬에도 넣지 않는다.
            괄호는 **그때 값 대비 지금 현재가** — 잘 샀는지/잘 팔았는지 바로 보인다. */}
        {(lastBuy || lastSell) && (
          <div className="rounded bg-slate-100 border border-slate-200 px-1 py-0.5 mt-0.5 space-y-0.5">
            {([["최종매수", lastBuy], ["최종매도", lastSell]] as [string, LastTrade | null | undefined][])
              .map(([label, t]) => {
                if (!t) return null;
                const gap = t.unit > 0 ? (price.price / t.unit - 1) * 100 : 0;
                const md = `${+t.date.slice(5, 7)}/${+t.date.slice(8, 10)}`;
                return (
                  <div key={label} className="text-xs">
                    <span className="text-[10px] text-slate-500">{label} </span>
                    <span className="font-bold text-slate-800">
                      {Math.round(t.unit).toLocaleString()}원
                    </span>
                    <span className="ml-1 text-[10px] text-slate-500 tabular-nums">
                      {md} · {t.qty.toLocaleString()}주
                    </span>
                    <span className={`ml-1 text-[10px] font-bold ${signColor(gap)}`}
                          title="그때 값 대비 지금 현재가">
                      (현재 {gap >= 0 ? "+" : ""}{gap.toFixed(2)}%)
                    </span>
                  </div>
                );
              })}
          </div>
        )}

        {/* ─── 보조 지표 (3개월 / 변동성 / 외인비율 추세) ─────
            거래일엔 접혀있고 비거래일엔 펼쳐있음. 클릭으로 토글 */}
        <AuxIndicators chart={chart} investorHistory={investorHistory}
                       isTradingDay={!!price.high}
                       defaultOpen={!hasPosition}
                       etfTicker={isEtfByName(stock.name) ? stock.ticker : undefined}
                       usTicker={isUsHolding && !isEtfByName(stock.name) ? stock.ticker : undefined}
                       krTicker={!isUsHolding && !isEtfByName(stock.name) ? stock.ticker : undefined} />

        </div>
        )}

      {/* ───────── 투자자 그리드 (4/10) ───────── 오른쪽 아래 '상세보기' = 200일 수급 표(마우스 올림 → 클릭, 사용자 요청 2026-10-26) */}
      <Tooltip click onOpen={onNeedLongHistory} className={`${hideStats ? "basis-[55%]" : "basis-[30%]"} min-w-0`}
               content={longHistory && longHistory.length > 0 ? allInvestorsTable() : null}>
      <div className="w-full bg-white border border-gray-200 rounded-md
                       px-1.5 py-1 pb-4 grid grid-cols-2 gap-x-2 gap-y-0
                       text-[11px]">
        {FLOW_FIELDS.map(({ label, key }) => {
          const raw = investor ? investor[key] : null;
          const isRatio = key === "외국인비율";
          const numVal = typeof raw === "number" ? raw : 0;
          const isHighlight = HIGHLIGHT_LABELS.has(label);

          // 외국인보유율 — 데이터 없거나 0이면 셀 전체 숨김 (그리드 자리는 유지)
          if (isRatio && (raw === null || raw === undefined || numVal === 0)) {
            return <div key={label} />;
          }

          // 표시값
          let value: string;
          if (raw === null || raw === undefined) {
            value = "-";
          } else if (isRatio) {
            value = `${(raw as number).toFixed(2)}%`;
          } else {
            value = formatSigned(raw as number);
          }

          // 색상/배경
          let labelColor: string;
          let valueColor: string;
          let rowBg: string;
          if (isHighlight) {
            const hs = highlightStyles(numVal);
            labelColor = hs.color;
            valueColor = hs.color;
            rowBg = hs.bg;
          } else {
            labelColor = "text-gray-600";
            valueColor =
              raw === null || raw === undefined ? "text-gray-400"
              : isRatio ? "text-gray-800"
              : signColor(raw as number);
            rowBg = "";
          }

          const sizeCls = HIGHLIGHT_SIZE[label] ?? "";

          return (
            <div key={label}
                 className={`flex items-center justify-between gap-1 px-1 py-px rounded ${rowBg} ${sizeCls}`}>
              <span className={`whitespace-nowrap shrink-0 ${labelColor}`}>
                {label}
              </span>
              <span className={`tabular-nums whitespace-nowrap ${valueColor}`}>
                {value}
              </span>
            </div>
          );
        })}
      </div>
      </Tooltip>
    </article>
    {intradayOpen && (
      <IntradayPatternDialog
        isOpen={intradayOpen}
        onClose={() => setIntradayOpen(false)}
        ticker={stock.ticker}
        stockName={stock.name}
      />
    )}
    {alertOpen && warning && (
      <MarketAlertDialog ticker={stock.ticker} name={stock.name} warning={warning}
                         onClose={() => setAlertOpen(false)} />
    )}
    <CommunityDialog isOpen={communityOpen} onClose={() => setCommunityOpen(false)}
                     ticker={stock.ticker} name={stock.name} />
    </div>
  );
}
