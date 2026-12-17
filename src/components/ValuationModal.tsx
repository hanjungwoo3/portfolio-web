import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openCompare } from "../lib/compareNav";
import { useQuery } from "@tanstack/react-query";
import { openGoogleAi, STOCK_ANALYSIS_PROMPT, aiNowStamp } from "../lib/googleAi";
import { useCrosshairSync } from "../lib/useCrosshairSync";
import { SemiDashTab } from "./SemiDashTab";
import { canStockInfo } from "../lib/tickPopup";
import { useEscClose } from "../lib/useEscClose";
import { maColor, parseMaPeriods, MA_DEFAULT_PERIODS, MA_MAX_LINES, MA_MAX_PERIOD } from "../lib/indicators";
import type { SyncRegistrar } from "../lib/useCrosshairSync";

// 무거운 차트 라이브러리는 lazy — 모달 열릴 때만 로드 (~50KB gzip)
import { StockOverviewCharts } from "./StockOverviewCharts";
const CandleChartLight = lazy(() => import("./CandleChartLight"));
const InvestorChartLight = lazy(() => import("./InvestorChartLight"));
const ShortSellingChart = lazy(() => import("./ShortSellingChart"));
const BalanceTrendChart = lazy(() => import("./BalanceTrendChart"));
import type { BalanceTrendPoint } from "./BalanceTrendChart";
import {
  fetchFullValuation, fetchWisereportSeries, matchBrokerToShareholder,
  INDICATOR_SECTIONS, INDICATOR_LABELS, INDICATOR_DESCRIPTIONS,
  formatIndicator, judgeIndicator,
} from "../lib/fundamentals";
import type { FundamentalData, ConsensusReport, Shareholder } from "../lib/fundamentals";
import { fetchEarningsEstimates } from "../lib/fundamentals";
import { EarningsTrend } from "./EarningsTrend";
import { DrawingChartDialog } from "./StockChart/DrawingChartDialog";
import { FinancialCharts } from "./FinancialCharts";
import { ConsensusCharts } from "./ConsensusCharts";
import { PriceMultiSparks } from "./PriceMultiSparks";
import { Sparkline } from "./Sparkline";
import { CommunityPanes } from "./CommunityDialog";
import { InvestorPriceProfile } from "./InvestorPriceProfile";
import { signColor, nowKstDateStr, isEtfByName, formatSigned } from "../lib/format";
import { handleTossLinkClick } from "../lib/toss";
import { FlowCostTable } from "./FlowCostTable";
import { computeFlowProfile, FLOW_GROUPS, FLOW_GROUP_COLOR } from "../lib/flowProfile";
import { fetchInvestorHistorySafe, fetchKrPriceHistoryWithEvents, fetchKrDisclosures, fetchKrShortSelling, fetchKrLendingTrading, fetchKrCreditLoan, fetchKrProgramTrading, fetchKrCfd, fetchTossEstimate, fetchNaverNews, fetchTossPrices, fetchNaverPrices, fetchTossKrCandles, TOSS_CANDLE_MAX, fetchEtfKeyIndicator } from "../lib/api";
import {
  computeMaTrend, maTrendTooltip, MA_TREND_PERIODS, MA_TREND_LABEL, MA_TREND_CLASS,
} from "../lib/maTrend";
import type { DividendEvent, SplitEvent, DartDisclosure } from "../lib/api";
import type { PricePoint } from "../lib/api";
import type { Investor } from "../types";
import { getTradesForTicker } from "../lib/db";
import { aggregateTradeMarkers } from "../lib/tradeMarkers";
import { loadBurstLevel, saveBurstLevel, burstThresholdWon, BURST_LEVELS, type BurstLevel } from "../lib/valueBurst";
import { useTossMaintenance, getTossMaintenance } from "../lib/tossMaintenance";
import { EtfIndicatorBlock, EtfFeeTip, EtfCompositionDialog } from "./EtfCompositionDialog";
import { KrStockOptions } from "./KrStockOptions";

// 한 페이지 섹션(사용자 요청 2026-10-23 — 탭 대신 한 화면 스크롤, 위 칩을 누르면 그 자리로)
//   실시간(국내 종목만 — 뉴스·공시·커뮤니티 포함) → 요약 → 실적·재무 → 차트·수급 · 실시간이 없는 종목은 맨 아래 소식·대화
type ValSec = "live" | "summary" | "fin" | "chart" | "news";
const VAL_SECS: { k: ValSec; label: string }[] = [
  { k: "live", label: "⚡ 실시간" },
  { k: "summary", label: "요약" },
  { k: "fin", label: "실적·재무" },
  { k: "chart", label: "차트·수급" },
  { k: "news", label: "소식·대화" },   // 실시간이 없는 종목만
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  ticker: string;
  name: string;
  curPrice?: number;
  todayBar?: TodayBar;       // 오늘 실시간 OHLC (일봉 오늘 캔들 보강용)
  myAvgPrice?: number;       // 보유 시 평단가 (차트 가로선)
  entryPrice?: number;       // 메모의 기대가 (차트 가로선)
  // 🔍 버튼 — 이 종목명으로 검색창을 연다(거기서 관심종목에 추가).
  //   추가 로직을 여기 넣지 않는 이유: 어느 그룹에 넣을지·수량은 검색창이 이미 다 물어본다.
  //   주면 버튼이 뜨고, 안 주면 안 뜬다.
  onRequestSearch?: (query: string) => void;
  initialSection?: ValSec;   // 처음 보여 줄 자리(종목정보 버튼 = live)
}

// 외부 링크 — 원래 모달 하단에 있었는데 스크롤해야 보여서 헤더로 올렸다.
//   PC·모바일 두 줄이 같은 걸 써야 한쪽만 빠지는 일이 없다.
//   토스는 모바일에서 앱 딥링크로 가른다(handleTossLinkClick). 나머지는 새 탭.
function ExternalLinks({ ticker, name, onDraw, aiQuery }: { ticker: string; name: string; onDraw?: () => void; aiQuery?: () => string }) {
  const tossUrl = `https://tossinvest.com/stocks/A${ticker}`;
  const cls = "px-1.5 py-0.5 rounded border border-gray-300 bg-white text-xs "
            + "text-gray-600 hover:bg-gray-100 whitespace-nowrap";
  return (
    <span className="inline-flex items-center gap-1">
      <a href={tossUrl} target="_blank" rel="noopener noreferrer"
         onClick={e => handleTossLinkClick(e, tossUrl)}
         title={`${name} 토스증권에서 보기`} className={cls}>🔗 토스</a>
      <a href={`https://finance.naver.com/item/main.naver?code=${ticker}`}
         target="_blank" rel="noopener noreferrer"
         title={`${name} 네이버 금융`} className={cls}>🔗 네이버</a>
      <a href={`https://navercomp.wisereport.co.kr/v2/company/c1010001.aspx?cmp_cd=${ticker}`}
         target="_blank" rel="noopener noreferrer"
         title={`${name} Wisereport`} className={cls}>🔗 Wisereport</a>
      {/* 📈 비교 — 이 종목으로 시작해 검색으로 더해 가며 등락률을 한 그래프로(사용자 2026-11-10) */}
      <button type="button" onClick={() => openCompare(`${name} 등락률 비교`, [{ ticker, name }])}
              title={`${name} 으로 시작하는 등락률 비교 차트 — 검색으로 종목을 하나씩 더해 비교`} className={cls}>📈 비교</button>
      {onDraw && (
        <button type="button" onClick={onDraw} title={`${name} 차트에 선 그리기`} className={cls}>
          ✏️ 그리기
        </button>
      )}
      {/* 🔍AI — 종목 카드와 같은 구글 AI 모드 분석(팝업). 현재가·시총·PER·목표주가를 같이 넘긴다. */}
      {aiQuery && (
        <button type="button" onClick={() => openGoogleAi(aiQuery())}
                title={`${name} — 구글 AI 에 현재상태 분석 요청(팝업)`}
                className="px-1.5 py-0.5 rounded border border-blue-300 bg-blue-50 text-xs font-bold text-blue-700 hover:bg-blue-100 whitespace-nowrap">
          🔍 AI 검색
        </button>
      )}
    </span>
  );
}

// 오늘(당일) 실시간 시/고/저 — 부모 Price 객체에서 추출. 일봉 마지막 캔들 꼬리용.
export interface TodayBar { open?: number; high?: number; low?: number }

function IndicatorRow({ ikey, val, data }: {
  ikey: string; val: unknown; data: FundamentalData;
}) {
  const label = INDICATOR_LABELS[ikey] ?? ikey;
  const desc = INDICATOR_DESCRIPTIONS[ikey] ?? "";
  const formatted = formatIndicator(ikey, val);
  const isMissing = val == null || val === "";
  const j = judgeIndicator(ikey, val, data);
  const valColor = isMissing ? "text-gray-400"
                  : j === "good" ? "text-rose-600"
                  : j === "bad" ? "text-blue-600"
                  : "text-gray-900";
  return (
    <div className="py-1.5 border-b border-gray-100 last:border-b-0">
      <div className="flex justify-between items-baseline">
        <span className="text-sm text-gray-700">{label}</span>
        <span className={`text-sm font-bold tabular-nums ${valColor}`}>
          {formatted}
        </span>
      </div>
      {desc && (
        <p className="text-[10.5px] text-gray-500 mt-0.5 leading-snug">
          {desc}
        </p>
      )}
    </div>
  );
}

function Section({ title, sub, ikeys, data, loading }: {
  title: string; sub: string; ikeys: string[]; data: FundamentalData; loading?: boolean;
}) {
  // 값이 있는 줄만 남긴다 — ETF 는 PER·ROE·부채비율 같은 게 아예 없어서, 그대로 두면
  //   '—' 만 30줄 늘어선 화면이 된다. 한 줄도 안 남으면 섹션째 감춘다.
  //   (아직 받는 중이면 감추지 않는다 — '없다' 와 '아직' 은 다르다)
  const has = (k: string) => {
    const v = (data as Record<string, unknown>)[k];
    return v != null && v !== "";
  };
  const shown = ikeys.filter(has);
  if (shown.length === 0 && !loading) return null;
  return (
    <section className="bg-gray-50 rounded p-3 border border-gray-200">
      <header className="mb-2">
        <h3 className="font-bold text-gray-700">
          {title}
          {/* 값이 전부 '—' 인 동안 그게 '없음' 인지 '아직' 인지 구분이 안 됐다 */}
          {loading && <span className="ml-1.5 text-[10px] font-normal text-gray-400">불러오는 중…</span>}
        </h3>
        <p className="text-xs text-gray-400">{sub}</p>
      </header>
      <div>
        {shown.map(k => (
          <IndicatorRow key={k} ikey={k}
                        val={(data as Record<string, unknown>)[k]}
                        data={data} />
        ))}
      </div>
    </section>
  );
}

function ConsensusSection({ reports, shareholders, curPrice, fundamental, loading }: {
  reports: ConsensusReport[]; shareholders: Shareholder[]; curPrice?: number;
  fundamental: FundamentalData; loading?: boolean;
}) {
  const targets = reports.map(r => r.target).filter((t): t is number => typeof t === "number");
  const simpleAvg = targets.length > 0
    ? Math.round(targets.reduce((a, b) => a + b, 0) / targets.length)
    : undefined;
  const officialTarget = fundamental.consensus_target_official;
  const opinion = fundamental.consensus_opinion ?? "";
  const opScore = fundamental.consensus_score;
  // 공식 컨센서스 우선, 없으면 단순평균
  const headlineTarget = officialTarget ?? simpleAvg;
  const headlineGap = headlineTarget && curPrice && curPrice > 0
    ? ((headlineTarget - curPrice) / curPrice) * 100 : undefined;
  // 투자의견 색상 (v2 동일)
  const opLc = opinion.toLowerCase();
  const opColor = /buy|매수|strong/.test(opLc) ? "text-rose-600"
                : /sell|매도|감량|축소/.test(opLc) ? "text-blue-700"
                : "text-gray-700";
  return (
    <section className="bg-gray-50 rounded p-3 border border-gray-200">
      <header className="mb-2">
        <h3 className="font-bold text-gray-700">🎯 컨센서스</h3>
        <p className="text-xs text-gray-400">증권사들이 본 적정 주가</p>
      </header>

      {/* 1줄: 평균 목표주가 (네이버 공식 우선) */}
      {headlineTarget != null ? (
        <div className="flex items-baseline justify-between mb-1">
          <span className="text-sm font-bold text-gray-700">평균 목표주가</span>
          <span className="text-sm font-bold tabular-nums text-gray-900">
            {headlineTarget.toLocaleString()}원
            {headlineGap !== undefined && (
              <span className={`ml-1 ${signColor(headlineGap)}`}>
                ({headlineGap >= 0 ? "+" : ""}{headlineGap.toFixed(1)}%)
              </span>
            )}
          </span>
        </div>
      ) : (
        <div className="text-xs text-gray-400 mb-1">
          {loading ? "불러오는 중…" : "컨센서스 데이터 없음"}
        </div>
      )}

      {/* 2줄: 투자의견 + 점수 */}
      {(opinion || opScore != null) && (
        <div className="flex items-baseline justify-between mb-1">
          <span className="text-sm text-gray-700">투자의견</span>
          <span className={`text-sm font-bold ${opColor}`}>
            {opinion}{opScore != null ? ` (${opScore.toFixed(2)}점)` : ""}
          </span>
        </div>
      )}

      {/* 3줄: 단순평균 (참고) — 공식과 다를 때만 */}
      {simpleAvg != null && (officialTarget == null || simpleAvg !== officialTarget) && (
        <div className="text-[11px] text-gray-500 mb-2">
          참고: 최근 {targets.length}건 단순평균 {simpleAvg.toLocaleString()}원
        </div>
      )}

      <div className="text-xs text-gray-400 mb-1.5">
        최근 리포트 {loading && reports.length === 0 ? "" : `(${reports.length}건)`}
      </div>

      {reports.length === 0 ? (
        <div className="text-xs text-gray-400 py-2">{loading ? "불러오는 중…" : "최근 리포트 없음"}</div>
      ) : (
        <div className="space-y-1.5">
          {reports.map((r, i) => {
            const sh = matchBrokerToShareholder(r.broker, shareholders);
            const gap = r.target && curPrice && curPrice > 0
              ? ((r.target - curPrice) / curPrice) * 100 : undefined;
            return (
              <div key={i} className="text-xs border-b border-gray-100 pb-1.5 last:border-b-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-gray-500">{r.date}</span>
                  <span className="font-bold text-gray-800">{r.broker}</span>
                  {sh?.pct != null && (
                    <span className="text-[10px] bg-amber-100 text-amber-800 rounded px-1">
                      주주 {sh.pct.toFixed(2)}%
                    </span>
                  )}
                  {r.opinion && (
                    <span className="text-rose-700">{r.opinion}</span>
                  )}
                  {r.target && (
                    <span className="ml-auto tabular-nums">
                      <span className="font-bold">{r.target.toLocaleString()}</span>
                      {gap !== undefined && (
                        <span className={`ml-1 ${signColor(gap)}`}>
                          ({gap >= 0 ? "+" : ""}{gap.toFixed(2)}%)
                        </span>
                      )}
                    </span>
                  )}
                </div>
                {r.title && (
                  <div className="text-gray-600 mt-0.5 truncate">{r.title}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ShareholderSection({ shareholders, loading }: { shareholders: Shareholder[]; loading?: boolean }) {
  return (
    <section className="bg-gray-50 rounded p-3 border border-gray-200">
      <header className="mb-2">
        <h3 className="font-bold text-gray-700">👥 주요주주</h3>
        <p className="text-xs text-gray-400">5% 이상 보유 대주주 / 국민연금 등</p>
      </header>
      {shareholders.length === 0 ? (
        // 아직 받는 중인데 '없음' 이라고 단언하면 안 된다 — 스크래핑 4건이라 몇 초 걸린다.
        <div className="text-xs text-gray-400 py-2">{loading ? "불러오는 중…" : "주주 정보 없음"}</div>
      ) : (
        <div className="space-y-1 text-xs">
          {shareholders.slice(0, 10).map((s, i) => (
            <div key={i} className="flex justify-between border-b border-gray-100 pb-1 last:border-b-0">
              <span className="text-gray-700 truncate mr-2">{s.name}</span>
              <span className="tabular-nums text-gray-700 shrink-0">
                {s.shares != null && (
                  <span>{s.shares.toLocaleString()}주</span>
                )}
                {s.pct != null && (
                  <span className="ml-2 font-bold text-gray-900">
                    {s.pct.toFixed(2)}%
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// "YYYYMMDDHHmm" → "MM/DD HH:mm"
function fmtNewsTime(s?: string): string {
  if (!s || s.length < 12) return "";
  return `${s.slice(4, 6)}/${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}`;
}

function NewsSection({ ticker }: { ticker: string }) {
  const { data: news, isLoading } = useQuery({
    queryKey: ["naver-news", ticker],
    queryFn: () => fetchNaverNews(ticker, 12),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  return (
    <section className="bg-gray-50 rounded p-3 border border-gray-200">
      <header className="mb-2">
        <h3 className="font-bold text-gray-700">📰 뉴스</h3>
        <p className="text-xs text-gray-400">네이버 증권 — 최신순</p>
      </header>
      {isLoading ? (
        <div className="text-xs text-gray-400 py-2">불러오는 중…</div>
      ) : !news || news.length === 0 ? (
        <div className="text-xs text-gray-400 py-2">관련 뉴스 없음</div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {news.map(n => (
            <li key={n.id}>
              <a href={n.url} target="_blank" rel="noopener noreferrer"
                 className="flex gap-2 py-1.5 group">
                {n.image && (
                  <img src={n.image} alt="" loading="lazy"
                       className="w-14 h-10 object-cover rounded shrink-0 bg-gray-100" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-gray-800 leading-snug line-clamp-2 group-hover:text-blue-600">
                    {n.title}
                  </div>
                  <div className="mt-0.5 text-[10px] text-gray-400">
                    {n.press}{n.press && n.datetime ? " · " : ""}{fmtNewsTime(n.datetime)}
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DisclosureSection({ ticker }: { ticker: string }) {
  // 차트 마커와 동일 쿼리키 — 캐시 공유(중복 fetch 방지)
  const { data: disc, isLoading } = useQuery({
    queryKey: ["disclosures-modal", ticker],
    queryFn: () => fetchKrDisclosures(ticker, 12),
    enabled: /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });
  return (
    <section className="bg-gray-50 rounded p-3 border border-gray-200">
      <header className="mb-2">
        <h3 className="font-bold text-gray-700">📋 공시</h3>
        <p className="text-xs text-gray-400">DART — 최신순</p>
      </header>
      {isLoading ? (
        <div className="text-xs text-gray-400 py-2">불러오는 중…</div>
      ) : !disc || disc.length === 0 ? (
        <div className="text-xs text-gray-400 py-2">최근 공시 없음</div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {[...disc].reverse().map((d, i) => (
            <li key={`${d.url}-${i}`}>
              <a href={d.url} target="_blank" rel="noopener noreferrer"
                 className="block py-1.5 group">
                <div className="text-xs text-gray-800 leading-snug line-clamp-2 group-hover:text-blue-600">
                  {d.title}
                </div>
                <div className="mt-0.5 text-[10px] text-gray-400">{d.date}</div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ValuationModal({
  isOpen, onClose, ticker, name, curPrice, todayBar, myAvgPrice, entryPrice, onRequestSearch, initialSection,
}: Props) {
  useEscClose(isOpen, onClose);
  // 한 페이지 섹션 이동 — 칩 = 그 자리로 스크롤, 스크롤하면 지금 자리 칩에 불
  const hasLive = canStockInfo(ticker);
  const secs = VAL_SECS.filter(x => hasLive ? x.k !== "news" : x.k !== "live");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [curSec, setCurSec] = useState<ValSec>(initialSection && (initialSection !== "live" || hasLive) ? initialSection : (hasLive ? "live" : "summary"));
  const goSec = (k: ValSec) => {
    const root = scrollRef.current, el = root?.querySelector<HTMLElement>(`[data-sec="${k}"]`);
    if (root && el) root.scrollTo({ top: el.offsetTop - 4, behavior: "smooth" });
  };
  useEffect(() => {   // 처음 자리(기업가치로 열면 요약으로)
    if (!initialSection || initialSection === "live") return;
    const t = setTimeout(() => goSec(initialSection), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onScrollSec = () => {
    const root = scrollRef.current; if (!root) return;
    let best: ValSec = secs[0].k;
    for (const x of secs) {
      const el = root.querySelector<HTMLElement>(`[data-sec="${x.k}"]`);
      if (el && el.offsetTop - root.scrollTop <= 80) best = x.k;
    }
    if (best !== curSec) setCurSec(best);
  };
  // ETF(특히 채권형)는 재무·컨센서스·대차·신용·CFD·프로그램·공시가 없음 → 그 조회를 전부 건너뛰어
  //   기업가치 열 때 프록시 요청 폭주(호출수 병목)를 방지. (일봉·수급·뉴스만 조회)
  const isEtf = isEtfByName(name);
  // 총보수 예시용 — EtfIndicatorBlock 과 **같은 쿼리키**라 한 번만 받는다.
  const { data: etfKey } = useQuery({
    queryKey: ["etf-key-indicator", ticker],
    queryFn: () => fetchEtfKeyIndicator(ticker),
    enabled: isOpen && isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 6 * 60 * 60_000,
  });
  const { data, isLoading, error } = useQuery({
    queryKey: ["valuation", ticker],
    queryFn: () => fetchFullValuation(ticker),
    enabled: isOpen && !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 24 * 3600_000,  // 24시간 캐시
  });
  // 실적·추정 (Wisereport cF1002) — 3년 실적 + 2년 추정. 4KB 라 가볍다.
  // 🔍AI 검색 질문 — 종목 카드와 같은 분석 프롬프트 + 팝업에 이미 받은 값(현재가·시총·PER·PBR·목표주가)
  const buildAiQuery = (): string => {
    const f = data?.fundamental ?? {};
    const ctx: string[] = [`${name}(${ticker})`];
    const px = curPrice ?? f.price;
    if (px) ctx.push(`현재가 ${Math.round(px).toLocaleString()}원`);
    if (f.market_cap_text) ctx.push(`시가총액 ${f.market_cap_text}`);
    if (f.per != null) ctx.push(`PER ${f.per}배`);
    if (f.pbr != null) ctx.push(`PBR ${f.pbr}배`);
    const target = f.consensus_target_official ?? data?.avgTarget;
    if (target) ctx.push(`평균 목표주가 ${Math.round(target).toLocaleString()}원${f.consensus_opinion ? `(${f.consensus_opinion})` : ""}`);
    return `${STOCK_ANALYSIS_PROMPT}\n\n[기준시각] ${aiNowStamp()}\n[분석 대상] ${ctx.join(", ")}`;
  };
  const { data: earnings } = useQuery({
    queryKey: ["earnings-estimates", ticker],
    queryFn: () => fetchEarningsEstimates(ticker),
    enabled: isOpen && !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 24 * 3600_000,
  });
  // 재무 시계열 (Wisereport cF1001 같은 페이지의 다년치 파싱) — 24시간 캐시
  const { data: finSeries } = useQuery({
    queryKey: ["wise-series", ticker],
    queryFn: () => fetchWisereportSeries(ticker),
    enabled: isOpen && !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 24 * 3600_000,
  });
  // 컨센서스 예상치 — 분기별 발표치 vs 애널리스트 예상 (매출/영업이익/EPS)
  const estEnabled = isOpen && !isEtf && /^[\dA-Za-z]{6}$/.test(ticker);
  const { data: estRevenue } = useQuery({
    queryKey: ["est", ticker, "revenue"],
    queryFn: () => fetchTossEstimate(ticker, "revenue"),
    enabled: estEnabled,
    staleTime: 24 * 3600_000,
  });
  const { data: estOpIncome } = useQuery({
    queryKey: ["est", ticker, "operating-income"],
    queryFn: () => fetchTossEstimate(ticker, "operating-income"),
    enabled: estEnabled,
    staleTime: 24 * 3600_000,
  });
  const { data: estEps } = useQuery({
    queryKey: ["est", ticker, "eps"],
    queryFn: () => fetchTossEstimate(ticker, "eps"),
    enabled: estEnabled,
    staleTime: 24 * 3600_000,
  });
  // 현재가 — 부모가 안 넘기면(예: 컨센서스 탭) 직접 조회 (토스→점검 시 네이버)
  const { data: livePrices } = useQuery({
    queryKey: ["valuation-price", ticker],
    queryFn: async () => {
      try { return await fetchTossPrices([ticker]); }
      catch (e) {
        if (getTossMaintenance().active) return await fetchNaverPrices([ticker]);
        throw e;
      }
    },
    // 창이 열려 있는 동안 5초마다(사용자 2026-11-09 "종목정보의 가격이 자동 갱신 안 되는 거 같아" — 한 번만 받고 멈춰 있었다)
    enabled: isOpen && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 3_000, refetchInterval: 5_000,
    refetchOnWindowFocus: false,
  });
  const effCurPrice = livePrices?.[0]?.price ?? curPrice;   // 새로 받은 값이 우선(부모가 넘긴 값은 연 순간 값이라 멈춰 있다)

  // 헤더 등락 — 아래 차트가 받는 일봉과 **같은 쿼리키**라 추가 호출이 없다(캐시 공유).
  //   현재가만 있고 기준(전일 종가)이 없으면 "얼마인지" 는 알아도 "오르는 중인지" 를 모른다.
  const { data: headCandles } = useQuery({
    queryKey: ["toss-candles", ticker, "day"],
    queryFn: () => fetchTossKrCandles(ticker, "day", TOSS_CANDLE_MAX),
    enabled: isOpen && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });
  // 비교 기준(직전 거래일 종가).
  //   ① 라이브 시세를 직접 받았으면 그 prevClose 가 가장 정확하다(비거래일 보정까지 되어 있다).
  //   ② 부모가 현재가만 넘긴 경우엔 일봉에서 찾는다 — 마지막 봉이 '오늘' 이거나 현재가와 같으면
  //      그건 이번 세션 봉이므로 하나 앞이 기준이다. (주말엔 금요일 봉이 현재가와 같아진다)
  const prevClose: number | undefined = (() => {
    const cs = headCandles ?? [];
    const live = livePrices?.[0];
    if (cs.length === 0 || !effCurPrice) return live?.prevClose || undefined;
    const last = cs[cs.length - 1];
    // ★ 그 봉의 base(기준가)를 쓴다. '전일 봉의 close' 가 아니다 —
    //   토스는 KRX+NXT 통합이라 전일 시간외 체결이 다음날 기준가에 반영되어 둘이 갈린다
    //   (실측 2026-09-17 기가비스: 전일 종가 104,000 vs 오늘 기준가 105,800 → -2.88% vs -4.54%).
    //   카드가 쓰는 Price.base 와 같은 값이라 두 화면의 등락률이 일치한다.
    if (last.base && last.base > 0) return last.base;
    // base 가 없는 폴백(야후 일봉) — 이번 세션 봉이면 하나 앞의 종가가 기준이다.
    if (live?.prevClose) return live.prevClose;
    if (cs.length < 2) return undefined;
    const isCurrentSession = last.date === nowKstDateStr() || last.close === effCurPrice;
    return isCurrentSession ? cs[cs.length - 2].close : last.close;
  })();
  const priceDiff = effCurPrice && prevClose ? effCurPrice - prevClose : undefined;
  const pricePct = priceDiff != null && prevClose ? (priceDiff / prevClose) * 100 : undefined;
  // 헤더 스파크라인 — 최근 60거래일 종가(약 3개월). 아래 캔들차트와 같은 데이터에서 뽑는다.
  //   마지막 봉이 이번 세션이면 라이브 현재가로 덮어써 숫자(현재가)와 선의 끝이 어긋나지 않게 한다.
  const headSpark: number[] = (() => {
    const cs = headCandles ?? [];
    if (cs.length < 2) return [];
    const closes = cs.slice(-60).map(c => c.close).filter(v => v > 0);
    if (closes.length >= 2 && effCurPrice) closes[closes.length - 1] = effCurPrice;
    return closes;
  })();

  const downOnBackdropRef = useRef(false);

  if (!isOpen) return null;

  const fund = data?.fundamental ?? {};
  // 그리기 차트는 별도 팝업이다 — 기존 차트에 그리기 상태를 섞지 않는다.
  const [drawOpen, setDrawOpen] = useState(false);
  const [compOpen, setCompOpen] = useState(false);   // ETF 구성 팝업
  const reports = data?.reports ?? [];
  const shareholders = data?.shareholders ?? [];
  // 컨센서스 목표가 (공식 우선, 없으면 리포트 단순평균)
  const reportTargets = reports
    .map(r => r.target)
    .filter((t): t is number => typeof t === "number");
  const targetPrice =
    fund.consensus_target_official ??
    (reportTargets.length > 0
      ? Math.round(reportTargets.reduce((a, b) => a + b, 0) / reportTargets.length)
      : undefined);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center
                     bg-black/40 p-0 sm:p-4"
         onMouseDown={e => { downOnBackdropRef.current = e.target === e.currentTarget; }}
         onClick={e => {
           if (e.target === e.currentTarget && downOnBackdropRef.current) onClose();
         }}>
      <div className="bg-white sm:rounded-lg shadow-xl w-full h-full sm:w-[98vw] sm:h-[96vh] flex flex-col overflow-hidden">
        {/* 📊 종목정보 공용 탭 줄 — ⚡ 실시간 창과 같은 머리(2026-10-23). 닫기(✕)도 여기 */}
        <div className="pg-menu flex items-center gap-2 px-3 py-1.5 border-b bg-white shrink-0">
          <span className="font-bold text-gray-900">📊 종목정보</span>
          <span className="font-bold text-gray-800">{name}</span>
          <span className="text-[12px] text-gray-400">{ticker}</span>
          <button onClick={onClose} title="닫기 (Esc)" className="ml-auto p-1 rounded text-gray-500 hover:bg-gray-100 text-lg leading-none">✕</button>
        </div>
        <header className="px-5 py-2 border-b bg-gray-50">
          {/* 첫 줄: 가격·링크 (모바일은 종목명 다음 줄로) */}
          <div className="flex items-baseline gap-3">
            {/* PC: inline 으로 종목명·가격 같이 / 모바일: 다음 줄로 */}
            <span className="hidden sm:inline-flex items-baseline gap-3">
              {/* ETF 구성 보기 — 종목코드 옆. 이 팝업의 ETF 지표와 짝이라 같은 줄에 둔다.
                  (구성 팝업에서 여기로 오는 📊 링크와 반대 방향 — 둘 사이를 오갈 수 있다) */}
              {isEtf && (
                <button onClick={() => setCompOpen(true)}
                        title={`${name} 구성종목 보기 — 비중·시세·수수료`}
                        className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50
                                   text-[11px] font-bold text-amber-700 hover:bg-amber-100">
                  🧺 ETF 구성
                </button>
              )}
              {onRequestSearch && (
                <button onClick={() => { onClose(); onRequestSearch(name); }}
                        title={`${name} 검색 — 관심종목에 추가`}
                        className="px-1.5 py-0.5 rounded border border-gray-300 bg-white
                                   text-xs text-gray-600 hover:bg-gray-100">
                  🔍 추가
                </button>
              )}
              <ExternalLinks ticker={ticker} name={name} onDraw={() => setDrawOpen(true)} aiQuery={buildAiQuery} />
              {effCurPrice && (
                <span className="ml-3 inline-flex items-baseline gap-1.5">
                  {headSpark.length >= 2 && (
                    <Sparkline data={headSpark} width={72} height={20}
                               className="self-center shrink-0" />
                  )}
                  <span className="text-base font-bold">{effCurPrice.toLocaleString()}원</span>
                  {priceDiff != null && pricePct != null && (
                    <span className={`text-sm font-bold tabular-nums ${signColor(priceDiff)}`}
                          title={`직전 거래일 종가 ${prevClose!.toLocaleString()}원 대비`}>
                      {priceDiff > 0 ? "▲" : priceDiff < 0 ? "▼" : ""}
                      {formatSigned(priceDiff)} ({pricePct > 0 ? "+" : ""}{pricePct.toFixed(2)}%)
                    </span>
                  )}
                </span>
              )}
            </span>
          </div>
          {/* 모바일 — 종목명·가격을 두 번째 줄에 */}
          <div className="sm:hidden flex items-baseline gap-2 mt-1 flex-wrap">
            <span className="text-base font-bold">{name}</span>
            <span className="text-sm text-gray-500">({ticker})</span>
            {/* ETF 구성 보기 — 종목코드 옆. 이 팝업의 ETF 지표와 짝이라 같은 줄에 둔다.
                (구성 팝업에서 여기로 오는 📊 링크와 반대 방향 — 둘 사이를 오갈 수 있다) */}
            {isEtf && (
              <button onClick={() => setCompOpen(true)}
                      title={`${name} 구성종목 보기 — 비중·시세·수수료`}
                      className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50
                               text-[11px] font-bold text-amber-700 hover:bg-amber-100">
                🧺 ETF 구성
              </button>
            )}
            {onRequestSearch && (
              <button onClick={() => { onClose(); onRequestSearch(name); }}
                      title={`${name} 검색 — 관심종목에 추가`}
                      className="px-1.5 py-0.5 rounded border border-gray-300 bg-white
                                 text-xs text-gray-600 hover:bg-gray-100">
                🔍 추가
              </button>
            )}
            <ExternalLinks ticker={ticker} name={name} onDraw={() => setDrawOpen(true)} aiQuery={buildAiQuery} />
            {effCurPrice && (
              <span className="ml-auto inline-flex items-baseline gap-1.5">
                {headSpark.length >= 2 && (
                  <Sparkline data={headSpark} width={56} height={18}
                             className="self-center shrink-0" />
                )}
                <span className="text-base font-bold">{effCurPrice.toLocaleString()}원</span>
                {priceDiff != null && pricePct != null && (
                  <span className={`text-sm font-bold tabular-nums ${signColor(priceDiff)}`}>
                    {priceDiff > 0 ? "▲" : priceDiff < 0 ? "▼" : ""}
                    {formatSigned(priceDiff)} ({pricePct > 0 ? "+" : ""}{pricePct.toFixed(2)}%)
                  </span>
                )}
              </span>
            )}
          </div>
          <div className="text-xs text-gray-400 mt-1">
            출처: 네이버 금융 / Wisereport · 24시간 캐시
            {isLoading && " · 불러오는 중…"}
          </div>
        </header>

        {/* 섹션 칩 — 누르면 그 자리로(한 페이지 스크롤) */}
        <div className="pg-menu px-5 py-1.5 border-b bg-white flex items-center gap-1 overflow-x-auto shrink-0">
          {secs.map(x => (
            <button key={x.k} onClick={() => goSec(x.k)}
                    className={`px-2.5 py-0.5 text-[12px] font-bold rounded-full whitespace-nowrap transition
                                ${curSec === x.k ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
              {x.label}
            </button>
          ))}
        </div>
        <div ref={scrollRef} onScroll={onScrollSec} className="pg-bg px-5 py-4 overflow-y-auto relative">   {/* pg-bg — 야간 배경 규칙을 창 전체에(실시간 칸이 pg-bg 라 창 밝기 낮춤이 빠져 아래 기업가치가 밝았다) */}
          {error instanceof Error && (
            <div className="mb-3 p-2 bg-red-50 border border-red-200 rounded text-sm text-red-700">
              fetch 실패: {error.message}
            </div>
          )}
          {hasLive && (
            <section data-sec="live" className="-mx-5 -mt-4 mb-6">
              {/* ⚡ 실시간 — 반도체 수급 화면을 이 종목 하나로(체결·호가·거래원·프로그램·새 소식·커뮤니티) */}
              <SemiDashTab stocks={[{ code: ticker, name }]} popup />
            </section>
          )}
          <section data-sec="summary" className="pt-1 mb-6">
            <h2 className="text-[13px] font-bold text-gray-500 mb-2 border-b pb-1">요약</h2>
          {/* 기업개요 — 종목 상세 API 의 comment1~3 (출처: 에프앤가이드).
              예전엔 main.naver 의 #summary_info 였는데 그 페이지가 SPA 가 됐다. */}
          {fund.description && fund.description.length > 0 && (
            <section className="mb-3 p-3 bg-slate-50 border border-slate-200 rounded">
              <header className="flex items-baseline gap-2 mb-1.5">
                <h3 className="text-sm font-bold text-gray-700">🏢 기업개요</h3>
                <span className="text-[10px] text-gray-400">출처: 네이버 금융 / 에프앤가이드</span>
              </header>
              <ul className="space-y-1 text-[13px] text-gray-700 leading-relaxed">
                {fund.description.map((line, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-slate-400 shrink-0">·</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* ETF 전용 — 가치평가·수익성·재무 같은 건 ETF 에 아예 없다. 3 컬럼 그리드를
              그대로 쓰면 왼쪽 2칸이 통째로 빈 채 오른쪽 끝에만 블록이 붙는다(실측).
              ETF 에게 의미 있는 지표만 **2단(지표 | 설명)** 으로 따로 깐다.
              구성 팝업의 '수수료정보' 와 같은 컴포넌트·같은 쿼리키라 추가 호출이 없다. */}
          {isEtf ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              {/* 왼쪽 — ETF 지표 + 총보수 설명을 한 덩어리로 */}
              <div className="space-y-2 bg-amber-50/60 border border-amber-200 rounded-lg p-3">
                <EtfIndicatorBlock ticker={ticker} name={name} />
                <EtfFeeTip totalFee={etfKey?.totalFee} />
              </div>
              {/* 오른쪽 — 원래 아래에 있던 가격대별 순매수 + 뉴스를 끌어올려 빈 칸을 채운다.
                  ETF 는 공시(DART)가 없어 아래 '뉴스|공시' 2단이 반쪽만 남는다 → 통째로 올린다. */}
              <div className="min-w-0 space-y-3">
                <InvestorHistorySection ticker={ticker}
                                        targetPrice={targetPrice}
                                        myAvgPrice={myAvgPrice}
                                        entryPrice={entryPrice}
                                        curPrice={effCurPrice}
                                        marketCapText={fund.market_cap_text}
                                        todayBar={todayBar} isEtf={isEtf} part="top" />
              </div>
            </div>
          ) : (
          <>
          {/* 3 컬럼 레이아웃 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Col 1: 가치평가 / 수익성 */}
            <div className="space-y-3">
              <Section title={INDICATOR_SECTIONS[0].title}
                       sub={INDICATOR_SECTIONS[0].sub}
                       ikeys={INDICATOR_SECTIONS[0].keys} data={fund} loading={isLoading} />
              <Section title={INDICATOR_SECTIONS[1].title}
                       sub={INDICATOR_SECTIONS[1].sub}
                       ikeys={INDICATOR_SECTIONS[1].keys} data={fund} loading={isLoading} />
            </div>
            {/* Col 2: 주주환원 / 재무건전성 / 가격 통계 */}
            <div className="space-y-3">
              <Section title={INDICATOR_SECTIONS[2].title}
                       sub={INDICATOR_SECTIONS[2].sub}
                       ikeys={INDICATOR_SECTIONS[2].keys} data={fund} loading={isLoading} />
              <Section title={INDICATOR_SECTIONS[3].title}
                       sub={INDICATOR_SECTIONS[3].sub}
                       ikeys={INDICATOR_SECTIONS[3].keys} data={fund} loading={isLoading} />
              <Section title={INDICATOR_SECTIONS[4].title}
                       sub={INDICATOR_SECTIONS[4].sub}
                       ikeys={INDICATOR_SECTIONS[4].keys} data={fund} loading={isLoading} />
            </div>
            {/* Col 3: 컨센서스 + 주주 — ETF 는 통째로 뺀다.
                증권사 목표주가도 5% 대주주도 **구조적으로 없는** 것이지 '데이터가 없는' 게 아니다.
                (일반 종목은 그대로 둔다 — 그땐 '커버하는 증권사가 없다' 는 정보가 된다) */}
            {!isEtf && (
              <div className="space-y-3">
                <ConsensusSection reports={reports}
                                   shareholders={shareholders}
                                   curPrice={effCurPrice}
                                   fundamental={fund}
                                   loading={isLoading} />
                <ShareholderSection shareholders={shareholders} loading={isLoading} />
              </div>
            )}
          </div>
          </>
          )}

          </section>
          <section data-sec="fin" className="pt-1 mb-6">
            <h2 className="text-[13px] font-bold text-gray-500 mb-2 border-b pb-1">실적·재무</h2>
          {/* 실적 추이 — 실적 3년 + 추정 2년 (forward PER·ROE 가 여기서만 나온다).
              외국인 지분율·상대수익률을 같은 줄에 붙여 네 칸으로 만든다(세로 절약). */}
          {earnings && earnings.length > 0 && (
            <div className="mb-3">
              {/* 오른쪽 칸 = 분기 컨센서스(예상 매출·영업이익·EPS) — 실적 표는 왼쪽 차트와 같은 내용이라 뺐다(사용자 요청 2026-10-23) */}
              <EarningsTrend rows={earnings}
                             right={estEnabled ? <ConsensusCharts stacked revenue={estRevenue} operatingIncome={estOpIncome} eps={estEps} /> : undefined} />
            </div>
          )}
          {/* 재무 추이 — Wisereport 시계열 5개 차트 */}
          {finSeries && (
            <div className="mb-3">
              <FinancialCharts series={finSeries} />
            </div>
          )}
          {/* 컨센서스 예상치 — 분기별 발표 vs 예상 (매출/영업이익/EPS).
              데이터 모두 null 이라도 ConsensusCharts 가 워커 구버전 안내를 자체 표시. */}
          {estEnabled && !(earnings && earnings.length > 0) && (
            <div className="mb-3">
              <ConsensusCharts revenue={estRevenue} operatingIncome={estOpIncome} eps={estEps} />
            </div>
          )}
          {(!earnings || earnings.length === 0) && !finSeries && !estEnabled && (
            <div className="text-xs text-gray-400 py-6 text-center">실적·재무 자료가 없는 종목입니다{isEtf ? " (ETF)" : ""}.</div>
          )}
          </section>
          <section data-sec="chart" className="pt-1 mb-6">
            <h2 className="text-[13px] font-bold text-gray-500 mb-2 border-b pb-1">차트·수급</h2>
          {/* 국내 종목 옵션(옵션 있는 약 60종목만 칸이 생긴다, 사용자 2026-12-17) */}
          {!isEtf && !hasLive && <KrStockOptions code={ticker} price={effCurPrice} />}   {/* 실시간 칸이 있으면 거기(체결 | 옵션 | 신호) */}

          {/* 투자자별 순매수 (최근 60일) */}
          {/* ETF 는 '가격대별 순매수' 한 줄만 위 오른쪽으로 올렸다 — 여기선 나머지를 그린다.
              (쿼리키가 같아 두 번 그려도 조회는 한 번이다) */}
          <InvestorHistorySection ticker={ticker}
                                  targetPrice={targetPrice}
                                  myAvgPrice={myAvgPrice}
                                  entryPrice={entryPrice}
                                  curPrice={effCurPrice}
                                  marketCapText={fund.market_cap_text}
                                  todayBar={todayBar} isEtf={isEtf}
                                  part={isEtf ? "rest" : "all"} />

          {/* 외국인 지분율·상대수익률은 위 '실적 추이' 줄에 합쳤다.
              실적 데이터가 없는 종목(추정치 미제공)은 거기가 통째로 안 그려지므로 여기서 따로 낸다. */}
          {!isEtf && (!earnings || earnings.length === 0) && (
            <StockOverviewCharts ticker={ticker}
                                 marketCapText={fund.market_cap_text}
                                 price={effCurPrice} />
          )}

          </section>
          {/* 실시간이 없는 종목만 — 뉴스·공시·대화(실시간 자리에 이미 있으면 맨 아래 공시는 뺀다, 사용자 요청 2026-10-23) */}
          {!hasLive && (
            <section data-sec="news" className="pt-1 mb-6">
              <h2 className="text-[13px] font-bold text-gray-500 mb-2 border-b pb-1">소식·대화</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start mb-3">
                <NewsSection ticker={ticker} />
                {!isEtf && <DisclosureSection ticker={ticker} />}
              </div>
              <CommunitySection ticker={ticker} />
            </section>
          )}
        </div>
      </div>
      <DrawingChartDialog ticker={ticker} name={name}
                          isOpen={drawOpen} onClose={() => setDrawOpen(false)} />
      {/* ETF 구성 — 이 팝업 위에 겹쳐 띄운다. ESC 는 위에 있는 이것부터 닫힌다(useEscClose 스택) */}
      <EtfCompositionDialog isOpen={compOpen} ticker={ticker} etfName={name}
                            onClose={() => setCompOpen(false)} />
    </div>
  );
}

// ─── 대화(커뮤니티) ───────────────────────────────────────
//   모달을 열자마자 받지 않는다. 기업가치는 이미 일봉·수급·뉴스·공시를 받고 있어서
//   여기서 2콜(토스·네이버)을 더 얹으면 열 때마다 프록시 요청이 늘어난다.
//   화면에 들어왔을 때만 마운트한다 — 섹터 팝업의 스파크라인과 같은 방식.
function CommunitySection({ ticker }: { ticker: string }) {
  const [seen, setSeen] = useState(false);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el || seen) return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { rootMargin: "160px" });
    io.observe(el);
  }, [seen]);

  return (
    <div ref={ref} className="mt-4">
      <h3 className="font-bold text-gray-700 mb-1">💬 대화</h3>
      {seen
        ? <CommunityPanes ticker={ticker} className="h-[320px]" />
        : <div className="h-[320px] rounded-md border border-dashed border-gray-200" />}
    </div>
  );
}

// ─── 투자자별 순매수 60일 표 ──────────────────────────────
interface InvestorHistoryProps {
  ticker: string;
  // 시가총액 문자열 — 외국인 지분율 차트가 '주식수 = 시총 ÷ 현재가' 로 역산해 시총 선을 그린다.
  //   빠지면 빨간 선이 통째로 사라진다(범례만 남는다). 실제로 한 번 그렇게 됐다.
  marketCapText?: string;
  targetPrice?: number;
  myAvgPrice?: number;
  entryPrice?: number;
  curPrice?: number;
  todayBar?: TodayBar;
  isEtf?: boolean;
}

const INVESTOR_COLS: { label: string; key: keyof Investor }[] = [
  { label: "개인",       key: "개인" },
  { label: "외국인",     key: "외국인" },
  { label: "기관계",     key: "기관" },
  { label: "금융투자",   key: "금융투자" },
  { label: "연기금",     key: "연기금" },
  { label: "투신",       key: "투신" },
  { label: "사모",       key: "사모" },
  { label: "보험",       key: "보험" },
  { label: "은행",       key: "은행" },
  { label: "기타금융",   key: "기타금융" },
  { label: "기타법인",   key: "기타법인" },
];

function fmtVolume(v: number): string {
  if (v === 0) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toLocaleString()}`;
}
function volColor(v: number): string {
  if (v > 0) return "text-rose-600";
  if (v < 0) return "text-blue-600";
  return "text-gray-300";
}

// 누적 합계 기간 정의 — 토스 API 가 size=200 (~10개월) 까지만 반환
const SUMMARY_PERIODS: { label: string; days: number }[] = [
  { label: "5일",            days: 5 },
  { label: "20일 (1개월)",    days: 20 },
  { label: "60일 (3개월)",    days: 60 },
  { label: "120일 (6개월)",   days: 120 },
  { label: "200일 (~10개월)", days: 200 },
];

interface PeriodSummary {
  label: string;
  actualDays: number;
  sums: Record<string, number>;
  rateDelta: number;
}
function computePeriodSummary(
  history: Investor[], label: string, days: number,
): PeriodSummary | null {
  if (history.length === 0) return null;
  const slice = history.slice(0, Math.min(days, history.length));
  if (slice.length === 0) return null;
  const sums: Record<string, number> = {};
  for (const c of INVESTOR_COLS) sums[c.key] = 0;
  for (const d of slice) {
    for (const c of INVESTOR_COLS) {
      sums[c.key] += d[c.key] as number;
    }
  }
  // 외인비율 변화 (첫 날 vs 마지막 날)
  const rateDelta = slice.length >= 2
    ? slice[0].외국인비율 - slice[slice.length - 1].외국인비율
    : 0;
  return { label, actualDays: slice.length, sums, rateDelta };
}

function InvestorHistorySection({
  ticker, targetPrice, myAvgPrice, entryPrice, curPrice, marketCapText, todayBar, isEtf = false,
  part = "all",
}: InvestorHistoryProps & { part?: "all" | "top" | "rest" }) {
  const { data: history, isLoading } = useQuery({
    queryKey: ["investor-history-modal", ticker],
    queryFn: () => fetchInvestorHistorySafe(ticker, [200, 120, 60]),
    enabled: /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 5 * 60_000,  // 5분 (App 의 5초 폴링과 별도, 모달 캐시)
  });

  const maint = useTossMaintenance();

  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return null;

  const summaries = history
    ? SUMMARY_PERIODS.map(p => computePeriodSummary(history, p.label, p.days))
                     .filter((s): s is PeriodSummary => s !== null)
    : [];

  return (
    <section className={part === "top" ? "" : "mt-5"}>
      {/* ETF 화면에서 위로 올린 조각('가격대별 순매수' 한 줄)에는 제목을 달지 않는다 —
          아래 본 섹션에도 같은 제목이 있어 '투자자별 순매수'가 두 번 찍힌다. */}
      {part !== "top" && (
        <h3 className="text-sm font-bold text-gray-800 mb-1.5">
          📊 투자자별 순매수 (최근 {history?.length ?? 0}일)
          <span className="ml-2 text-[11px] font-normal text-gray-400">
            단위: 주 · 양수 매수 / 음수 매도 · 외인비율은 기간 시작 대비 변화
          </span>
        </h3>
      )}
      {isLoading && (
        <div className="text-xs text-gray-400 py-2">불러오는 중...</div>
      )}
      {!isLoading && (!history || history.length === 0) && !maint.active && (
        <div className="text-xs text-gray-400 py-2">데이터 없음</div>
      )}

      {/* 수급 차트 — 주가+거래량 + 외국인/기관/연기금. 점검 중엔 가격차트만 */}
      {((history && history.length > 0) || maint.active) && (
        <InvestorChartsSection ticker={ticker} history={history ?? []}
                               targetPrice={targetPrice}
                               myAvgPrice={myAvgPrice}
                               entryPrice={entryPrice}
                               curPrice={curPrice} marketCapText={marketCapText}
                               todayBar={todayBar} isEtf={isEtf} part={part} />
      )}

      {part !== "top" && history && history.length > 0 && (
        <div className="hidden lg:block border border-gray-200 rounded mt-3 overflow-x-auto">
          {/* 컬럼 폭 통일 (table-layout: fixed) — colgroup 양쪽 테이블 동일하게 적용 */}
          {(() => {
            const colgroup = (
              <colgroup>
                <col style={{ width: 130 }} />
                {INVESTOR_COLS.map(c => (
                  <col key={c.key} style={{ width: 86 }} />
                ))}
                <col style={{ width: 78 }} />
              </colgroup>
            );
            return (
              <>
                {/* 고정 영역 — 컬럼 헤더 + 5/20/60/120/200일 합계 + ▼ 일별 상세 */}
                <table className="text-[11px] tabular-nums whitespace-nowrap w-full"
                       style={{ tableLayout: "fixed" }}>
                  {colgroup}
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50">
                      <th className="px-2 py-1.5 text-left text-gray-600 font-medium">
                        일자 / 기간
                      </th>
                      {INVESTOR_COLS.map(c => (
                        <th key={c.key} className="px-2 py-1.5 text-right text-gray-600 font-medium">
                          {c.label}
                        </th>
                      ))}
                      <th className="px-2 py-1.5 text-right text-gray-600 font-medium">
                        외인비율(%)
                      </th>
                    </tr>
                    {summaries.map(s => (
                      <tr key={s.label}
                          className="border-b border-gray-200 bg-blue-50 font-bold">
                        <td className="px-2 py-1.5 text-left text-gray-800">
                          {s.label}
                          {s.actualDays < SUMMARY_PERIODS.find(p => p.label === s.label)!.days && (
                            <span className="ml-1 text-[10px] font-normal text-gray-400">
                              (실제 {s.actualDays}일)
                            </span>
                          )}
                        </td>
                        {INVESTOR_COLS.map(c => {
                          const v = s.sums[c.key];
                          return (
                            <td key={c.key} className={`px-2 py-1.5 text-right ${volColor(v)}`}>
                              {fmtVolume(v)}
                            </td>
                          );
                        })}
                        <td className={`px-2 py-1.5 text-right
                                        ${s.rateDelta > 0 ? "text-rose-600"
                                          : s.rateDelta < 0 ? "text-blue-600"
                                          : "text-gray-400"}`}>
                          {s.rateDelta === 0
                            ? "—"
                            : `${s.rateDelta > 0 ? "+" : ""}${s.rateDelta.toFixed(2)}%p`}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-b-2 border-gray-300 bg-gray-100">
                      <td colSpan={INVESTOR_COLS.length + 2}
                          className="px-2 py-0.5 text-[10px] text-gray-500">
                        ▼ 일별 상세
                      </td>
                    </tr>
                  </thead>
                </table>

                {/* 스크롤 영역 — 일별 상세 행만 (스크롤바 여기에만 표시됨) */}
                <div className="max-h-[50vh] overflow-y-auto">
                  <table className="text-[11px] tabular-nums whitespace-nowrap w-full"
                         style={{ tableLayout: "fixed" }}>
                    {colgroup}
                    <tbody>
                      {history.map(d => (
                        <tr key={d.date} className="border-b border-gray-100 hover:bg-gray-50">
                          <td className="px-2 py-1 text-left text-gray-700">{d.date}</td>
                          {INVESTOR_COLS.map(c => {
                            const v = d[c.key] as number;
                            return (
                              <td key={c.key} className={`px-2 py-1 text-right ${volColor(v)}`}>
                                {fmtVolume(v)}
                              </td>
                            );
                          })}
                          <td className="px-2 py-1 text-right text-gray-700">
                            {d.외국인비율.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </section>
  );
}

// ─── 수급 차트 모음 — 주가+거래량 (full) + 외국인/기관/연기금 (3분할) ───
// 4개 차트 모두 lightweight-charts 기반, 한 hook 으로 crosshair 동기화.
function InvestorChartsSection({
  ticker, history, targetPrice, myAvgPrice, entryPrice, curPrice, marketCapText, todayBar, isEtf = false,
  part = "all",
}: {
  ticker: string; history: Investor[];
  targetPrice?: number; myAvgPrice?: number;
  entryPrice?: number;
  curPrice?: number;
  todayBar?: TodayBar;
  marketCapText?: string;   // 시총 선 역산용 (없으면 빨간 선이 안 그려진다)
  isEtf?: boolean;   // ETF면 공시·대차·신용·CFD·프로그램 조회 생략(요청 폭주 방지)
  // ETF 화면에서 '가격대별 순매수' 줄만 위로 올리고 나머지(기간별 추이·차트)는 아래에 둔다.
  //   "top" = 그 한 줄만 / "rest" = 그 줄만 빼고 전부 / "all" = 예전 그대로(일반 종목).
  part?: "all" | "top" | "rest";
}) {
  // 배당 + 액면분할 (Yahoo 1y, KOSPI→KOSDAQ 자동 폴백). 가격은 아래 토스를 쓴다.
  const { data: priceData, isLoading: pricesLoading } = useQuery({
    queryKey: ["price-history-modal-with-events", ticker],
    queryFn: () => fetchKrPriceHistoryWithEvents(ticker, "1y"),
    enabled: /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 5 * 60_000,
  });

  // ★ 캔들은 토스로 그린다 — 카드·팝업의 현재가가 토스(NXT 통합거래)라서다.
  //   야후는 KRX 정규장만 담아, 시간외가 활발한 종목은 캔들·이평선·등락률이 서로 어긋났다
  //   (실측 유일로보틱스 09-09: 야후 66,300 vs 토스 73,900, 거래량 14배 차이).
  //   쿼리키가 PriceVolumeChart 의 이평선 소스와 같아 캐시를 공유한다 — 추가 호출 없음.
  //   덤으로 야후 1년 → 토스 450봉(약 21개월)으로 기간도 늘어난다.
  const { data: tossCandles } = useQuery({
    queryKey: ["toss-candles", ticker, "day"],
    queryFn: () => fetchTossKrCandles(ticker, "day", TOSS_CANDLE_MAX),
    enabled: /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });
  // 토스가 비면(상장 직후·조회 실패) 야후로 폴백 — 차트가 아예 안 나오는 것보다 낫다.
  const prices = (tossCandles && tossCandles.length > 0) ? tossCandles : priceData?.prices;
  const dividends = priceData?.dividends ?? [];
  const splits = priceData?.splits ?? [];

  // 공시 (Naver m.stock API, 인증 불필요)
  const { data: disclosures } = useQuery({
    queryKey: ["disclosures-modal", ticker],
    queryFn: () => fetchKrDisclosures(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,    // 30분 — 공시 변동 빈도 적음
  });

  // 공매도 (토스 API, 인증 불필요) — 일별 비율 + 비중
  const { data: shortSelling } = useQuery({
    queryKey: ["short-selling-modal", ticker],
    queryFn: () => fetchKrShortSelling(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });

  // 대차거래(securities lending) — 잠재 공매도 물량(대차잔고)
  const { data: lending } = useQuery({
    queryKey: ["lending-trading-modal", ticker],
    queryFn: () => fetchKrLendingTrading(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });
  // 신용거래(신용융자) 잔고 — 개인 빚투 과열/반대매매 지표
  const { data: credit } = useQuery({
    queryKey: ["credit-loan-modal", ticker],
    queryFn: () => fetchKrCreditLoan(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });
  // 프로그램매매 — 차익+비차익 순매수 (기관·외인 대량 수급)
  const { data: program } = useQuery({
    queryKey: ["program-trading-modal", ticker],
    queryFn: () => fetchKrProgramTrading(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });
  // CFD — 개인 레버리지(매수/매도잔고). 종목 따라 데이터 없을 수 있음 → 있을 때만 표시.
  const { data: cfd } = useQuery({
    queryKey: ["cfd-modal", ticker],
    queryFn: () => fetchKrCfd(ticker, 12),
    enabled: !isEtf && /^[\dA-Za-z]{6}$/.test(ticker),
    staleTime: 30 * 60_000,
  });

  // 시간순 정렬 + 누적 합 — useMemo 로 ref 안정화 (재렌더 시 차트 재생성 방지)
  const data = useMemo(() => [...history].reverse(), [history]);
  const dates = useMemo(() => data.map(d => d.date ?? ""), [data]);
  const dailyForeign = useMemo(() => data.map(d => d.외국인), [data]);
  const dailyInst = useMemo(() => data.map(d => d.기관), [data]);
  const dailyPension = useMemo(() => data.map(d => d.연기금), [data]);
  const dailyIndiv = useMemo(() => data.map(d => d.개인), [data]);
  const cumForeign = useMemo(() => {
    let s = 0; return data.map(d => { s += d.외국인; return s; });
  }, [data]);
  const cumInst = useMemo(() => {
    let s = 0; return data.map(d => { s += d.기관; return s; });
  }, [data]);
  const cumPension = useMemo(() => {
    let s = 0; return data.map(d => { s += d.연기금; return s; });
  }, [data]);
  const cumIndiv = useMemo(() => {
    let s = 0; return data.map(d => { s += d.개인; return s; });
  }, [data]);

  // 프로그램매매 — dates 정렬 일별/누적 순매수 (InvestorChartLight 용)
  const programByDate = useMemo(() => new Map((program ?? []).map(p => [p.date, p.totalNet])), [program]);
  const dailyProgram = useMemo(() => dates.map(d => programByDate.get(d) ?? 0), [dates, programByDate]);
  const cumProgram = useMemo(() => { let s = 0; return dailyProgram.map(v => (s += v)); }, [dailyProgram]);
  const hasProgram = useMemo(() => (program ?? []).some(p => p.totalNet !== 0), [program]);

  // 잔고 차트(BalanceTrendChart) 변환 — 대차/신용/CFD
  const lendingPoints = useMemo<BalanceTrendPoint[]>(() => (lending ?? []).map(l => ({
    date: l.date, volume: l.balanceVolume, amount: l.balanceAmount, fluctuation: l.fluctuation,
    detail: `신규 ${l.newVolume.toLocaleString()} · 상환 ${l.repayVolume.toLocaleString()}`,
  })), [lending]);
  const creditPoints = useMemo<BalanceTrendPoint[]>(() => (credit ?? []).map(c => ({
    date: c.date, volume: c.balanceVolume, rate: c.rate, fluctuation: c.fluctuation,
  })), [credit]);
  const cfdPoints = useMemo<BalanceTrendPoint[]>(() => (cfd ?? []).map(c => ({
    date: c.date, volume: c.buyBalance, rate: c.buyRate, volume2: c.sellBalance,
  })), [cfd]);

  // 가격을 history 날짜에 정렬 (4개 차트 X축 통일) — useMemo
  // 투자자 데이터 없음(토스 점검 등) → Yahoo 가격 전체 그대로 사용 (가격차트만이라도 표시)
  const alignedPrices = useMemo(() => {
    const full = prices ?? [];
    if (dates.length === 0) return full;
    const byDate = new Map(full.map(p => [p.date, p]));
    const aligned = dates
      .map(d => byDate.get(d))
      .filter((p): p is PricePoint => p != null);
    // ETF 등 투자자별 데이터가 희박하면(예: 2일치) 정렬 결과가 몇 봉으로 붕괴 → 가격 캔들은 전체 가격 사용.
    //   (CandleChartLight 는 외국인비율을 '날짜'로 매칭하므로 prices 가 많아도 안전)
    if (aligned.length < 20 && full.length > aligned.length) return full;
    return aligned;
  }, [prices, dates]);

  // 가격 차트 전용 — 오늘 캔들 보강.
  // 투자자 데이터는 하루 지연이라 alignedPrices 가 어제까지만 → 오늘 봉이 안 나옴.
  // 가격 차트는 별도 전체폭 차트이므로, 실제 OHLC(시/고/저 + 현재가=종가)로 오늘 봉을 덧붙인다.
  // OHLC 출처: Toss 실시간(todayBar) 우선 → Yahoo 오늘봉 → (둘 다 없으면) 전일종가 기반.
  const livePrices = useMemo(() => {
    const base = alignedPrices;
    if (base.length === 0 || !curPrice || curPrice <= 0) return base;
    const today = nowKstDateStr();
    const last = base[base.length - 1];
    // 오늘 봉 폴백은 '지금 쓰는 계열' 에서 찾는다 — 야후에서 찾으면 기준이 섞인다
    //   (야후=KRX 정규장 / 토스=NXT 포함). 시가·고저·거래량이 캔들과 다른 세션 값이 된다.
    const yToday = (prices ?? []).find(p => p.date === today);
    // ★ 0 은 '값 없음' 이다. 프리장이 안 열린 종목은 시가·고가·저가가 0 으로 온다.
    //   ?? 는 0 을 통과시키므로 시가 0·저가 0 짜리 캔들이 만들어져 오늘 봉이 바닥까지
    //   뚝 떨어진 모양이 됐다(정규장 시작 전에만 보이는 버그).
    const pos = (v?: number) => (v != null && v > 0 ? v : undefined);
    const open = pos(todayBar?.open) ?? pos(yToday?.open) ?? last.close;
    const hiSrc = pos(todayBar?.high) ?? pos(yToday?.high);
    const loSrc = pos(todayBar?.low) ?? pos(yToday?.low);
    const high = Math.max(hiSrc ?? curPrice, curPrice, open);
    const low = Math.min(loSrc ?? curPrice, curPrice, open);
    const todayCandle: PricePoint = {
      date: today, open, high, low, close: curPrice, volume: yToday?.volume ?? 0,
    };
    // 이미 오늘 봉이 정렬에 포함(투자자 데이터 따라잡음)이면 교체, 아니면 덧붙임
    return last.date === today
      ? [...base.slice(0, -1), todayCandle]
      : [...base, todayCandle];
  }, [alignedPrices, curPrice, todayBar, prices]);

  // 4 차트 crosshair sync — 가격차트는 range 마스터(broadcast·receive 거부), 수급 패널은 팔로워(receive only).
  //   ETF 등 일부 패널(공매도/대차/신용/CFD)이 2일치만 있어 fitContent 로 좁은 시간범위를 전파하면
  //   가격차트(전체 일봉)가 그 2일로 클램프되던 버그 → 패널이 broadcast 안 하므로 가격차트를 클램프 못 함.
  //   crosshair(hover) 동기화는 그대로 유지, 줌은 가격차트가 주도(패널 따라옴).
  const registerSync = useCrosshairSync();
  const registerPriceSync = useCallback<SyncRegistrar>(
    (c, a, h) => registerSync(c, a, h, { rangeReceive: false }), [registerSync]);
  const registerPanelSync = useCallback<SyncRegistrar>(
    (c, a, h) => registerSync(c, a, h, { rangeBroadcast: false }), [registerSync]);

  const hasInvestor = history.length >= 2;
  if (!hasInvestor && alignedPrices.length < 2) return null;

  return (
    <div className="space-y-2 mt-2">
      {part !== "rest" && (
      <>
      {/* 0-a. 가격 축 한 줄 — 가격대별 순매수 | 외국인 지분율·시가총액 + 상대수익률.
              아래가 시간 축(년·월·주봉 → 일봉 주가)이라, 같은 종목을 가격 축 → 시간 축
              순서로 잇달아 보게 둔다. 데이터는 이 섹션이 이미 받은 200일치(data)를 쓴다. */}
      {/* 60 : 40 — 막대 12칸이 들어가는 왼쪽이 넓어야 가격대가 읽힌다.
          ⚠️ JSX 주석은 `&& (` 바로 안에 못 온다. 그 자리는 '식 하나' 라 주석 + 엘리먼트 둘이 되면
             문법 오류다(실제로 이 자리에서 냈다) → 조건문 위로 뺀다. */}
      {data.length >= 5 && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 items-start">
          {/* ETF 는 오른쪽 40%(외국인 지분율·상대수익률)를 안 그린다 → 그 칸이 통째로 빈다.
              옆이 없으면 5칸을 다 쓴다. */}
          <section className={`min-w-0 border border-gray-200 rounded-lg p-2
                               ${isEtf ? "lg:col-span-5" : "lg:col-span-3"}`}>
            <div className="text-[11px] font-bold text-gray-700">
              🧱 가격대별 순매수
              <span className="ml-1 font-normal text-[10px] text-gray-400">어느 가격대에서 사고 팔았나</span>
            </div>
            <InvestorPriceProfile history={data} curPrice={curPrice} />
          </section>
          {/* ETF 는 외국인 지분율·상대수익률을 내지 않는다(원래 규칙) */}
          {!isEtf && (
            <div className="min-w-0 lg:col-span-2 space-y-3">
              <StockOverviewCharts bare ticker={ticker}
                                   marketCapText={marketCapText} price={curPrice} />
            </div>
          )}
        </div>
      )}
      </>
      )}
      {part === "top" ? null : <>
      {/* 0. 기간별 추이 멀티 sparkline — 1주~MAX (상장 짧으면 자동 숨김) */}
      <PriceMultiSparks ticker={ticker} />
      {/* 1. 주가 — 전체 폭 (외국인비율 % + 목표가/평단가 가로선) */}
      {livePrices.length > 1 ? (
        <PriceVolumeChart prices={livePrices} investors={data}
                          targetPrice={targetPrice} myAvgPrice={myAvgPrice} entryPrice={entryPrice}
                          dividends={dividends} splits={splits}
                          disclosures={disclosures} ticker={ticker}
                          onReady={registerPriceSync} />
      ) : (
        <div className="text-xs text-gray-400 p-2 border border-gray-200 rounded">
          {pricesLoading ? "주가 로딩 중..." : "주가 데이터 없음 (Yahoo 미수록)"}
        </div>
      )}
      {/* 수급별 평균 매수단가 — 차트에 겹치지 않고 표로 */}
      {hasInvestor && <FlowCostTable investors={data} curPrice={curPrice} />}
      {/* 투자 유형별 — ① 순매수 행(외국인/기관계/연기금/개인/프로그램) ② 잔고·압력 행(공매도/대차/신용/CFD) */}
      {hasInvestor ? (
        <Suspense fallback={<div className="h-[220px]" />}>
          {/* ① 순매수 (일별+누적) */}
          <div className={`grid grid-cols-1 md:grid-cols-2 ${hasProgram ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-2`}>
            <InvestorChartLight
              label="외국인"
              daily={dailyForeign} cumulative={cumForeign} dates={dates}
              barColor="#ddd6fe" cumColor="#6d28d9"
              onReady={registerPanelSync}
            />
            <InvestorChartLight
              label="기관계"
              daily={dailyInst} cumulative={cumInst} dates={dates}
              barColor="#bbf7d0" cumColor="#047857"
              onReady={registerPanelSync}
            />
            <InvestorChartLight
              label="연기금"
              daily={dailyPension} cumulative={cumPension} dates={dates}
              barColor="#fed7aa" cumColor="#c2410c"
              onReady={registerPanelSync}
            />
            {/* 개인 — 빈 넷째 칸에(사용자 요청 2026-10-22). 장중엔 토스가 개인을 0 으로 줘 오늘 막대는 장 마감 뒤에 찬다 */}
            <InvestorChartLight
              label="개인"
              daily={dailyIndiv} cumulative={cumIndiv} dates={dates}
              barColor="#fecdd3" cumColor="#be123c"
              onReady={registerPanelSync}
            />
            {hasProgram && (
              <InvestorChartLight
                label="프로그램"
                daily={dailyProgram} cumulative={cumProgram} dates={dates}
                barColor="#bae6fd" cumColor="#0369a1"
                onReady={registerPanelSync}
              />
            )}
          </div>
          {/* ② 잔고·압력 (공매도 비율 / 대차·신용·CFD 잔고 추세) */}
          {((shortSelling && shortSelling.length > 0) || lendingPoints.length > 0
            || creditPoints.length > 0 || cfdPoints.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 mt-2">
              {shortSelling && shortSelling.length > 0 && (
                <ShortSellingChart
                  shortSelling={shortSelling}
                  dates={dates}
                  desc={<>일별 공매도 수량(주)과 20일 평균. <b style={{ color: "#2563eb" }}>평균 우상향 = 공매도 증가(하락 베팅 강화)</b>.</>}
                  onReady={registerPanelSync}
                />
              )}
              {lendingPoints.length > 0 && (
                <BalanceTrendChart title="대차잔고" color="#7c3aed" upIsBad
                  desc={<>빌려간 주식 잔고 = 잠재적 공매도 물량. <b style={{ color: "#2563eb" }}>증가=숏 빌드업(경계)</b>, <b style={{ color: "#dc2626" }}>감소=상환·숏커버(반등)</b>.</>}
                  points={lendingPoints} dates={dates} onReady={registerPanelSync} />
              )}
              {creditPoints.length > 0 && (
                <BalanceTrendChart title="신용잔고" color="#ea580c" upIsBad
                  desc={<>개인이 빚내서 산 신용융자 잔고. <b style={{ color: "#d97706" }}>증가=과열(반대매매 리스크)</b>, <b style={{ color: "#2563eb" }}>급감=반대매매(투매)</b>.</>}
                  points={creditPoints} dates={dates} onReady={registerPanelSync} />
              )}
              {cfdPoints.length > 0 && (
                <BalanceTrendChart title="CFD 매수" color="#0d9488" title2="매도" color2="#e11d48"
                  desc={<>개인 레버리지(CFD) 잔고. <b style={{ color: "#0d9488" }}>매수=롱</b>, <b style={{ color: "#e11d48" }}>매도=숏</b> 포지션. 한쪽이 급증하면 방향성 베팅 쏠림.</>}
                  points={cfdPoints} dates={dates} onReady={registerPanelSync} />
              )}
            </div>
          )}
        </Suspense>
      ) : (
        <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          🚧 토스 점검 중 — 투자자 수급(외국인/기관/연기금)·공매도는 복구 후 표시됩니다. 가격 차트만 우선 표시.
        </div>
      )}
      </>}
    </div>
  );
}

// ─── 1) 주가 + 거래량 + 외국인비율(%) + 목표가/평단가 가로선 ─────
type ChartMode = "line" | "candle";
const CHART_MODE_KEY = "price_chart_mode";
// 기본값은 캔들·이평·공시·대금·수급단가 ON, 볼린저 OFF(사용자 결정 2026-10-23 — 저장된 선택이 있으면 그대로)
function loadChartMode(): ChartMode {
  try { return localStorage.getItem(CHART_MODE_KEY) === "line" ? "line" : "candle"; }
  catch { return "candle"; }
}
function saveChartMode(m: ChartMode): void {
  try { localStorage.setItem(CHART_MODE_KEY, m); } catch { /* noop */ }
}

const DISC_TOGGLE_KEY = "price_chart_disclosures";
function loadDiscToggle(): boolean {
  try { return localStorage.getItem(DISC_TOGGLE_KEY) !== "off"; }    // 기본 ON
  catch { return true; }
}
function saveDiscToggle(on: boolean): void {
  try { localStorage.setItem(DISC_TOGGLE_KEY, on ? "on" : "off"); } catch { /* noop */ }
}

// 보조지표 토글 — 이평선 / 볼린저밴드(20, 2σ). 둘 다 기본 OFF.
function loadOnOff(key: string, def = false): boolean {
  try { const v = localStorage.getItem(key); return v === null ? def : v === "on"; }
  catch { return def; }
}
function saveOnOff(key: string, on: boolean): void {
  try { localStorage.setItem(key, on ? "on" : "off"); } catch { /* noop */ }
}
const MA_TOGGLE_KEY = "price_chart_ma";
const BB_TOGGLE_KEY = "price_chart_bb";

// 내 거래 마커 — 기본 ON (거래로그가 있는 종목에서 바로 보이는 게 기대 동작).
// loadOnOff 는 기본 OFF 라 별도 로더를 쓴다.
const TRADES_TOGGLE_KEY = "price_chart_trades";
const BURST_TOGGLE_KEY = "price_chart_burst";   // 거래대금 급증일 거래량 막대 강조 (기본 OFF)
const FLOW_TOGGLE_KEY = "price_chart_flow_cost";   // 수급별 평균 매수단가 가로선 (기본 ON)
function loadTradesToggle(): boolean {
  try { return localStorage.getItem(TRADES_TOGGLE_KEY) !== "off"; }
  catch { return true; }
}

// 이평선 기간 — 사용자가 직접 입력. 원문 문자열을 저장해 편집 중 커서/중간상태를 보존한다.
const MA_PERIODS_KEY = "price_chart_ma_periods";
const MA_DEFAULT_INPUT = MA_DEFAULT_PERIODS.join(", ");
function loadMaInput(): string {
  try { return localStorage.getItem(MA_PERIODS_KEY) ?? MA_DEFAULT_INPUT; }
  catch { return MA_DEFAULT_INPUT; }
}
function saveMaInput(raw: string): void {
  try { localStorage.setItem(MA_PERIODS_KEY, raw); } catch { /* noop */ }
}

// 이평 배열 확인용 프리셋 — 누르면 이평 입력이 20, 60, 120 으로 바뀐다(정배열 판정 기간과 일치).
// 주가 차트는 일봉 전용 — 주/월봉 추세는 위쪽 '기간별 추이'(PriceMultiSparks) 에서 본다.
// (가격 차트는 crosshair range 마스터라 여기서 월봉 25년 범위를 뿌리면 일별 수급 패널이 눌린다)
const MA_TREND_INPUT = MA_TREND_PERIODS.join(", ");


function PriceVolumeChart({
  prices, investors, targetPrice, myAvgPrice, entryPrice, dividends, splits, disclosures, ticker, onReady,
}: {
  prices: PricePoint[]; investors: Investor[];
  targetPrice?: number; myAvgPrice?: number;
  entryPrice?: number;
  dividends?: DividendEvent[];
  splits?: SplitEvent[];
  disclosures?: DartDisclosure[];
  ticker?: string;
  onReady?: SyncRegistrar;
}) {
  const [mode, setMode] = useState<ChartMode>(loadChartMode);
  const setModePersist = (m: ChartMode) => { setMode(m); saveChartMode(m); };
  const [showDisc, setShowDisc] = useState<boolean>(loadDiscToggle);
  const toggleDisc = () => { const v = !showDisc; setShowDisc(v); saveDiscToggle(v); };
  const [showMA, setShowMA] = useState<boolean>(() => loadOnOff(MA_TOGGLE_KEY, true));
  const toggleMA = () => { const v = !showMA; setShowMA(v); saveOnOff(MA_TOGGLE_KEY, v); };
  const [showBB, setShowBB] = useState<boolean>(() => loadOnOff(BB_TOGGLE_KEY));
  const toggleBB = () => { const v = !showBB; setShowBB(v); saveOnOff(BB_TOGGLE_KEY, v); };
  const [maInput, setMaInput] = useState<string>(loadMaInput);
  const setMaInputPersist = (raw: string) => { setMaInput(raw); saveMaInput(raw); };
  const [showTrades, setShowTrades] = useState<boolean>(loadTradesToggle);
  const toggleTrades = () => { const v = !showTrades; setShowTrades(v); saveOnOff(TRADES_TOGGLE_KEY, v); };
  // 거래대금 급증일 강조 — 기준은 가치표 탭과 공유(localStorage). OFF 면 강조 없음.
  const [showBurst, setShowBurst] = useState<boolean>(() => loadOnOff(BURST_TOGGLE_KEY, true));
  const toggleBurst = () => { const v = !showBurst; setShowBurst(v); saveOnOff(BURST_TOGGLE_KEY, v); };
  const [burstLevel, setBurstLevel] = useState<BurstLevel>(loadBurstLevel);
  // 수급별 평균 매수단가 가로선 — 외국인·기관(금투 제외)·연기금. 기본 ON, 끄면 기억.
  const [showFlow, setShowFlow] = useState<boolean>(() => { try { return localStorage.getItem(FLOW_TOGGLE_KEY) !== "off"; } catch { return true; } });
  const toggleFlow = () => { const v = !showFlow; setShowFlow(v); saveOnOff(FLOW_TOGGLE_KEY, v); };
  const flowLines = useMemo(() => !showFlow ? undefined : FLOW_GROUPS.flatMap(g => {
    const p = computeFlowProfile(investors, g);
    return p?.avgBuy ? [{ price: p.avgBuy, color: FLOW_GROUP_COLOR[g], label: g === "외국인" ? "외인" : g }] : [];
  }), [showFlow, investors]);
  const cycleBurstLevel = () => {
    const next = BURST_LEVELS[(BURST_LEVELS.indexOf(burstLevel) + 1) % BURST_LEVELS.length];
    setBurstLevel(next); saveBurstLevel(next);
  };
  // 내 거래 마커 — Dexie 로컬 조회라 가볍다. 모달 열 때마다 최신화 (매수/매도 직후 반영).
  const { data: myTrades } = useQuery({
    queryKey: ["trade-markers", ticker],
    queryFn: () => getTradesForTicker(ticker!),
    enabled: !!ticker,
    staleTime: 0,
  });
  const tradeMarkers = useMemo(
    () => (showTrades && myTrades ? aggregateTradeMarkers(myTrades) : []),
    [showTrades, myTrades],
  );
  // 차트 effect 의 dep — 파싱 결과가 같으면 같은 배열 identity 를 유지해야 재생성이 안 일어난다.
  const maKey = showMA ? parseMaPeriods(maInput).join(",") : "";
  const maPeriods = useMemo(
    () => (maKey ? maKey.split(",").map(Number) : []),
    [maKey],
  );

  // 보조지표 계산용 장기 일봉 — 화면에 그리는 구간은 투자자 데이터 날짜에 맞춘 약 200봉이라
  //   그것만으로 MA120 을 계산하면 오른쪽 80봉에만 선이 그려진다(왼쪽은 워밍업).
  //   토스 450봉(약 21개월)으로 계산해 화면 구간으로 잘라 쓰면 왼쪽 끝까지 채워진다.
  //   쿼리키는 가치표의 '일추세' 열과 동일 → 캐시 공유(추가 호출 없음) + 같은 값으로 판정.
  const { data: maSource } = useQuery({
    queryKey: ["toss-candles", ticker, "day"],
    queryFn: () => fetchTossKrCandles(ticker!, "day", TOSS_CANDLE_MAX),
    enabled: !!ticker,
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });

  // 이평 배열 판정 — 일봉 20/60/120일 기준. 이평선 입력값과 무관하게 항상
  //   MA_TREND_PERIODS 로 계산해 가치표의 '일추세' 열과 같은 값을 쓴다.
  const trend = useMemo(() => computeMaTrend(maSource ?? prices), [maSource, prices]);

  const N = prices.length;
  if (N < 2) return null;

  // 헤더용 — 마지막 가격, 기간 추세 색, 마지막 외인비율
  const last = prices[N - 1];
  const first = prices[0];
  const color = last.close >= first.close ? "#dc2626" : "#2563eb";
  const ratioColor = "#7c3aed";
  const lastRatio = [...investors]
    .reverse()
    .find(inv => inv.외국인비율 > 0)?.외국인비율;

  return (
    <div className="border border-gray-200 rounded p-2 bg-white">
      <div className="flex items-baseline gap-2 text-xs mb-1 flex-wrap">
        <span className="font-bold" style={{ color }}>주가</span>
        <span className="tabular-nums font-bold" style={{ color }}>
          {last.close.toLocaleString()}원
        </span>
        {/* 이평 배열 — 일봉 기준. 봉이 120개 미만이면 아예 표시하지 않는다. */}
        {trend && (
          <span className={`px-1 py-0.5 text-[10px] ${MA_TREND_CLASS[trend.state]}`}
                title={maTrendTooltip(trend, "일봉 이평 배열", "일")}>
            {MA_TREND_LABEL[trend.state]}
            <span className="ml-0.5 opacity-70">{MA_TREND_PERIODS.join("·")}일</span>
          </span>
        )}
        {lastRatio !== undefined && (
          <span className="flex items-center gap-1 ml-2">
            <span className="inline-block w-3 h-0.5"
                  style={{ background: ratioColor }}></span>
            <span style={{ color: ratioColor }} className="font-medium">외국인 지분율</span>
            <span className="tabular-nums" style={{ color: ratioColor }}>
              {lastRatio.toFixed(2)}%
            </span>
          </span>
        )}
        {targetPrice && targetPrice > 0 && (() => {
          // 목표까지 % — 컨센서스 섹션과 동일 공식: (target - current) / current
          // 양수: 목표가 위 (남음), 음수: 목표 초과
          const pct = ((targetPrice - last.close) / last.close) * 100;
          return (
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 border-t border-dashed border-amber-500"></span>
              <span className="text-amber-600 font-medium">목표</span>
              <span className="tabular-nums text-gray-700">
                {targetPrice.toLocaleString()}
              </span>
              <span className={`tabular-nums ${signColor(pct)}`}>
                ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
              </span>
            </span>
          );
        })()}
        {myAvgPrice && myAvgPrice > 0 && (() => {
          // 평단가 대비 수익률 — (current - myAvg) / myAvg
          // 양수: 수익, 음수: 손실 (한국식 빨강=수익 / 파랑=손실)
          const pct = ((last.close - myAvgPrice) / myAvgPrice) * 100;
          return (
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 border-t border-dashed border-emerald-500"></span>
              <span className="text-emerald-600 font-medium">내평단</span>
              <span className="tabular-nums text-gray-700">
                {Math.round(myAvgPrice).toLocaleString()}
              </span>
              <span className={`tabular-nums ${signColor(pct)}`}>
                ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
              </span>
            </span>
          );
        })()}
        {showMA && (
          <span className="flex items-center gap-1.5">
            {maPeriods.map((p, i) => (
              <span key={p} className="flex items-center gap-0.5">
                <span className="inline-block w-3 h-0.5" style={{ background: maColor(i) }}></span>
                <span style={{ color: maColor(i) }} className="font-medium">MA{p}</span>
              </span>
            ))}
            <input value={maInput}
                   onChange={e => setMaInputPersist(e.target.value)}
                   onBlur={() => setMaInputPersist(
                     parseMaPeriods(maInput).join(", ") || MA_DEFAULT_INPUT)}
                   placeholder={MA_DEFAULT_INPUT}
                   title={`쉼표로 구분해 입력 (1~${MA_MAX_PERIOD}일, 최대 ${MA_MAX_LINES}개)`}
                   className="w-20 px-1 py-0 rounded border border-gray-200 text-[10px] tabular-nums
                              text-gray-600 focus:outline-none focus:border-cyan-400" />
            {/* 배열 판정과 같은 기간으로 맞추는 프리셋 — 판정 근거를 눈으로 확인할 때 */}
            {maInput.trim() !== MA_TREND_INPUT && (
              <button onClick={() => setMaInputPersist(MA_TREND_INPUT)}
                      title={`이평선을 배열 판정과 같은 ${MA_TREND_INPUT} 로 맞춥니다`}
                      className="px-1 py-0 rounded text-[10px] font-medium border
                                 text-gray-400 border-gray-200 hover:bg-gray-100">
                {MA_TREND_INPUT.replace(/, /g, "·")}
              </button>
            )}
          </span>
        )}
        <span className="ml-auto inline-flex items-center gap-1">
          {/* 이동평균선 토글 — 기간은 켰을 때 나오는 입력칸에서 조정 */}
          <button onClick={toggleMA}
                  title={showMA ? "이평선 숨기기" : `이평선 보이기 (${MA_DEFAULT_INPUT}일)`}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    showMA
                      ? "bg-cyan-100 text-cyan-700 border-cyan-300"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            📈 이평 {showMA ? "ON" : "OFF"}
          </button>
          {/* 볼린저밴드 (20, 2σ) 토글 */}
          <button onClick={toggleBB}
                  title={showBB ? "볼린저밴드 숨기기" : "볼린저밴드 보이기 (20일, 2σ)"}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    showBB
                      ? "bg-slate-200 text-slate-700 border-slate-400"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            〰 볼린저 {showBB ? "ON" : "OFF"}
          </button>
          {/* 공시 마커 표시 토글 */}
          <button onClick={toggleDisc}
                  title={showDisc ? "공시 마커 숨기기" : "공시 마커 보이기"}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    showDisc
                      ? "bg-orange-100 text-orange-700 border-orange-300"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            📋 공시 {showDisc ? "ON" : "OFF"}
          </button>
          {/* 내 매수/매도 마커 토글 — 거래기록이 있는 종목에서만 의미 있음 */}
          {(myTrades?.length ?? 0) > 0 && (
            <button onClick={toggleTrades}
                    title={showTrades ? "내 매수/매도 표시 숨기기" : "내 매수/매도 표시 보이기"}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                      showTrades
                        ? "bg-amber-100 text-amber-700 border-amber-300"
                        : "text-gray-400 border-gray-200 hover:bg-gray-100"
                    }`}>
              ▲▼ 내거래 {showTrades ? "ON" : "OFF"}
            </button>
          )}
          {/* 거래대금 급증일 강조 — 켜면 기준 버튼이 따라 나오고, 눌러서 기준 순환 */}
          <button onClick={toggleBurst}
                  title={showBurst
                    ? "거래대금 터진 날 강조 끄기"
                    : "양봉이면서 거래대금이 기준을 넘은 날의 거래량 막대를 진하게 표시"}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    showBurst
                      ? "bg-purple-100 text-purple-700 border-purple-300"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            💥 대금 {showBurst ? "ON" : "OFF"}
          </button>
          {showBurst && (
            <button onClick={cycleBurstLevel}
                    title="기준 금액 바꾸기 (가치표 탭과 공유)"
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold border
                               bg-purple-600 text-white border-purple-700">
              {burstLevel.toLocaleString()}억
            </button>
          )}
          {/* 수급별 평균 매수단가 가로선 토글 */}
          <button onClick={toggleFlow}
                  title={showFlow ? "수급별 평균 매수단가 선 숨기기" : "외국인·기관(금투 제외)·연기금 평균 매수단가를 가로선으로 (아래 표와 같은 값)"}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    showFlow
                      ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            💰 수급단가 {showFlow ? "ON" : "OFF"}
          </button>
          {/* 캔들 모드 토글 — OFF=라인, ON=캔들 */}
          <button onClick={() => setModePersist(mode === "candle" ? "line" : "candle")}
                  title={mode === "candle" ? "라인 차트로" : "캔들 차트로"}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                    mode === "candle"
                      ? "bg-amber-100 text-amber-700 border-amber-300"
                      : "text-gray-400 border-gray-200 hover:bg-gray-100"
                  }`}>
            🕯 캔들 {mode === "candle" ? "ON" : "OFF"}
          </button>
        </span>
      </div>
      <Suspense fallback={
        <div className="w-full h-[300px] lg:h-[520px] flex items-center justify-center text-xs text-gray-400">
          차트 로딩 중...
        </div>
      }>
        <CandleChartLight prices={prices} maPrices={maSource} investors={investors} mode={mode}
                          maPeriods={maPeriods} showBB={showBB}
                          targetPrice={targetPrice} myAvgPrice={myAvgPrice} entryPrice={entryPrice}
                          dividends={dividends} splits={splits}
                          disclosures={showDisc ? disclosures : []}
                          flowLines={flowLines}
                          tradeMarkers={tradeMarkers}
                          burstThreshold={showBurst ? burstThresholdWon(burstLevel) : undefined}
                          ticker={ticker}
                          onReady={onReady} />
      </Suspense>
    </div>
  );
}

