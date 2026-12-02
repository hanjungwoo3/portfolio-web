import { useCallback, useEffect, useRef, useState } from "react";
import { Settings, StickyNote } from "lucide-react";
import { DiscTags } from "./DiscTags";
import { ValueupTags } from "./ValueupTags";
import { SeohakTag } from "./SeohakBox";
import { isSyncedHolding } from "../lib/linkedGroups";
import type { Stock, Price, Consensus, Investor, Memo } from "../types";
import { formatSigned, signColor, formatVolume, isKrHoldingClosed, isEtfByName, etfActiveType, krCloseTimeLabel, krCloseImminentMin, krFinalCloseHHMM, krSinglePriceSession, fmtAgo, holdingYesterdayBaseSum, marketOfSymbol, isUsExtendedTradingOpen, isQuoteStale, tradeSecOf, isEtfOrEtnByName, isKrAfterRegularClose, isMarketOpen } from "../lib/format";
import { getDimSleepingEnabled } from "../lib/proxyConfig";
import { useEtfCount } from "../lib/etfIndex";
import { memoTagClass } from "../lib/memoColor";
import { pickTodayInvestor, twoDayTodayX, TWO_DAY_HALF, type DaySeries } from "../lib/api";
import { openTossStock } from "../lib/toss";
import { openGoogleAi, STOCK_ANALYSIS_PROMPT, aiNowStamp } from "../lib/googleAi";
import { canAnyStockInfo, openAnyStockInfo } from "../lib/foreignInfo";
import { Sparkline } from "./Sparkline";
import { useChartRange, pickCardChart } from "../lib/chartRange";
import { Tooltip, ColorName } from "./Tooltip";
import { MarketAlertDialog } from "./MarketAlertDialog";
import { AuxIndicators } from "./AuxIndicators";
import type { LastTrade } from "../lib/tradeCalc";

// 투자자별 매매동향 — PC StockCard 와 동일 정의 (모바일 레이어 표시용)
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
const HIGHLIGHT_LABELS = new Set(["외국인", "기관", "연기금"]);
function highlightStyles(value: number): { bg: string; color: string } {
  if (value > 0) return { bg: "bg-rose-50", color: "text-rose-700" };
  if (value < 0) return { bg: "bg-blue-50", color: "text-blue-800" };
  return { bg: "", color: "text-gray-500" };
}

// 모바일 종목 카드 — 데스크톱 StockCard 의 가격 + 통계 박스만 (투자자 동향 X)
// 폰트 모두 작게.

// PC StockCard 와 동일 — Yahoo .KS/.KQ 정규장 종가 책갈피용
interface KrRegInfo {
  regularPrice: number;
  regularPct: number;
  tradingEnd?: string;
  nextTradingStart?: string;
  exchange?: string;
  fromYahoo?: boolean;   // regularPrice 가 야후 15:30 종가로 확인됨(아니면 토스 meta = NXT 섞인 값)
}

interface Props {
  stock: Stock;
  price?: Price;
  krReg?: KrRegInfo;          // Yahoo .KS 정규장 종가 — 책갈피 표시용
  sector?: string;
  market?: "KOSPI" | "KOSDAQ" | string;
  warning?: string;
  chart?: number[];           // 비거래일 sparkline 용 일봉 종가 시계열
  dayChart?: DaySeries;       // 당일 10분봉(시간 축·어제 종가 포함) — 그래프 설정이 24시간이면 배경에 이걸 그린다
  investorHistory?: Investor[] | null;   // 60일 수급 (AuxIndicators 외국인/기관/연기금)
  lastBuy?: LastTrade | null;            // 마지막 매수 (PC 카드와 동일 — lastTradeOf)
  lastSell?: LastTrade | null;           // 마지막 매도
  onVisible?: () => void;                // 카드가 화면에 처음 들어왔을 때 1회 (표시용 쿼리 게이팅)
  consensus?: Consensus | null; // 네이버 컨센서스 (목표가 + 점수)
  memo?: Memo;
  otherGroups?: string[];     // 같은 ticker 가 속한 다른 그룹 이름들 (현재 그룹 제외)
  heldGroups?: Set<string>;   // 그 중 보유수량>0 인 그룹들 (붉은색 표시용)
  onOpenValuation?: (ticker: string) => void;  // 📊 기업가치 모달
  onEdit?: (stock: Stock) => void;
  onDelete?: (stock: Stock) => void;
  onOpenMemo?: (ticker: string) => void;       // 📝 메모 다이얼로그
  onOpenEtf?: (ticker: string, name: string) => void;  // ETF 책갈피 클릭 (정방향)
  onOpenEtfReverse?: (ticker: string, name: string) => void;  // 포함 ETF 책갈피 (역방향)
}

const STOP_LOSS_PCT = -9;

// 모바일 — 경고를 섹션 태그처럼(연한 보더+배경) 표시할 색상. 글자는 풀네임 유지.
const WARN_TAG: Record<string, string> = {
  투자위험:     "border-red-300 bg-red-50 text-red-700",
  관리종목:     "border-red-300 bg-red-50 text-red-700",
  거래정지:     "border-gray-300 bg-gray-50 text-gray-600",
  투자경고:     "border-orange-300 bg-orange-50 text-orange-700",
  공매도과열:   "border-orange-300 bg-orange-50 text-orange-700",
  단기과열:     "border-orange-300 bg-orange-50 text-orange-700",
  투자주의환기: "border-orange-300 bg-orange-50 text-orange-700",
  투자주의:     "border-amber-300 bg-amber-50 text-amber-700",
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


export function MobileStockCard({
  stock, price, krReg, sector, market, warning, chart, dayChart, investorHistory, consensus, memo, otherGroups, heldGroups,
  onEdit, onDelete, onOpenMemo, onOpenEtf, onOpenEtfReverse, onVisible, lastBuy, lastSell,
}: Props) {
  // 뷰포트 진입 감지 — PC(StockCard) 와 동일. 화면 밖 카드의 표시용 쿼리를 켜지 않기 위함.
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
    }, { rootMargin: "800px 0px" });
    io.observe(el);
    ioRef.current = io;
  }, []);
  // 투자자 매매동향 레이어 토글 (👥 버튼)
  const [showFlow, setShowFlow] = useState(false);
  // 경고 뱃지 클릭 → 시장조치 공시 모달
  const [alertOpen, setAlertOpen] = useState(false);
  // 포함 ETF 카운트 — 이 종목이 들어있는 ETF 개수
  const etfCount = useEtfCount(stock.ticker);
  const investor = investorHistory ? pickTodayInvestor(investorHistory) : null;
  const chartRange = useChartRange();   // 배경 그래프 기간(앱 전체 설정) — 훅이라 아래 조기 return 앞에

  if (!price) {
    return (
      <article className="rounded-lg bg-white border border-gray-200 p-2 animate-pulse">
        <div className="h-3 bg-gray-200 rounded w-1/3 mb-1" />
        <div className="h-4 bg-gray-200 rounded w-1/2" />
      </article>
    );
  }

  // 흐림(마감) 판정 — 토스 거래가능 플래그(KRX·NXT 둘 다 suspended = 마감) 기반.
  //   미국 보유는 한국 세션이 아니라 미국 24h(Blue Ocean) 세션 기준 (StockCard 와 동일).
  const isUsHolding = marketOfSymbol(stock.ticker) === "US";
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
  const dayDiff = price.price - dispBase;
  const dayPct = dispBase > 0 ? (dayDiff / dispBase) * 100 : 0;
  // 색 결정용 — 직전 거래일 종가 대비 (장마감 기준)
  // (sparkline 색은 차트 자체 추세로 별도 자동 판정)
  const colorDiff = price.price - (dispPrev || price.price);
  const colorPct = dispPrev > 0 ? (colorDiff / dispPrev) * 100 : 0;
  // 표시용 오늘 변동 — 거래일엔 base==prevClose 라 dayDiff==colorDiff.
  // 비거래일(자정 롤오버)엔 base 가 현재가로 리셋돼 dayDiff=0 → 마지막 거래일 변동(colorDiff)으로 '어제%' 유지.
  const dispDiff = dayDiff !== 0 ? dayDiff : colorDiff;
  const dispPct = dayDiff !== 0 ? dayPct : colorPct;
  // 기대가 도달 — 현재가가 기대가까지 떨어졌으면 violet 으로 강조 (sparkline 선 색과 동일)
  const memoEntryReached =
    memo?.entryPrice != null && Number.isFinite(memo.entryPrice) &&
    price.price <= memo.entryPrice;
  const priceColorCls =
    memoEntryReached ? "text-violet-500"
    : colorDiff > 0 ? "text-rose-600"
    : colorDiff < 0 ? "text-blue-600"
    : "text-gray-900";
  const priceColorName = colorDiff > 0 ? "빨강" : colorDiff < 0 ? "파랑" : "검정";
  const priceTip = dispPrev > 0
    ? `직전 거래일 종가 ${Math.round(dispPrev).toLocaleString()}원 대비 ${formatSigned(colorDiff)}원 (${colorPct >= 0 ? "+" : ""}${colorPct.toFixed(2)}%) — 현재가 금액색은 ${priceColorName} 입니다`
    : "";
  // 메모 — 목표가/손절가 도달 여부
  const memoTargetReached =
    memo?.targetPrice != null && Number.isFinite(memo.targetPrice) &&
    price.price >= memo.targetPrice;
  const memoStopReached =
    memo?.stopPrice != null && Number.isFinite(memo.stopPrice) &&
    price.price <= memo.stopPrice;
  const hasPosition = stock.shares > 0 && stock.avg_price > 0;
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
  const isStop = hasPosition && pnlPct <= STOP_LOSS_PCT;

  // 카드 배경/테두리 — 손익에 따라 (책갈피 pill 도 동일 색 사용해 하나처럼 보이게)
  const cardBg =
    hasPosition && pnl > 0 ? "bg-rose-50/70"
    : hasPosition && pnl < 0 ? "bg-blue-50/60"
    : "bg-white";
  const cardBorder =
    hasPosition && pnl > 0 ? "border-rose-200"
    : hasPosition && pnl < 0 ? "border-blue-200"
    : "border-gray-200";


  return (
    <div ref={visibilityRef} className={`pg-card ${dimmed ? "opacity-60" : ""}`}>
      {/* 메타 줄 — 좌: 경고(섹션 태그 스타일) / 우: 섹션·거래소 + 🔍AI. 종목명 바로 위.
          mb-px: 섹션·AI 아래 1px 간격 */}
      <div className="flex items-center justify-between gap-1 mx-2 mb-px">
        <div className="flex items-center gap-1 min-w-0">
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
                      className={`inline-flex items-center px-1.5 py-0.5 rounded border
                                text-[9px] font-bold leading-none cursor-pointer active:opacity-80
                                ${WARN_TAG[warning] ?? "border-gray-300 bg-gray-50 text-gray-600"}`}>
                {warning}
              </button>
            </Tooltip>
          )}
          <ValueupTags code={stock.ticker} size="xs" />
          {isUsHolding && <SeohakTag symbol={stock.ticker} size="xs" />}
          <DiscTags code={stock.ticker} name={stock.name} />
        </div>
        <div className="flex items-center gap-1 shrink-0">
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
            const cls = `inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded
                         border ${cardBorder} ${cardBg}
                         text-[9px] text-gray-600 leading-none truncate`;
            const mktSpan = mkt
              ? <span className={`text-[8px] ${market === "KOSPI" ? "text-blue-500" : "text-emerald-600"}`}>{mkt}</span>
              : null;
            if (isEtf && onOpenEtf) {
              return (
                <button title="ETF 구성 종목 보기"
                        onClick={() => onOpenEtf(stock.ticker, stock.name)}
                        className={cls}>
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
          {/* 📊 종목정보 — 실시간·기업가치 탭 팝업. 국내 종목만(PC 카드와 같이) */}
          {canAnyStockInfo(stock.ticker) && (   /* 미국·일본도(사용자 2026-11-27) */
            <button onClick={() => openAnyStockInfo(stock.ticker, stock.name)}
                    title="종목정보 — 실시간 체결·호가·거래원 / 기업가치 (팝업)"
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold leading-none
                               border border-amber-300 text-amber-700 bg-amber-50 active:bg-amber-100">
              📊종목정보
            </button>
          )}
          {/* 🔍AI — 섹션과 같은 9px, 아이콘 축소 */}
          <button onClick={() => openGoogleAi(buildAiQuery())}
                  title="현재가·등락률·컨센서스로 구글 AI에 현재상태 분석 요청 (팝업)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold leading-none
                             border border-blue-300 text-blue-700 bg-blue-50 active:bg-blue-100">
            AI
          </button>
        </div>
      </div>
      {/* 책갈피 줄 — 좌: 종목명·메모 / 우: 액션 버튼 (종목명이 카드에 부착) */}
      <div className="flex items-end justify-between gap-1 mx-2">
        <div className="flex items-end gap-0.5 flex-wrap min-w-0">
          <Tooltip content={
            <>
              <div className="font-bold mb-1">{stock.name} ({stock.ticker})</div>
              {price.prevClose > 0 && (
                <>
                  <div className="text-gray-600">직전 거래일 종가: <b className="text-gray-900">{price.prevClose.toLocaleString()}원</b></div>
                  <div className="text-gray-600">현재가: <b className="text-gray-900">{price.price.toLocaleString()}원</b></div>
                  <div className="text-gray-600">변동: <b className={colorDiff > 0 ? "text-rose-600" : colorDiff < 0 ? "text-blue-600" : "text-gray-900"}>
                    {formatSigned(colorDiff)}원 ({colorPct >= 0 ? "+" : ""}{colorPct.toFixed(2)}%)
                  </b></div>
                  <div className="mt-1 text-gray-600">→ 금액색 <ColorName name={priceColorName} /></div>
                </>
              )}
              <div className="mt-2 text-emerald-700 text-[10px]">🔗 탭 = 토스에서 보기</div>
            </>
          }>
            <button onClick={() => openTossStock(stock.ticker)}
                    className={`inline-flex items-center px-2 py-0.5 rounded-t-md
                                border-t border-l border-r ${cardBorder}
                                font-bold text-base leading-none w-fit min-w-0 max-w-full
                                ${cardBg}
                                ${priceColorCls}`}>
              {sleeping && <span className="text-[10px] mr-0.5 opacity-70 shrink-0">zZ</span>}
              {/* 긴 이름은 … (whitespace-nowrap 만 있으면 화면 밖으로 삐져나간다) */}
              <span className="truncate">{stock.name}</span>
            </button>
          </Tooltip>
          {memo?.tag && onOpenMemo && (
            <button onClick={() => onOpenMemo(stock.ticker)}
                    className={`inline-flex items-center px-2 py-0.5 rounded-t-md
                                text-[10px] leading-none w-fit
                                ${memoTagClass(memo.color)}`}>
              {memo.tag}
            </button>
          )}
        </div>
        <div className="flex items-end gap-1 shrink-0">
          {/* 포함 ETF 배지 — 이 종목을 포함한 ETF 수. 탭하면 역색인 다이얼로그 */}
          {etfCount > 0 && onOpenEtfReverse && (
            <button onClick={() => onOpenEtfReverse(stock.ticker, stock.name)}
                    title={`이 종목을 포함한 ETF ${etfCount}개`}
                    className="px-1.5 py-0.5 rounded text-xs font-bold leading-none self-center
                               text-amber-700 bg-amber-50 border border-amber-200
                               opacity-40 tabular-nums">
              🍱{etfCount}
            </button>
          )}
          {onOpenMemo && (
            <button onClick={() => onOpenMemo(stock.ticker)}
                    title={memo ? "메모 보기/수정" : "메모 추가"}
                    className={`px-2 py-1 rounded bg-gray-100 hover:bg-gray-200
                                inline-flex items-center leading-none
                                ${memo
                                  ? "text-amber-500 drop-shadow-[0_0_3px_rgba(251,191,36,0.7)]"
                                  : "text-slate-500"}`}>
              <StickyNote size={14} strokeWidth={2.2}
                          fill={memo ? "currentColor" : "none"} />
            </button>
          )}
          {/* 📊 기업가치는 위 '📊종목정보' 팝업의 탭으로(2026-10-23) */}
          {isSyncedHolding(stock) && (
            <span title="증권사 연동 보유 — 자동 갱신, 수정·삭제 불가" className="px-1 text-[11px] text-violet-700">🔗</span>
          )}
          {onEdit && (
            <button onClick={() => onEdit(stock)}
                    title={isSyncedHolding(stock) ? "거래 기록 / 그룹" : "수정 / 매수 / 매도"}
                    className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200
                               text-gray-700 inline-flex items-center leading-none">
              <Settings size={14} strokeWidth={2.2} />
            </button>
          )}
          {onDelete && !isSyncedHolding(stock) && (
            <button onClick={() => onDelete(stock)}
                    title="삭제 (모든 그룹에서 제거)"
                    className="px-2 py-1 rounded bg-gray-100 hover:bg-rose-100
                               text-xs leading-none">
              🗑
            </button>
          )}
        </div>
      </div>

      {/* 카드 본체 — 좌우 박스 (50:50).
          min-h-[95px]: 책갈피(다른 그룹/정규장 마감/매수일)가 카드 위로 -top-2 빠져나오므로
          최소 높이를 충분히 잡아야 짧은 카드(목표가 없는 경우)에서 책갈피끼리 안 겹침. */}
      <article className={`rounded-lg border flex flex-row gap-1.5 p-1.5 min-h-[95px]
                            ${cardBg} ${cardBorder}`}>
      {/* 좌측 — 가격 박스 (50%). 비거래일엔 sparkline 워터마크.
          휴대폰엔 마우스 올림이 없어 '상세' 버튼(클릭)으로 — PC 카드와 같은 방식(2026-10-26) */}
      <Tooltip click content={
        <>
          <div className="text-gray-700 mb-1.5">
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
          {priceTip && (
            <div className="text-gray-700 border-t border-gray-200 pt-1.5 mb-1">
              <div className="font-bold mb-1 text-gray-900">현재가 색</div>
              <div>직전 거래일 종가: <b className="text-gray-900">{price.prevClose.toLocaleString()}원</b></div>
              <div>변동: <b className={colorDiff > 0 ? "text-rose-600" : colorDiff < 0 ? "text-blue-600" : "text-gray-900"}>
                {formatSigned(colorDiff)}원 ({colorPct >= 0 ? "+" : ""}{colorPct.toFixed(2)}%)
              </b></div>
              <div>→ 금액색 <ColorName name={priceColorName} /></div>
            </div>
          )}
          {chart && chart.length > 1 && (
            <div className="text-gray-700 border-t border-gray-200 pt-1.5">
              <div className="font-bold mb-1 text-gray-900">3개월 추이</div>
              {(() => {
                const first = chart[0];
                const last = chart[chart.length - 1];
                const change = last - first;
                const pct = first > 0 ? (change / first) * 100 : 0;
                const colorName = change > 0 ? "빨강" : change < 0 ? "파랑" : "회색";
                return (
                  <>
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
        </>
      } className="basis-1/2 min-w-0">
      <div className="relative w-full h-full">
      {/* 책갈피 — 마감 종목: 마감가 / 거래중 종목: 마감 예정 시간(토스 tradingEnd).
          가격 박스 바깥(상위 wrapper 자식)에 두어 overflow:hidden 에 잘리지 않게. */}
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
          {/* 정규장 종가 → 지금(큰 숫자) 차이 — PC 카드와 같은 표기 */}
          {(() => {
            const gap = (price.price / closeTag.reg - 1) * 100;
            if (!Number.isFinite(gap) || Math.abs(gap) < 0.005) return null;
            return (
              <span className={`tabular-nums ml-1 font-bold text-white px-1 rounded ${gap > 0 ? "bg-rose-600/60" : "bg-blue-600/60"}`}>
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
      {/* 마감 임박 — 시간외 포함 최종 매매 마감(NXT 20:00 / KRX 18:00)까지 30분 이내 강조 */}
      {closeImminentMin != null && (
        <div className="absolute -top-2 left-1 z-10 px-1.5 py-0
                        border rounded text-[10px] leading-tight whitespace-nowrap
                        bg-amber-100 border-amber-400 animate-pulse">
          <span className="text-amber-700 font-bold tabular-nums">마감 {closeImminentMin}분전</span>
          <span className="text-gray-500 tabular-nums"> · {krFinalCloseHHMM(noAfterHours)}</span>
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
      <div className="relative overflow-hidden border border-gray-200
                      rounded bg-gray-50/60 px-2 py-1.5 w-full h-full
                      flex flex-col justify-center space-y-0.5">
        {/* 배경 그래프 — 3개월 추이 또는 24시간(당일 10분봉, 앱 전체 설정). 24시간엔 목표가·평단 선 생략(PC 동일) */}
        {bgChart.length > 1 && (
          <Sparkline data={bgIsDay && dayLive ? dayLive.closes : bgChart} width={300} height={70}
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
          // 가격 행 + 목표 가격 비교 위치 동적 삽입 (PC 동일)
          const rowHigh = price.high && price.high > 0 ? (() => {
            const hi = price.high;
            const hiDiff = hi - price.price;
            const hiPct = price.price > 0 ? (hiDiff / price.price) * 100 : 0;
            return (
              <div key="high" className="text-xs text-gray-700">
                <span className="text-[10px] text-gray-500">고 </span>
                {hi.toLocaleString()}원
                <span className={`ml-0.5 text-[10px] ${signColor(hiDiff)}`}>
                  ({formatSigned(hiDiff)}원, {hiPct >= 0 ? "+" : ""}{hiPct.toFixed(2)}%)
                </span>
              </div>
            );
          })() : null;

          const rowCur = (
            <div key="cur" className="relative">
              <div className="flex items-baseline gap-1 flex-wrap">
                <span className={`text-xl font-bold leading-tight ${priceColorCls} ${
                  memoEntryReached ? "bg-violet-100 rounded px-1" : ""
                }`}>
                  {price.price.toLocaleString()}원
                </span>
                {/* 달러 보조표기 — 미국 보유(토스 원화 환산분의 달러값). 지수창과 동일 패턴. */}
                {price.currency === "KRW" && price.priceUsd != null && (
                  <span className="text-[10px] font-normal text-gray-500">
                    ${price.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                )}
                {memoTargetReached && (
                  <span title={`목표가 ${memo!.targetPrice!.toLocaleString()}원 도달`}
                        className="text-[9px] font-bold px-1 py-0.5 rounded
                                   bg-emerald-100 text-emerald-700 border border-emerald-300">
                    ▲ 목표
                  </span>
                )}
                {memoStopReached && (
                  <span title={`손절가 ${memo!.stopPrice!.toLocaleString()}원 도달`}
                        className="text-[9px] font-bold px-1 py-0.5 rounded
                                   bg-rose-100 text-rose-700 border border-rose-300">
                    ▼ 손절
                  </span>
                )}
              </div>
              <div className={`flex items-baseline gap-1 pl-2 font-bold ${signColor(dispDiff)}`}>
                <span className="text-lg leading-tight bg-yellow-100 rounded px-1">
                  {dispPct >= 0 ? "+" : ""}{dispPct.toFixed(2)}%
                </span>
                <span className="text-xs font-normal">({formatSigned(dispDiff)}원)</span>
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
                <span className={`ml-0.5 text-[10px] ${signColor(aDiff)}`}>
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
                <span className={`ml-0.5 text-[10px] ${signColor(loDiff)}`}>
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
                <span className={`ml-0.5 text-[10px] ${signColor(tDiff)}`}>
                  ({formatSigned(tDiff)}원, {tPct >= 0 ? "+" : ""}{tPct.toFixed(2)}%)
                </span>
              </div>
            );
          })() : null;

          // 메모 목표가 / 손절가
          const rowMemoTarget = memo?.targetPrice && memo.targetPrice > 0 ? (() => {
            const t = memo.targetPrice;
            const tDiff = t - price.price;
            const tPct = price.price > 0 ? (tDiff / price.price) * 100 : 0;
            return (
              <div key="memoTarget" className="text-xs text-gray-700">
                <span className={`text-[10px] font-bold ${memoTargetReached
                    ? "bg-emerald-100 text-emerald-700 rounded px-1 mr-0.5"
                    : "text-emerald-600 mr-0.5"}`}>
                  내목
                </span>
                {t.toLocaleString()}원
                <span className={`ml-0.5 text-[10px] ${signColor(tDiff)}`}>
                  ({formatSigned(tDiff)}원, {tPct >= 0 ? "+" : ""}{tPct.toFixed(2)}%)
                </span>
              </div>
            );
          })() : null;

          const rowMemoStop = memo?.stopPrice && memo.stopPrice > 0 ? (() => {
            const s = memo.stopPrice;
            const sDiff = s - price.price;
            const sPct = price.price > 0 ? (sDiff / price.price) * 100 : 0;
            return (
              <div key="memoStop" className="text-xs text-gray-700">
                <span className={`text-[10px] font-bold ${memoStopReached
                    ? "bg-rose-100 text-rose-700 rounded px-1 mr-0.5"
                    : "text-rose-600 mr-0.5"}`}>
                  손절
                </span>
                {s.toLocaleString()}원
                <span className={`ml-0.5 text-[10px] ${signColor(sDiff)}`}>
                  ({formatSigned(sDiff)}원, {sPct >= 0 ? "+" : ""}{sPct.toFixed(2)}%)
                </span>
              </div>
            );
          })() : null;

          // 메모 기대가 — 사용자 매수 희망가 (violet)
          const rowMemoEntry = memo?.entryPrice && memo.entryPrice > 0 ? (() => {
            const e = memo.entryPrice;
            const eDiff = e - price.price;
            const ePct = price.price > 0 ? (eDiff / price.price) * 100 : 0;
            return (
              <div key="memoEntry" className="text-xs text-gray-700">
                <span className={`text-[10px] font-bold ${memoEntryReached
                    ? "bg-violet-100 text-violet-700 rounded px-1 mr-0.5"
                    : "text-violet-600 mr-0.5"}`}>
                  기대
                </span>
                {e.toLocaleString()}원
                <span className={`ml-0.5 text-[10px] ${signColor(eDiff)}`}>
                  ({formatSigned(eDiff)}원, {ePct >= 0 ? "+" : ""}{ePct.toFixed(2)}%)
                </span>
              </div>
            );
          })() : null;

          // 모든 가격 행을 금액순 (높은 → 낮은) 정렬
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

      {/* 우측 — 통계 박스 (50%) — PC 와 동일 구조: 피크/원금/현재/전체/오늘 */}
      <div className="relative basis-1/2 min-w-0 border border-gray-200 rounded
                       bg-gray-50/60 px-1.5 py-1 space-y-0.5
                       flex flex-col justify-start">
        {/* 다른 그룹 표시 — 같은 ticker 가 속한 다른 account 들 (현재 그룹 제외).
            통계 박스 우상단 외곽(-top-2)으로 — 박스 안 우상단 👥 버튼과 수직으로 안 겹침. */}
        {otherGroups && otherGroups.length > 0 && (
          <div title={otherGroups.join(", ")}
               className="absolute -top-2 right-1 z-10 flex items-baseline gap-1
                          text-[9px] leading-tight">
            {otherGroups.slice(0, 2).map(g => (
              <span key={g}
                    className={heldGroups?.has(g)
                      ? "bg-gradient-to-r from-rose-100/30 to-red-200/30 border border-rose-300/30 rounded px-1 py-0.5 text-rose-700 whitespace-nowrap"
                      : "bg-gradient-to-r from-emerald-100/20 to-green-200/20 border border-emerald-300/20 rounded px-1 py-0.5 text-emerald-800 whitespace-nowrap"}>
                {g}
              </span>
            ))}
            {otherGroups.length > 2 && (
              <span className="bg-emerald-50/40 border border-emerald-300/20 rounded
                               px-1 py-0.5 text-emerald-800 whitespace-nowrap">
                외 {otherGroups.length - 2}개
              </span>
            )}
          </div>
        )}
        {/* 👥 투자자 매매동향 열기 버튼 — 우상단 (닫기는 레이어 클릭) */}
        {investor && !showFlow && (
          <button onClick={() => setShowFlow(true)}
                  title="투자자 매매동향 보기"
                  className="absolute top-0.5 right-0.5 z-30 px-1 py-0 rounded
                             text-[9px] text-gray-500 bg-white/80
                             border border-gray-200 hover:bg-white">
            👥
          </button>
        )}


        {/* 원금 (보유만) */}
        {hasPosition && (
          <div className="text-[10px]">
            <span className="text-[9px] text-gray-500">원금 </span>
            <span className="text-gray-700">
              {Math.round(stock.avg_price * stock.shares).toLocaleString()}원
            </span>
            <span className="text-[9px] text-gray-400"> ({Math.round(stock.avg_price).toLocaleString()}원)</span>
          </div>
        )}

        {/* 평가금액 줄들 — 금액 내림차순 정렬(PC 카드와 같은 규칙).
            현재 + 기대(살 값)·내목(팔 값)·손절(자를 값). 괄호는 원금 대비. */}
        {hasPosition && (() => {
          const cost = stock.avg_price * stock.shares;
          const rows: { total: number; el: React.ReactElement }[] = [];
          rows.push({
            total: price.price * stock.shares,
            el: (
              <div key="cur" className="text-[10px]">
                <span className="text-[9px] text-gray-500">현재 </span>
                <span className={`font-bold ${signColor(pnl)}`}>
                  {Math.round(price.price * stock.shares).toLocaleString()}원
                </span>
                <span className="text-[9px] text-gray-400"> ({Math.round(price.price).toLocaleString()}원)</span>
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
                <div key={label} className="text-[10px]">
                  <span className={`text-[9px] font-bold ${labelCls}`}>{label} </span>
                  <span className={`font-bold ${valCls}`}>{Math.round(total).toLocaleString()}원</span>
                  <span className={`ml-1 text-[9px] ${signColor(diff)}`}>
                    ({formatSigned(Math.round(diff))}원, {pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
                  </span>
                </div>
              ),
            });
          }
          rows.sort((a, b) => b.total - a.total);
          return <>{rows.map(r => r.el)}</>;
        })()}

        {/* 전체 — 금액 크게, % 는 원래 (손절 시 % 배경 강조) */}
        {hasPosition && (
          <div className="text-[10px]">
            <span className="text-[9px] text-gray-500">전체 </span>
            <span className={`text-sm font-bold ${signColor(pnl)}`}>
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

        {/* 오늘 (보유만) — 보유분 어제대비 변동.
            오늘 매수분은 기준=매수단가, 그 외는 전일 종가. 합산(내주식)은 보유분별 분리 합산. */}
        {hasPosition && (() => {
          const yBase = holdingYesterdayBaseSum(stock, price);
          const dayAmount = yBase > 0 ? price.price * stock.shares - yBase : 0;
          const holdDayPct = yBase > 0 ? (dayAmount / yBase) * 100 : 0;
          const allToday = stock.todayShares != null && stock.todayShares >= stock.shares;
          return (
            <div className="text-[10px]">
              <span className="text-[9px] text-gray-500">오늘 </span>
              <span className={`font-bold bg-yellow-100 rounded px-1 ${signColor(dayAmount)}`}>
                {formatSigned(Math.round(dayAmount))}원
              </span>{" "}
              <span className={signColor(dayAmount)}>
                ({holdDayPct >= 0 ? "+" : ""}{holdDayPct.toFixed(2)}%)
              </span>
              {allToday && (
                <span className="ml-1 text-[8px] text-gray-400" title="오늘 매수 — 매수단가 기준">(당일)</span>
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
                // 모바일은 두 줄 — 한 줄에 다 넣으면 폭이 모자라 '(현' / '재 +5.87%)' 로 쪼개진다.
                //   1줄: 라벨 + 단가  /  2줄: 날짜 · 수량 (현재 ±%)
                return (
                  <div key={label} className="text-[10px] leading-tight">
                    <div className="whitespace-nowrap">
                      <span className="text-[9px] text-slate-500">{label} </span>
                      <span className="font-bold text-slate-800">
                        {Math.round(t.unit).toLocaleString()}원
                      </span>
                    </div>
                    <div className="text-[9px] text-slate-500 tabular-nums whitespace-nowrap">
                      {md} · {t.qty.toLocaleString()}주
                      <span className={`ml-1 font-bold ${signColor(gap)}`}
                            title="그때 값 대비 지금 현재가">
                        (현재 {gap >= 0 ? "+" : ""}{gap.toFixed(2)}%)
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}

        {/* ─── 보조 지표 — 우측 하단 네모 블럭 ──── */}
        <AuxIndicators chart={chart} investorHistory={investorHistory}
                       isTradingDay={!!price.high} textSize="10"
                       defaultOpen={!hasPosition}
                       etfTicker={isEtfByName(stock.name) ? stock.ticker : undefined}
                       usTicker={isUsHolding && !isEtfByName(stock.name) ? stock.ticker : undefined}
                       krTicker={!isUsHolding && !isEtfByName(stock.name) ? stock.ticker : undefined}
                       hideFlow />

        {/* ─── 투자자 매매동향 레이어 (👥 클릭 시) ─── */}
        {showFlow && investor && (
          <div onClick={() => setShowFlow(false)}
               className="absolute inset-0 z-20 bg-white border border-gray-300 rounded
                          px-1.5 py-1 grid grid-cols-2 gap-x-1.5 gap-y-0
                          text-[10px] overflow-y-auto cursor-pointer">
            {FLOW_FIELDS.map(({ label, key }) => {
              const raw = investor[key];
              const isRatio = key === "외국인비율";
              const numVal = typeof raw === "number" ? raw : 0;
              const isHighlight = HIGHLIGHT_LABELS.has(label);

              if (isRatio && (raw === null || raw === undefined || numVal === 0)) {
                return <div key={label} />;
              }

              let value: string;
              if (raw === null || raw === undefined) value = "-";
              else if (isRatio) value = `${(raw as number).toFixed(2)}%`;
              else value = formatSigned(raw as number);

              let labelColor: string, valueColor: string, rowBg: string;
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

              const sizeCls = isHighlight ? "font-bold" : "";

              return (
                <div key={label}
                     className={`flex items-center justify-between gap-1 px-1 py-px rounded
                                 ${rowBg} ${sizeCls}`}>
                  <span className={`whitespace-nowrap shrink-0 ${labelColor}`}>{label}</span>
                  <span className={`tabular-nums whitespace-nowrap ${valueColor}`}>{value}</span>
                </div>
              );
            })}
          </div>
        )}

      </div>
      </article>
      {alertOpen && warning && (
        <MarketAlertDialog ticker={stock.ticker} name={stock.name} warning={warning}
                           onClose={() => setAlertOpen(false)} />
      )}
    </div>
  );
}
