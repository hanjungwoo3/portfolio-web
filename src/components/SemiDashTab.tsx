// 💾 반도체 한눈에 — 현물·선물·옵션 수급과 삼성전자·SK하이닉스 실시간 체결을 **스크롤 없이 한 화면**에(2026-10-21 사용자 요청).
//   "실시간으로 어떻게 들어오는지 보면서 매수/매도 타이밍을 잡고 싶다" — 그래서 가운데가 **종목 체결 흐름**(5초)이다.
//   갱신 주기·지연이 소스마다 달라 칸마다 적어 둔다:
//     · 종목 체결(토스 ticks) 5초 — 화면을 켠 동안만 쌓인다(과거 체결 API 없음)
//     · 코스피 투자자(네이버) 1분 / 선물 투자자(네이버) **20분 지연** / 선물 시세·옵션(한경) 실시간
//   시세 카드는 지수 탭과 같은 쿼리키(yahoo-batch)라 캐시를 나눠 쓴다.
//   신호 줄은 **숫자로 확인되는 사실만** — 매수·매도 추천 문장은 쓰지 않는다.
import { openExtensionOptions } from "../lib/extensionProxy";
import { OptLevelLine, optTone } from "./OptLevelLine";
import { KrStockOptions } from "./KrStockOptions";
import { useStockOptionList } from "../lib/krStockOptions";
import { summarizeOptions } from "../lib/usOptions";
import { readInvTape, recordInv, kstDate, OPT_TAPE_CODE, OPT_GROSS_CALL, OPT_GROSS_PUT, type InvPt } from "../lib/invTape";
import { krRegStart, krRegEnd, krSchedule, isKrAfterWindow, isMarketOpen } from "../lib/format";
import { fetchKrRegularPrices, buildTwoDaySeries, KR_REGULAR_AXIS } from "../lib/api";
import { usRegExtOf, comboPct } from "../lib/avgMarket";
import { US_SEMI_MORE, KR_SEMI_CHIPS, usWeekendClosedNow } from "../lib/usTickFlow";
import { openForeignStockInfo } from "../lib/foreignInfo";
import { fmtEok } from "../lib/eokFmt";
import { fetchKisFutQuote, fetchKisFutDay, hasStockFutures, kisFutAvailable, fetchKisViToday, fetchKisKospi200Options, fetchKisInvestorEstimate, fetchKisK200OptInvestor, fetchKisIndexMinute, type KisOptionSummary, type KisOptInvestor } from "../lib/kisFutures";
import { ForeignFuturesPanel } from "./ForeignFuturesPanel";
import { MarketPressureCard } from "./MarketPressureCard";
import { loadProgTape, loadProgTapePrev, progStatus, PROG_CODES, TAPE_EVENT, type ProgPt } from "../lib/futuresTape";
import { ValueupTags } from "./ValueupTags";
import { kisWsAvailable, kisWsLive, kisWsStatus } from "../lib/kisWs";
import { futFlow, onFut, watchFut, type FutMinute } from "../lib/futFlow";
import { useValueupTags } from "../lib/valueupTags";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fetchKisCredit } from "../lib/kisCredit";
import { signalsAt, SIGNAL_PLAIN, type Bar, type SignalKind } from "../lib/scalpSignals";
import { BacktestBox } from "./BacktestBox";
import { copyNodeImage } from "../lib/copyImage";
import { openGoogleAi, aiNowStamp } from "../lib/googleAi";
import { isKisLinkOn } from "../lib/broker";
import type { Investor } from "../types";
import { getDimSleepingEnabled } from "../lib/proxyConfig";
import { useQuery, useQueries } from "@tanstack/react-query";
import { fetchUpDown, type UpDown } from "../lib/upDown";
import { basisHint } from "../lib/basisHint";
import { useChartRange, historyRange, trimByRange } from "../lib/chartRange";
import {
  fetchYahooBatch, fetchYahooSparkDay, fetchKrIntradayInvestorFlow, fetchInvestorHistory,
  fetchKrFuturesLive, fetchKrFuturesMinute, fetchTossPrices, fetchYasunNightFutures, fetchDaumIndexToday, fetchDashboardChart, fetchTossDayStrength, fetchKospi200OptionSummary, fetchHlXyzPerps, fetchKrPriceHistory,
  type UsIndex, type IntradayFlow, type HlPerp, type DayStrength, type DaySeries,
  fetchHeatmapPreferServer, fetchKrShortSelling,
} from "../lib/api";
import { ShortRatioBox } from "./ShortRatioBox";
import { lsLastFail } from "../lib/lsGuard";
import { openExternal } from "../lib/toss";
import { INTRADAY_SERIES, type IntradayKey } from "../lib/intradayInvestor";
import { allYahooSymbols } from "../lib/usMarketData";
import { useAdaptiveRefreshMs } from "../lib/proxyStatus";
import { openStockInfo } from "../lib/tickPopup";
import { OrderBookBox, BrokerBox, ProgramInvestorBox, FeedBox, CommunityPane, useStockLiveSignals } from "./StockPopupRow";
import { useTickFlow, strength, netAmt, bigThreshold, wonStep, type TickFlow } from "../lib/useTickFlow";
import { Sparkline } from "./Sparkline";
import { KrDaySparkline } from "./KrDaySparkline";
import { BuySellBars, joEok } from "./BuySellBars";
import { OptHl } from "./OptReadBox";
import { optRead } from "../lib/optRead";

const STOCKS = [{ code: "005930", name: "삼성전자" }, { code: "000660", name: "SK하이닉스" }] as const;
// 시장 대표 ETF 카드(반도체 탭 첫 줄, 사용자 요청 2026-10-23) — 현물 지수 옆에서 ETF 수급·괴리를 같이 본다
const ETFS = [{ code: "069500", name: "KODEX 200" }, { code: "229200", name: "KODEX 코스닥150" }] as const;
const SPARK = ["^KS11", "^KQ11", "KRW=X"];   // 야후 spark 1콜(어제+오늘 5분봉) — 환율은 종목정보 팝업 위 줄
const FLOW_MS = 60_000;
const US_ROW = ["MU", "NVDA", "SKHY", "SNDK", "AMD", "ANT"];
// 반도체 칸 이름 — SKHY 는 나스닥 ADR 이라 한국 주식으로 오해하지 않게(사용자 2026-12-03 "SK하이닉스 ADR 아냐?")
const US_ROW_NAME: Record<string, string> = { SKHY: "하이닉스ADR" };   // + 앤트로픽(AI 모델 — HBM·GPU 수요 쪽 신호, 사용자 2026-11-19)
const MEM_ROW = ["DRAMIDX=ML", "DDR5=ML", "DDR4=ML", "NAND=ML", "DRAM"];   // DRAM ETF 는 메모리 현물 줄로(사용자 2026-11-12) — 장 밖이면 애프터 %(정규)
// 메모리 칸 이름은 짧게 — 칸 제목이 '메모리'라 앞말은 뺀다(사용자 2026-12-03 "메모리 이름을 줄이자")
const MEM_NAME: Record<string, string> = { "DRAMIDX=ML": "D램지수", "DDR5=ML": "DDR5", "DDR4=ML": "DDR4", "NAND=ML": "NAND", DRAM: "ETF" };
const PERPS = [["SKHY", "하이닉스선물"], ["SMSN", "삼성"], ["MU", "마이크론"], ["NVDA", "엔비디아"], ["TSM", "TSMC"], ["KR200", "코스피200"]] as const;

const upColor = (v: number) => (v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500");
const up = upColor;
const sgn = (v: number, d = 2) => `${v > 0 ? "+" : ""}${v.toFixed(d)}`;
const fmtP = (v: number) => (v >= 1000 ? Math.round(v).toLocaleString() : v >= 100 ? v.toFixed(1) : v.toFixed(2));
// 축 눈금 — 1·2·5 단위로 n 개쯤
const niceTicks = (lo: number, hi: number, n: number) => {
  if (!(hi > lo)) return [];
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
};
const AX_L = 38, AX_R = 38;   // 수급 칸 왼쪽(순매수)·오른쪽(지수) 축 폭(px) — 증시 탭과 같은 배치(사용자 2026-10-29)
const eok = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString()}`;
// 순매수 금액을 말로 — "순매수 −29억" 을 매수로 읽는 일이 있어(사용자 혼동 2026-10-21) 음수면 '순매도'로 쓴다
// 선 끝 꼬리표 숫자 — "누적 -213억"(매도 파랑·매수 빨강, 사용자 2026-11-05). 주황·보라 바탕 위라 숫자만 흰 칸에
// 금액 글자 — 1억 이상은 억(10억 밑은 소수 한 자리), 1억 미만은 만원·원(사용자 2026-11-05 "1억 미만은 원으로" — 작은 종목이 '-0억'으로 보였다)
const wonAmt = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e8) return `${(a < 1e9 ? Math.round(a / 1e7) / 10 : Math.round(a / 1e8)).toLocaleString()}억`;
  if (a >= 1e4) return `${Math.round(a / 1e4).toLocaleString()}만원`;
  return `${Math.round(a).toLocaleString()}원`;
};
const wonSigned = (v: number) => `${Math.round(v) > 0 ? "+" : Math.round(v) < 0 ? "-" : ""}${wonAmt(v)}`;
const EndNum = ({ won }: { won: number }) => {
  const e = Math.round(won);
  return <span className={`ml-1 px-0.5 rounded-[2px] bg-white ${e > 0 ? "text-rose-600" : e < 0 ? "text-blue-600" : "text-gray-600"}`}>{wonSigned(won)}</span>;
};
const netWord = (won: number) => `${won >= 0 ? "순매수" : "순매도"} ${wonAmt(won)}`;
const sideWord = (st: number) => (st >= 120 ? "매수 우위" : st <= 80 ? "매도 우위" : "팽팽");

// stocks — 종목 칸. 기본 삼성전자·SK하이닉스. ⚡ 종목 체결 팝업은 같은 화면을 **한 종목**으로 띄운다(사용자 요청 2026-10-22)
// 📷AI — 아래 수급 화면을 그림으로 클립보드에 복사하고 구글 AI 를 연다(붙여넣기 Cmd/Ctrl+V). 시험 단계(사용자 2026-11-05)
function ShotAiButton({ target, prompt }: { target: React.RefObject<HTMLDivElement | null>; prompt: () => string }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span data-noshot className="ml-auto order-last inline-flex items-center gap-1.5 whitespace-nowrap">
      {msg && <span className="text-[11px] text-gray-500">{msg}</span>}
      <button type="button" title="이 줄부터 맨 아래 외국인 선물 그래프까지(현물·선물·코스닥 수급, 옵션, 시장 신호, 외국인 선물 — 위쪽 실시간 체결은 빠짐)를 그림으로 복사하고 구글 AI 를 엽니다. 열린 창에서 Cmd+V(윈도우 Ctrl+V)로 붙여넣으세요"
              onClick={() => {
                const el = target.current; if (!el) return;
                setMsg("그림 만드는 중…");
                void copyNodeImage(el).then(r => {
                  if (r.ok) { setMsg(r.via === "file" ? `클립보드가 막혀 그림 파일로 받았습니다 — AI 창에 끌어다 놓으세요` : `복사됨(${Math.round(r.bytes / 1024)}KB · ${(r.ms / 1000).toFixed(1)}초) — AI 창에서 붙여넣기`); openGoogleAi(prompt()); }
                  else setMsg(`복사 실패: ${r.reason}`);
                });
              }}
              className="px-1.5 rounded border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold leading-[20px]">📷 AI</button>
    </span>
  );
}

export function SemiDashTab({ stocks = STOCKS, popup }: { stocks?: readonly { code: string; name: string }[]; popup?: boolean } = {}) {
  const yahooSymbols = allYahooSymbols();
  const REFRESH_MS = useAdaptiveRefreshMs(5_000);
  // 그래프 기간(헤더) — 24시간이 아니면 카드 배경을 일봉으로(사용자 2026-11-13 "여긴 그래프 시간 변경 안 먹혀")
  //   종목·ETF = 일봉(fetchKrPriceHistory, 지금 시끄러운 종목과 같은 캐시) · 지수 = 야후 일봉(업종 카드와 같은 캐시)
  //   선물은 일봉 출처가 없어 ETF 일봉으로 대신 — 코스피200 선물 = KODEX 200, 코스닥150 선물 = KODEX 코스닥150
  const chartRange = useChartRange();
  const hist = historyRange(chartRange);
  const histOn = chartRange !== "day";
  const histCodes = [...new Set([...stocks.map(x => x.code), ...ETFS.map(e => e.code)])];
  const histKrQs = useQueries({ queries: histCodes.map(code => ({
    queryKey: ["price-history", code, hist], queryFn: () => fetchKrPriceHistory(code, hist), enabled: histOn, staleTime: 60 * 60_000, retry: 1,
  })) });
  const histIdxSyms = ["^KS11", "^KQ11"] as const;
  const histIdxQs = useQueries({ queries: histIdxSyms.map(sym => ({
    queryKey: ["yahoo-chart", sym, hist], queryFn: () => fetchDashboardChart(sym, hist), enabled: histOn, staleTime: 60 * 60_000, retry: 1,
  })) });
  const histLine = (data: number[] | undefined) => histOn && data && data.length > 1
    ? <Sparkline data={trimByRange(data, chartRange)} width={300} height={70} className="w-full h-full" strokeWidth={1.2} baseline={trimByRange(data, chartRange)[0]} />
    : null;
  const histKr = (code: string) => histLine(histKrQs[histCodes.indexOf(code)]?.data?.map(p => p.close));
  const histIdx = (sym: typeof histIdxSyms[number]) => histLine(histIdxQs[histIdxSyms.indexOf(sym)]?.data);
  const shotRef = useRef<HTMLDivElement>(null);   // 📷 AI — 수급·옵션·신호·외국인 선물을 한 그림으로
  const { data: quotes } = useQuery({
    queryKey: ["yahoo-batch", yahooSymbols.length],   // 지수 탭과 같은 키 — 캐시 공유
    queryFn: () => fetchYahooBatch(yahooSymbols),
    refetchInterval: REFRESH_MS,
  });
  const q = (s: string) => quotes?.get(s);
  const { data: spark } = useQuery({
    queryKey: ["semi-dash-spark"], queryFn: () => fetchYahooSparkDay(SPARK),
    refetchInterval: 5 * 60_000, staleTime: 4 * 60_000, refetchOnWindowFocus: true,   // 다시 띄우면 새로(숨긴 동안 갱신이 멈췄다)
  });
  const { data: fut } = useQuery({
    queryKey: ["hk-futures-live", "kospi200"], queryFn: () => fetchKrFuturesLive("kospi200"), refetchInterval: 10_000, staleTime: 5_000,
  });
  const { data: futMin } = useQuery({
    queryKey: ["hk-futures-min", "kospi200"], queryFn: () => fetchKrFuturesMinute("kospi200"), refetchInterval: FLOW_MS, staleTime: 30_000,
  });
  // 코스닥150 선물 — 사용자 요청(2026-10-21). 같은 한경 소스(실시간 시세 + 1분봉 어제+오늘)
  const { data: futQ } = useQuery({
    queryKey: ["hk-futures-live", "kosdaq150"], queryFn: () => fetchKrFuturesLive("kosdaq150"), refetchInterval: 10_000, staleTime: 5_000,
  });
  const { data: futQMin } = useQuery({
    queryKey: ["hk-futures-min", "kosdaq150"], queryFn: () => fetchKrFuturesMinute("kosdaq150"), refetchInterval: FLOW_MS, staleTime: 30_000,
  });
  // V-KOSPI 일봉 — CNBC 는 분봉이 없다(1D·5D 빈 응답, 2026-10-21 실측). 지수 탭과 같은 쿼리키(캐시 공유)
  const { data: vkChart } = useQuery({
    queryKey: ["yahoo-chart", "VKOSPI", hist], queryFn: () => fetchDashboardChart("VKOSPI", hist),   // 그래프 기간을 따른다(24시간이면 3개월 — 분봉이 없다)
    staleTime: 60 * 60 * 1000, refetchOnWindowFocus: false,
  });
  // V-KOSPI 분봉 — 앱 + 한투 연결 + 24시간일 때만 한투 업종 분봉(0503) 이틀치(사용자 2026-12-10 "다른 카드처럼 24시간이면 2일치로"). 웹·미연결은 CNBC 일봉 그대로
  const vkMinOn = kisFutAvailable() && chartRange === "day";
  const { data: vkMinRaw } = useQuery({
    queryKey: ["kis-idx-min", "0503"], queryFn: () => fetchKisIndexMinute("0503"), enabled: vkMinOn,
    refetchInterval: 120_000, staleTime: 60_000, retry: 0,
  });
  const vkMin = vkMinOn && vkMinRaw?.rows.length ? buildTwoDaySeries(vkMinRaw.rows, true, KR_REGULAR_AXIS) : null;
  const ks200 = fut?.price ?? 0;
  const { data: hkOpt } = useQuery({
    queryKey: ["hk-option-summary", Math.round(ks200 / 2.5)], queryFn: () => fetchKospi200OptionSummary(ks200),
    enabled: ks200 > 0, refetchInterval: FLOW_MS, staleTime: 30_000, placeholderData: p => p,
  });
  // 한국투자 연동(앱)이면 근월물 전 행사가 전광판으로 대체 — 실패하면 한경 그대로(사용자 2026-11-02)
  const { data: kisOpt } = useQuery({
    queryKey: ["kis-option-board"], queryFn: fetchKisKospi200Options,
    enabled: kisFutAvailable(), refetchInterval: 60_000, staleTime: 30_000, retry: 1,
  });
  // 한투 전광판은 행사가 높은 쪽부터 100줄만 준다(다음 쪽 요청도 같은 100줄 — 실측 2026-11-05: 1595~1347.5, 지수는 845).
  //   지금 지수가 그 범위 밖이면 등가격 근처가 통째로 빠진 것 → 풋/콜 0·최대 행사가 1595 같은 엉터리가 나왔다. 그땐 한경으로
  const kisOk = !!kisOpt && ks200 > 0 && ks200 >= kisOpt.range[0] && ks200 <= kisOpt.range[1];
  const opt = kisOk ? kisOpt : hkOpt;
  // 외국인 콜·풋 순매수(한투, 앱 전용) — 옵션 코드가 통하는지 먼저 확인(사용자 2026-12-07 "외국인 풋/콜")
  //   시간별 선은 lib/futuresTape 기록기가 쌓는다(앱이 켜져 있으면 어느 탭이든 08:45~15:45). 여기선 지금 값 표시만
  const { data: kisOptInv } = useQuery({
    queryKey: ["kis-opt-investor"], queryFn: fetchKisK200OptInvestor,
    enabled: kisFutAvailable(), refetchInterval: 60_000, staleTime: 30_000, retry: 0,
  });
  const { data: perps } = useQuery({
    queryKey: ["hl-xyz-perps"], queryFn: fetchHlXyzPerps, refetchInterval: useAdaptiveRefreshMs(15_000), staleTime: 5_000,
  });
  const [kospiFlow, futFlow, kosdaqFlow] = useQueries({
    queries: (["kospi", "futures", "kosdaq"] as const).map(m => ({
      queryKey: ["semi-dash-flow", m], queryFn: () => fetchKrIntradayInvestorFlow(m),
      refetchInterval: FLOW_MS, staleTime: 30_000,
    })),
  });
  // 훅 개수는 고정(2) — 한 종목이면 두 번째는 꺼 둔다
  // 일별 공매도 거래 비중(토스, 최근 3개월) — 반도체 수급(미국)과 같은 칸(사용자 2026-11-21 "삼전·닉스도 공매도 거래 비중"). 하루 한 번 바뀐다
  const shortQs = useQueries({ queries: stocks.map(s => ({ queryKey: ["semi-short", s.code], queryFn: () => fetchKrShortSelling(s.code, 3), staleTime: 3 * 3600_000, retry: 1 })) });
  const ticks = [useTickFlow(stocks[0].code), useTickFlow(stocks[1]?.code ?? stocks[0].code, !!stocks[1])].slice(0, stocks.length);
  // 종목 시세 — 야후 배치에 없는 종목(팝업으로 연 아무 종목)은 토스 현재가로
  const { data: tossPx } = useQuery({
    queryKey: ["semi-dash-toss-px", stocks.map(s => s.code).join(",")],
    queryFn: () => fetchTossPrices(stocks.map(s => s.code)),
    enabled: !!popup, refetchInterval: 5_000, staleTime: 3_000,
  });
  const { data: etfPx } = useQuery({
    queryKey: ["semi-dash-etf-px"], queryFn: () => fetchTossPrices(ETFS.map(e => e.code)),
    refetchInterval: 5_000, staleTime: 3_000,   // 팝업 위 줄에도 KODEX 200·코스닥150(사용자 2026-10-27 — 반도체 수급 탭 첫 줄처럼)
  });
  const eq = (code: string) => {
    const t = etfPx?.find(p => p.ticker === code);
    return t && t.prevClose > 0 ? { price: t.price, pct: ((t.price - t.prevClose) / t.prevClose) * 100 } : undefined;
  };
  const sq = (code: string): { price?: number; pct?: number } | undefined => {
    const t = tossPx?.find(p => p.ticker === code);
    if (t && t.prevClose > 0) return { price: t.price, pct: ((t.price - t.prevClose) / t.prevClose) * 100 };
    return q(`${code}.KS`);
  };
  // 어제 종가 = 지금 가격 ÷ (1 + 등락률) — 실시간 체결 가격 글자 옆 % 용
  const [tickVis, setTickVis] = useState<number | null>(null);   // 두 체결 칸 공통 확대 상태 — 기본 = 하루 전체 한 화면(null)(사용자 2026-11-24 "기본 12시간, 항상 한 화면에 다 보이게")
  const [tickHovT, setTickHovT] = useState<string | null>(null);   // 두 체결 칸 공통 마우스 분
  const tickLink = { vis: tickVis, setVis: setTickVis, hovT: tickHovT, setHovT: setTickHovT };
  // 종목 수급 오늘 잠정치(토스 — KRX 장중 잠정, 외국인·기관·연기금. 개인은 장 마감 뒤) — 실시간 체결 칸 한 줄(사용자 2026-11-04)
  const todayInv = useQueries({
    queries: stocks.map(s => ({
      queryKey: ["semi-today-inv", s.code], queryFn: async () => {
        const rows = await fetchInvestorHistory(s.code, 2);
        // 받을 때마다 오늘 누적을 시각과 함께 쌓는다 — 그래프 외국인 선(lib/invTape, 사용자 2026-12-07)
        const r = rows[0], px = r?.종가;
        if (r && r.date === kstDate() && px) recordInv(s.code, (r.외국인 * px) / 1e8, (r.기관 * px) / 1e8);
        return rows;
      },
      refetchInterval: 60_000, staleTime: 30_000, retry: 1,
    })),
  });
  // 오늘 쌓인 외국인·기관 기록 — 수급을 새로 받을 때만 다시 읽는다
  const invStamp = todayInv.map(q => q.dataUpdatedAt).join(",");
  const invTapes = useMemo(() => stocks.map(s => readInvTape(s.code)), [invStamp, stocks]);   // eslint-disable-line react-hooks/exhaustive-deps
  const invOf = (i: number) => { const r = todayInv[i]?.data?.[0]; return r && r.date === new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) ? r : undefined; };
  // 프로그램 누적 기록(한투, lib/futuresTape — 삼성·하이닉스만) — 기록기가 1분마다 새로 쓰면 다시 읽는다
  const [progTick, setProgTick] = useState(0);
  useEffect(() => { const on = () => setProgTick(t => t + 1); window.addEventListener(TAPE_EVENT, on); return () => window.removeEventListener(TAPE_EVENT, on); }, []);
  const optTape = useMemo(() => readInvTape(OPT_TAPE_CODE), [progTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const optGross = useMemo(() => ({ c: readInvTape(OPT_GROSS_CALL), p: readInvTape(OPT_GROSS_PUT) }), [progTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  // prevDay = 지난 거래일을 보여 주는 중이면 그날 쌓아 둔 프로그램 기록(사용자 2026-11-21)
  const progOf = (code: string, prevDay?: string) => { void progTick; return kisFutAvailable() && PROG_CODES.some(([c]) => c === code) ? (prevDay ? loadProgTapePrev(code, prevDay) : loadProgTape(code)) : undefined; };
  const baseOf = (code: string) => { const x = sq(code); return x?.price && x.pct != null ? x.price / (1 + x.pct / 100) : undefined; };
  // 프리장(NXT 08:00~09:00) 결과 — 정규장이 열리면 현물 수급은 KRX 로 바뀌어 프리장이 안 보인다 → 따로 한 줄(사용자 요청)
  const [{ data: kospiNxt }, { data: kosdaqNxt }] = useQueries({
    queries: (["kospi", "kosdaq"] as const).map(m => ({
      queryKey: ["semi-dash-nxt", m], queryFn: () => fetchKrIntradayInvestorFlow(m, true),
      refetchInterval: 5 * 60_000, staleTime: 60_000, refetchOnWindowFocus: false,
    })),
  });
  // 야간선물(18:00~05:00) — 지수 탭과 같은 쿼리키(캐시 공유)
  // 야간선물이 **실제로 열린 시간**(18:00~05:00)에만 — isKrNightSession 은 주간장 직전(09:00)까지라
  //   야간장이 끝난 뒤에도 08시에 야간 카드가 남아 있었다(사용자 지적 2026-10-22). 그 사이엔 주간 선물(전날 종가) 카드.
  const night = (() => { const h = new Date(Date.now() + 9 * 3600_000).getUTCHours(); return h >= 18 || h < 5; })();
  // 거래 중인가(한국 시각·주말 제외) — 아니면 카드 흐림. 휴장일은 고려하지 않는다
  const kstNow = new Date(Date.now() + 9 * 3600_000);
  const mm = kstNow.getUTCHours() * 60 + kstNow.getUTCMinutes(), wd = kstNow.getUTCDay();
  const weekday = wd >= 1 && wd <= 5;
  const openStock = weekday && mm >= 8 * 60 && mm < 20 * 60;              // 삼성·하이닉스 — NXT 08:00~20:00
  const openIndex = weekday && mm >= krRegStart() && mm < krRegEnd();     // 코스피·코스닥·V-KOSPI — 정규장(토스 시간표, 수능 등 늦춰진 날)
  // 수급 칸(현물·선물) — 15:30 에 같이 흐림(사용자 요청 2026-10-22). 현물 수급은 NXT 프리장(08:00~) 결과를 보여 주므로 08:00 부터.
  //   선물 정규장은 15:45 까지지만 칸은 현물과 맞춰 15:30 에 흐린다(사용자 결정)
  //   → 장 마감 뒤에도 흐리지 않는다(사용자 2026-11-10 "현물/선물 부분은 흐림 처리 안 되게") — 오늘 자료가 아닐 때(주말·휴장)만 흐림
  const openFut = weekday && mm >= 8 * 60 + 45 && mm < 15 * 60 + 45;      // 주간 선물 08:45~15:45
  const openNight = night && (mm >= 18 * 60 ? weekday : (wd >= 2 && wd <= 6));   // 야간 — 월~금 저녁에 열려 다음 날 새벽까지
  const nightQs = useQueries({
    queries: (["^KS200N", "^KQ150N"] as const).map(sym => ({
      queryKey: ["yasun-night", sym], queryFn: () => fetchYasunNightFutures(sym),
      enabled: night, refetchInterval: night ? REFRESH_MS : (false as const), staleTime: 60_000,
    })),
  });
  const [flowHover, setFlowHover] = useState<number | null>(null);
  const [flowKeys, setFlowKeysState] = useState<IntradayKey[]>(loadFlowKeys);
  const toggleFlowKey = (k: IntradayKey) => setFlowKeysState(v => {
    const n = v.includes(k) ? v.filter(x => x !== k) : [...v, k];
    try { localStorage.setItem(FLOW_KEYS_KEY, JSON.stringify(n)); } catch { /* 이번 화면만 */ }
    return n;
  });
  const flowLines: FlowLine[] = INTRADAY_SERIES.filter(x => flowKeys.includes(x.key)).map(x => ({ k: x.key, label: x.label, color: x.color }));
  // 수급 그래프 배경 가격 — 지수는 야후 오늘 5분봉, 선물은 한경 1분봉(오늘 구간)
  // 배경 지수 — 다음 금융 1분(실시간). 야후는 한국 지수가 20분 늦어 장 초반 배경이 몇 점뿐이었다
  const [{ data: ksToday }, { data: kqToday }] = useQueries({
    queries: (["KOSPI", "KOSDAQ"] as const).map(m => ({
      queryKey: ["daum-index-today", m], queryFn: () => fetchDaumIndexToday(m), refetchInterval: FLOW_MS, staleTime: 30_000,
    })),
  });
  const { data: dayStr } = useQuery({
    queryKey: ["toss-day-strength", stocks.map(s => s.code).join(",")],
    queryFn: () => fetchTossDayStrength(stocks.map(s => s.code)),
    refetchInterval: 10_000, staleTime: 5_000,
  });

  // 현물 = KRX(정규장 전엔 NXT 프리장). 프리장을 정규장 그래프에 합치는 건 해 보고 뺐다(사용자 결정 2026-10-22) — 프리장은 노란 '결과' 상자로만
  const kf = kospiFlow.data, ff = futFlow.data;
  const kqFlow = kosdaqFlow.data;
  const futToday = futMin?.todayTimes && futMin.date === new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)   // 오늘 것만(장 전엔 어제)
    ? futMin.todayTimes.map((t, i) => ({ t, v: futMin.closes[(futMin.breakIdx ?? 0) + i] })).filter(p => p.v > 0) : undefined;
  const kLast = kf?.points[kf.points.length - 1], fLast = ff?.points[ff.points.length - 1];
  // 코스피 외국인 최근 5분 변화(속도) — 1분 단위 누적이라 5행 전과의 차
  const k5 = kf && kf.points.length > 5 ? kLast!.foreigners - kf.points[kf.points.length - 6].foreigners : undefined;
  const vk = q("VKOSPI");

  // ── 신호(숫자로 확인되는 것만) ──
  // d = 그 줄 아래 회색 설명(사용자 요청 — 숫자만으론 뜻을 모른다)
  const sig: { t: string; c: string; d?: string; code?: string }[] = [];   // code = 그 종목 신호(없으면 시장 공통)
  // 오늘 자료인가 — 장 시작 전엔 수급(네이버)이 어제 행을, 한경 선물은 미결제 0 을 준다. 그런 건 신호에 안 쓴다(사용자 지적 2026-10-22)
  const todayIso = kstNow.toISOString().slice(0, 10);
  const kfToday = kf?.date === todayIso, ffToday = ff?.date === todayIso;
  // 수급 세 칸 공통 시간 축 — 오늘 자료만 모아 가장 이른 첫 시각 ~ 가장 늦은 마지막 시각
  const flowAxis = (() => {
    const fl = [kfToday ? kf : undefined, kqFlow?.date === todayIso ? kqFlow : undefined, ffToday ? ff : undefined]
      .filter((f): f is IntradayFlow => !!f && f.points.length > 0);
    if (!fl.length) return undefined;
    const firsts = fl.map(f => f.points[0].time), lasts = fl.map(f => f.points[f.points.length - 1].time);
    const start = firsts.reduce((a, b) => (a < b ? a : b)), end = lasts.reduce((a, b) => (a > b ? a : b));
    // 정규장 자료(09:00~)가 하나라도 있으면 09:00 부터 — 선물 08:45 때문에 현물 칸 앞이 비던 것(사용자 지적). 정규장 전엔 이른 시각부터
    const anyRegular = firsts.some(t => t >= "09:00");
    return { start: anyRegular ? "09:00" : start.slice(0, 4) + "0", end };
  })();
  // 팝업(한 종목)이면 호가·거래원·프로그램 줄을 체결 줄 뒤에(쿼리키가 칸과 같아 추가 호출 없음)
  const liveSig = useStockLiveSignals(stocks[0].code, !!popup, sq(stocks[0].code)?.price);
  stocks.forEach((s, i) => {
    const ms = ticks[i].minutes;
    const st5 = strength(ms, 5), n5 = netAmt(ms, 5);
    if (st5 != null && ms.length >= 3) {
      sig.push({ code: s.code, t: `${s.name} 5분 ${sideWord(st5)} — 체결강도 ${st5.toFixed(0)} · ${netWord(n5)}`, c: st5 >= 120 ? "text-rose-600" : st5 <= 80 ? "text-blue-600" : "text-gray-700",
        d: `최근 5분 시장가로 사고 들어온 양이 팔고 나간 양의 ${(st5 / 100).toFixed(1)}배${st5 >= 100 ? " — 사는 쪽이 급하다" : " — 파는 쪽이 급하다"}. 120↑ 매수 우위 · 80↓ 매도 우위.` });
      const p0 = ms[Math.max(0, ms.length - 6)].close, p1 = ms[ms.length - 1].close;
      if (p1 > p0 && n5 < 0) sig.push({ code: s.code, t: `${s.name} 가격↑ 인데 체결은 매도 우위 (엇갈림)`, c: "text-amber-600", d: "오르는데 파는 체결이 더 많다 — 오름세 힘이 빠지는 신호일 수 있다." });
      if (p1 < p0 && n5 > 0) sig.push({ code: s.code, t: `${s.name} 가격↓ 인데 체결은 매수 우위 (엇갈림)`, c: "text-amber-600", d: "내리는데 사는 체결이 더 많다 — 저가 매수가 받치는 중일 수 있다." });
    }
  });
  // 단타 보조 신호(lib/scalpSignals — 백테스트와 같은 규칙) — 최근 3분 안에 켜진 것만(사용자 2026-11-09)
  stocks.forEach((s, i) => {
    const bars: Bar[] = ticks[i].minutes.map(m => ({ t: m.t, close: m.close, vol: m.vol ?? (m.buyVol + m.sellVol), ...(m.est ? {} : { buy: m.buyVol, sell: m.sellVol }) }));
    const seen = new Set<string>();
    for (let k = bars.length - 1; k >= Math.max(0, bars.length - 3); k--) {
      for (const h of signalsAt(bars, k)) {
        if (seen.has(h.kind)) continue;
        seen.add(h.kind);
        sig.push({ code: s.code, t: `⚡ ${s.name} ${h.text} (${bars[k].t})`, c: h.dir === "up" ? "text-rose-600" : "text-blue-600",
          d: `${h.detail}. ${SIGNAL_PLAIN[h.kind]} 참고용이에요 — 이 신호가 예전에 얼마나 맞았는지는 종목정보 '단타 신호 성적' 칸에서 볼 수 있어요.` });
      }
    }
  });
  if (popup) sig.push(...liveSig);
  if (k5 != null && kfToday) sig.push({ t: `코스피 외국인 5분간 ${eok(k5)}억 (누적 ${eok(kLast!.foreigners)}억)`, c: up(k5),
    d: Math.sign(k5) === Math.sign(kLast!.foreigners) || k5 === 0
      ? `외국인이 지금도 ${kLast!.foreigners >= 0 ? "사는" : "파는"} 중 — 오늘 누적 ${kLast!.foreigners >= 0 ? "매수" : "매도"}세가 최근 5분에도 이어진다.`
      : `오늘 누적은 ${kLast!.foreigners >= 0 ? "매수" : "매도"}인데 최근 5분은 ${k5 > 0 ? "매수" : "매도"} — 외국인이 방향을 트는지 지켜볼 구간.` });
  if (fut && fut.oi > 0 && fut.volume > 0) {   // 미결제·거래량 0 = 장 시작 전(한경이 0 으로 초기화)
    const oiUp = fut.oiChg > 0;
    sig.push({
      t: `선물 ${sgn(fut.pct)}% · 미결제 ${eok(fut.oiChg)}계약 → ${fut.chg >= 0 ? (oiUp ? "상승+미결제 증가(신규 매수 유입)" : "상승+미결제 감소(숏 청산)") : (oiUp ? "하락+미결제 증가(신규 매도 유입)" : "하락+미결제 감소(매수 청산)")}`,
      c: up(fut.chg),
      // 지금 값으로 풀어 쓴다(사용자 요청) — 가격 방향 × 미결제 증감 네 경우
      d: (() => {
        const n = Math.abs(fut.oiChg).toLocaleString(), pc = `${sgn(fut.pct)}%`;
        if (fut.chg >= 0 && oiUp) return `선물이 ${pc} 오르면서 미결제도 ${n}계약 늘었다 → 새로 사는 돈(신규 매수)이 들어와 오름세를 밀고 있다.`;
        if (fut.chg >= 0) return `선물이 ${pc} 올랐는데 미결제는 ${n}계약 줄었다 → 새로 사는 돈보다 팔아 뒀던 계약을 되사서 정리(숏 청산)하며 오른 것. 새 매수가 붙지 않으면 오름세가 오래 못 갈 수 있다.`;
        if (oiUp) return `선물이 ${pc} 내리면서 미결제가 ${n}계약 늘었다 → 새로 파는 돈(신규 매도)이 들어와 내림세를 밀고 있다.`;
        return `선물이 ${pc} 내렸는데 미결제는 ${n}계약 줄었다 → 새 매도 공세보다 사 뒀던 계약을 정리(매수 청산)하며 내린 것.`;
      })(),
    });
  }
  // 외국인 선물 당일 회전 — 총 매수·매도 중 작은 쪽 = 같은 날 사고판 최대치(데이트레이딩 추정)
  const fg = fLast?.gross;
  if (fg && fg.fBuy + fg.fSell > 0 && ffToday) {
    const turn = Math.min(fg.fBuy, fg.fSell), net = fg.fBuy - fg.fSell, rate = turn / ((fg.fBuy + fg.fSell) / 2) * 100;
    sig.push({
      t: `외국인 선물 당일 회전 ≈${turn.toLocaleString()}계약(${rate.toFixed(0)}%) · 남긴 건 ${net >= 0 ? "순매수" : "순매도"} ${Math.abs(net).toLocaleString()}`,
      c: up(net),
      d: `외국인이 오늘 선물을 ${fg.fBuy.toLocaleString()}계약 사고 ${fg.fSell.toLocaleString()}계약 팔았다. 그중 ≈${turn.toLocaleString()}계약은 같은 날 사고판 물량(단타·당일 청산 추정 — 어제 포지션 정리와는 구분 안 됨)이고, `
        + `실제로 남긴 방향은 ${net >= 0 ? "매수" : "매도"} ${Math.abs(net).toLocaleString()}계약 — ${rate >= 90 ? "거의 다 당일 안에서 돌린 물량이라 남긴 방향이 더 중요하다." : "당일 회전보다 방향을 실은 비중이 크다."} (20분 지연)`,
    });
  }
  // 옵션 풋/콜·외국인 옵션 문장은 시장 신호에서 빼고 옵션 카드 행사가 그래프 바로 아래 '분석'으로(사용자 2026-12-10 "콜 풋은 시장신호에 넣지 말고 그래프 바로 아래")
  const fo = foreignOptRead(kisOptInv, opt ?? undefined);

  // 시장 한 줄 요약 — 위 신호들을 묶어 결론만(사용자 2026-11-05 "요약은 못해?"). AI 아님, 숫자 규칙.
  //   현물 외국인 · 외국인 선물(남긴 방향) · 선물 가격×미결제 · 옵션 풋/콜 → 하락 쪽·상승 쪽 신호 수
  const mktSummary = (() => {
    const parts: string[] = []; let bear = 0, bull = 0;
    const spot = kfToday && kLast ? kLast.foreigners : null;
    const fnet = fg && ffToday ? fg.fBuy - fg.fSell : null;
    const won = (v: number) => (Math.abs(v) >= 10000 ? `${(Math.abs(v) / 10000).toFixed(1)}조` : `${Math.abs(Math.round(v)).toLocaleString()}억`);
    if (spot != null && spot !== 0) { spot < 0 ? bear++ : bull++; }
    if (fnet != null && fnet !== 0) { fnet < 0 ? bear++ : bull++; }
    if (spot != null && fnet != null && spot !== 0 && fnet !== 0) {
      parts.push(Math.sign(spot) === Math.sign(fnet)
        ? `외국인이 현물(${spot < 0 ? "−" : "+"}${won(spot)})·선물 모두 ${spot < 0 ? "팔고" : "사고"} 있다`
        : `외국인은 현물을 ${spot < 0 ? "팔고" : "사고"}(${spot < 0 ? "−" : "+"}${won(spot)}) 선물은 ${fnet > 0 ? "사는" : "파는"} 엇갈림 — 헤지(위험 상쇄)일 수 있다`);
    } else if (spot != null && spot !== 0) parts.push(`외국인 현물 ${spot < 0 ? "순매도 " : "순매수 "}${won(spot)}`);
    if (fut && fut.oi > 0 && fut.volume > 0) {
      const oiUp = fut.oiChg > 0;
      if (fut.chg < 0) { bear++; parts.push(oiUp ? "선물은 새 매도가 들어오며 하락" : "선물 하락은 매수 정리 성격"); }
      else if (fut.chg > 0) { bull++; parts.push(oiUp ? "선물은 새 매수가 들어오며 상승" : "선물 상승은 숏 청산 성격"); }
    }
    if (opt && opt.callVol > 0) {
      const pcr = opt.putVol / opt.callVol;
      if (pcr >= 1.2) { bear++; parts.push(`옵션은 하락 대비(풋)가 콜의 ${pcr.toFixed(1)}배`); }
      else if (pcr <= 0.8) { bull++; parts.push("옵션은 상승 기대(콜) 우세"); }
    }
    if (fo && fo.dir !== 0) { if (fo.dir > 0) bull++; else bear++; parts.push(fo.short); }
    if (!parts.length) return null;
    const verdict = bear >= bull + 2 ? "하락 쪽 신호가 우세" : bull >= bear + 2 ? "상승 쪽 신호가 우세" : "신호가 엇갈린다";
    return { text: `${parts.join(". ")}.`, verdict, bear, bull, tone: bear > bull ? "text-blue-700" : bull > bear ? "text-rose-700" : "text-gray-700" };
  })();

  // 시장 카드(코스피·코스닥·선물(야간엔 야간선물)·V-KOSPI) — 반도체 탭 첫 줄과 종목정보 팝업이 같이 쓴다
  // 시장 대표 ETF 카드 — 팝업엔 넣지 않는다. 순서: 코스피 · 코스피200(KODEX 200) · 코스닥 · 코스닥150(사용자 요청 2026-10-23)
  // 오른·내린 종목 수 — 코스피·코스닥 = 시장 전체(네이버, 서버 2분), KODEX 200·코스닥150 = 구성종목(히트맵 판, 업종 탭과 같은 캐시)
  const udQ = useQuery({ queryKey: ["updown"], queryFn: fetchUpDown, refetchInterval: 120_000, staleTime: 60_000, retry: 1 });
  const heatQs = useQueries({ queries: (["kospi200", "kosdaq150"] as const).map(src => ({
    queryKey: ["side-heat", src], queryFn: () => fetchHeatmapPreferServer(src, 300), staleTime: 60_000, refetchInterval: 120_000, retry: 1,
  })) });
  const udOf = (u?: UpDown, lb = "") => u ? { up: u.rise, down: u.fall, hint: `${lb} 오른 ${u.rise} · 보합 ${u.flat} · 내린 ${u.fall}(상·하한 포함)` } : undefined;
  const heatBreadth = (i: 0 | 1) => { const it = heatQs[i].data?.items ?? []; return it.length ? { up: it.filter(x => x.changePct > 0).length, down: it.filter(x => x.changePct < 0).length, hint: `${i ? "코스닥150" : "코스피200"} 구성종목 오른·내린 수` } : undefined; };
  const etfCard = (i: 0 | 1) => {
    const e = ETFS[i], qq = eq(e.code);
    // ETF 는 NXT(넥스트레이드)에 없다 — 정규장(15:30) 마감에 지수 카드와 같이 흐리게(사용자 지적 2026-10-23)
    return <Card title={e.name} price={qq?.price} pct={qq?.pct} unit="원" dim={!openIndex} breadth={heatBreadth(i)} onTitle={() => openExternal(`https://www.tossinvest.com/stocks/A${e.code}`)}
                 chart={histKr(e.code) ?? <KrDaySparkline code={e.code} fallback={[]} live={qq?.price} width={300} height={70} className="w-full h-full" volume />} />;
  };
  // 코스피 3장(지수·KODEX 200·코스피200 선물) / 코스닥 3장(지수·코스닥150·코스닥150 선물)을 배경 판 하나로 묶는다(사용자 2026-11-13 "하나로 묶어서 레이어 배경")
  //   판 = 부모 격자 3칸(PC) · 모바일은 한 줄 통째. 야간엔 선물 자리에 야간선물.
  const futCard = (i: 0 | 1) => {
    if (night) {
      const sym = (["^KS200N", "^KQ150N"] as const)[i], d = nightQs[i]?.data;
      return <Card key={sym} title={`${i ? "코스닥150" : "코스피200"} 야간선물`} price={d?.index.price} pct={d?.index.pct} dim={!openNight}
                   sub={`주간 종가 ${i ? (futQ ? fmtP(futQ.price) : "-") : (fut ? fmtP(fut.price) : "-")} · 18:00~05:00`}
                   chart={(i ? histKr(ETFS[1].code) : histKr(ETFS[0].code)) ?? (d && d.closes.length > 1 && <Sparkline data={d.closes} width={300} height={70} className="w-full h-full" strokeWidth={1.2} baseline={d.index.prevClose} />)} />;
    }
    return i === 0
      ? <Card title={`코스피200 선물${fut?.month ? ` ${fut.month}` : ""}`} price={fut?.price} pct={fut?.pct} dim={!openFut}
              sub={fut ? `미결제 ${fut.oi.toLocaleString()}(${eok(fut.oiChg)}) · 베이시스 ${fut.basis.toFixed(2)}` : "한경 실시간"} subHint={fut ? basisHint(fut.basis) : undefined}
              chart={histKr(ETFS[0].code) ?? (futMin && futMin.closes.length > 1 && <FutSpark s={futMin} live={fut?.price} />)} />
      : <Card title={`코스닥150 선물${futQ?.month ? ` ${futQ.month}` : ""}`} price={futQ?.price} pct={futQ?.pct} dim={!openFut}
              sub={futQ ? `미결제 ${futQ.oi.toLocaleString()}(${eok(futQ.oiChg)})` : "한경 실시간"}
              chart={histKr(ETFS[1].code) ?? (futQMin && futQMin.closes.length > 1 && <FutSpark s={futQMin} live={futQ?.price} />)} />;
  };
  const mktGroup = (tone: string, children: React.ReactNode) => (
    // 모바일 = 판 둘을 좌우로, 판 안은 세로 3장(코스피·KODEX 200·코스피200 선물 | 코스닥·코스닥150·코스닥150 선물)(사용자 2026-11-13 "왼쪽에 코스피·kodex200·코스피200 선물 세로로")
    <div className={`row-span-3 lg:row-span-1 lg:col-span-3 grid grid-rows-3 lg:grid-rows-1 lg:grid-cols-3 gap-1 p-1 rounded-xl border pg-mktgroup ${tone}`}>{children}</div>
  );
  const vkCard = (
        <Card title="V-KOSPI" price={vk?.price} pct={vk?.pct} dim={!openIndex}
              sub={vk ? `${vk.price >= 30 ? "공포" : vk.price >= 20 ? "경계" : "안정"} · 20↑ 경계 30↑ 공포 · ${vkMin ? `한투 분봉${vkMinRaw ? ` ${vkMinRaw.days}일 · ${vkMinRaw.from}부터(1분 ${vkMinRaw.n1}·10분 ${vkMinRaw.n10})` : ""}` : `그래프 일봉${vkMinOn ? (vkMinRaw ? ` (한투 분봉 없음: ${vkMinRaw.err ?? "?"})` : " (한투 분봉 받는 중)") : ""}`}` : undefined}
              chart={vkMin ? <FutSpark s={vkMin} live={vk?.price} /> : vkChart && vkChart.length > 1 && <Sparkline data={trimByRange(vkChart, chartRange)} width={300} height={70} className="w-full h-full" strokeWidth={1.2}
                                                               color={vk && vk.pct > 0 ? "#dc2626" : "#2563eb"} />} />
  );
  const marketCards = (<>
        {mktGroup("bg-indigo-50 border-indigo-200", <>
          <Card title="코스피" onTitle={() => openExternal("https://www.tossinvest.com/indices/KGG01P")} price={q("^KS11")?.price} pct={q("^KS11")?.pct} dim={!openIndex} breadth={udOf(udQ.data?.kospi, "코스피 전체")}
                chart={histIdx("^KS11") ?? (spark?.get("^KS11") && <SparkBg sp={spark.get("^KS11")!} base={q("^KS11")?.prevClose} />)} />
          {etfCard(0)}
          {futCard(0)}
        </>)}
        {/* 코스닥 — 기준선은 카드 전일 종가(야후 ^KQ11 previousClose 가 그저께 값일 때가 있다) */}
        {mktGroup("bg-emerald-50 border-emerald-200", <>
          <Card title="코스닥" onTitle={() => openExternal("https://www.tossinvest.com/indices/QGG01P")} price={q("^KQ11")?.price} pct={q("^KQ11")?.pct} dim={!openIndex} breadth={udOf(udQ.data?.kosdaq, "코스닥 전체")}
                chart={histIdx("^KQ11") ?? (spark?.get("^KQ11") && <SparkBg sp={spark.get("^KQ11")!} base={q("^KQ11")?.prevClose} />)} />
          {etfCard(1)}
          {futCard(1)}
        </>)}
        <div className="hidden lg:contents">{vkCard}</div>   {/* V-KOSPI 는 PC 만(사용자 2026-11-13 "모바일에서는 v-kospi 삭제") */}
  </>);

  // 종목정보 실시간 줄 = 체결 | 옵션 | 지금 신호(옵션 있는 종목만, 사용자 2026-12-17 "실시간체결 옵션 지금신호 3개")
  const popOpt = useStockOptionList(popup ? stocks[0]?.code : null).item;
  // 지금 신호 칸 — 팝업은 한 칸에 전부, 반도체 탭은 종목별 칸(그 종목 체결 아래)과 시장 공통(옵션 칸 아래)으로 나눈다(사용자 2026-11-04)
  const sigList = (items: typeof sig, empty: string) => (
    <div className="space-y-1 overflow-auto min-h-0">
      {items.length ? items.map((n, i) => (
        <div key={i} className="leading-snug">
          <div className={`font-semibold ${n.c}`}>• {n.t}</div>
          {n.d && <div className="pl-2.5 text-[11px] text-gray-500">{n.d}</div>}
        </div>))
        : <div className="text-gray-400 text-[11.5px]">{empty}</div>}
    </div>
  );
  const sigBox = (title: string, items: typeof sig, empty: string, foot?: boolean, cls = "", head?: React.ReactNode) => (
        <div className={`pg-card rounded-lg border border-gray-200 bg-white p-2 flex flex-col min-h-0 overflow-hidden w-full ${cls}`}>
          {/* 지금 신호 — 가설 검증 탭은 뺐다(사용자 2026-11-04 "가설검증은 삭제") */}
          <div className="flex items-baseline gap-1 mb-1 border-b">
            <span className="px-2 pb-1 -mb-px border-b-2 border-blue-500 font-bold text-gray-900">{title}</span>
            <span className="ml-1 text-[11px] text-gray-400">숫자로 확인되는 것만</span>
          </div>
          {head}
          {sigList(items, empty)}
          {foot && (
            <div className="mt-auto pt-2 border-t text-[11px] text-gray-500 leading-snug">
              체결강도 = 매수 체결량 ÷ 매도 체결량 × 100 (100 위 = 사는 쪽 우위). 큰 체결 = 1억 원 이상(5건이 안 되면 5천만 · 3천만 · 1천만으로 낮춤).
            </div>
          )}
        </div>
  );
  const signalBox = sigBox("지금 신호", sig, "체결을 모으는 중… (1~2분)", true);

  // ⚡ 종목정보 실시간 탭(한 종목) — 시장 수급 칸 대신 **이 종목** 것만(사용자 요청 2026-10-23 재설계):
  //   ① 종목 카드 + 시장 맥락 칩 ② 체결(크게) + 신호 ③ 호가 | 거래원 | 프로그램·투자자 ④ 새 소식 | 커뮤니티
  if (popup) {
    const s0 = stocks[0], qq = sq(s0.code);
    const futOn = kisFutAvailable() && hasStockFutures(s0.code);
    return (
      <div className="flex flex-col gap-1.5 p-2 text-[12px] bg-gray-50 pg-bg">
        {/* 종목 카드 + 시장 카드(반도체 탭과 같은 그래프 카드 — 칩 한 줄보다 낫다, 사용자 요청 2026-10-23) */}
        {/* 종목 1.4칸 + 시장 카드 8장 — 반도체 수급 탭 첫 줄(코스피·KODEX 200·코스닥·KODEX 코스닥150·선물 둘·V-KOSPI) + 환율.
            나스닥 선물·반도체 선물은 뺐다(사용자 2026-10-27) */}
        {/* 원달러 환율 카드는 뺐다 — 선물 칸이 좁아 가격이 줄넘김(사용자 2026-11-02 "좁으면 원달러 환율 삭제") */}
        {/* 선물 칸 — 주식선물이 걸린 종목(201개)이고 앱에서 한국투자 연동이 켜졌을 때만, 종목 카드 바로 옆(사용자 2026-11-02) */}
        <div className={`grid grid-cols-3 gap-1.5 auto-rows-[118px] shrink-0 ${futOn ? "lg:grid-cols-[1.4fr_repeat(8,minmax(0,1fr))]" : "lg:grid-cols-[1.4fr_repeat(7,minmax(0,1fr))]"}`}>
          <Card title={s0.name} price={qq?.price} pct={qq?.pct} unit="원" krCode={s0.code} dim={!openStock} onTitle={() => openStockInfo(s0.code, s0.name)}
                chart={histKr(s0.code) ?? <KrDaySparkline code={s0.code} fallback={[]} live={qq?.price} width={300} height={70} className="w-full h-full" volume />} />
          {futOn && <StockFutCard code={s0.code} spot={qq?.price} dim={!openStock} />}
          {marketCards}
        </div>
        <ValueupStrip code={s0.code} />
        {kisFutAvailable() && <KisViStrip code={s0.code} />}
        <div className={`grid grid-cols-1 ${popOpt ? "lg:grid-cols-[minmax(0,36fr)_minmax(0,38fr)_minmax(0,26fr)]" : "lg:grid-cols-2"} gap-1.5 min-h-0 ${popOpt ? (futOn ? "lg:auto-rows-[540px]" : "lg:auto-rows-[500px]") : ""} ${futOn ? "auto-rows-[450px]" : "auto-rows-[360px]"}`}>   {/* 체결 · (옵션) · 신호 — 옵션 칸이 있으면 표가 다 들어가게 높인다 — 선물 줄·띠가 붙으면 +90 */}
          <TickPanel code={s0.code} name={s0.name} flow={ticks[0]} day={dayStr?.get(s0.code)} base={baseOf(s0.code)} prog={progOf(s0.code, ticks[0].prevDay)} inv={invOf(0)} invTape={invTapes[0]} price={sq(s0.code)?.price} kospi={ksToday?.points.map(p => ({ t: p.t, v: p.c }))} kospiBase={ksToday?.base ?? q("^KS11")?.prevClose} sideOut={!!popOpt} />
          {popOpt && (
            // 가운데 칸 = 위 [수급 표 | 옵션] · 아래 큰 체결(스크롤)
            //   (사용자 2026-12-17 "수급 옵션 / 아래에 큰체결 스크롤로")
            <div className="flex flex-col gap-1.5 min-h-0">
              <div className="flex gap-1.5 shrink-0 items-stretch">
                <div className="pg-card rounded-lg border border-gray-200 bg-white p-2 w-[146px] shrink-0">
                  <TickSide flow={ticks[0]} inv={invOf(0)} price={sq(s0.code)?.price} stack part="inv" />
                </div>
                <div className="flex-1 min-w-0"><KrStockOptions code={s0.code} price={sq(s0.code)?.price} compact /></div>
              </div>
              <div className="pg-card rounded-lg border border-gray-200 bg-white p-2 flex flex-col flex-1 min-h-[80px] overflow-auto">
                <TickSide flow={ticks[0]} price={sq(s0.code)?.price} stack part="big" />
              </div>
            </div>
          )}
          {signalBox}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 auto-rows-[430px] shrink-0">
          <OrderBookBox code={s0.code} />
          <BrokerBox code={s0.code} />
          <ProgramInvestorBox code={s0.code} price={qq?.price} />
          {/* 단타 신호 성적 — 공시 자리(사용자 2026-11-09 "백테스트를 공시 자리에") */}
          <BacktestBox code={s0.code} name={s0.name} live={(() => {
            // 지금 뜬 ⚡ 신호(종목 신호와 같은 것) — 성적 칸 맨 위에 같이(사용자 2026-11-09 "이 정보도 백테스트 쪽에")
            const bars: Bar[] = ticks[0].minutes.map(m => ({ t: m.t, close: m.close, vol: m.vol ?? (m.buyVol + m.sellVol), ...(m.est ? {} : { buy: m.buyVol, sell: m.sellVol }) }));
            const out: { kind: SignalKind; text: string; detail: string; t: string; dir: "up" | "down" }[] = [];
            for (let k = bars.length - 1; k >= Math.max(0, bars.length - 10); k--) for (const h of signalsAt(bars, k)) if (!out.some(o => o.kind === h.kind)) out.push({ kind: h.kind, text: h.text, detail: h.detail, t: bars[k].t, dir: h.dir });
            return out;
          })()} />
        </div>
        {/* 뉴스 · 공시 · 토스 · 네이버(공시는 뉴스 오른쪽, 사용자 2026-11-09) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 auto-rows-[400px] shrink-0">
          <FeedBox code={s0.code} name={s0.name} kind="news" />
          <FeedBox code={s0.code} name={s0.name} kind="disc" />
          <CommunityPane code={s0.code} kind="toss" />
          <CommunityPane code={s0.code} kind="naver" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 p-2 lg:min-h-[calc(100vh-150px)] text-[12px] bg-gray-50 pg-bg">
      {/* 🔎 시황 분석 — 맨 위(사용자 2026-11-20). 대차·공매도가 삼성·하이닉스 기준이라 반도체 수급에. 종목정보 팝업엔 안 넣음 */}
      {!popup && <MarketPressureCard />}
      {/* 해외 선물·메모리 현물·미국 반도체 — 미국 탭도 같은 줄(SemiChipRow) */}
      <SemiChipRow quotes={quotes} perps={perps} />
      {/* ① 시세 */}
      <div className="grid grid-cols-2 lg:grid-cols-9 gap-1.5 auto-rows-[118px] shrink-0">
        {stocks.map(s => {
          const qq = sq(s.code);
          return <Card key={s.code} title={s.name} price={qq?.price} pct={qq?.pct} unit="원" krCode={s.code} dim={!openStock} onTitle={() => openStockInfo(s.code, s.name)}
                       chart={histKr(s.code) ?? <KrDaySparkline code={s.code} fallback={[]} live={qq?.price} width={300} height={70} className="w-full h-full" volume />} />;
        })}
        {marketCards}
        {/* 필라델피아 반도체(지수) 카드는 뺐다 — 한국 장중엔 간밤 미국 종가라 안 움직인다(사용자 요청). SOX 선물은 아래 해외 선물 줄 */}
      </div>

      {/* ② 종목별 묶음 — 왼쪽 삼성·오른쪽 하이닉스: 실시간 체결(프로그램 보라 선 포함) → 그 종목 신호(사용자 2026-11-04). 따로 있던 프로그램 매매 그래프는 뺐다("실시간 체결에 들어가서 삭제해도") */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 shrink-0">
        {stocks.map((s, i) => (
          <div key={s.code} className="flex flex-col gap-1.5 min-w-0">
            {/* + 아래 1분 띠 둘(체결·프로그램). 선물(한투) 줄·띠가 붙으면 그만큼(약 80px) 더 — 가격 그래프가 눌려 위가 가렸다(사용자 2026-12-01) */}
            <div className={`${kisFutAvailable() && hasStockFutures(s.code) ? "h-[530px] lg:h-[560px]" : "h-[440px] lg:h-[470px]"} grid min-h-0`}>
              <TickPanel code={s.code} name={s.name} flow={ticks[i]} day={dayStr?.get(s.code)} base={baseOf(s.code)} prog={progOf(s.code, ticks[i].prevDay)} inv={invOf(i)} invTape={invTapes[i]} price={sq(s.code)?.price} short={shortQs[i]?.data?.map(d => ({ date: d.date, ratio: d.ratio }))} link={tickLink} kospi={ksToday?.points.map(p => ({ t: p.t, v: p.c }))} kospiBase={ksToday?.base ?? q("^KS11")?.prevClose} onTitle={popup ? undefined : () => openStockInfo(s.code, s.name)} />
            </div>
            {sigBox(`${s.name} 신호`, sig.filter(n => n.code === s.code), "체결을 모으는 중… (1~2분)", false, "max-h-[150px]")}   {/* 내용만큼 — 신호가 한두 줄이면 빈 칸이 컸다(사용자 2026-11-04) */}
          </div>
        ))}
      </div>

      {/* 아래 수급·옵션·신호·외국인 선물을 한 그림으로 찍는 범위(AI 붙여넣기용) */}
      <div ref={shotRef} className="flex flex-col gap-1.5">
      {/* 수급 칸 투자자 선택 — 증시 탭과 같은 체크박스(세 칸 공통) */}
      <div className="pg-card rounded-lg border border-gray-200 bg-white px-2 py-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 shrink-0">
        <span className="font-bold text-gray-700">수급</span>
        <ShotAiButton target={shotRef} prompt={() => `${aiNowStamp()} 기준 한국 증시 수급 화면이다(첨부 그림 = 코스피·코스닥 현물, 코스피200 선물 투자자별 수급, 옵션, 외국인 선물 누적·미결제). 그림을 보고 ① 결론 한 줄 ② 외국인·기관·개인 흐름 ③ 선물·옵션이 말하는 방향 ④ 내일 볼 점을 짧게.${mktSummary ? ` 앱 요약: ${mktSummary.verdict} — ${mktSummary.text}` : ""}`} />
        {/* 금액순(큰 순매수 → 큰 순매도)(사용자 2026-11-24 "금액순으로 정렬") */}
        {(() => { const lp = kf?.points?.[kf.points.length - 1] as unknown as Record<string, number> | undefined; return [...INTRADAY_SERIES].sort((a, b) => (lp?.[b.key] ?? -1e15) - (lp?.[a.key] ?? -1e15)); })().map(x => (
          <label key={x.key} className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input type="checkbox" checked={flowKeys.includes(x.key)} onChange={() => toggleFlowKey(x.key)} className="w-3.5 h-3.5" style={{ accentColor: x.color }} />
            <span style={{ color: flowKeys.includes(x.key) ? x.color : "#9ca3af" }} className="font-medium">{x.label}</span>
            {/* 마지막 금액 — 코스피 현물 누적 순매수(억, 사용자 2026-11-24 "수급 선택하는 부분에 금액을 넣자") */}
            {(() => { const lp = kf?.points?.[kf.points.length - 1]; const v = lp ? (lp as unknown as Record<string, number>)[x.key] : undefined;
              return v == null || !Number.isFinite(v) ? null : <span className={`tabular-nums font-bold text-[11px] ${v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-400"}`}>{eokJo(v)}</span>; })()}
          </label>
        ))}
        {kf?.points?.length ? <span className="text-[10.5px] text-gray-400">코스피 현물 누적 · {kf.points[kf.points.length - 1].time}</span> : null}
      </div>
      {/* ③ 현물·선물·옵션 수급 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_1fr_1.1fr] gap-1.5 lg:auto-rows-[minmax(400px,auto)] shrink-0">   {/* 최소 400 — 투자자를 많이 켜면 막대 줄만큼 늘어난다(고정 400 이면 아래 줄 위로 넘쳤다, 사용자 지적) */}
        {/* 코스피·코스닥 현물을 나란히(전환 버튼 없이 바로 — 사용자 요청) */}
        <FlowBox title="현물 · 코스피" note="1분" axis={flowAxis} flow={kf} unit="억" preFlow={kospiNxt} dim={!kfToday} hoverM={flowHover} onHover={setFlowHover} lines={flowLines} bg={ksToday?.points.map(p => ({ t: p.t, v: p.c }))} bgBase={q("^KS11")?.prevClose} />
        <FlowBox title="선물 · 코스피200" axis={flowAxis} note="20분 지연(코스닥150 선물 수급은 소스 없음)" flow={ff} unit="계약" dim={!ffToday} hoverM={flowHover} onHover={setFlowHover} lines={flowLines}
                 bg={futToday} bgBase={fut ? fut.price - fut.chg : undefined} endHM="15:45" />
        <FlowBox title="현물 · 코스닥" note="1분" axis={flowAxis} flow={kqFlow} unit="억" preFlow={kosdaqNxt} dim={kqFlow?.date !== todayIso} hoverM={flowHover} onHover={setFlowHover} lines={flowLines} bg={kqToday?.points.map(p => ({ t: p.t, v: p.c }))} bgBase={q("^KQ11")?.prevClose} />
        {/* 옵션·종목 수급은 한 칸에 세로로 — 남는 폭을 수급 그래프 세 칸에(사용자 요청 2026-10-23) */}
        <div className="grid grid-rows-[auto_1fr] gap-1.5 min-h-0">   {/* 옵션만 — 시장 신호는 아래 외국인 선물 그래프 읽기 오른쪽으로(사용자 2026-12-10) */}
        {/* 종목 수급 표는 뺐다(사용자 2026-11-04 "삭제") */}
        <OptionBox opt={opt} vk={vk} dim={!weekday} frgn={kisOptInv} px={ks200} tape={optTape} gross={optGross} />   {/* 장 마감 뒤에도 흐리지 않는다 — 주말만(사용자 2026-11-11 "여기도 흐림 안 되게") */}
        </div>
      </div>

      {/* 외국인 K200 선물 — 누적 순매수·정리율·15분 변화 + 시장 미결제약정(사용자 2026-11-03) */}
      <ForeignFuturesPanel flow={ff} fut={fut} spotFlow={kf} price={futToday} kospi={ksToday?.points.map(p => ({ t: p.t, v: p.c }))} kospiBase={ksToday?.base ?? q("^KS11")?.prevClose}
        side={sigBox("시장 신호", sig.filter(n => !n.code), "아직 없음 — 코스피 외국인·선물·옵션 신호가 여기에", false, "lg:max-h-[360px] max-h-[300px]",
          mktSummary && (
            <div className="mb-1.5 px-2 py-1.5 rounded bg-gray-50 border border-gray-200 text-[12.5px] leading-snug" title="아래 신호들을 숫자 규칙으로 묶은 것(AI 아님) — 하락·상승 쪽 신호 수로 결론">
              <b className={mktSummary.tone}>요약: {mktSummary.verdict}</b> <span className="text-[11px] text-gray-400">(하락 {mktSummary.bear} · 상승 {mktSummary.bull})</span>
              <div className="text-gray-700">{mktSummary.text}</div>
            </div>
          ))} />   {/* 시장 신호 — 길어지면 안에서 스크롤 */}
      </div>

    </div>
  );
}

// VI 발동(오늘, 한국투자) — 있을 때만 한 줄(사용자 2026-11-02). 1분마다
/** 국내 체결 칸 묶음 — ETF 구성 '수급보기'(사용자 2026-12-15 "국내, 일본 다 되도록"). 반도체 수급 탭의 체결 칸(TickPanel)을 종목 수 자유로:
 *  칸마다 자기 훅(KrFlowCell). 프로그램·선물·호가 같은 무거운 칸은 빼고 체결·큰 체결·외국인/기관 잠정치·배경 코스피만 */
export function KrFlowGrid({ stocks, sortPct }: { stocks: readonly { code: string; name: string; desc?: string }[]; sortPct?: boolean }) {
  const codes = stocks.map(s => s.code);
  const { data: px } = useQuery({ queryKey: ["kr-flow-grid-px", codes.join(",")], queryFn: () => fetchTossPrices(codes), refetchInterval: 5_000, staleTime: 3_000 });
  const { data: ks } = useQuery({ queryKey: ["daum-index-today", "KOSPI"], queryFn: () => fetchDaumIndexToday("KOSPI"), refetchInterval: FLOW_MS, staleTime: 30_000 });
  const pOf = (c: string) => px?.find(p => p.ticker === c);
  const pctOf = (c: string) => { const p = pOf(c); return p && p.prevClose > 0 ? (p.price / p.prevClose - 1) * 100 : undefined; };
  const rank = new Map(sortPct ? [...stocks].sort((a, b) => (pctOf(b.code) ?? -1e9) - (pctOf(a.code) ?? -1e9)).map((x, i) => [x.code, i]) : []);
  const kospi = ks?.points.map(p => ({ t: p.t, v: p.c }));
  // 확대·축소·마우스 시각을 모든 칸이 같이(반도체 수급 탭 두 칸과 같은 TickLink, 사용자 2026-12-15 "스크롤이 각각 되는데? 한번에")
  const [vis, setVis] = useState<number | null>(null);
  const [hovT, setHovT] = useState<string | null>(null);
  const link: TickLink = { vis, setVis, hovT, setHovT };
  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 min-[1400px]:grid-cols-4 [&>*]:min-w-0">   {/* 한 줄 4칸(사용자 2026-12-15) · grid-cols-1 = 칸이 글자 폭만큼 화면 밖으로 넓어지지 않게(사용자 2026-12-23 "채팅 아이콘이 오른쪽으로 밀렸어") */}
      {stocks.map(s => (
        <KrFlowCell key={s.code} code={s.code} name={s.name} desc={s.desc} order={rank.get(s.code)}
                    price={pOf(s.code)?.price} base={pOf(s.code)?.prevClose || undefined} kospi={kospi} kospiBase={ks?.base} link={link} />
      ))}
    </div>
  );
}
function KrFlowCell({ code, name, desc, order, price, base, kospi, kospiBase, link }: { code: string; name: string; desc?: string; order?: number; price?: number; base?: number; kospi?: { t: string; v: number }[]; kospiBase?: number; link: TickLink }) {
  const flow = useTickFlow(code);
  const { data: rows, dataUpdatedAt } = useQuery({
    queryKey: ["semi-today-inv", code], queryFn: async () => {   // 반도체 수급 탭과 같은 키·같은 기록(lib/invTape)
      const rows = await fetchInvestorHistory(code, 2);
      const r = rows[0], p = r?.종가;
      if (r && r.date === kstDate() && p) recordInv(code, (r.외국인 * p) / 1e8, (r.기관 * p) / 1e8);
      return rows;
    },
    refetchInterval: 60_000, staleTime: 30_000, retry: 1,
  });
  const invTape = useMemo(() => readInvTape(code), [code, dataUpdatedAt]);   // eslint-disable-line react-hooks/exhaustive-deps
  const r = rows?.[0], inv = r && r.date === kstDate() ? r : undefined;
  return (
    <div style={order != null ? { order } : undefined} className="flex flex-col min-w-0">
      {desc && <div className="text-[10.5px] text-gray-400 text-right -mb-1">{desc}</div>}
      <div className="h-[430px] grid min-h-0">
        <TickPanel bigName link={link} code={code} name={name} flow={flow} base={base} inv={inv} invTape={invTape} price={price} kospi={kospi} kospiBase={kospiBase} onTitle={() => openStockInfo(code, name)} />
      </div>
    </div>
  );
}

function KisViStrip({ code }: { code: string }) {
  const q = useQuery({ queryKey: ["kis-vi", code], queryFn: () => fetchKisViToday(code), refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const ev = q.data ?? [];
  if (!ev.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11.5px]">
      <b className="text-amber-800">⚡ VI 발동 {ev.length}회</b>
      {ev.map((e, i) => (
        <span key={i} className={`px-1.5 rounded tabular-nums ${e.dir === "상승" ? "bg-rose-100 text-rose-700" : e.dir === "하락" ? "bg-blue-100 text-blue-700" : "bg-white text-gray-700"}`}>
          {e.time} {e.kind}{e.dir ? `·${e.dir}` : ""}{e.price ? ` ${e.price.toLocaleString()}` : ""}
        </span>
      ))}
      <span className="text-[10px] text-gray-400 ml-auto">변동성 완화장치 — 2분간 단일가 · 한투</span>
    </div>
  );
}

// 주식선물 근월물 카드(종목정보 창) — 한국투자 Open API(lib/kisFutures). 현물과 등락이 거의 같아 현물에 없는 것을 아래 줄에:
//   베이시스(선물 − 현물, 현물 대비 %) · 미결제약정(증감). % = 선물 전일 종가 대비.
function StockFutCard({ code, spot, dim }: { code: string; spot?: number; dim?: boolean }) {
  const q = useQuery({ queryKey: ["kis-fut-quote", code], queryFn: () => fetchKisFutQuote(code), refetchInterval: 10_000, staleTime: 5_000, retry: 1 });
  const d = useQuery({ queryKey: ["kis-fut-day", code], queryFn: () => fetchKisFutDay(code), refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const f = q.data;
  const basis = f && spot && spot > 0 ? (f.price / spot - 1) * 100 : undefined;
  const sub = q.error ? `⚠️ ${(q.error as Error).message}`
    : f ? [basis != null ? `베이시스 ${basis >= 0 ? "+" : ""}${basis.toFixed(2)}%` : "",
           f.oi != null ? `미결제 ${f.oi.toLocaleString()}${f.oiChg ? `(${f.oiChg > 0 ? "+" : ""}${f.oiChg.toLocaleString()})` : ""}` : ""].filter(Boolean).join(" · ")
    : undefined;
  const s = d.data;
  // 제목 = "선물 11월물"(코드 끝 두 자리 = 만기 월) — 코드(A50611)만으론 무엇인지 몰랐다. (사용자 2026-11-02)
  const month = f?.code ? `${Number(f.code.slice(-2))}월물` : "";
  return <Card title={`선물 ${month}`} price={f?.price} pct={f?.pct} unit="원" sub={sub} dim={dim}
               chart={s && s.closes.length > 1 && <Sparkline data={s.closes} xs={s.xs} baseline={s.base ?? f?.base} markXs={s.markXs}
                                                            width={300} height={70} className="w-full h-full" strokeWidth={1.2} />} />;
}

function Card({ title, price, pct, sub, subHint, chart, unit, dim: dimIn, breadth, onTitle, krCode, tag }: {
  tag?: { reg: number; ext: number; label: string; hint: string };   // 미국 종목 정규장 밖 — 정규·데이/프리/애프터 꼬리표(krCode 와 같은 모양)
  krCode?: string;   // 국내 종목 — 정규장 뒤엔 정규·애프터 노란 꼬리표(큰 % 는 어제 종가 대비 = 통합)
  onTitle?: () => void;   // 이름을 누르면(사용자 2026-11-24 "종목명 클릭되게") — 종목 = 종목정보 창, 지수·ETF·선물 = 토스 페이지
  title: string; price?: number; pct?: number; sub?: string; chart?: React.ReactNode; unit?: string;
  subHint?: string;   // 아래 작은 줄 툴팁(베이시스 설명 등)
  breadth?: { up: number; down: number; hint: string };   // 카드 오른쪽 위 — 오른·내린 종목 수(사용자 2026-11-13 "그래프 안에 상승/하락 갯수")
  dim?: boolean;   // 거래 시간이 아니면 흐리게(지수 탭 카드와 같은 '쉬는 중' 표시, 사용자 요청)
}) {
  const dim = dimIn && getDimSleepingEnabled();   // 설정 "장 마감 시 종목 흐리게" 를 따른다(사용자 지적 2026-10-23)
  const krS = useKrRegSplit(krCode, price);
  const split = tag ?? (krS ? { reg: krS.reg, ext: krS.ext, label: "애프터", hint: `정규 = 15:30 정규장 종가 ${Math.round(krS.regPx).toLocaleString()}원·등락 · 애프터 = 그 뒤 움직임(NXT) · 큰 % = 어제 종가 대비(통합)` } : null);
  return (
    <div className={`pg-card relative rounded-lg border border-gray-200 ${split ? "" : "overflow-hidden"} ${dim ? "bg-gray-50 opacity-60 grayscale-[60%]" : "bg-white"}`}
         title={dim ? "지금은 거래 시간이 아닙니다" : undefined}>
      <div className="absolute inset-x-0 bottom-0 top-[40%] pointer-events-none overflow-hidden rounded-b-lg">{chart}</div>
      <div className="relative px-2 pt-1.5">
        {/* 제목 + 오른쪽 위 오른·내린 수 — 한 줄 안에서 나눠 가진다(겹쳐 가리지 않게, 사용자 2026-11-13 "가려져서") */}
        <div className="flex items-center gap-1 min-w-0">
          <div className={`font-bold text-gray-800 truncate min-w-0 ${title.length > 10 ? "text-[10.5px] tracking-tighter leading-6" : ""}`}>{dim && <span className="mr-1 text-[11px] font-normal text-gray-400">zZ</span>}{onTitle ? <button type="button" onClick={onTitle} className="hover:text-blue-700 hover:underline">{title}</button> : title}</div>
          {breadth && breadth.up + breadth.down > 0 && (
            <span className="ml-auto shrink-0 text-[10px] font-bold tabular-nums whitespace-nowrap" title={breadth.hint}>
              <span className="text-rose-600">▲{breadth.up}</span> <span className="text-blue-600">▼{breadth.down}</span>
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-1.5">
          {/* % 가 주인공(사용자 요청) — 크게, 가격은 옆에 작게 */}
          <span className={`text-[22px] leading-tight font-extrabold tabular-nums ${up(pct ?? 0)}`}>{pct != null ? `${sgn(pct)}%` : "-"}</span>
          <span className={`text-[12px] font-semibold tabular-nums ${up(pct ?? 0)}`}>{price != null ? fmtP(price) : "-"}{unit && price != null ? <span className="text-[10px]">{unit}</span> : null}</span>
        </div>
        {split && (
          <div className="absolute -top-2 right-1 z-20 inline-flex items-center gap-1 px-1 py-px rounded border border-yellow-400/60 bg-yellow-50 text-[10px] leading-tight tabular-nums whitespace-nowrap"
               title={split.hint}>
            <span className="text-gray-500">정규</span><b className={up(split.reg)}>{sgn2(split.reg)}</b>
            <AftBadge ext={split.ext} label={split.label} />
          </div>
        )}
        {sub && <div className={`text-[10.5px] text-gray-500 tabular-nums leading-tight ${subHint ? "cursor-help pointer-events-auto" : ""}`} title={subHint}>{sub}</div>}
      </div>
    </div>
  );
}

// 선물 1분봉(한경) 어제+오늘 + 끝에 지금 가격
function FutSpark({ s, live }: { s: DaySeries; live?: number }) {
  const on = !!live && !!s.xs;
  return <Sparkline data={on ? [...s.closes, live!] : s.closes} xs={on ? [...s.xs!, s.rolling ? 1 : s.xs![s.xs!.length - 1] + 0.001] : s.xs}
                    width={300} height={70} className="w-full h-full" strokeWidth={1.2}
                    baseline={s.base} prevBaseline={s.prevBase} markIndex={s.openIdx} closeIndex={s.closeIdx} extraMarks={[s.prevOpenIdx, s.prevCloseIdx]} markXs={s.markXs} breakIndex={s.breakIdx} />;
}

// base = 카드의 전일 종가(한국 지수는 야후 previousClose 가 틀릴 때가 있어 카드 값을 우선)
function SparkBg({ sp, base }: { sp: { nextBase?: number; markXs?: { x: number; close?: boolean }[]; closes: number[]; xs?: number[]; openIdx?: number; closeIdx?: number; prevOpenIdx?: number; prevCloseIdx?: number; prevClose?: number; breakIdx?: number; prevBase?: number }; base?: number }) {
  return <Sparkline data={sp.closes} xs={sp.xs} width={300} height={70} className="w-full h-full" strokeWidth={1.2}
                    baseline={base && base > 0 ? base : sp.prevClose} markIndex={sp.openIdx} closeIndex={sp.closeIdx} extraMarks={[sp.prevOpenIdx, sp.prevCloseIdx]} markXs={sp.markXs} breakIndex={sp.breakIdx} prevBaseline={sp.prevBase} nextBaseline={sp.nextBase} />;
}

const TICK_SCROLL = "semi-tick-scroll";   // 종목 칸끼리 좌우 위치 맞추기
interface TickLink { vis: number | null; setVis: React.Dispatch<React.SetStateAction<number | null>>; hovT: string | null; setHovT: (t: string | null) => void }

// 종목 실시간 체결 — 1분 막대(순매수 체결 금액, 위 빨강·아래 파랑) + 가격 선(회색) + 누적 순매수 선(주황)
//   onTitle — 제목을 누르면 ⚡ 종목 체결 팝업(같은 화면을 이 종목 하나로)
// 신용(개인 빚투) 한 줄 — 한투 신용잔고 일별(2거래일쯤 늦다). 앱 + 한국투자 연동일 때만(사용자 2026-11-05 "개인이 신용으로 사는지")
function CreditLine({ code }: { code: string }) {
  const { data } = useQuery({ queryKey: ["kis-credit", code], queryFn: () => fetchKisCredit(code), enabled: isKisLinkOn(), staleTime: 3_600_000, refetchInterval: 3_600_000, retry: 1 });
  const d = data?.[0], p = data?.[1];
  if (!d) return null;
  const net = d.newAmt - d.rdmpAmt;
  const dg = p ? d.gvrt - p.gvrt : null;
  return (
    <div className="flex flex-wrap gap-x-3 tabular-nums -mt-0.5 mb-1 text-[11.5px]"
         title={`한국투자 신용잔고 일별 — 결제 뒤 집계라 실시간이 아니다(2거래일쯤 늦다).\n신용 비중 = 그날 거래량 중 신용 매수 몫, 신용 순증 = 새로 빌려 산 금액 − 갚은 금액, 잔고율 = 상장 주식 중 신용으로 산 몫.\n신용 매수는 거의 개인이라 '개인이 빚내서 사는 정도'로 읽는다`}>
      <span className="text-gray-500">신용 {d.date.slice(4, 6)}/{d.date.slice(6, 8)}</span>
      <span className="whitespace-nowrap"><span className="text-gray-500">비중</span> <b className="text-gray-800">{d.gvrt.toFixed(2)}%</b>{dg != null && <span className={`text-[10.5px] ${up(dg)}`}> ({dg > 0 ? "+" : ""}{dg.toFixed(2)})</span>}</span>
      <span className="whitespace-nowrap"><span className="text-gray-500">순증</span> <b className={up(net)}>{wonSigned(net)}</b></span>
      <span className="whitespace-nowrap"><span className="text-gray-500">잔고</span> <b className="text-gray-800">{wonAmt(d.rmndAmt)}</b> <span className="text-[10.5px] text-gray-400">({d.rmndRate.toFixed(2)}%)</span></span>
    </div>
  );
}

/** 국내 종목 정규장 뒤(15:30~다음 장 전) — 정규장 종가·등락 + 애프터(정규장 종가 뒤 움직임). 야후 15:30 종가로 확인될 때만(사용자 2026-12-02 "국내에도") */
function useKrRegSplit(code: string | undefined, nowPx: number | undefined) {
  const on = !!code && isKrAfterWindow();
  const q = useQuery({ queryKey: ["kr-reg-close", code], queryFn: () => fetchKrRegularPrices([code!]).then(m => m.get(code!) ?? null), enabled: on, staleTime: 10 * 60_000, retry: 1 });
  const kr = q.data;
  return on && kr?.fromYahoo && kr.regularPrice > 0 && nowPx && Math.abs(nowPx / kr.regularPrice - 1) < 0.15
    ? { reg: kr.regularPct, regPx: kr.regularPrice, ext: (nowPx / kr.regularPrice - 1) * 100 } : null;
}
const sgn2 = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
function AftBadge({ ext, label = "애프터" }: { ext: number; label?: string }) {
  return <span className={`px-1 rounded text-white font-bold ${ext > 0 ? "bg-rose-500" : ext < 0 ? "bg-blue-500" : "bg-gray-400"}`}>{label} {sgn2(ext)}</span>;
}

/** 반도체 수급(미국) — 체결 칸 밖 미국 종목 카드(국내 삼성전자 카드 꼴). 야후 묶음 1콜 + 하루 그래프 1콜(사용자 2026-12-02 "아래 삼성전자처럼") */
export function UsSemiMoreCards() {
  const syms = US_SEMI_MORE.map(x => x.sym);
  const qq = useQuery({ queryKey: ["us-semi-more"], queryFn: () => fetchYahooBatch(US_SEMI_MORE.map(x => ({ symbol: x.sym, name: x.name }))), refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  // 그래프 기간(헤더)이 24시간이 아니면 야후 일봉으로(사용자 2026-12-16 "여긴 1개월 그래프 안되고 24시간 고정 ?") — 국내 카드(SemiDashTab)와 같은 캐시 키
  const chartRange = useChartRange();
  const hist = historyRange(chartRange);
  const histOn = chartRange !== "day";
  const sp = useQuery({ queryKey: ["us-semi-more-spark"], queryFn: () => fetchYahooSparkDay(syms), enabled: !histOn, refetchInterval: 5 * 60_000, staleTime: 4 * 60_000, retry: 1 });
  const histQs = useQueries({ queries: syms.map(sym => ({
    queryKey: ["yahoo-chart", sym, hist], queryFn: () => fetchDashboardChart(sym, hist), enabled: histOn, staleTime: 60 * 60_000, retry: 1,
  })) });
  const open = isMarketOpen("US_INDEX");
  // 주말(ET 금 20:00 ~ 일 20:00)엔 애프터 값이 남아 있어도 흐리게 — 애프터 꼬리표만 보고 '거래 중'으로 봤다(사용자 2026-12-12)
  const weekend = usWeekendClosedNow();
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-x-1.5 gap-y-3 pt-1.5 auto-rows-[118px] shrink-0">
      {US_SEMI_MORE.map(x => {
        const q = qq.data?.get(x.sym);
        const e = q ? usRegExtOf(x.sym, q) : null;
        const ext = e && Math.abs(e.aft) >= 0.005 ? e : null;
        const pct = ext ? comboPct(ext.reg, ext.aft) : q ? (q.regularPct ?? q.pct) : undefined;
        const s = histOn ? undefined : sp.data?.get(x.sym);
        const hd = histOn ? histQs[syms.indexOf(x.sym)]?.data : undefined;
        const hl = hd && hd.length > 1 ? trimByRange(hd, chartRange) : null;
        return <Card key={x.sym} title={`${x.name}`} price={ext ? ext.price : q?.price} pct={pct} unit={x.sym.startsWith("^") ? undefined : "$"} dim={weekend || (!open && !ext)}
                     onTitle={x.sym.startsWith("^") ? undefined : () => openForeignStockInfo(x.sym, x.name)}
                     sub={`${x.g} · ${x.sym}`} subHint={x.hint}
                     tag={ext ? { reg: ext.reg, ext: ext.aft, label: ext.ses, hint: `정규 = 최근 정규장 종가 $${ext.regPrice.toFixed(2)}·등락 · ${ext.ses} = 그 뒤 움직임 · 큰 % = 전날 정규장 종가 대비(통합)` } : undefined}
                     chart={hl ? <Sparkline data={hl} width={300} height={70} className="w-full h-full" strokeWidth={1.2} baseline={hl[0]} />
                          : s && s.closes.length > 1 ? <SparkBg sp={s} base={q?.prevClose} /> : undefined} />;
      })}
    </div>
  );
}

// 그래프의 주식선물 초록 점선 — 외국인 누적 선으로 바꿨다(사용자 2026-12-07)
const SHOW_FUT_LINE: boolean = false;
function TickPanel({ bigName, name, flow, day, onTitle, base: baseProp, prog, inv, invTape, price, link, kospi, kospiBase, code, short, sideOut }: { sideOut?: boolean; bigName?: boolean; invTape?: InvPt[]; short?: { date: string; ratio: number }[]; code?: string; name: string; flow: TickFlow; day?: DayStrength; onTitle?: () => void; base?: number; prog?: ProgPt[]; inv?: Investor; price?: number; link?: TickLink; kospi?: { t: string; v: number }[]; kospiBase?: number }) {   // kospi = 배경 코스피 1분   // inv = 오늘 투자자 잠정치(토스)   // prog = 오늘 프로그램 누적(억원, 한투)   // base = 어제 종가(가격 글자 옆 등락률)
  // 지난 거래일을 보여 줄 땐(주말·장 전) 그날의 전일 종가가 기준(사용자 2026-11-21) — 아니면 어제 종가
  const base = flow.prevDay && flow.prevBase ? flow.prevBase : baseProp;
  // 최근 1시간만 한 화면 폭에, 그 전은 왼쪽으로 스크롤(사용자 2026-11-04 "1시간으로, 지난 건 스크롤로") — 오늘 켠 뒤 전부 그린다
  // 어제(바로 전 거래일, 정규장 시작부터)를 오늘 앞에 붙인다 — pn = 어제 분 수. 어제 봉의 % 는 그날 기준(prevMsBase)(사용자 2026-12-03 "국내도 어제 시작가부터")
  const tms = flow.minutes;
  const pms = flow.prevMs ?? [];
  const pn = pms.length;
  const ms = useMemo(() => (pn ? [...pms, ...tms] : tms), [pms, tms, pn]);
  const kOf = (i: number) => (i < pn ? `P${ms[i].t}` : ms[i].t);   // 마우스 분 열쇠 — 어제·오늘 같은 시각이 겹치지 않게
  const bOf = (i: number) => (i < pn ? (flow.prevMsBase ?? base) : base);
  const dayLab = flow.prevMsDay ? `${+flow.prevMsDay.slice(5, 7)}/${+flow.prevMsDay.slice(8, 10)}` : "";
  // 기본 화면 = 오늘만(프리장 08:00부터) — 어제는 왼쪽으로 끌거나 휠로 줄이면(사용자 2026-12-03 "오늘 화면은 오늘 프리장부터")
  // 한 화면 분 수 — 기본 1시간, 마우스 휠로 확대(10분까지)·축소(켠 뒤 전부까지)(사용자 2026-11-04 "휠로 확대 축소")
  //   기본 = 켠 뒤 전부 한 화면(사용자 2026-11-04 "전체를 보여주는 걸 기본으로") — null 이면 전체
  //   두 종목 칸은 확대·축소와 좌우 위치가 같이 움직인다(사용자 2026-11-04 "두 개가 같이 연동") — 부모가 vis 를 쥐면 그걸 쓴다
  const [visLocal, setVisLocal] = useState<number | null>(null);   // 기본 = 하루 전체 한 화면(사용자 2026-11-24)
  // 주식선물 근월물(한투, 앱 전용) — 1분봉 60초·현재가 10초. 종목정보 창 선물 칸과 같은 캐시 키(사용자 2026-12-01 "삼전 하이닉스 개별 선물도")
  const futOn = !!code && kisFutAvailable() && hasStockFutures(code);
  const futDay = useQuery({ queryKey: ["kis-fut-day", code], queryFn: () => fetchKisFutDay(code!), enabled: futOn, refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const futQ = useQuery({ queryKey: ["kis-fut-quote", code], queryFn: () => fetchKisFutQuote(code!), enabled: futOn, refetchInterval: 10_000, staleTime: 5_000, retry: 1 });
  // 주식선물 실시간 체결(한투 웹소켓 H0ZFCNT0, 앱 0.1.21+·실전만) — 누적 매수·매도 체결 수량의 차이를 1분마다 원(× 거래승수 10주 × 가격)으로 쌓는다.
  //   켠 뒤부터만(첫 체결은 기준만 잡는다 — 하루 누적이 한 분에 몰리지 않게). 아래 '선물' 막대 띠 · 머리 줄 가격(10초 REST 보다 우선)
  const [, setFutVer] = useState(0);
  useEffect(() => { if (!futOn || !code) return; const off1 = onFut(code, () => setFutVer(v => v + 1)); const off2 = watchFut(code); return () => { off1(); off2(); }; }, [futOn, code]);
  const { minutes: futMin, last: futLive } = futOn && code ? futFlow(code) : { minutes: {} as Record<string, FutMinute>, last: undefined };
  // 1분봉(REST)이 실패·지연돼도 선이 쌓이게 — 10초 현재가·실시간 체결을 그 분 마지막 값으로 모은다(사용자 2026-12-01 "안 나오는데")
  const [futSeen, setFutSeen] = useState<Record<string, number>>({});
  const nowHm = () => { const k = new Date(Date.now() + 9 * 3600_000); return `${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`; };
  useEffect(() => { const q = futQ.data; if (q) { const t = nowHm(); setFutSeen(m => (m[t] === q.price ? m : { ...m, [t]: q.price })); } }, [futQ.data]);
  useEffect(() => { if (futLive) { const t = futLive.time.slice(0, 5); setFutSeen(m => (m[t] === futLive.price ? m : { ...m, [t]: futLive.price })); } }, [futLive]);
  const futPts = useMemo((): { t: string; v: number }[] => {
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const by = new Map<string, number>();
    const d = futDay.data;
    if (d?.xs) d.xs.forEach((f, k) => by.set(hm(525 + Math.round(f * 420)), d.closes[k]));
    for (const [t, v] of Object.entries(futSeen)) if (t >= "08:45" && t <= "15:45") by.set(t, v);
    return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([t, v]) => ({ t, v }));
  }, [futDay.data, futSeen]);
  const vis = link ? link.vis : visLocal;
  const setVis = link ? link.setVis : setVisLocal;
  const ALL = Math.max(10, ms.length);   // 전체 = 켠 뒤 분 수 그대로 폭을 채운다(처음엔 넓게, 쌓이면서 좁아짐 — 사용자 2026-11-05)
  const DEF = pn ? Math.max(10, tms.length) : ALL;   // 기본(vis = null). Infinity = 어제까지 전부
  const VIS = vis == null ? DEF : Math.min(vis, ALL);
  // 오른쪽 여백 — 선 끝 글자(지금 가격·누적)가 선 **오른쪽**에 붙을 자리(사용자 2026-11-04 "금액이 선 오른쪽에, 오른쪽을 여유 있게")
  const RP = 150, PAD = 4;   // 한 화면(600) 기준 25%
  // 그래프 폭 배율(1 = 한 화면) — 한 화면(600)에서 여백을 뺀 자리에 VIS 분이 꼭 들어가게.
  //   전엔 여백을 빼지 않아 오늘 분의 1/4 이 왼쪽으로 밀려 '오늘 한 화면' 이 08:02 쯤부터 보였다(사용자 2026-12-07 "오늘 시작부터는 보여야지")
  const sc = Math.max(1, (PAD + RP + ms.length * (600 - PAD - RP) / VIS) / 600);
  const W = 600 * sc, H = 220;
  const scRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const drag = useRef<{ x: number; left: number } | null>(null);
  // 마우스 분 — 두 종목 칸이 같은 시각으로 같이 움직인다(사용자 2026-11-05 "삼전 하닉 같이"). 분 시각(HH:MM)으로 나눠 쓴다
  const [hovLocal, setHovLocal] = useState<string | null>(null);
  const hovT = link ? link.hovT : hovLocal;
  const setHovT = link ? link.setHovT : setHovLocal;
  const hovI = hovT ? ms.findIndex((_, i) => kOf(i) === hovT) : -1;
  const hov = hovI >= 0 ? { i: hovI } : null;   // 마우스로 끌기 시작점                           // 오른쪽 끝(지금)에 붙어 있나 — 사용자가 지난 쪽을 보는 중이면 새 분이 와도 안 끌고 간다
  // 오른쪽 끝(지금)에 붙이기 — 기본이 2시간이 되면서(사용자 2026-11-21) 처음 그릴 때 왼쪽(아침)부터 보였다 → 그린 다음 프레임에 한 번 더
  // 지금 보이는 가로 범위(0~1) — 최고·최저를 화면 안에서 찾는다(사용자 2026-11-21 "최고가가 현재 그래프 상에서 최고가로", 국내도)
  const [vr, setVr] = useState<[number, number]>([0, 1]);
  const measureVr = () => { const el = scRef.current; if (el && el.scrollWidth) setVr([el.scrollLeft / el.scrollWidth, (el.scrollLeft + el.clientWidth) / el.scrollWidth]); };
  useEffect(() => {
    const go = () => { const el = scRef.current; if (el && stick.current) el.scrollLeft = el.scrollWidth; measureVr(); };
    go(); const id = requestAnimationFrame(go); const t = setTimeout(go, 300);
    return () => { cancelAnimationFrame(id); clearTimeout(t); };
  }, [ms.length, ms.length > 0]);
  // 휠 — 마우스 자리를 기준점으로 확대·축소(오른쪽 끝에 붙어 있었으면 계속 끝에). 가로 휠(트랙패드 좌우)은 그대로 스크롤.
  //   React onWheel 은 passive 라 페이지 스크롤을 못 막는다 → 직접 등록
  const zoomAt = useRef<{ fx: number; px: number } | null>(null);
  const pinch = useRef(0);   // 두 손가락 거리(모바일 확대·축소)
  const syncing = useRef(false);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ from: string; gap: number }>).detail, el = scRef.current;
      if (!el || d.from === name) return;
      const left = Math.max(0, el.scrollWidth - el.clientWidth - d.gap * el.scrollWidth);
      if (Math.abs(el.scrollLeft - left) < 1) return;
      syncing.current = true;
      el.scrollLeft = left;
    };
    window.addEventListener(TICK_SCROLL, on);
    return () => window.removeEventListener(TICK_SCROLL, on);
  }, [name]);
  const msLen = useRef(ms.length); msLen.current = ms.length;
  const defRef = useRef(DEF); defRef.current = DEF;
  const hasChart = ms.length > 0;
  useEffect(() => {
    const el = scRef.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), px = e.clientX - r.left;
      zoomAt.current = { fx: (px + el.scrollLeft) / el.scrollWidth, px };
      setVis(v => {
        const all = Math.max(10, msLen.current);
        const n = Math.max(10, Math.round(Math.min(v ?? defRef.current, all) * (e.deltaY > 0 ? 1.2 : 1 / 1.2)));
        return n >= all ? Infinity : n;   // 끝까지 줄이면 '전체'(어제까지, 새 분이 와도 계속 전체)
      });
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [hasChart]);
  useLayoutEffect(() => {
    const el = scRef.current, z = zoomAt.current;
    if (el && !z && stick.current) { el.scrollLeft = el.scrollWidth; return; }   // 옆 칸이 확대했을 때 — 끝에 붙어 있었으면 계속 끝
    if (!el || !z) return;
    zoomAt.current = null;
    el.scrollLeft = stick.current ? el.scrollWidth : z.fx * el.scrollWidth - z.px;
  }, [vis]);
  const nets = ms.map(m => m.buyAmt - m.sellAmt);
  let acc = 0;
  const cum = nets.map((v, i) => (acc = (i === pn ? 0 : acc) + v));   // 오늘 첫 분에서 0 부터 다시
  // 프로그램 순매수(한투, 사용자 2026-11-04 "실시간 체결 그래프에 프로그램 매매도") — 그래프 왼쪽 끝 분을 0으로 맞춰 주황 누적(켠 뒤 합계)과 **같은 축**(원)에.
  //   둘이 같이 가면 프로그램이 끄는 흐름, 엇갈리면 다른 주체(개인·일반 외국인)가 반대로 사는 흐름
  const progAt = (t: string) => { if (!prog?.length) return null; let v: number | null = null; for (const p of prog) { if (p.t <= t) v = p.v; else break; } return v; };
  const p0 = tms.length ? (progAt(tms[0].t) ?? prog?.[0]?.v ?? null) : null;   // 프로그램은 오늘 기록만 — 어제 칸은 비운다
  const progLine = p0 == null ? [] : ms.map((m, i) => { if (i < pn) return null; const v = progAt(m.t); return v == null ? null : (v - p0) * 1e8; });
  // 누적(주황)·프로그램(보라)은 **축 따로** — 프로그램이 수천억이라 같은 축이면 켠 뒤 누적(수백억)이 0선에 붙어 안 움직였다(사용자 2026-11-04)
  const mxCum = Math.max(1, ...cum.map(Math.abs));
  // 프로그램 매수(위)·매도(아래) — 화면 시작 시각부터 늘어난 양(원). 순매수(보라)와 같은 축(사용자 2026-11-05 "매수/매도 같이")
  const progBS = (k: "b" | "s") => {
    if (!prog?.some(p => p[k] != null)) return [] as (number | null)[];
    const at = (t: string) => { let v: number | null = null; for (const p of prog) { if (p.t <= t) v = p[k] ?? v; else break; } return v; };
    const z = tms.length ? (at(tms[0].t) ?? prog.find(p => p[k] != null)?.[k] ?? null) : null;
    return z == null ? [] : ms.map((m, i) => { if (i < pn) return null; const v = at(m.t); return v == null ? null : (v - z) * 1e8; });
  };
  const progBuy = progBS("b"), progSell = progBS("s");
  // 프로그램 1분 막대 — 분마다 늘어난 매수·매도(원)(사용자 2026-11-05 "프로그램 매도/매수도 1분봉으로"). 앞 분 값이 없으면 비운다
  const progMin = ms.map((_, i) => {
    if (i === 0) return null;
    const b1 = progBuy[i], b0 = progBuy[i - 1], s1 = progSell[i], s0 = progSell[i - 1];
    if (b1 == null || b0 == null || s1 == null || s0 == null) return null;
    return { b: Math.max(0, b1 - b0), s: Math.max(0, s1 - s0) };
  });
  const hasProgMin = progMin.some(x => x && (x.b || x.s));

  const mxProg = Math.max(1, ...progLine.map(v => Math.abs(v ?? 0)));
  // 외국인 누적 순매수(토스 KRX 잠정치, 억원) — 오늘 장 시작부터의 누적 그대로(0 = 장 시작). 켠 뒤부터 1분마다 쌓은 값(lib/invTape).
  //   축 따로(프로그램처럼) — 0선은 가운데. 기록 사이 분은 앞 값을 이어 계단으로(사용자 2026-12-07 "외국인 수급을 그래프에 시간별로")
  // 켜기 전 시간 채우기 — 한투 장중 추정(증권사 가집계 누계, 외국인 1~4차 = 09:30·11:20·13:20·14:30, 앱 전용). 같은 자료를 종목정보 창 '장중 추정' 도 쓴다(쿼리키 같음).
  //   쌓은 기록(invTape)이 시작되기 전 시각만 끼운다 — 그 뒤는 토스 잠정치(사용자 2026-12-07 "한투 api 확인해보기로 한거")
  const kisEst = useQuery({ queryKey: ["kis-inv-est", code], queryFn: () => fetchKisInvestorEstimate(code!), enabled: !!code && isKisLinkOn(), refetchInterval: 5 * 60_000, staleTime: 2 * 60_000, retry: 1 });
  // 입력 구분(bsop_hour_gb) 1~5 = 09:30·10:00·11:20·13:20·14:30(한투 문서) — 10:00(2)은 기관만 넣는 차수라 외국인은 건너뛴다.
  //   처음엔 4칸으로 짝지어 2차(10:00)가 11:20 에 찍혔다(사용자 2026-12-07 "11시 20분 이전으로 안 가는데")
  const EST_T: Record<string, string> = { "1": "09:30", "2": "10:00", "3": "11:20", "4": "13:20", "5": "14:30" };
  const pxNow = price ?? ms[ms.length - 1]?.close ?? 0;
  const tapeStart = invTape?.[0]?.t ?? "99:99";
  const estPts: InvPt[] = (kisEst.data ?? []).flatMap(r => {
    const t = EST_T[String(Number(r.seq))];
    return t && r.seq !== "2" && Number(r.seq) !== 2 && r.frgn != null && pxNow > 0 && t < tapeStart ? [{ t, f: (r.frgn * pxNow) / 1e8, i: ((r.orgn ?? 0) * pxNow) / 1e8 }] : [];
  }).sort((a, b) => a.t.localeCompare(b.t));
  const estRaw = (kisEst.data ?? []).map(r => `${r.seq}차 ${r.frgn?.toLocaleString() ?? "-"}주`).join(" · ");
  const invAll: InvPt[] = [...estPts, ...(invTape ?? [])];
  const invAt = (t: string) => { if (!invAll.length) return null; let v: number | null = null; for (const p of invAll) { if (p.t <= t) v = p.f; else break; } return v; };
  const invLine = invAll.length ? ms.map((m, i) => (i < pn ? null : invAt(m.t))) : [];
  const invLast = invAll.length ? invAll[invAll.length - 1].f : null;
  const mxInv = Math.max(1, ...invLine.map(v => Math.abs(v ?? 0)));
  const prices = ms.map(m => m.close);
  // 가격 축은 최소 ±0.2% 폭 — 켠 직후 한 호가(0.1%)만 움직여도 위아래 끝까지 그어져 세로선처럼 보였다
  // 눈금에 전일 종가도 넣는다 — 크게 빠진 날 전일 종가가 화면 밖이라 가로선이 안 보였다(사용자 2026-11-23 "전일 종가 가로선이 안 보여")
  //   → 멀면 눈금에서 빼고(가격 움직임이 납작해졌다, 사용자 2026-11-23) 위·아래 끝에 '전일 종가 ↑' 로만 표시
  const pRaw = (Math.max(...prices) - Math.min(...prices)) || Math.max(...prices) * 0.004;
  const baseNear = !!(base && base > 0 && base >= Math.min(...prices) - pRaw * 1.5 && base <= Math.max(...prices) + pRaw * 1.5);
  const yb = pn && flow.prevMsBase && flow.prevMsBase > 0 ? flow.prevMsBase : 0;
  const ybNear = !!(yb && yb >= Math.min(...prices) - pRaw * 1.5 && yb <= Math.max(...prices) + pRaw * 1.5);
  const pv = [...prices, ...(baseNear ? [base!] : []), ...(ybNear ? [yb] : [])];
  const pMid = (Math.min(...pv) + Math.max(...pv)) / 2;
  const pR = Math.max(Math.max(...pv) - Math.min(...pv), pMid * 0.004) * 1.45, pMin = pMid - pR / 2;
  const bw = (W - PAD - RP) / (sc > 1 ? ms.length : Math.max(VIS, ms.length));
  const xOf = (i: number) => PAD + i * bw + bw / 2;
  // 장 구간 세로선 — 토스 시간표(수능 등 밀린 날도): 장전 시작·정규 시작·정규 끝·애프터 끝. 그 시각 뒤 첫 분의 왼쪽 경계(사용자 2026-11-23 "장시작·종료 세로선이 안 보여")
  const sched = krSchedule();
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  //   정규장 시작·끝 두 개만(사용자 2026-11-23 "세로는 정규장 시작/종료 2개만") — 장전(08:30 동시호가)은 NXT 프리(08:00)와 헷갈렸다
  const sessMarks = ([[sched.regStart, "정규 시작"], [sched.regEnd, "정규 끝"]] as [number | undefined, string][])
    .flatMap(([m, label]) => {
      if (m == null) return [];
      const i = ms.findIndex((x, k) => k >= pn && toMin(x.t) >= m);
      const yi = pn && label === "정규 끝" ? ms.findIndex((x, k) => k < pn && toMin(x.t) >= m) : -1;   // 어제 — 첫 분이 정규 시작이라 끝선만
      return [
        ...(yi > 0 ? [{ x: xOf(yi) - bw / 2, label: `${label}`, main: true }] : []),
        ...(i > pn ? [{ x: xOf(i) - bw / 2, label, main: true }] : []),
      ];
    });
  const dayCut = pn && pn < ms.length ? xOf(pn) - bw / 2 : null;   // 어제 | 오늘 경계
  // 어제 종가 점선은 어제 정규장 끝(15:30)부터 — 그 앞은 잇지 않는다(사용자 2026-12-03 "어제 정규끝까지만 연결")
  const yEndI = pn ? ms.findIndex((x, k) => k < pn && toMin(x.t) >= sched.regEnd) : -1;
  const yEndX = dayCut == null ? null : yEndI > 0 ? xOf(yEndI) - bw / 2 : dayCut;
  // 선 끝 글자 셋(지금 가격·누적·프로그램) — 각자 선 높이를 따르되 겹치면 순서대로 쌓는다(사용자 2026-11-04 "안 겹치게 순서대로")
  // 그래프 칸 실제 높이(px) — 선 끝 글자 간격을 %가 아니라 글자 높이(px)로 잡으려고. 띠가 늘면 칸이 줄어 9%로는 겹쳤다(사용자 2026-11-05)
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotH, setPlotH] = useState(0);
  useEffect(() => {
    const el = plotRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setPlotH(el.clientHeight)); ro.observe(el); setPlotH(el.clientHeight);
    return () => ro.disconnect();
  }, [ms.length > 0]);
  // 이름표 값 자리 — 마우스가 그래프 위에 있으면 그 분, 아니면 마지막 분(사용자 2026-12-07 "hover 시 현재가·프로그램 등은 마우스 위치 값을")
  const vi = hov && hov.i < ms.length ? hov.i : ms.length - 1;
  const lastAt = (arr: (number | null)[], i: number) => { for (let k = Math.min(i, arr.length - 1); k >= 0; k--) if (arr[k] != null) return k; return -1; };   // 그 분 또는 그 앞 마지막 값(프로그램은 늦게 온다)
  const endTop = (() => {
    const out: Record<"price" | "cum" | "prog" | "inv", number | null> = { price: null, cum: null, prog: null, inv: null };
    const want: { k: keyof typeof out; y: number }[] = [];
    if (prices.length) want.push({ k: "price", y: ((PAD + (1 - (prices[vi] - pMin) / pR) * (H - PAD * 2)) / H) * 100 });
    if (cum.length) want.push({ k: "cum", y: (((H / 2) - (cum[vi] / mxCum) * ((H / 2) - PAD)) / H) * 100 });
    const plI = lastAt(progLine, vi), pl = plI >= 0 ? progLine[plI] : null;
    if (pl != null) want.push({ k: "prog", y: (((H / 2) - (pl / mxProg) * ((H / 2) - PAD)) / H) * 100 });
    const ilI = lastAt(invLine, vi), il = ilI >= 0 ? invLine[ilI] : null;
    if (il != null) want.push({ k: "inv", y: (((H / 2) - (il / mxInv) * ((H / 2) - PAD)) / H) * 100 });
    const GAP = plotH > 0 ? Math.max(9, (22 / plotH) * 100) : 9;   // 이름표 높이 ~20px + 틈
    const LO = plotH > 0 ? Math.max(5, (12 / plotH) * 100) : 5, HI = 100 - LO - 2;
    want.sort((a, b) => a.y - b.y);
    const ys = want.map(w => Math.max(LO, Math.min(HI, w.y)));
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + GAP);           // 아래로 밀고
    for (let i = ys.length - 1; i >= 0; i--) { if (ys[i] > HI) ys[i] = HI; if (i > 0 && ys[i - 1] > ys[i] - GAP) ys[i - 1] = ys[i] - GAP; }   // 바닥을 넘으면 위로
    want.forEach((w, i) => { out[w.k] = ys[i]; });
    return out;
  })();
  const mid = H / 2;
  const st1 = strength(tms, 1), st5 = strength(tms, 5), stAll = strength(tms);
  const [legendOpen, setLegendOpen] = useState(false);   // 아래 설명 줄은 닫아 두고 누르면(사용자 2026-12-17 "설명은 닫고 누르면 보이게")
  const [detailOpen, setDetailOpen] = useState(false);
  // 정규장 뒤(15:30~다음 장 전) — 미국 카드처럼 정규장 종가·등락은 노란 꼬리표, 애프터 = 정규장 종가 뒤 움직임, 큰 % = 어제 종가 대비 통합(사용자 2026-12-02 "국내에도")
  const nowPx = price ?? ms[ms.length - 1]?.close;
  const krSplit = useKrRegSplit(code, nowPx);
  const sumPct = krSplit && base && base > 0 && nowPx ? (nowPx / base - 1) * 100 : null;
  return (
    // min-w-0·overflow-hidden — 긴 숫자 줄이 칸을 화면보다 넓게 밀어 그래프가 잘렸다(모바일, 사용자 2026-11-13 "그래프 가로 길이도 화면에 맞춰")
    <div className="pg-card rounded-lg border border-gray-200 bg-white p-2 flex flex-col min-h-0 min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-baseline gap-x-2">
        {onTitle
          ? <button onClick={onTitle} title="크게 보기(팝업)" className={`font-bold text-gray-800 hover:text-blue-700 hover:underline ${bigName ? "text-[16px]" : ""}`}>{name}{bigName ? "" : " 실시간 체결 ⤢"}</button>
          : <span className={`font-bold text-gray-800 ${bigName ? "text-[16px]" : ""}`}>{name}{bigName ? "" : " 실시간 체결"}</span>}
        {krSplit && nowPx && (
          <span className="self-center inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap tabular-nums">
            <b className="text-gray-800 text-[13px]">{Math.round(nowPx).toLocaleString()}</b>
            {sumPct != null && <b className={`text-[13px] ${up(sumPct)}`} title="어제 종가 대비(정규 + 애프터)">{sumPct >= 0 ? "+" : ""}{sumPct.toFixed(2)}%</b>}
            <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border border-yellow-400/60 bg-yellow-50 leading-tight"
                  title="정규 = 15:30 정규장 종가·등락 · 애프터 = 정규장 종가 뒤 움직임(NXT)">
              <span className="text-gray-500">마감</span>
              <span className="text-gray-800">{Math.round(krSplit.regPx).toLocaleString()}</span>
              <b className={up(krSplit.reg)}>{krSplit.reg >= 0 ? "+" : ""}{krSplit.reg.toFixed(2)}%</b>
              <AftBadge ext={krSplit.ext} />
            </span>
          </span>
        )}
        <span className="text-[11px] text-gray-400">{flow.prevDay ? <b className="text-amber-600">{+flow.prevDay.slice(5, 7)}/{+flow.prevDay.slice(8, 10)} 기록 · 장 마감{flow.prevTicks ? "(그날 앱이 쌓은 체결 포함)" : "(1분봉만, 매수·매도 모름)"} </b> : null}{flow.since ? `${flow.since.slice(0, 5)}부터 · ${flow.last}` : flow.prevDay ? "" : "모으는 중…"}{flow.gaps ? ` · 빈 구간 ${flow.gaps}` : ""}{code && lsLastFail(`semi_tickflow_${code}`) ? <b className="text-rose-600" title={lsLastFail(`semi_tickflow_${code}`)}> · ⚠️ 체결 저장 실패(저장 공간 가득) — 새로고침하면 사라짐</b> : null}{flow.error ? ` · ⚠️ ${flow.error}` : ""}</span>
        {/* 기간 단추는 뺐다 — 휠·두 손가락으로 확대·축소, 두 번 클릭 = 하루 전체(사용자 2026-11-24 "버튼은 미국/국내 다 없애") */}
        {vis != null && <button type="button" onClick={() => { stick.current = true; setVis(null); }} className="text-[10.5px] font-bold text-gray-600 border border-gray-300 rounded px-1.5 bg-white hover:bg-gray-100" title={`${Number.isFinite(vis) ? `${vis}분 보기` : "어제부터 전부"} 중 — 오늘 한 화면으로(오늘 프리장부터). 그래프 두 번 클릭도 같음`}>오늘 한 화면으로</button>}
        <KisWsBadge sync={flow.syncPct} />
      </div>
      <div className="flex flex-wrap gap-x-3 tabular-nums my-1">
        <Stat label="체결강도 1분" v={st1} />
        <Stat label="5분" v={st5} />
        <Stat label="켠 뒤 전체" v={stAll} />
        <span className="ml-auto">5분 <b className={up(netAmt(tms, 5))}>{netWord(netAmt(tms, 5))}</b> · 켠 뒤 <b className={up(netAmt(tms))}>{netWord(netAmt(tms))}</b>
          {(() => { const pl = prog?.[prog.length - 1]; return pl ? <> · <span className="text-violet-700">프로그램</span> <b className={up(pl.v)} title="오늘 프로그램 누적 순매수(한투) — 그래프의 보라 점선은 화면 시작 시각부터">{netWord(pl.v * 1e8)}</b>
            {pl.b != null && pl.s != null && <span className="text-[10.5px] text-gray-500" title="오늘 프로그램 누적 매수·매도(한투)"> (매수 <b className="text-rose-600">{Math.round(pl.b).toLocaleString()}</b> · 매도 <b className="text-blue-600">{Math.round(pl.s).toLocaleString()}</b>억)</span>}</> : null; })()}
        </span>
      </div>
      {/* 오늘 전체·수급·신용·선물 줄은 닫아 두고 누르면(사용자 2026-12-17 "여기도 닫고 누르면 보이게") */}
      <button type="button" onClick={() => setDetailOpen(v => !v)} className="self-start -mt-0.5 mb-0.5 text-[10.5px] text-gray-400 hover:text-blue-600">{detailOpen ? "▾ 오늘 전체·수급·신용·선물 닫기" : "▸ 오늘 전체·수급·신용·선물"}</button>
      {detailOpen && <>
      {/* 오늘 하루 전체 — 토스 체결강도(장 시작부터 누적)로 역산. 켜기 전 구간까지 포함된 유일한 값 */}
      {day && (
        <div className="flex flex-wrap gap-x-3 tabular-nums -mt-0.5 mb-1 text-[11.5px]">
          <span className="text-gray-500">오늘 전체 체결강도 <b className={day.strength >= 100 ? "text-rose-600" : "text-blue-600"}>{day.strength.toFixed(0)}</b></span>
          <span className="text-gray-500">오늘 전체 <b className={up(day.netAmt)}>{netWord(day.netAmt)}</b> <span className="text-[10px] text-gray-400">(체결강도·거래대금 {Math.round(day.value / 1e8).toLocaleString()}억 역산)</span></span>
        </div>
      )}
      {/* 투자자 수급(오늘) — 토스 KRX 잠정치: 외국인·기관·연기금. 개인은 장중엔 안 나와 −(외국인+기관)으로 추정(사용자 2026-11-04) */}
      {inv && (inv.외국인 || inv.기관) ? (() => {
        const px = price ?? inv.종가 ?? 0;
        // 억원(주 × 지금 가격)으로 — 한 줄에 들어가게. 주 수는 마우스를 올리면
        const cell = (label: string, q: number, est?: boolean) => {
          const e = px > 0 ? (q * px) / 1e8 : null;
          return (
            <span className="whitespace-nowrap" title={`${label}${est ? "(추정)" : ""} ${q > 0 ? "+" : ""}${Math.round(q).toLocaleString()}주`}>
              <span className="text-gray-500">{label}{est ? "(추정)" : ""}</span>{" "}
              <b className={up(q)}>{e != null ? `${e > 0 ? "+" : e < 0 ? "−" : ""}${Math.abs(Math.round(e)).toLocaleString()}억` : `${q > 0 ? "+" : ""}${Math.round(q / 1000).toLocaleString()}천주`}</b>
            </span>
          );
        };
        const est = !inv.개인있음;
        const indiv = est ? -(inv.외국인 + inv.기관 + (Number(inv.기타법인) || 0)) : inv.개인;   // 개인+외국인+기관+기타법인 ≈ 0 → 기타법인(자사주 매입 등)도 빼야 개인 추정이 맞다(사용자 2026-11-30)
        return (
          <div className="flex flex-wrap gap-x-3 tabular-nums -mt-0.5 mb-1 text-[11.5px]"
               title={`토스(KRX 잠정치) ${inv.갱신 ? inv.갱신.slice(11, 16) + " 갱신" : ""} — 장중엔 하루 몇 번 갱신되는 잠정치. 개인은 장 마감 뒤에 나와 그 전엔 −(외국인+기관+기타법인)으로 추정. 억원 = 주 × 지금 가격`}>
            <span className="text-gray-500">수급{inv.갱신 ? ` ${inv.갱신.slice(11, 16)}` : ""}</span>
            {cell("외국인", inv.외국인)}{cell("기관", inv.기관)}{cell("연기금", inv.연기금)}{Number(inv.기타법인) ? cell("기타법인", Number(inv.기타법인)) : null}{cell("개인", indiv, est)}
          </div>
        );
      })() : null}
      {code && <CreditLine code={code} />}
      {futOn && futQ.data && (() => {
        const f = futLive ? { ...futQ.data, price: futLive.price, pct: futLive.pct, oi: futLive.oi || futQ.data.oi, oiChg: futLive.oiChg || futQ.data.oiChg } : futQ.data, spot = price ?? ms[ms.length - 1]?.close;
        const basis = spot && spot > 0 ? (f.price / spot - 1) * 100 : undefined;
        return (
          <div className="flex flex-wrap gap-x-3 tabular-nums -mt-0.5 mb-1 text-[11.5px]"
               title={`주식선물 근월물 ${f.code}(한국투자, ${futLive ? "실시간 웹소켓" : "10초마다"}) — % 는 선물 전일 종가 대비.\n베이시스 = 선물 − 현물(현물 대비 %): + 면 선물이 비싸다(오를 거라는 쪽), − 면 싸다.\n미결제약정 = 아직 청산 안 된 계약 수(괄호 = 어제보다 증감)`}>
            <span className="text-gray-500">선물</span>
            <span className="whitespace-nowrap"><b className="text-gray-800">{f.price.toLocaleString()}</b> <b className={up(f.pct)}>{f.pct >= 0 ? "+" : ""}{f.pct.toFixed(2)}%</b></span>
            {basis != null && <span className="whitespace-nowrap"><span className="text-gray-500">베이시스</span> <b className={up(basis)}>{basis >= 0 ? "+" : ""}{basis.toFixed(2)}%</b></span>}
            {futDay.error && <span className="whitespace-nowrap text-[10.5px] text-amber-700" title={String((futDay.error as Error).message)}>⚠️ 1분봉 실패(선은 켠 뒤부터)</span>}
            {futLive && futLive.cttr > 0 && <span className="whitespace-nowrap"><span className="text-gray-500">체결강도</span> <b className={futLive.cttr >= 100 ? "text-rose-600" : "text-blue-600"}>{futLive.cttr.toFixed(0)}</b></span>}
            {f.oi != null && <span className="whitespace-nowrap"><span className="text-gray-500">미결제</span> <b className="text-gray-800">{f.oi.toLocaleString()}</b>{f.oiChg ? <span className={`text-[10.5px] ${up(f.oiChg)}`}> ({f.oiChg > 0 ? "+" : ""}{f.oiChg.toLocaleString()})</span> : null}</span>}
          </div>
        );
      })()}
      </>}
      <div className="flex-1 min-h-0 flex gap-2">
        <div className="flex-1 min-w-0">
          {ms.length < 1 ? <div className="h-full flex items-center justify-center text-gray-400">체결을 모으는 중…</div> : (<div ref={scRef} data-noswipe   /* 모바일: 그래프 위 손짓은 탭 넘기기 말고 그래프만(사용자 2026-11-24 "좌우로 스크롤하면 화면 이동") */
                 onTouchStart={e => { if (e.touches.length === 2) pinch.current = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }}
                 onTouchMove={e => {
                   // 두 손가락 = 확대·축소(사용자 2026-11-24 "모바일에서 확대/축소가 안 돼") — 보이는 분 수를 거리 비율로
                   if (e.touches.length !== 2 || !pinch.current) return;
                   const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
                   const f = pinch.current / d;
                   if (Math.abs(f - 1) < 0.06) return;
                   pinch.current = d;
                   setVis(v => { const all = Math.max(10, msLen.current); const n = Math.max(10, Math.round(Math.min(v ?? defRef.current, all) * f)); return n >= all ? Infinity : n; });
                 }}
                 onTouchEnd={() => { pinch.current = 0; }}
                 // 스크롤바는 숨기고 마우스로 끌어서 옮긴다(사용자 2026-11-04 "스크롤바가 아니라 마우스로 클릭해서 이동") — 터치는 그냥 밀면 된다
                 style={{ touchAction: "pan-x pan-y" }}   /* 두 손가락은 화면 확대 말고 그래프 확대 */
                 className={`w-full h-full overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden select-none ${sc > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
                 onScroll={e => {
                   const el = e.currentTarget;
                   stick.current = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
                   measureVr();
                   // 남이 옮겨 준 스크롤이면 다시 알리지 않는다(되먹임 방지). 오른쪽 끝에서 몇 % 떨어졌나로 맞춘다 — 두 칸 길이가 조금 달라도 같은 시각대
                   if (syncing.current) { syncing.current = false; return; }
                   window.dispatchEvent(new CustomEvent(TICK_SCROLL, { detail: { from: name, gap: (el.scrollWidth - el.clientWidth - el.scrollLeft) / el.scrollWidth } }));
                 }}
                 onPointerDown={e => { if (sc <= 1 || e.pointerType !== "mouse") return; drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft }; e.currentTarget.setPointerCapture(e.pointerId); }}
                 onPointerMove={e => {
                   const el = e.currentTarget;
                   if (drag.current) { el.scrollLeft = drag.current.left - (e.clientX - drag.current.x); setHovT(null); return; }
                   if (e.pointerType !== "mouse") return;
                   // 마우스 x → 그래프 내부 좌표 → 가장 가까운 분
                   const r = el.getBoundingClientRect();
                   const gx = ((e.clientX - r.left + el.scrollLeft) / el.scrollWidth) * W;
                   const i = Math.round((gx - PAD - bw / 2) / bw);
                   setHovT(i >= 0 && i < ms.length ? kOf(i) : null);
                 }}
                 onPointerLeave={() => setHovT(null)}
                 onDoubleClick={e => { stick.current = true; setVis(null); const el = e.currentTarget; requestAnimationFrame(() => { el.scrollLeft = el.scrollWidth; }); }}   /* 두 번 클릭 = 오늘 한 화면(미국 탭처럼, 사용자 2026-12-03) */
                 title="끌기 = 좌우 이동 · 휠·두 손가락 = 확대·축소 · 두 번 클릭 = 오늘 한 화면"
                 onPointerUp={e => { drag.current = null; e.currentTarget.releasePointerCapture(e.pointerId); }}>
            <div className="h-full flex flex-col relative" style={{ width: `${sc * 100}%` }}>
            {/* 마우스 분 세로선 + 정보 상자 */}
            {hov && <div className="absolute top-0 bottom-0 w-px bg-gray-500/60 pointer-events-none z-20" style={{ left: `${(xOf(hov.i) / W) * 100}%` }} />}
            {/* 마우스 분 — 세로선 위에 시각·가격 */}
            {hov && (() => { const m = ms[hov.i]; return (
              <div className="absolute top-0 z-30 pointer-events-none text-[10.5px] tabular-nums px-1 rounded bg-gray-800 text-white whitespace-nowrap"
                   style={{ left: `${(xOf(hov.i) / W) * 100}%`, transform: "translateX(-50%)" }}>
                {hov.i < pn ? `${dayLab} ` : ""}{m.t} · {m.close.toLocaleString()}{(() => { const b = bOf(hov.i); return b && b > 0 ? ` (${m.close >= b ? "+" : ""}${((m.close / b - 1) * 100).toFixed(2)}%)` : ""; })()}
              </div>); })()}
            <div ref={plotRef} className="relative flex-1 min-h-0">
            {ms.length < 5 && !pn && <div className="absolute inset-x-0 bottom-1 text-center text-[11px] text-gray-400">켠 뒤 {ms.length}분째 — 10분쯤 지나면 흐름이 보입니다</div>}
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-full">
              {/* 배경 코스피 — 같은 분에 맞춰 연한 면(전일 종가 위 빨강·아래 파랑, 축 따로)(사용자 2026-11-05) */}
              {(() => {
                if (!kospi?.length) return null;
                const km = new Map(kospi.map(p => [p.t.slice(0, 5), p.v]));
                const pts = ms.map((m, i) => ({ i, v: i < pn ? undefined : km.get(m.t) })).filter((p): p is { i: number; v: number } => p.v != null && p.v > 0);
                if (pts.length < 2) return null;
                const vals = [...pts.map(p => p.v), ...(kospiBase && kospiBase > 0 ? [kospiBase] : [])];
                const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
                const ky = (v: number) => H * 0.08 + (1 - (v - lo) / r) * H * 0.84;
                const line = pts.map((p, k) => `${k ? "L" : "M"} ${xOf(p.i)} ${ky(p.v)}`).join(" ");
                return (<>
                  {/* 배경 코스피는 선만(보라) — 색은 종목 가격에(미국 탭처럼, 사용자 2026-11-21 "국내는 kospi 로 배경색이 바뀌는데 미국처럼 종목으로") */}
                  <path d={line} fill="none" stroke="#a78bfa" strokeOpacity={0.75} strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
                </>);
              })()}
              {/* 주식선물 근월물 — 같은 분에 맞춰 초록 점선(축 따로 — 베이시스만큼 떨어져 있어 같은 축이면 종목 선이 납작해진다)
                  그래프에선 뺐다 — 그 자리(초록 점선)에 외국인 누적을 넣었다(사용자 2026-12-07 "선물 녹색 점선을 빼고 넣으면"). 되살리려면 SHOW_FUT_LINE = true. 아래 선물 1분 막대 띠·머리 줄 선물 가격은 그대로 */}
              {SHOW_FUT_LINE && (() => {
                if (futPts.length < 2) return null;
                const fm = new Map(futPts.map(p => [p.t, p.v]));
                const pts = ms.map((m, i) => ({ i, v: i < pn ? undefined : fm.get(m.t) })).filter((p): p is { i: number; v: number } => p.v != null && p.v > 0);
                if (pts.length < 2) return null;
                const vals = pts.map(p => p.v), lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || hi * 0.004 || 1;
                const fy = (v: number) => H * 0.08 + (1 - (v - lo) / r) * H * 0.84;
                return <path d={pts.map((p, k) => `${k ? "L" : "M"} ${xOf(p.i)} ${fy(p.v)}`).join(" ")} fill="none" stroke="#059669" strokeOpacity={0.85} strokeWidth={1.2} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />;
              })()}
              <line x1={0} x2={W} y1={mid} y2={mid} stroke="#cbd5e1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
              {dayCut != null && <line x1={dayCut} x2={dayCut} y1={0} y2={H} stroke="#475569" strokeOpacity={0.7} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />}
              {sessMarks.map((m, k) => <line key={k} x1={m.x} x2={m.x} y1={0} y2={H} stroke="#6366f1" strokeOpacity={m.main ? 0.75 : 0.4} strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              {/* 가격 — 전일 종가 위 빨강·아래 파랑(미국 탭·일반 카드처럼, 사용자 2026-11-21 "국내도 전날 종가 대비 그래프 색상") */}
              {(() => {
                const yP = (p: number) => PAD + (1 - (p - pMin) / pR) * (H - PAD * 2);
                // 어제·오늘 따로 — 각자 그날 전일 종가 위 빨강·아래 파랑(선은 이어서 그린다)
                const seg = (a: number, b: number, bb: number | undefined, id: string, x0: number, x1: number, lx0 = x0, faint = false) => {
                  if (b - a < 1) return null;
                  const idx = Array.from({ length: b - a }, (_, k) => a + k);
                  const st = a > 0 ? [a - 1, ...idx] : idx;   // 앞 칸 마지막 점에서 잇는다
                  const line = st.map((i, k) => `${k ? "L" : "M"} ${xOf(i)} ${yP(prices[i])}`).join(" ");
                  if (!(bb && bb > 0)) return <path key={id} d={line} fill="none" stroke="#334155" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />;
                  const by = Math.max(0, Math.min(H, yP(bb)));
                  const area = `${line} L ${xOf(b - 1)} ${by} L ${xOf(st[0])} ${by} Z`;
                  const cid = `tp-${name}-${id}`;
                  return (<g key={id}>
                    <defs>
                      <clipPath id={`${cid}u`}><rect x={x0} y={0} width={x1 - x0} height={by} /></clipPath>
                      <clipPath id={`${cid}d`}><rect x={x0} y={by} width={x1 - x0} height={Math.max(0, H - by)} /></clipPath>
                    </defs>
                    <path d={area} clipPath={`url(#${cid}u)`} fill="#f43f5e" fillOpacity={0.12} />
                    <path d={area} clipPath={`url(#${cid}d)`} fill="#3b82f6" fillOpacity={0.12} />
                    <path d={line} clipPath={`url(#${cid}u)`} fill="none" stroke="#e11d48" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
                    <path d={line} clipPath={`url(#${cid}d)`} fill="none" stroke="#2563eb" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
                    {/* 전일 종가 점선 — 화면 밖이면 그쪽 끝에 붙인다(글자는 아래 HTML) */}
                    {/* 어제 종가(오늘 기준)는 어제 칸까지 그래프 전체에 — 어제 어디서 끝났는지 보이게(사용자 2026-12-03 "어제 종가 가로 점선은?"). 그저께 종가(어제 칸 기준)는 어제 칸에만 연하게 */}
                    <line x1={lx0} x2={x1} y1={Math.max(1, Math.min(H - 1, by))} y2={Math.max(1, Math.min(H - 1, by))} stroke={faint ? "#cbd5e1" : "#6b7280"} strokeDasharray={faint ? "2 3" : "4 3"} vectorEffect="non-scaling-stroke" />
                  </g>);
                };
                const cx = dayCut ?? 0;
                return (<>
                  {pn > 0 && seg(0, Math.min(pn, prices.length), flow.prevMsBase ?? base, "y", 0, cx, 0, true)}
                  {seg(pn, prices.length, base, "t", cx, W, yEndX ?? cx)}
                </>);
              })()}
              <path d={cum.map((c, i) => `${i ? "L" : "M"} ${xOf(i)} ${mid - (c / mxCum) * (mid - PAD)}`).join(" ")}
                    fill="none" stroke="#ea580c" strokeWidth={1.2} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
              {progLine.some(v => v != null) && (
                <path d={progLine.map((v, i) => v == null ? "" : `${progLine.slice(0, i).some(x => x != null) ? "L" : "M"} ${xOf(i)} ${mid - (v / mxProg) * (mid - PAD)}`).join(" ")}
                      fill="none" stroke="#7c3aed" strokeWidth={1.2} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
              )}
              {/* 외국인 누적(토스 잠정치) — 초록 점선, 축 따로 */}
              {invLine.some(v => v != null) && (
                <path d={invLine.map((v, i) => v == null ? "" : `${invLine.slice(0, i).some(x => x != null) ? "L" : "M"} ${xOf(i)} ${mid - (v / mxInv) * (mid - PAD)}`).join(" ")}
                      fill="none" stroke="#059669" strokeWidth={1.3} strokeDasharray="4 2" vectorEffect="non-scaling-stroke" />
              )}

            </svg>
            {/* 시각 글자 — svg 는 칸 크기로 늘어나(preserveAspectRatio none) 글자가 찌그러진다 → HTML 로(팝업에서 크게 깨졌다) */}
            {ms.map((m, i) => (Number(m.t.slice(3, 5)) % (VIS > 150 ? 60 : VIS > 90 ? 30 : VIS < 25 ? 5 : 10) === 0 ? (   /* 시각 글자 간격 — 확대·축소에 맞춰 */
              <span key={kOf(i)} className="absolute bottom-0 -translate-x-1/2 text-[10px] text-gray-400 pointer-events-none" style={{ left: `${(xOf(i) / W) * 100}%` }}>{m.t}</span>
            ) : null))}
            {/* 프로그램 끝값 — 보라 */}
            {(() => {
              const li = lastAt(progLine, vi);
              if (li < 0 || progLine[li] == null) return null;
              const progV = hov ? (progAt(ms[li].t) ?? 0) : (prog?.[prog.length - 1]?.v ?? 0);   // 억원 — 마우스 분이면 그때 누적
              const v = progLine[li]!, lx = (xOf(li) / W) * 100, ly = ((mid - (v / mxProg) * (mid - PAD)) / H) * 100;
              const cl = cum.length ? ((mid - (cum[cum.length - 1] / mxCum) * (mid - PAD)) / H) * 100 : -99;
              const dy = Math.abs(cl - ly) < 7 ? (ly < cl ? -7 : 7) : 0;   // 주황 누적 글자와 붙으면 벌린다
              // 지금 가격 글자(선 끝)와도 붙으면 반대쪽으로 더 벌린다
              const lp = prices.length ? ((PAD + (1 - (prices[prices.length - 1] - pMin) / pR) * (H - PAD * 2)) / H) * 100 : -99;
              // 실제로 놓일 자리(위·아래 끝에서 잘리는 값)로 비교 — 둘 다 바닥에 붙으면 위로 올린다
              void lp; void dy;
              return (<>
                {/* 점은 선 끝 그대로, 글자는 쌓인 자리(endTop) — 프로그램 값도 선 끝에(사용자 2026-11-04 "프로그램도 가격 있지 않아?") */}
                {/* 동그라미 점은 뺐다(사용자 2026-11-05 "포인트 위치가 이상해") — 가격 글자처럼 네모, 바탕은 선 색(보라) */}
                <span className="absolute pointer-events-none text-[10.5px] font-bold bg-violet-100 text-violet-700 border border-violet-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums"
                      style={{ left: `${lx}%`, top: `${endTop.prog ?? ly}%`, transform: "translate(6px, -50%)" }}>프로그램<EndNum won={progV * 1e8} /></span>
              </>);
            })()}
            {/* 외국인 끝값 — 초록 */}
            {(() => {
              const li = lastAt(invLine, vi);
              if (li < 0 || invLine[li] == null || invLast == null) return null;
              const invV = hov ? invLine[li]! : invLast;
              const lx = (xOf(li) / W) * 100, ly = ((mid - (invLine[li]! / mxInv) * (mid - PAD)) / H) * 100;
              return <span className="absolute pointer-events-none text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums"
                           title={`외국인 오늘 누적 순매수(토스 KRX 잠정치) — 켠 뒤부터 1분마다 쌓은 기록 ${invTape?.length ?? 0}점(${invTape?.[0]?.t ?? ""}부터)${estPts.length ? ` · 그 전은 한투 장중 추정 ${estPts.map(p => p.t).join("·")}` : ""}${kisEst.data ? `\n한투 추정 원본(외국인): ${estRaw || "없음"}` : kisEst.error ? `\n한투 추정 오류: ${(kisEst.error as Error).message}` : isKisLinkOn() ? "" : "\n한투 연동 꺼짐(앱 전용) — 켜기 전 시간은 비어 있음"}`}
                           style={{ left: `${lx}%`, top: `${endTop.inv ?? ly}%`, transform: "translate(6px, -50%)" }}>외국인<EndNum won={invV * 1e8} /></span>;
            })()}
            {/* 장 구간 세로선 이름 — 아래 끝 */}
            {dayCut != null && base && base > 0 && baseNear && (() => {
              const y = ((PAD + (1 - (base - pMin) / pR) * (H - PAD * 2)) / H) * 100;
              return <span className="absolute pointer-events-none text-[10px] tabular-nums px-1 rounded bg-white/85 border border-gray-300 text-gray-600 whitespace-nowrap"
                           style={{ left: `${((yEndX ?? dayCut) / W) * 100}%`, top: `${y}%`, transform: "translate(4px, -50%)" }}>어제 종가 {Math.round(base).toLocaleString()}원</span>;
            })()}
            {dayCut != null && <span className="absolute top-0 pointer-events-none text-[10px] font-bold whitespace-nowrap px-1 rounded bg-slate-600 text-white" style={{ left: `${(dayCut / W) * 100}%`, transform: "translateX(-50%)" }}>{dayLab} │ 오늘</span>}
            {sessMarks.map((m, k) => <span key={k} className={`absolute bottom-0 pointer-events-none text-[9.5px] whitespace-nowrap px-0.5 rounded bg-white/80 ${m.main ? "text-indigo-600 font-bold" : "text-indigo-400"}`} style={{ left: `${(m.x / W) * 100}%`, transform: "translateX(-50%)" }}>{m.label}</span>)}
            {/* 전일 종가가 멀어 눈금 밖 — 위(또는 아래) 끝에 있다는 표시만(사용자 2026-11-23 "그냥 상단에 있다는 정도로") */}
            {base && base > 0 && !baseNear && prices.length > 0 && (() => {
              const up = base > Math.max(...prices), last = prices[prices.length - 1], gap = (base / last - 1) * 100;
              return (
                <span className="absolute pointer-events-none text-[10px] tabular-nums px-1 rounded bg-white/85 border border-gray-200 text-gray-600 whitespace-nowrap"
                      style={{ left: `${(xOf(prices.length - 1) / W) * 100}%`, ...(up ? { top: 2 } : { bottom: 2 }), transform: "translateX(-100%)" }}>
                  {up ? "▲" : "▼"} 전일 종가 {Math.round(base).toLocaleString()}원 ({gap >= 0 ? "+" : ""}{gap.toFixed(1)}% {up ? "위" : "아래"})
                </span>
              );
            })()}
            {/* 가격 글자(사용자 2026-11-04 "가격 그래프에 금액") — 최고·최저는 그 높이 왼쪽에, 지금 가격은 선 끝에. svg 가 늘어나므로 HTML 로 */}
            {prices.length > 1 && (() => {
              const yp = (p: number) => ((PAD + (1 - (p - pMin) / pR) * (H - PAD * 2)) / H) * 100;
              // 화면에 보이는 분만(가로 범위 vr) — 없으면 전부
              const visI = prices.map((_, i) => i).filter(i => { const f = xOf(i) / W; return f >= vr[0] + 0.004 && f <= vr[1] - 0.001; /* 가장자리 바로 밖 점이 뽑혀 글자가 화면 밖에 그려졌다 — 안쪽으로 */ });
              const inV = visI.length ? visI : prices.map((_, i) => i);
              const hiI = inV.reduce((a, i) => (prices[i] > prices[a] ? i : a), inV[0]), loI = inV.reduce((a, i) => (prices[i] < prices[a] ? i : a), inV[0]);
              const hi = prices[hiI], lo = prices[loI];
              const lab = "absolute pointer-events-none text-[10px] tabular-nums px-0.5 rounded bg-white/80 whitespace-nowrap";
              const lx = (xOf(vi) / W) * 100;
              const lastV = prices[vi];   // 이름표 값 — 마우스 분 또는 지금
              const pc = (p: number, b = base) => b && b > 0 ? ` ${p >= b ? "+" : ""}${((p / b - 1) * 100).toFixed(2)}%` : "";   // 어제 종가 대비(사용자 2026-11-04 "%등락율도 같이") — 어제 칸 봉은 그날 기준

              return (<>
                {/* 최고·최저는 그 자리에 — 고: 점 위 ▼ 위에 글자, 저: 점 아래 ▲ 아래 글자(현물 그래프와 같은 모양, 사용자 2026-11-04).
                    화살표는 점에 정확히, 글자는 화면 끝에서 안 잘리게(왼쪽 끝이면 오른쪽으로, 끝 쪽이면 왼쪽으로) */}
                {hi > lo && [{ i: hiI, v: hi, up: true }, { i: loI, v: lo, up: false }].map(({ i, v, up: isHi }) => {
                  const xp = (xOf(i) / W) * 100, y = yp(v);
                  // 왼쪽 끝 쪽이면 점에서 오른쪽으로, 오른쪽 끝 쪽이면 왼쪽으로 — 화면 밖으로 잘리지 않게(사용자 2026-11-12 "최고가가 왼쪽에 잘려").
                  //   예전엔 12%/배율 안쪽만 봐서, 그래프가 넓어지면(배율↑) 왼쪽 끝 글자가 잘렸다
                  const tx = xp < 25 ? "-6px" : (xp > 75 || i >= prices.length - 8) ? "calc(-100% + 6px)" : "-50%";
                  const bb = bOf(i);
                  const col = bb && bb > 0 ? (v > bb ? "text-rose-600" : v < bb ? "text-blue-600" : "text-gray-600") : isHi ? "text-rose-600" : "text-blue-600";   // 색은 전일 종가 대비 부호대로(사용자 2026-11-21 "-인데 빨간색")
                  return (
                    <span key={isHi ? "hi" : "lo"}>
                      <span className={`absolute pointer-events-none text-[8px] leading-none ${col}`} style={{ left: `${xp}%`, top: `${y}%`, transform: isHi ? "translate(-50%, -115%)" : "translate(-50%, 15%)" }}>{isHi ? "▼" : "▲"}</span>
                      <span className={`${lab} ${col}`} style={{ left: `${xp}%`, top: `${y}%`, transform: `translate(${tx}, ${isHi ? "calc(-100% - 9px)" : "9px"})` }}>{i < pn ? `${dayLab} ` : ""}{isHi ? "최고" : "최저"} {v.toLocaleString()}{pc(v, bb)}</span>
                    </span>
                  );
                })}
                {/* '현재가' 이름표 — 체결(주황)·프로그램(보라)과 같은 꼴, 바탕은 가격선 색(사용자 2026-11-05 "현재가, 체결, 프로그램") */}
                <span className="absolute pointer-events-none text-[10.5px] font-bold bg-slate-100 text-slate-700 border border-slate-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums" style={{ left: `${lx}%`, top: `${endTop.price ?? 50}%`, transform: "translate(6px, -50%)" }}>현재가<span className={`ml-1 px-0.5 rounded-[2px] bg-white ${base && lastV > base ? "text-rose-600" : base && lastV < base ? "text-blue-600" : "text-slate-800"}`}>{lastV.toLocaleString()}원</span>
                  {/* % 는 한 줄 아래 — 이름표 폭을 줄인다(사용자 2026-11-12) */}
                  {pc(lastV) && <span className={`block text-right text-[10px] ${base && lastV > base ? "text-rose-600" : base && lastV < base ? "text-blue-600" : "text-slate-700"}`}>{pc(lastV).trim()}</span>}
                </span>
              </>);
            })()}
            {/* 누적 끝값 — 막대(1분)와 축이 달라 선만으론 크기를 모른다. svg 가 늘어나므로 글자는 HTML 로 */}
            {cum.length > 0 && (() => {
              const lx = (xOf(vi) / W) * 100, ly0 = ((mid - (cum[vi] / mxCum) * (mid - PAD)) / H) * 100;
              // 지금 가격 글자와 붙으면(세로 9% 안) 비켜 선다 — 위쪽이 넓으면 위로, 아니면 아래로(사용자 2026-11-04 "현재가가 겹치는데")
              const lpC = prices.length ? Math.max(6, Math.min(90, ((PAD + (1 - (prices[vi] - pMin) / pR) * (H - PAD * 2)) / H) * 100)) : -99;
              const ly = Math.abs(Math.max(4, Math.min(92, ly0)) - lpC) < 9 ? (lpC >= 50 ? lpC - 11 : lpC + 11) : ly0;
              return (
                // 점 없이 네모, 바탕 = 선 색(주황) — 가격 글자와 같은 모양(사용자 2026-11-05)
                <span className="absolute pointer-events-none text-[10.5px] font-bold bg-orange-100 text-orange-700 border border-orange-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums"
                      style={{ left: `${lx}%`, top: `${endTop.cum ?? ly}%`, transform: "translate(6px, -50%)" }}>체결<EndNum won={cum[vi]} /></span>
              );
            })()}
          </div>
            {/* 1분 막대 띠 — 체결·프로그램을 증시 탭 투자자 줄처럼 한 번에: 이름 · (+매수 −매도) 순 + 막대(매수 위·매도 아래 연하게, 순 진하게)
                (사용자 2026-11-05 "1분 매도/매수, 프로그램 매도/매수를 다 1분봉으로, 이런 식으로 한 번에") */}
            {[
              { k: "tick", label: "체결", col: "#e11d48", colDn: "#2563eb",
                rows: ms.map(m => ({ b: m.buyAmt, s: m.sellAmt })) as ({ b: number; s: number } | null)[] },
              ...(hasProgMin ? [{ k: "prog", label: "프로그램", col: "#e11d48", colDn: "#2563eb", rows: progMin }] : []),
              // 주식선물 1분 매수·매도 체결(원 = 계약 × 10주 × 가격) — 한투 실시간, 켠 뒤부터(사용자 2026-12-01 "프로그램처럼 아래 막대로")
              ...(Object.keys(futMin).length ? [{ k: "fut", label: "선물", col: "#e11d48", colDn: "#2563eb", rows: ms.map((m, i) => (i < pn ? null : futMin[m.t] ?? null)) as ({ b: number; s: number; est?: boolean } | null)[] }] : []),
            ].map((st, _i, all) => {
              // 기본 = 누적(띠 구간 합), 마우스를 올리면 그 분 값(사용자 2026-11-05 "기본은 누적, hover 시 각 분봉 값")
              // 마우스 전엔 가장 최근 1분(사용자 2026-11-05 "hover 전에는 최근걸로")
              //   값이 0인 분은 건너뛴다 — 프로그램은 한투 값이 조금 늦어 마지막 분이 0원으로 비는 일이 많다(사용자 2026-11-05)
              const li = (() => { for (let k = st.rows.length - 1; k >= 0; k--) { const r = st.rows[k]; if (r && (r.b || r.s)) return k; } return -1; })();
              const hi = hov ? hov.i : li;
              const hx = hi >= 0 ? st.rows[hi] : null;
              // 프로그램 기본값 = 오늘 장 시작부터(한투 하루 누적) — 띠 구간 합으로 하면 위 '프로그램(오늘)'과 숫자가 달라 헷갈렸다(사용자 2026-11-05)
              const pl = st.k === "prog" ? prog?.[prog.length - 1] : undefined;
              const progDay = !hx && pl?.b != null && pl?.s != null;
              const tb = hx ? hx.b : progDay ? pl!.b! * 1e8 : st.rows.reduce((a, x) => a + (x?.b ?? 0), 0);
              const ts = hx ? hx.s : progDay ? pl!.s! * 1e8 : st.rows.reduce((a, x) => a + (x?.s ?? 0), 0);
              // 높이 기준 = 95번째로 큰 값(튀는 한 분이 나머지를 0 으로 누르지 않게 — 빈 구간을 한꺼번에 채운 분이 크게 튀었다, 사용자 2026-11-24 "그래프에 안 나오는데")
              //   체결·프로그램·선물 띠는 **같은 기준**으로 — 띠마다 따로 맞추면 작은 프로그램 막대가 체결만큼 커 보여 오해(사용자 2026-12-02 "같은 비율로")
              //   → 띠마다 95번째 값을 구해 **그 평균**을 공통 상한으로(사용자 2026-12-02 "잘려도 되는데 두 값을 평균으로 잘라야지") — 넘는 막대는 끝에서 자르고 짙은 끝선으로 '잘림' 표시
              const p95 = (rows: typeof st.rows) => { const v = rows.flatMap(x => (x ? [Math.max(x.b, x.s)] : [])).filter(v => v > 0).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.95))] : 0; };
              const refs = all.map(a => p95(a.rows)).filter(v => v > 0);
              const mx = Math.max(1, refs.length ? refs.reduce((a, v) => a + v, 0) / refs.length : 1);
              const SH = 46, SM = SH / 2;
              return (
                <div key={st.k} className="relative shrink-0 border-t border-gray-100" style={{ height: SH + 6 }}>
                  {/* 제목·합계는 오른쪽 빈칸(선 끝 글자 자리)에 — 사용자 2026-11-05 */}
                  <div className="absolute right-1 top-[2px] text-right tabular-nums leading-tight pointer-events-none z-10">
                    {/* 띠 합계 = 막대가 있는 구간만(언제부터인지 같이) — 위 '프로그램(오늘)'은 장 시작부터라 다를 수 있다(사용자 2026-11-05) */}
                    <div className="text-[10.5px] font-bold" style={{ color: st.k === "prog" ? "#6d28d9" : st.k === "fut" ? "#047857" : "#374151" }}>{st.label} <span className="font-normal text-gray-400">{hi >= 0 ? (hx ? `${hi < pn ? `${dayLab} ` : ""}${ms[hi].t} 1분` : `${hi < pn ? `${dayLab} ` : ""}${ms[hi].t} 기록 없음`) : ""}</span></div>
                    {/* "-208억" 처럼 부호로(사용자 2026-11-05) — 1분 값은 작아서 10억 밑이면 소수 한 자리 */}
                    <div className={`text-[11px] font-bold ${up(tb - ts)}`}>{wonSigned(tb - ts)}</div>
                    <div className="text-[10px] text-gray-500"><span className="text-rose-500">+{wonAmt(tb)}</span> <span className="text-blue-500">−{wonAmt(ts)}</span></div>
                  </div>
                  <svg viewBox={`0 0 ${W} ${SH}`} preserveAspectRatio="none" className="w-full mt-[3px]" style={{ height: SH }}>
                    <line x1={0} x2={W} y1={SM} y2={SM} stroke="#e5e7eb" vectorEffect="non-scaling-stroke" />
                    {st.rows.map((x, i) => {
                      if (!x) return null;
                      const hb = Math.min(1, x.b / mx) * (SM - 1), hs = Math.min(1, x.s / mx) * (SM - 1);   // 기준보다 큰 분은 끝에서 자른다
                      return (
                        <g key={i}>
                          {/* 매수 = 빨강(위) · 매도 = 파랑(아래) 그대로 — 순은 머리 줄 숫자로(사용자 2026-11-05) */}
                          {/* 그 분에 더 큰 쪽만 진하게, 작은 쪽은 연하게 — 증시 탭 투자자 막대와 같은 규칙(사용자 2026-11-05) */}
                          {/* 선물 추정 분(1분봉 틱 규칙, 매수·매도 모름)은 연하게 — 실측과 구분(사용자 2026-12-01) */}
                          <rect x={xOf(i) - bw * 0.4} width={bw * 0.8} y={SM - hb} height={hb} fill="#e11d48" opacity={(x.b >= x.s ? 0.9 : 0.28) * ("est" in x && x.est ? 0.4 : 1)} />
                          <rect x={xOf(i) - bw * 0.4} width={bw * 0.8} y={SM} height={hs} fill="#2563eb" opacity={(x.s > x.b ? 0.9 : 0.28) * ("est" in x && x.est ? 0.4 : 1)} />
                          {x.b > mx && <rect x={xOf(i) - bw * 0.4} width={bw * 0.8} y={0} height={1.6} fill="#881337" />}
                          {x.s > mx && <rect x={xOf(i) - bw * 0.4} width={bw * 0.8} y={SH - 1.6} height={1.6} fill="#1e3a8a" />}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })}
            {/* 거래량 띠 — 1분 체결 주식 수(매수+매도), 위로만 회색. 그 분이 평소보다 붐볐는지(사용자 2026-11-05 "거래량도 넣을 수 있을까") */}
            {(() => {
              const vs = ms.map(m => m.vol ?? (m.buyVol + m.sellVol));   // 1분봉으로 채운 분은 vol
              const li = (() => { for (let k = vs.length - 1; k >= 0; k--) if (vs[k] > 0) return k; return -1; })();
              const hi = hov ? hov.i : li;
              const mx = Math.max(1, ...vs), SH = 30;
              const avg = vs.length ? vs.reduce((a, v) => a + v, 0) / vs.length : 0;
              const fmt = (v: number) => v >= 1e4 ? `${(v / 1e4).toLocaleString(undefined, { maximumFractionDigits: v >= 1e5 ? 0 : 1 })}만주` : `${Math.round(v).toLocaleString()}주`;
              const v = hi >= 0 ? vs[hi] : 0;
              return (
                <div className="relative shrink-0 border-t border-gray-100" style={{ height: SH + 6 }}>
                  <div className="absolute right-1 top-[2px] text-right tabular-nums leading-tight pointer-events-none z-10">
                    <div className="text-[10.5px] font-bold text-gray-700">거래량 <span className="font-normal text-gray-400">{hi >= 0 ? `${hi < pn ? `${dayLab} ` : ""}${ms[hi].t} 1분` : ""}</span></div>
                    <div className="text-[11px] font-bold text-gray-700">{fmt(v)}{avg > 0 && v > 0 && <span className="ml-1 text-[10px] font-normal text-gray-500">평균 ×{(v / avg).toFixed(1)}</span>}</div>
                  </div>
                  <svg viewBox={`0 0 ${W} ${SH}`} preserveAspectRatio="none" className="w-full mt-[3px]" style={{ height: SH }}>
                    {vs.map((x, i) => {
                      if (!x) return null;
                      const h = (x / mx) * (SH - 1);
                      // 평균의 2배 넘는 분만 진하게 — 붐빈 분이 눈에 띄게
                      return <rect key={i} x={xOf(i) - bw * 0.4} width={bw * 0.8} y={SH - h} height={h} fill="#64748b" opacity={avg > 0 && x >= avg * 2 ? 0.85 : 0.35} />;
                    })}
                  </svg>
                </div>
              );
            })()}
          </div>
          </div>
          )}
        </div>
        {/* 오른쪽 수급 표·큰 체결은 모바일에서 뺀다 — 그래프가 가로로 눌렸다(사용자 2026-11-13 "모바일은 오른쪽 테이블 부분 삭제") */}
        {/* sideOut = 종목정보 실시간 줄에서 옵션 칸 아래로 옮겼다(사용자 2026-12-17 "이 부분을 옵션 아래에 스크롤로") */}
        {!sideOut && <TickSide flow={flow} inv={inv} price={price} short={short} />}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0 text-[10.5px] text-gray-500 mt-0.5 [&>span]:whitespace-nowrap">
        <button type="button" onClick={() => setLegendOpen(v => !v)} className="text-gray-400 hover:text-blue-600">{legendOpen ? "▾ 보는 법 닫기" : "▸ 보는 법"}</button>
        {legendOpen && <>
        <span><i className="inline-block w-2 h-2 bg-rose-500 mr-0.5" /><i className="inline-block w-2 h-2 bg-blue-500 mr-0.5" />아래 띠: 1분 <span className="text-rose-600">매수(빨강 위)</span>·<span className="text-blue-600">매도(파랑 아래)</span> — 큰 쪽만 진하게 · 체결·프로그램·선물은 같은 높이 기준(띠별 상위 5% 값의 평균, 넘으면 잘리고 끝선 짙게) · 거래량(평균 2배↑ 진하게) · 실시간 체결 전 구간은 1분봉(가격·거래량만)</span>
        <span><i className="inline-block w-2 h-2 bg-rose-200 mr-0.5" /><i className="inline-block w-2 h-2 bg-blue-200 mr-0.5" />가격(전일 종가 위 <span className="text-rose-600">빨강</span>·아래 <span className="text-blue-600">파랑</span>)</span>
        {kospi && kospi.length > 1 && <span><i className="inline-block w-3 h-0.5 bg-violet-400 mr-0.5 align-middle" /><span className="text-violet-500">배경 코스피(선)</span></span>}
        <span><i className="inline-block w-4 mr-0.5 align-middle border-t-2 border-dotted border-orange-600" /><span className="text-orange-600">체결(켠 뒤 누적, 축 따로)</span></span>
        {SHOW_FUT_LINE && futPts.length > 1 && <span><i className="inline-block w-4 mr-0.5 align-middle border-t-2 border-dashed border-emerald-600" /><span className="text-emerald-600">선물 근월물(축 따로, 한투)</span></span>}
        {Object.values(futMin).some(x => x.est) && <span className="text-gray-400">선물 막대 연한 분 = 앱 켜기 전(1분봉 거래량, 오르면 매수·내리면 매도로 추정)</span>}
        {invTape && invTape.length > 0 && <span title="토스는 오늘 누적 하나만 줘서, 켠 뒤부터 1분마다 받아 쌓는다(새로고침해도 오늘 것은 남음)"><i className="inline-block w-4 mr-0.5 align-middle border-t-2 border-dashed border-emerald-600" /><span className="text-emerald-700">외국인 누적(축 따로, 토스 잠정치 · {invTape[0].t}부터 쌓음{estPts.length ? ` · 그 전 한투 추정 ${estPts.map(p => p.t).join("·")}` : ""})</span>{kisEst.data ? <span className="text-gray-400" title="한투 장중 추정 원본(외국인 누계 수량)"> [한투 {estRaw || "없음"}]</span> : kisEst.error ? <span className="text-amber-700"> [한투 추정 오류: {(kisEst.error as Error).message}]</span> : null}</span>}
        {prog && prog.length > 0 && <span><i className="inline-block w-4 mr-0.5 align-middle border-t-2 border-dotted border-violet-600" /><span className="text-violet-700">프로그램 누적(축 따로, 한투)</span></span>}
        </>}
        {/* 프로그램 기록 상태 — 멈추면 이유(사용자 2026-11-24 "프로그램 거래는 없어?" — 09:31 에 조용히 멈춰 있었다) */}
        {code && (() => {
          const st = progStatus[code]; if (!st || flow.prevDay) return null;
          const kst = new Date(Date.now() + 9 * 3600_000), m = kst.getUTCHours() * 60 + kst.getUTCMinutes();
          // 호출은 되는데 받은 마지막 시각이 지금보다 10분 넘게 뒤처져도 멈춤으로 본다(09:31 에 멈춰 있어도 경고가 안 떴다)
          const lag = st.lastT ? m - (Number(st.lastT.slice(0, 2)) * 60 + Number(st.lastT.slice(3, 5))) : 0;
          const stale = (st.okAt ? Date.now() - st.okAt > 5 * 60_000 : true) || lag > 10;
          if (!(m >= 8 * 60 && m <= 20 * 60) || (!stale && !st.err)) return null;
          return <span className="text-amber-700" title={st.err ?? st.skip ?? ""}>⚠️ 프로그램 기록 {st.okAt ? `멈춤(받은 마지막 ${st.lastT ?? new Date(st.okAt + 9 * 3600_000).toISOString().slice(11, 16)} · ${st.pages ?? 0}건)` : "안 됨"}{st.err ? ` — ${st.err}` : st.skip ? ` — ${st.skip}` : ""}</span>;
        })()}
      </div>
    </div>
  );
}
/** 억 단위 — 1만억 넘으면 조(−2조 486억)(사용자 2026-11-24 "20000억 → 2조") */
function eokJo(v: number): string {
  const sg = v > 0 ? "+" : v < 0 ? "−" : "", a = Math.round(Math.abs(v));
  if (a < 10000) return `${sg}${a.toLocaleString()}억`;
  const jo = Math.floor(a / 10000), r = a % 10000;
  return `${sg}${jo}조${r ? ` ${r.toLocaleString()}억` : ""}`;
}
function Stat({ label, v }: { label: string; v?: number }) {
  return <span className="text-gray-500">{label} <b className={v == null ? "text-gray-300" : v >= 100 ? "text-rose-600" : "text-blue-600"}>{v == null ? "-" : v.toFixed(0)}</b></span>;
}

// 시장 투자자 시간별 누적 — 외국인·개인 두 줄만(사용자 결정 2026-10-21).
//   기관은 금융투자(ETF·차익 헤지)가 섞여 방향이 흐려지고, 대신 넣어 본 연기금은 금액이 작아 0선에 붙어 있었다.
// 투자자 선택 — 증시 탭과 같은 목록·색(INTRADAY_SERIES). 기본 개인·외국인, 세 칸 공통·기억(사용자 요청 2026-10-23)
type FlowLine = { k: IntradayKey; label: string; color: string };
const FLOW_KEYS_KEY = "semi_flow_keys";
function loadFlowKeys(): IntradayKey[] {
  try {
    const v = JSON.parse(localStorage.getItem(FLOW_KEYS_KEY) ?? "null") as IntradayKey[] | null;
    if (Array.isArray(v) && v.length) return v.filter(k => INTRADAY_SERIES.some(x => x.key === k));
  } catch { /* 기본값 */ }
  return ["individuals", "foreigners"];
}
function FlowBox({ title, note, flow, unit, tabs, tab, onTab, bg, bgBase, endHM = "15:30", hoverM, onHover, dim: dimIn, preFlow, axis, lines }: {
  title: string; note: string; flow?: IntradayFlow; unit: string;
  tabs?: [string, string][]; tab?: string; onTab?: (k: string) => void;   // 코스피/코스닥 전환(현물 칸)
  bg?: { t: string; v: number }[];   // 배경 가격(지수·선물) — 증시 탭처럼 연한 면으로, 축은 따로(사용자 요청)
  bgBase?: number;                   // 배경 색 기준 = 어제 종가(카드와 같은 기준). 없으면 오늘 첫 봉
  endHM?: string;                    // 시간 축 끝(선물은 15:45)
  dim?: boolean;                     // 거래 시간이 아니거나 어제 자료면 흐리게(사용자 요청 2026-10-22)
  preFlow?: IntradayFlow;            // 넥스트레이드 수급 — 정규장 시작 뒤 '프리장 결과' 한 줄용
  axis?: { start: string; end: string };   // 세 칸 공통 시간 축(시작 = 가장 이른 첫 자료, 끝 = 가장 늦은 마지막 자료)
  hoverM?: number | null;            // 마우스가 가리키는 시각(분) — 세 칸이 같이 따라간다(사용자 요청)
  onHover?: (m: number | null) => void;
  lines: FlowLine[];                 // 그릴 투자자(위 선택 줄)
}) {
  const dim = dimIn && getDimSleepingEnabled();   // 설정 "장 마감 시 종목 흐리게" 를 따른다(사용자 지적 2026-10-23)
  const uid = useId().replace(/:/g, "");
  const LINES = lines;
  const pts = flow?.points ?? [];
  const val = (p: IntradayFlow["points"][number], k: IntradayKey) => p[k];
  const W = 400, H = 140, PX = 2, PY = 6;
  const tmin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const mx = Math.max(1, ...pts.flatMap(p => LINES.map(l => Math.abs(val(p, l.k)))));
  // 축 시작 — 프리장(NXT 08:00~) 자료가 있으면 08:00 부터. 09:00 고정이면 프리장 점이 왼쪽 끝 한 점에 몰려
  //   세로선처럼 보였다(사용자 지적 2026-10-22, 증시 탭과 모양이 달랐다)
  // 공통 축(axis)이 오면 그걸 — 세 칸(현물 코스피·코스닥·선물)이 같은 시각을 같은 가로 위치에(사용자 지적 2026-10-22)
  const startHM = axis?.start ?? (pts.length && pts[0].time < "09:00" ? "08:00" : "09:00");
  const T0 = tmin(startHM);
  // 축 끝 = 지금(마지막 자료) — 장 초반엔 자료가 가로를 꽉 채우고, 시간이 갈수록 장 마감까지 늘며 좁아진다(사용자 요청).
  //   최소 30분 폭 — 자료 몇 개를 너무 크게 늘리지 않게. 장 마감(endHM)을 넘지 않는다.
  const lastHM = axis?.end ?? (pts.length ? pts[pts.length - 1].time : startHM);
  const T1 = Math.min(tmin(endHM), Math.max(tmin(lastHM) + 2, T0 + 30));
  const axisEnd = `${String(Math.floor(T1 / 60)).padStart(2, "0")}:${String(T1 % 60).padStart(2, "0")}`;
  const span = T1 - T0;
  const x = (t: string) => PX + Math.min(1, Math.max(0, (tmin(t) - T0) / span)) * (W - PX * 2);
  // 배경 가격 면
  // 배경은 이 칸 수급 선이 끝나는 시각까지만 — 배경(실시간)이 늦은 수급 선(선물 20분 지연)보다 길게 나가 어긋나 보였다
  const flowEnd = pts.length ? pts[pts.length - 1].time : axisEnd;
  const bgp = (bg ?? []).filter(b => b.t >= startHM && b.t <= (flowEnd < axisEnd ? flowEnd : axisEnd));
  const hasBgBase = !!bgBase && bgBase > 0;
  const bVals = [...bgp.map(b => b.v), ...(hasBgBase ? [bgBase!] : [])];   // 기준선(전일 종가)도 범위에 — 위·아래로 나눠 칠하려고
  const bMin = Math.min(...bVals), bMax = Math.max(...bVals), bR = bMax - bMin || 1;
  // 지수는 위아래 10% 여백 — 최고·최저 화살표·글자가 칸 밖으로 안 나가게(증시 탭 지수 축과 같게)
  const BPY = H * 0.1;
  const by = (v: number) => BPY + (1 - (v - bMin) / bR) * (H - BPY * 2);
  // 마감 동시호가(일괄 체결) 구간 — 현물 15:20~15:30, 선물 15:35~15:45. 음영만 칠한다(글자는 그래프를 가려 뺐다)
  const aucFrom = endHM === "15:45" ? "15:35" : "15:20";   // 선물 칸 = 축 끝 15:45
  const y = (v: number) => H / 2 - (v / mx) * (H / 2 - PY);
  const lastPt = pts[pts.length - 1];
  // 마우스 시각의 값(그 시각 이하 마지막 점) — 숫자 줄이 그 값으로 바뀐다
  const hovPt = hoverM != null ? [...pts].reverse().find(p => tmin(p.time) <= hoverM) : undefined;
  const last = hovPt ?? lastPt;
  const xToM = (px: number) => T0 + ((px - PX) / (W - PX * 2)) * span;
  const onMove = onHover ? (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const m = Math.round(xToM(((e.clientX - r.left) / r.width) * W));
    onHover(m < T0 || m > T1 ? null : m);
  } : undefined;
  const hoverX = hoverM != null && hoverM >= T0 && hoverM <= T1 ? PX + ((hoverM - T0) / span) * (W - PX * 2) : null;
  // 마우스 시각의 배경 지수 값(그 시각 이하 마지막 점)
  const hovBg = hoverX != null && hoverM != null && bgp.length > 1 ? [...bgp].reverse().find(b => tmin(b.t) <= hoverM) : undefined;
  // 지수 가로 점선·오른쪽 값표 — 마우스가 있으면 그 시각, 없으면 현재(마지막) 값. 하나만 보여 겹치지 않는다(사용자 2026-10-29)
  const idxMark = hovBg ?? (bgp.length > 1 ? bgp[bgp.length - 1] : undefined);
  return (
    <div className={`pg-card rounded-lg border border-gray-200 p-2 flex flex-col min-h-0 min-w-0 ${dim ? "bg-gray-50 opacity-60 grayscale-[60%]" : "bg-white"}`}
         title={dim ? "지금은 거래 시간이 아니거나 지난 거래일 자료입니다" : undefined}>
      <div className="flex items-baseline gap-2">
        <span className="font-bold text-gray-800 shrink-0">{dim && <span className="mr-1 text-[11px] font-normal text-gray-400">zZ</span>}{title}</span>
        <span className="text-[11px] text-gray-400 truncate">{note}{last ? ` · ${last.time}` : ""}{hovPt ? "(마우스)" : ""}{unit === "계약" ? " · 계약" : ""}</span>
        {tabs && (
          <span className="ml-auto shrink-0 inline-flex rounded border border-gray-300 overflow-hidden text-[10.5px]">
            {tabs.map(([k, l]) => (
              <button key={k} onClick={() => onTab?.(k)}
                      className={`px-1.5 ${k === tab ? "bg-gray-700 text-white" : "text-gray-500 hover:bg-gray-100"}`}>{l}</button>
            ))}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums">   {/* 좁은 폰은 줄바꿈 — 연기금이 칸 밖으로 잘렸다(사용자 2026-12-23) */}
        {LINES.map(l => (
          // 위 범례는 칸이 좁다 — 단위(억원·계약) 글자는 빼고 숫자만(사용자 요청 2026-10-28). 단위는 칸 제목·아래 막대 줄에 있다
          <span key={l.k} className="whitespace-nowrap"><i className="inline-block w-2 h-0.5 mr-0.5 align-middle" style={{ background: l.color }} />{l.label} <b className={last ? up(val(last, l.k)) : "text-gray-300"}>{last ? (unit === "억" ? `${val(last, l.k) > 0 ? "+" : val(last, l.k) < 0 ? "−" : ""}${joEok(val(last, l.k)).replace(/억원$|원$/, "")}` : eok(val(last, l.k))) : "-"}</b></span>
        ))}
      </div>
      {/* 그래프 높이 고정 — 세 칸(현물·선물)이 같은 높이·같은 가로 위치 */}
      {/* 축 — 왼쪽 = 순매수, 오른쪽 = 배경 지수, 아래 = 시각(증시 탭과 같게, 사용자 요청 2026-10-23·10-29 좌우 바꿈).
          아래 막대 줄도 같은 좌우 여백(AX_L·AX_R)을 둬 가로 위치가 맞는다 */}
      <div className="h-[190px] shrink-0 flex flex-col">
        {pts.length < 2 ? <div className="h-full flex items-center justify-center text-gray-400">{flow ? "장 시작 전" : "불러오는 중…"}</div> : (<>
          <div className="flex-1 min-h-0 flex">
          {/* 왼쪽 = 순매수(청록 — 지수 현재값 점선과 구분, 증시 탭과 같게) */}
          <div className="relative shrink-0 text-[9px] text-teal-700 tabular-nums" style={{ width: AX_L }}>
            {niceTicks(-mx, mx, 5).map(v => (
              <span key={v} className="absolute right-1 -translate-y-1/2" style={{ top: `${(y(v) / H) * 100}%` }}>{Math.round(v).toLocaleString()}</span>
            ))}
          </div>
          <div className="relative flex-1 min-w-0 border-x border-gray-200">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-full" onMouseMove={onMove} onMouseLeave={onHover ? () => onHover(null) : undefined}>
            {bgp.length > 1 && (() => {
              // 배경 지수 면 — 전일 종가 위 = 빨강·아래 = 파랑으로 나눠 칠한다(카드 그래프와 같은 규칙). 캔들은 되돌렸다(사용자 결정 2026-10-23)
              const baseY = by(hasBgBase ? bgBase! : bgp[0].v);   // 전일 종가 없으면 첫 값 기준
              const line = bgp.map((b, i) => `${i ? "L" : "M"} ${x(b.t).toFixed(1)} ${by(b.v).toFixed(1)}`).join(" ");
              const band = `${line} L ${x(bgp[bgp.length - 1].t).toFixed(1)} ${baseY.toFixed(1)} L ${x(bgp[0].t).toFixed(1)} ${baseY.toFixed(1)} Z`;
              return (
                <>
                  <defs>
                    <clipPath id={`${uid}u`}><rect x={0} y={0} width={W} height={baseY} /></clipPath>
                    <clipPath id={`${uid}d`}><rect x={0} y={baseY} width={W} height={Math.max(0, H - baseY)} /></clipPath>
                  </defs>
                  <g clipPath={`url(#${uid}u)`}>
                    <path d={band} fill="#fecdd3" fillOpacity={0.5} />
                    <path d={line} fill="none" stroke="#fb7185" strokeOpacity={0.6} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  </g>
                  <g clipPath={`url(#${uid}d)`}>
                    <path d={band} fill="#bfdbfe" fillOpacity={0.5} />
                    <path d={line} fill="none" stroke="#60a5fa" strokeOpacity={0.6} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  </g>
                </>
              );
            })()}
            <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#0d9488" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            {/* 마감 동시호가 구간 음영 */}
            <rect x={x(aucFrom)} width={Math.max(0, x(axisEnd) - x(aucFrom))} y={0} height={H} fill="#fde68a" fillOpacity={0.35} />
            {["10:00", "12:00", "14:00"].map(t => <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={H} stroke="#eef2f7" vectorEffect="non-scaling-stroke" />)}
            {LINES.map(l => (
              <path key={l.k} d={pts.map((p, i) => `${i ? "L" : "M"} ${x(p.time).toFixed(1)} ${y(val(p, l.k)).toFixed(1)}`).join(" ")}
                    fill="none" stroke={l.color} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
            ))}
            {hoverX != null && <line x1={hoverX} x2={hoverX} y1={0} y2={H} stroke="#475569" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
            {idxMark && <line x1={0} x2={W} y1={by(idxMark.v)} y2={by(idxMark.v)} stroke="#64748b" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
          </svg>
          {/* 배경 지수 최고·최저 — 최고 = 위에서 ▼, 최저 = 아래에서 ▲ 와 값(증시 탭과 같은 모양, 사용자 2026-10-29).
              가장자리 가까이면 글자를 안쪽으로 붙여 칸 밖으로 안 나가게. 현재는 오른쪽 축 값표(idxMark) */}
          {bgp.length > 1 && (() => {
            let hi = bgp[0], lo = bgp[0];
            for (const b of bgp) { if (b.v > hi.v) hi = b; if (b.v < lo.v) lo = b; }
            if (hi.v <= lo.v) return null;
            const fmt = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return ([["hi", hi, "최고", "#dc2626", "▼"], ["lo", lo, "최저", "#2563eb", "▲"]] as const).map(([k, b, label, color, arrow]) => {
              const px = (x(b.t) / W) * 100, py = (by(b.v) / H) * 100;
              const tx = px < 15 ? "-4px" : px > 85 ? "calc(-100% + 4px)" : "-50%";
              return (
                <span key={k} className="pointer-events-none">
                  <span className="absolute text-[8px] leading-[8px] -translate-x-1/2" style={{ left: `${px}%`, top: `${py}%`, color, transform: `translate(-50%, ${k === "hi" ? "calc(-100% - 1px)" : "1px"})` }}>{arrow}</span>
                  <span className="absolute whitespace-nowrap rounded-sm bg-white/75 px-0.5 text-[9.5px] font-semibold leading-tight tabular-nums"
                        style={{ left: `${px}%`, top: `${py}%`, transform: `translate(${tx}, ${k === "hi" ? "calc(-100% - 10px)" : "10px"})`, color }}>{label} {fmt(b.v)}</span>
                </span>
              );
            });
          })()}
          {/* 마우스 — 투자자 선마다 점(증시 탭 crosshair 점과 같은 크기). svg 가 가로세로로 늘어나 원이 찌그러지지 않게 HTML 로 */}
          {hovPt && LINES.map(l => (
            <span key={l.k} className="absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white pointer-events-none"
                  style={{ left: `${(x(hovPt.time) / W) * 100}%`, top: `${(y(val(hovPt, l.k)) / H) * 100}%`, background: l.color }} />
          ))}
          </div>
          {/* 오른쪽 = 배경 지수. 값표 = 마우스 시각의 지수, 마우스가 없으면 현재 지수(같은 모양 — 증시 탭과 같게) */}
          <div className="relative shrink-0 text-[9px] text-gray-400 tabular-nums" style={{ width: AX_R }}>
            {bgp.length > 1 && niceTicks(bMin, bMax, 5).map(v => (
              <span key={v} className="absolute left-1 -translate-y-1/2" style={{ top: `${(by(v) / H) * 100}%` }}>{Math.round(v).toLocaleString()}</span>
            ))}
            {idxMark && (
              <span className="absolute left-0 -translate-y-1/2 rounded-sm bg-gray-600 px-0.5 text-[9.5px] leading-tight text-white"
                    style={{ top: `${(by(idxMark.v) / H) * 100}%` }}>{Math.round(idxMark.v).toLocaleString()}</span>
            )}
          </div>
          </div>
          <div className="relative h-[13px] shrink-0 text-[9px] text-gray-400 tabular-nums" style={{ marginLeft: AX_L, marginRight: AX_R }}>
            {["09:00", "10:30", "12:00", "13:30", "15:00"].filter(t => tmin(t) >= T0 && tmin(t) <= T1).map(t => (
              <span key={t} className="absolute -translate-x-1/2" style={{ left: `${(x(t) / W) * 100}%` }}>{t}</span>
            ))}
            {hoverX != null && hoverM != null && (
              <span className="absolute -translate-x-1/2 rounded-sm bg-gray-600 px-1 text-[9.5px] leading-tight text-white"
                    style={{ left: `${(hoverX / W) * 100}%` }}>{`${String(Math.floor(hoverM / 60)).padStart(2, "0")}:${String(hoverM % 60).padStart(2, "0")}`}</span>
            )}
          </div>
        </>)}
      </div>
      {/* 외국인·개인 매수·매도 막대 — 그래프 바로 아래, 같은 시간 축. 증시 탭과 같은 모양(사용자 요청 2026-10-23) */}
      {flow && pts.length > 1 && (
        <div style={{ marginLeft: AX_L, marginRight: AX_R }}>
        <BuySellBars points={flow.points} keys={LINES.map(l => l.k)} unit={unit === "계약" ? "계약" : "억"} start={startHM} end={axisEnd}
          rowH={36} compact
          geom={{
            width: W, hoverT: hoverM ?? null, toT: tmin, hover: onHover,
            xOfT: m => (m < T0 || m > T1 ? null : x(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`)),
          }} />
        </div>
      )}
      {/* 프리장(NXT 08:00~09:00) 결과 — 정규장이 열려 본 그래프가 KRX 로 바뀐 뒤에만(그 전엔 본 그래프가 곧 프리장).
          막대 아래(그래프 밖)에 둔다 — 그래프 위에 있으면 그만큼 그래프가 낮아져 선물 칸과 높이가 달랐다(사용자 지적) */}
      {(() => {
        if (!preFlow || flow?.pre || !flow?.points.length || preFlow.date !== flow.date) return null;
        const p9 = [...preFlow.points].reverse().find(p => p.time <= "09:00");
        if (!p9) return null;
        const g = p9.gs ?? {};
        const item = (k: "individuals" | "foreigners", label: string, color: string) => {
          const [b, sl] = g[k] ?? [0, 0];
          const n = p9[k];
          // 개인 순(크게) (+산 금액 −판 금액) — 사용자 요청 2026-10-23
          return (
            <div key={k} className="flex items-baseline gap-1.5 min-w-0" title={`프리장 ${label} 매수 ${joEok(b)} · 매도 ${joEok(sl)}`}>
              <span className="shrink-0 w-8" style={{ color }}>{label}</span>
              <b className={`shrink-0 text-[12.5px] ${up(n)}`}>{n > 0 ? "+" : n < 0 ? "−" : ""}{joEok(n)}</b>
              <span className="truncate">(<b className="text-rose-600">+{joEok(b)}</b> <b className="text-blue-600">−{joEok(sl)}</b>)</span>
            </div>
          );
        };
        return (
          <div className="mt-1 px-1 py-0.5 rounded bg-amber-50/70 border border-amber-200 text-[10.5px] text-gray-500 tabular-nums min-w-0">
            <div className="text-amber-700 font-bold leading-tight">프리장(NXT 08:00~09:00) 결과</div>
            {item("individuals", "개인", "#7c3aed")}
            {item("foreigners", "외국인", "#ea580c")}
          </div>
        );
      })()}
    </div>
  );
}

// 풋/콜 비율 → 한 단어(0.8 이하 콜 쏠림 · 1.2 이상 풋 쏠림)
const pcrWord = (v?: number) => (v == null ? "" : v <= 0.8 ? "콜 쏠림" : v >= 1.2 ? "풋 쏠림" : "균형");
// 옵션 칸 '읽는 법' — 사용자 요청(2026-10-21). 칸이 작아 버튼을 누르면 칸 위에 겹쳐 펼친다.
const OPTION_GUIDE: [string, string][] = [
  ["콜·풋", "콜 = 정해진 값에 살 권리(오른다에 건다) · 풋 = 팔 권리(내린다에 걸거나 하락 보험)."],
  ["풋/콜 거래량", "풋 거래량 ÷ 콜 거래량. 0.71 = 콜 100계약 거래될 때 풋 71계약. 0.8 이하 콜 쏠림(상승 기대 우세) · 1.2 이상 풋 쏠림(하락 대비↑)."],
  ["거꾸로도 읽는다", "한쪽으로 너무 쏠리면 과열·공포의 끝으로 보기도 한다 — 방향 신호보다 분위기 온도계."],
  ["풋/콜 미결제", "아직 청산 안 된 계약 기준 — 오늘 거래량보다 느리게, 쌓인 포지션을 보여 준다."],
  ["미결제 증감", "전일 대비 미결제 변화. 콜↑ = 상승 쪽 새 포지션, 풋↑ = 하락 대비 새 포지션."],
  ["미결제 최대", "콜 미결제가 가장 많은 행사가는 위쪽 저항, 풋은 아래쪽 지지로 흔히 본다(만기 무렵 그 값 근처로 끌리기도)."],
  ["V-KOSPI", "옵션 가격으로 계산한 공포지수. 오르면 하락 보험 수요↑. 20↑ 경계 · 30↑ 공포."],
  ["한계", "근월물·현재가 ±37pt 행사가만 합산(주간 옵션 제외) · 누가 샀는지(외국인·개인)는 모른다."],
];
// 외국인 콜·풋 누적 순매수(억) 시간별 — 앱이 켜진 동안 1분마다 쌓은 점(사용자 2026-12-07 "외국인 콜/풋 그래프")
//   x = 08:45~15:45 고정, 빨강 = 콜 · 파랑 = 풋, 마우스 분의 값을 위에 표시
// 외국인 콜·풋 — 10분 구간 막대(사용자 2026-12-08 "수급처럼 바그래프로, 더 많은 값이 강조되게" · "한 라인에 위아래 바")
//   한 줄 = 한 종류(콜 또는 풋). 흐린 위 빨강 = 그 10분 매수 · 흐린 아래 파랑 = 매도(총액 기록이 있을 때) · 진한 막대 = 순매수(매수−매도).
//   줄마다 가장 큰 막대 기준 높이, 순매수는 클수록 진하게, 가장 큰 순매수 막대엔 시각·금액
const OPT_BIN = 10, OPT_S = 8 * 60 + 45, OPT_E = 15 * 60 + 45, OPT_N = (OPT_E - OPT_S) / OPT_BIN;
type OptBin = { d: number; cum: number; b?: number; s?: number } | null;
function optDiff(tape: InvPt[], k: "f" | "i") {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const pts = tape.filter(p => m(p.t) >= OPT_S && m(p.t) <= OPT_E + 1);
  const last: (number | null)[] = Array(OPT_N).fill(null);
  for (const p of pts) last[Math.min(OPT_N - 1, Math.floor((m(p.t) - OPT_S) / OPT_BIN))] = p[k];
  // 기준 = 0(장 시작부터 쌓았으면) / 늦게 켰으면 첫 기록값(그 전 누적은 한 막대로 몰지 않는다)
  let prev = pts.length && m(pts[0].t) > OPT_S + 5 ? pts[0][k] : 0;
  return { bins: last.map(v => { if (v == null) return null; const d = v - prev; prev = v; return { d, cum: v }; }), cum: pts.length ? pts[pts.length - 1][k] : null };
}
function optBins(tape: InvPt[], k: "f" | "i", gross?: InvPt[]): { bins: OptBin[]; cum: number | null; buy?: number; sell?: number } {
  const n = optDiff(tape, k);
  if (!gross?.length) return n;
  const gb = optDiff(gross, "f"), gs = optDiff(gross, "i");
  const g = gross[gross.length - 1];
  return { ...n, buy: g.f, sell: g.i, bins: n.bins.map((x, i) => (x ? { ...x, b: gb.bins[i]?.d, s: gs.bins[i]?.d } : x)) };
}
function OptBarRow({ label, color, row, hov, setHov }: { label: string; color: string; row: ReturnType<typeof optBins>; hov: number | null; setHov: (i: number | null) => void }) {
  const W = 300, H = 40, bw = W / OPT_N, mid = H / 2;
  const { bins, cum } = row;
  const ds = bins.map(b => b?.d ?? 0);
  const mx = Math.max(1, ...bins.flatMap(b => (b ? [Math.abs(b.d), b.b ?? 0, b.s ?? 0] : [0])));
  const nmx = Math.max(1, ...ds.map(Math.abs));
  const buy = row.buy ?? ds.filter(d => d > 0).reduce((a, d) => a + d, 0), sell = row.sell != null ? -row.sell : ds.filter(d => d < 0).reduce((a, d) => a + d, 0);
  const top = ds.reduce((bi, d, i) => (Math.abs(d) > Math.abs(ds[bi]) ? i : bi), 0);
  const fmt = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString()}억`;
  const tOf = (i: number) => { const t = OPT_S + i * OPT_BIN; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const h = hov != null ? bins[hov] : null;
  const hh = (v: number) => Math.max(1, (Math.abs(v) / mx) * (mid - 1));
  return (
    <div>
      {/* 한 줄 고정(높이 불변) — 마우스를 올리면 글이 길어져 줄이 늘고, 그래프가 밀려 다시 마우스 밖 → 떨림(사용자 2026-12-08) */}
      <div className="flex flex-nowrap items-baseline gap-x-1.5 text-gray-400 h-[15px] overflow-hidden whitespace-nowrap">
        <span className="font-medium shrink-0" style={{ color }}>{label}</span>
        {h ? <span className="truncate min-w-0">{tOf(hov!)}~ {h.b != null && h.s != null ? `매수 ${Math.round(h.b)} · 매도 ${Math.round(h.s)} · ` : ""}순 {fmt(h.d)} · 누적 {fmt(h.cum)}</span>
           : <span className="truncate min-w-0" title={row.buy != null ? "외국인 오늘 매수·매도 총액(한투)" : "10분 순매수의 + 합 · − 합"}>({fmt(buy)} {fmt(sell)})</span>}
        {cum != null && <b className={`ml-auto shrink-0 ${cum > 0 ? "text-rose-600" : cum < 0 ? "text-blue-600" : "text-gray-500"}`}>{fmt(cum)}</b>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-[38px] block"
           onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); setHov(Math.max(0, Math.min(OPT_N - 1, Math.floor(((e.clientX - r.left) / r.width) * OPT_N)))); }} onMouseLeave={() => setHov(null)}>
        <line x1={0} x2={W} y1={mid} y2={mid} stroke="#e5e7eb" vectorEffect="non-scaling-stroke" />
        {hov != null && <rect x={hov * bw} y={0} width={bw} height={H} fill="#f3f4f6" />}
        {bins.map((b, i) => {
          if (!b) return null;
          const x = i * bw + bw * 0.12, w = bw * 0.76;
          return <g key={i}>
            {b.b != null && b.b > 0 && <rect x={x} width={w} y={mid - hh(b.b)} height={hh(b.b)} fill="#fda4af" opacity={0.45} />}
            {b.s != null && b.s > 0 && <rect x={x} width={w} y={mid} height={hh(b.s)} fill="#93c5fd" opacity={0.45} />}
            {Math.round(b.d * 10) !== 0 && <rect x={x + w * 0.2} width={w * 0.6} y={b.d > 0 ? mid - hh(b.d) : mid} height={hh(b.d)}
                       fill={b.d > 0 ? "#e11d48" : "#2563eb"} opacity={0.45 + 0.55 * (Math.abs(b.d) / nmx)} />}
          </g>;
        })}
      </svg>
      {bins[top] && Math.abs(ds[top]) >= 1 && <div className="text-[9px] text-gray-400 -mt-0.5 h-[12px] whitespace-nowrap" style={{ paddingLeft: `${Math.min(80, (top / OPT_N) * 100)}%` }}>▲ 최대 {tOf(top)} 순 {fmt(ds[top])}</div>}
    </div>
  );
}
function OptFrgnChart({ tape, gross }: { tape: InvPt[]; gross?: { c: InvPt[]; p: InvPt[] } }) {
  const [hov, setHov] = useState<number | null>(null);
  return (
    <div className="h-full flex flex-col gap-0.5 text-[10px] tabular-nums">
      <div className="text-gray-400"><span className="text-gray-600 font-medium">외국인 10분별</span> {tape.length ? "· 흐림 = 매수·매도 · 진함 = 순" : "· 앱이 켜진 동안 1분마다 쌓아요(장중 08:45~15:45)"}</div>
      <OptBarRow label="콜" color="#e11d48" row={optBins(tape, "f", gross?.c)} hov={hov} setHov={setHov} />
      <OptBarRow label="풋" color="#2563eb" row={optBins(tape, "i", gross?.p)} hov={hov} setHov={setHov} />
      <div className="flex justify-between text-gray-400"><span>08:45</span><span>12:00</span><span>15:45</span></div>
    </div>
  );
}
// 외국인 콜·풋 순매수 → 방향 한 줄(숫자 규칙, AI 아님). 50억 미만은 '작다'로 보고 방향에 안 셈.
//   1계약 평균 = 금액 ÷ 계약 ÷ 25만원(승수) → pt. 미결제 증감으로 새 계약인지 정리인지 짐작(누가 했는지는 모름 — 추정 표기)
const OPT_MIN_EOK = 50;
function foreignOptRead(f?: KisOptInvestor, opt?: { callOiChg: number; putOiChg: number }): { t: string; d: string; short: string; dir: number } | null {
  if (!f?.call || !f.put || !Number.isFinite(f.call.amtEok) || !Number.isFinite(f.put.amtEok)) return null;
  const c = f.call.amtEok, p = f.put.amtEok;
  const cs = Math.abs(c) >= OPT_MIN_EOK ? Math.sign(c) : 0, ps = Math.abs(p) >= OPT_MIN_EOK ? Math.sign(p) : 0;
  const won = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString()}억`;
  const pt = (s: KisOptSideLike) => (s.qty !== 0 && Math.sign(s.qty) === Math.sign(s.amtEok) ? (s.amtEok * 400) / s.qty : NaN);   // 억×1e8 ÷ 계약 ÷ 25만
  const ptTxt = (s: KisOptSideLike) => { const v = pt(s); return Number.isFinite(v) ? ` · 1계약 평균 ≈${v.toFixed(1)}pt` : ""; };
  let dir = 0, head: string, read = "";
  if (cs > 0 && ps < 0) { dir = 1; head = "콜 매수·풋 매도 → 상승 쪽"; read = "오르면 버는 콜을 사고, 떨어지면 손해 보는 풋을 팔았다 — 둘 다 '더 안 빠진다·오른다' 쪽."; }
  else if (cs < 0 && ps > 0) { dir = -1; head = "콜 매도·풋 매수 → 하락 쪽"; read = "콜을 팔고 하락 때 버는 풋을 샀다 — 둘 다 '내린다' 쪽(또는 보유 주식의 하락 보험)."; }
  else if (cs > 0 && ps > 0) { head = "콜·풋 둘 다 매수 → 큰 움직임 대비"; read = "양쪽을 다 샀다 — 방향보다 크게 움직일 것에 건 모양(변동성 매수)."; }
  else if (cs < 0 && ps < 0) { head = "콜·풋 둘 다 매도 → 박스권 기대"; read = "양쪽을 다 팔았다 — 크게 안 움직인다에 건 모양(변동성 매도)."; }
  else if (cs !== 0) { dir = cs; head = cs > 0 ? "콜 매수 → 상승 쪽" : "콜 매도 → 상승 기대 약함"; read = "풋은 거의 안 움직였다."; }
  else if (ps !== 0) { dir = -ps; head = ps > 0 ? "풋 매수 → 하락 대비" : "풋 매도 → 하락 대비 정리"; read = "콜은 거의 안 움직였다."; }
  else { head = "콜·풋 모두 작다(±50억 미만) → 뚜렷한 방향 없음"; }
  // 풋 매도가 새로 판 건지(미결제↑) 들고 있던 걸 정리한 건지(미결제↓) — 시장 전체 증감으로 짐작
  const putNote = opt && ps < 0 ? (opt.putOiChg < 0 ? " 시장 풋 미결제가 줄었다 → 새로 판 것보다 들고 있던 하락 보험을 정리했을 가능성(추정)." : " 시장 풋 미결제도 늘었다 → 풋을 새로 팔았을 가능성(추정).") : "";
  const callNote = opt && cs > 0 ? (opt.callOiChg > 0 ? " 시장 콜 미결제도 늘었다 → 새로 산 콜일 가능성(추정)." : " 시장 콜 미결제는 줄었다 → 팔았던 콜을 되산(청산) 것일 수도(추정).") : "";
  return {
    dir, short: `외국인 옵션은 ${head.split("→")[1]?.trim() ?? head}`,
    t: `외국인 옵션 콜 ${won(c)} · 풋 ${won(p)} — ${head}`,
    d: `${read}${callNote}${putNote} 콜 ${f.call.qty.toLocaleString()}계약${ptTxt(f.call)}, 풋 ${f.put.qty.toLocaleString()}계약${ptTxt(f.put)}. `
      + "어느 행사가에서 샀는지는 출처가 없다 — 평균 단가가 크면 현재가 근처, 작으면 멀리 있는 옵션. 현물을 반대로 사고팔면 방향 베팅이 아니라 헤지일 수 있다. (한국투자, 오늘 누적)",
  };
}
type KisOptSideLike = { qty: number; amtEok: number };
// 행사가별 미결제 증감 — 왼쪽 풋(파랑)·오른쪽 콜(빨강), 진한 막대 = 새 계약(+) · 옅은 막대 = 청산(−)
//   누가 샀는지는 모른다(외국인 행사가별은 무료 출처 없음). 현재가 근처 13개만, 현재가 자리에 가로선(사용자 2026-12-07 "1")
/** 옵션 분석 문장 — 행사가 그래프 바로 아래(사용자 2026-12-10). 숫자 규칙, AI 아님 */
function optAnalysis(opt: { callVol: number; putVol: number; callOiChg: number; putOiChg: number; range?: [number, number]; strikes?: StrikeRow[] }, px?: number, frgn?: KisOptInvestor): { head: { t: string; c: string } | null; lines: { t: string; c?: string }[] } {
  // 그래프를 다시 읽어 주는 게 아니라 결론부터(사용자 2026-12-10 "분석한 결과를 보여줘") — 숫자는 괄호 근거로만
  const lines: { t: string; c?: string }[] = [];
  const near = opt.strikes?.length ? nearStrikes(opt.strikes, px) : [];
  const hasPx = !!px && px > 0;
  const heads: string[] = [];
  let tone = "text-gray-800";
  if (near.length && hasPx) {
    const sum = (f: (r: StrikeRow) => boolean, g: (r: StrikeRow) => number) => near.filter(f).reduce((t, r) => t + g(r), 0);
    const cUp = sum(r => r.k > px!, r => r.callChg), pDn = sum(r => r.k < px!, r => r.putChg);
    const top = (rows: StrikeRow[], g: (r: StrikeRow) => number) => rows.reduce<StrikeRow | null>((b, r) => (g(r) > 0 && (!b || g(r) > g(b)) ? r : b), null);
    const wc = top(near.filter(r => r.k >= px!), r => r.callChg), wp = top(near.filter(r => r.k <= px!), r => r.putChg);
    // ① 박스권 — 위 콜 최다 = 저항, 아래 풋 최다 = 지지
    if (wc && wp) {
      const du = wc.k - px!, dd = px! - wp.k;
      heads.push(`${wp.k}~${wc.k} 박스권`);
      lines.push({ t: `박스권 ${wp.k}~${wc.k} — 지지 ${wp.k}(풋 ${eok(wp.putChg)}) · 저항 ${wc.k}(콜 ${eok(wc.callChg)}). 지금은 ${du < dd ? `저항에 더 가깝다(위 ${du.toFixed(1)} · 아래 ${dd.toFixed(1)}) → 위가 막히는지 볼 자리` : du > dd ? `지지에 더 가깝다(아래 ${dd.toFixed(1)} · 위 ${du.toFixed(1)}) → 아래가 버티는지 볼 자리` : "가운데"}` });
    } else if (wc) lines.push({ t: `저항 ${wc.k}(콜 ${eok(wc.callChg)}) — 아래 지지는 뚜렷하지 않다` });
    else if (wp) lines.push({ t: `지지 ${wp.k}(풋 ${eok(wp.putChg)}) — 위 저항은 뚜렷하지 않다` });
    // ② 기울기 — 위 콜 vs 아래 풋 쌓인 양
    if (cUp > 0 || pDn > 0) {
      const r = pDn / Math.max(1, cUp);
      const lean = r >= 1.3 ? "하락 대비가 더 두껍다" : r <= 1 / 1.3 ? "상승 기대가 더 크다" : "위·아래 비슷 — 중립";
      if (r >= 1.3) tone = "text-blue-700"; else if (r <= 1 / 1.3) tone = "text-rose-700";
      heads.push(lean.split(" — ")[0]);
      lines.push({ t: `기울기 — ${lean} (아래 풋 ${eok(pDn)} vs 위 콜 ${eok(cUp)})`, c: r >= 1.3 ? "text-blue-700" : r <= 1 / 1.3 ? "text-rose-700" : undefined });
    }
  }
  // ③ 거래 쏠림
  if (opt.callVol > 0) {
    const pcr = opt.putVol / opt.callVol;
    const v = pcr >= 1.5 ? "풋 압도 — 공포(반대로 바닥 신호로도 봄)" : pcr >= 1.2 ? "풋 쏠림 — 하락 대비 수요 큼" : pcr <= 0.6 ? "콜 압도 — 낙관 과열" : pcr <= 0.8 ? "콜 쏠림 — 상승 쪽 우세" : "균형";
    lines.push({ t: `거래 — ${v} (풋/콜 ${pcr.toFixed(2)})`, c: pcr >= 1.2 ? "text-blue-700" : pcr <= 0.8 ? "text-rose-700" : undefined });
  }
  // ④ 미결제 — 양쪽 다 늘면 큰 움직임 대비
  const readOi = (c: number, p: number) => (p < 0 && c >= 0 ? "하락 보험 정리·상승 쪽 쌓기"
    : p > 0 && c <= 0 ? "하락 보험 새로 사들임"
    : p > 0 && c > 0 ? "양쪽 다 새 계약 — 큰 움직임 대비"
    : "양쪽 다 정리 — 관망");
  const wide = readOi(opt.callOiChg, opt.putOiChg);
  if (opt.putOiChg > 0 && opt.callOiChg > 0) heads.push("큰 움직임 대비");
  lines.push({ t: `포지션 — ${wide} (콜 ${eok(opt.callOiChg)} · 풋 ${eok(opt.putOiChg)})` });
  // ⑤ 외국인 옵션(한투, 앱 전용)
  const fo = foreignOptRead(frgn, opt);
  if (fo) lines.push({ t: `외국인 — ${fo.short.replace(/^외국인 옵션은\s*/, "")}`, c: fo.dir > 0 ? "text-rose-700" : fo.dir < 0 ? "text-blue-700" : undefined });
  lines.push({ t: "※ 산 쪽·판 쪽은 출처 없음 — 쌓인 위치로 읽은 것, 예측 아님", c: "text-gray-400" });
  return { head: heads.length ? { t: heads.join(" · "), c: tone } : null, lines };
}
type StrikeRow = { k: number; callOi: number; putOi: number; callChg: number; putChg: number; callVol?: number; putVol?: number };
/** 현재가 근처 13개 행사가(높은 값 → 낮은 값) — 그래프와 설명 문장이 같은 범위를 본다 */
function nearStrikes<T extends { k: number }>(all: T[], px?: number, N = 13): T[] {
  if (!all.length) return [];
  const at = px && px > 0 ? all.reduce((bi, r, i) => (Math.abs(r.k - px) < Math.abs(all[bi].k - px) ? i : bi), 0) : Math.floor(all.length / 2);
  const s0 = Math.max(0, Math.min(all.length - N, at - Math.floor(N / 2)));
  return all.slice(s0, s0 + N);
}
// 국내 옵션 기준선 — 미국과 같은 summarizeOptions(저항 = 현재가 위 콜 최다·지지 = 아래 풋 최다, 표에 보이는 13개 안에서 / 맥스페인 = 받아 온 행사가 전체)
type OptLevels = { callWall: number | null; putWall: number | null; maxPain: number | null; pcr: number | null; callAbove: number; putBelow: number };
export function krOptLevels(all: StrikeRow[] | undefined, px?: number): OptLevels | null {
  if (!all?.length || !px || px <= 0) return null;
  const toS = (r: StrikeRow) => ({ k: r.k, c: r.callOi, p: r.putOi });
  const sm = summarizeOptions(all.map(toS), px, 0.1, nearStrikes(all, px).map(toS));
  return { callWall: sm.callWall, putWall: sm.putWall, maxPain: sm.maxPain, pcr: sm.pcr, callAbove: sm.split?.callAbove ?? 0, putBelow: sm.split?.putBelow ?? 0 };   // pcr = 아래 풋 ÷ 위 콜(쌓인 미결제, 표 13개) — 표 배경색
}
// big = 종목 옵션(행사가가 원 단위 13만 등) — 행사가 칸을 넓히고 쉼표(종목정보 '옵션' 칸, 사용자 2026-12-17)
export function StrikeBars({ rows: all, px, lv, preOpen, big }: { rows: StrikeRow[]; px?: number; lv?: OptLevels | null; preOpen?: boolean; big?: boolean }) {
  // 막대 = 쌓인 미결제(풋 파랑·콜 빨강, 미국 칸과 같은 모양) · 양 끝 숫자 = 미결제 + 작은 글씨로 오늘 증감(+빨강/−파랑)
  //   (사용자 2026-12-17 "미국은 빨강이 있는데 국내는 뭔가 이상해" — 막대는 증감·배경은 쌓인 미결제라 기준이 엇갈렸다 → 막대를 미국처럼)
  //   장 전엔 오늘 미결제가 아직 없어 어제 값(api preOpen), 증감은 비운다
  const rows = nearStrikes(all, px);
  const mp = lv?.maxPain ?? null, cw = lv?.callWall ?? null, pw = lv?.putWall ?? null;
  const hasRange = cw != null && pw != null && pw < cw;
  const mpAbove = mp != null && rows.length > 0 && mp > rows[0].k, mpBelow = mp != null && rows.length > 0 && mp < rows[rows.length - 1].k;
  const tot = rows.reduce((t, r) => ({ p: t.p + r.putOi, c: t.c + r.callOi, pc: t.pc + r.putChg, cc: t.cc + r.callChg }), { p: 0, c: 0, pc: 0, cc: 0 });
  const max = Math.max(1, ...rows.flatMap(r => [r.callOi, r.putOi]));
  const vmax = Math.max(1, ...rows.flatMap(r => [r.callVol ?? 0, r.putVol ?? 0]));
  const vw = (v?: number) => `${Math.max(0, (v ?? 0) / vmax * 100)}%`;
  const vk = (v?: number) => (!v ? "" : v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`);
  const w = (v: number) => `${Math.max(v / max * 100, v ? 2 : 0)}%`;
  const sg = (v: number) => (v === 0 ? "" : `${v > 0 ? "+" : ""}${v.toLocaleString()}`);
  const chg = (v: number) => (preOpen || !v ? null : <span className={`text-[9px] font-bold px-0.5 rounded-sm ${v > 0 ? "text-rose-700 bg-rose-100" : "text-blue-700 bg-blue-100"}`}>{sg(v)}</span>);
  const kk = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(1)}만` : v.toLocaleString());
  const pxAfter = px && px > 0 ? rows.findIndex(r => r.k < px) : -1;
  // 현재가 위·아래 합(이 13개) — 방향을 읽는 쪽 = 위 콜·아래 풋(굵게), 이미 돈 되는 쪽(위 풋·아래 콜)은 옅게
  const hasPx = !!px && px > 0;
  const up = (r: StrikeRow) => hasPx && r.k > px!;
  const sideSum = (f: (r: StrikeRow) => number, above: boolean) => rows.filter(r => up(r) === above).reduce((t, r) => t + f(r), 0);
  // 종목 옵션은 행사가가 1,550,000 처럼 길다 — 가장 긴 글자 수만큼 가운데 칸을 넓혀 막대와 안 겹치게(사용자 2026-12-17 "숫자가 가려져")
  const kLen = big ? Math.max(...rows.map(r => r.k.toLocaleString().length), 6) : 0;
  const COLS = big ? "grid" : "grid grid-cols-[5.4em_1fr_3.2em_1fr_5.4em]";
  const colsStyle = big ? { gridTemplateColumns: `5.4em minmax(0,1fr) ${(kLen * 0.62 + 0.8).toFixed(1)}em minmax(0,1fr) 5.4em` } : undefined;
  const fk = (v: number) => (big ? v.toLocaleString() : String(v));
  // 윗부분도 미국 칸과 같게(사용자 2026-12-17 "윗부분도 맞추자") — [판정] 위 콜 : 아래 풋 / 풋/콜 거래량(오늘·이 13개)
  const tone = lv?.pcr != null ? optTone(lv.pcr) : null;
  const tv = rows.reduce((t, r) => ({ p: t.p + (r.putVol ?? 0), c: t.c + (r.callVol ?? 0) }), { p: 0, c: 0 });
  const vpcr = tv.c > 0 ? tv.p / tv.c : null;
  return (
    <div className="mt-1.5 border-t border-gray-100 pt-1 text-[10px] tabular-nums">
      {tone && lv && <div className="text-[11px] leading-snug text-gray-600"><span className={`mr-1 px-1.5 py-px rounded font-bold ${tone.tagCls}`}>{tone.tag}</span>위 콜 <b className="text-rose-600">{kk(lv.callAbove)}</b> : 아래 풋 <b className="text-blue-600">{kk(lv.putBelow)}</b>{preOpen ? <span className="text-gray-400"> (어제)</span> : null}</div>}
      {vpcr != null && <div className="mb-0.5 text-[11px]"><span className="text-gray-500">풋/콜 거래량(오늘·이 13개)</span> <b className={vpcr >= 1 ? "text-blue-600" : "text-rose-600"}>{vpcr.toFixed(2)}</b>
        <span className="text-gray-400"> · 풋 {tv.p.toLocaleString()} · 콜 {tv.c.toLocaleString()}계약</span></div>}
      <div style={colsStyle} className={`${COLS} text-gray-400 mb-0.5`}>
        <span className="col-span-2 text-gray-600 font-bold">◀ 풋 미결제{preOpen ? "(어제)" : ""} <span className="text-blue-600">({tot.p.toLocaleString()})</span> {chg(tot.pc)}</span>
        <span className="text-center">행사가</span>
        <span className="col-span-2 text-right text-gray-600 font-bold">{chg(tot.cc)} 콜 미결제{preOpen ? "(어제)" : ""} <span className="text-rose-600">({tot.c.toLocaleString()})</span> ▶</span>
      </div>
      {hasPx && (
        <div className="grid grid-cols-[1fr_auto_1fr] gap-x-1 mb-0.5 leading-tight">
          <span className="text-left">위 <span className="text-blue-400">{kk(sideSum(r => r.putOi, true))}</span> · 아래 <b className="text-blue-600">{kk(sideSum(r => r.putOi, false))}</b></span>
          <span className="text-gray-400">현재가 기준</span>
          <span className="text-right">위 <b className="text-rose-600">{kk(sideSum(r => r.callOi, true))}</b> · 아래 <span className="text-rose-400">{kk(sideSum(r => r.callOi, false))}</span></span>
        </div>
      )}
      {/* 표 배경·테두리 = 판정(미국 칸과 같은 optTone — 쌓인 미결제 아래 풋 ÷ 위 콜) */}
      <div className={`rounded px-0.5 ${lv?.pcr != null ? optTone(lv.pcr).box : ""}`}>
      {mpAbove && <OptLevelLine kind="mp" value={mp!} arrow="↑ " />}
      {rows.map((r, i) => (
        <div key={r.k}>
          {r.k === mp && <OptLevelLine kind="mp" value={mp!} />}
          {hasRange && r.k === cw && <OptLevelLine kind="res" value={cw!} />}
          {i === pxAfter && <div className="flex items-center gap-1 h-[11px] text-[9px] text-amber-600"><span className="flex-1 border-t border-dashed border-amber-500" />현재 {big ? Math.round(px!).toLocaleString() : px!.toFixed(1)}<span className="flex-1 border-t border-dashed border-amber-500" /></div>}
          <div style={colsStyle} className={`${COLS} items-center h-[13px]`} title={`${r.k} — 콜 미결제 ${r.callOi.toLocaleString()}(오늘 ${sg(r.callChg) || "0"}) 거래 ${(r.callVol ?? 0).toLocaleString()} · 풋 ${r.putOi.toLocaleString()}(오늘 ${sg(r.putChg) || "0"}) 거래 ${(r.putVol ?? 0).toLocaleString()}`}>
            <span className="text-left text-blue-600 whitespace-nowrap">{r.putOi ? r.putOi.toLocaleString() : ""} {chg(r.putChg)}</span>
            <div className="relative h-[9px]">
              <div className="absolute right-0 h-full rounded-l-sm bg-gray-200" style={{ width: vw(r.putVol) }} />
              {r.putVol ? <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[8px] leading-none text-gray-400">{vk(r.putVol)}</span> : null}
              <div className={`absolute right-0 top-[2px] h-[5px] rounded-l-sm bg-blue-500 ${up(r) ? "opacity-35" : ""}`} style={{ width: w(r.putOi) }} />
            </div>
            <span className="text-center text-gray-700">{fk(r.k)}</span>
            <div className="relative h-[9px]">
              <div className="absolute left-0 h-full rounded-r-sm bg-gray-200" style={{ width: vw(r.callVol) }} />
              {r.callVol ? <span className="absolute right-0 top-1/2 -translate-y-1/2 text-[8px] leading-none text-gray-400">{vk(r.callVol)}</span> : null}
              <div className={`absolute left-0 top-[2px] h-[5px] rounded-r-sm bg-rose-500 ${hasPx && !up(r) ? "opacity-35" : ""}`} style={{ width: w(r.callOi) }} />
            </div>
            <span className="text-right text-rose-600 whitespace-nowrap">{chg(r.callChg)} {r.callOi ? r.callOi.toLocaleString() : ""}</span>
          </div>
          {hasRange && r.k === pw && <OptLevelLine kind="sup" value={pw!} />}
        </div>
      ))}
      {mpBelow && <OptLevelLine kind="mp" value={mp!} arrow="↓ " />}
      </div>
      <div className="text-gray-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-blue-500 rounded-sm" />풋 미결제</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-rose-500 rounded-sm" />콜 미결제</span>
        <span>· 작은 숫자 = 오늘 증감{preOpen ? "(장 열리면)" : ""}(+빨강 늘어남·−파랑 줄어듦)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-gray-200 rounded-sm" />오늘 거래량(따로 눈금)</span>
        <span>· 옅은 막대 = 이미 돈이 되는 쪽(위 풋·아래 콜)</span>
      </div>
    </div>
  );
}
export function OptionBox({ opt, vk, dim: dimIn, frgn, px, tape, gross }: { opt?: Awaited<ReturnType<typeof fetchKospi200OptionSummary>> | KisOptionSummary; vk?: UsIndex; dim?: boolean; frgn?: KisOptInvestor; px?: number; tape?: InvPt[]; gross?: { c: InvPt[]; p: InvPt[] } }) {
  const dim = dimIn && getDimSleepingEnabled();   // 설정 "장 마감 시 종목 흐리게" 를 따른다(사용자 지적 2026-10-23)
  const [guide, setGuide] = useState(false);
  const pcr = opt && opt.callVol > 0 ? opt.putVol / opt.callVol : undefined;
  const pcrOi = opt && opt.callOi > 0 ? opt.putOi / opt.callOi : undefined;
  const lv = useMemo(() => krOptLevels(opt?.strikes, px), [opt?.strikes, px]);
  const tag = (t: string) => <span className="font-normal text-[10px] text-gray-400 ml-1">{t}</span>;
  return (
    <div className={`pg-card relative rounded-lg border border-gray-200 p-2 flex flex-col min-h-0 tabular-nums ${dim ? "bg-gray-50 opacity-60 grayscale-[60%]" : "bg-white"}`}>
      <div className="flex items-baseline gap-2">
        <span className="font-bold text-gray-800 shrink-0 whitespace-nowrap">옵션 · 코스피200</span>
        <span className="text-[11px] text-gray-400 truncate">{opt ? `${opt.month.slice(4, 6)}/${opt.month.slice(6)} 만기 · ${opt.time.slice(0, 5)}${"src" in opt ? " · 한투 전 행사가" : ""}${"preOpen" in opt && opt.preOpen ? " · 장 전 — 미결제는 어제 값" : ""}` : "한경 실시간"}</span>
        <button onClick={() => setGuide(g => !g)}
                className={`ml-auto shrink-0 px-1.5 rounded border text-[10.5px] ${guide ? "bg-gray-700 text-white border-gray-700" : "text-gray-500 border-gray-300 hover:bg-gray-100"}`}>
          {guide ? "닫기" : "읽는 법"}
        </button>
      </div>
      {!opt ? <div className="flex-1 flex items-center justify-center text-gray-400">불러오는 중…</div> : (
        // 왼쪽 = 숫자 표 · 오른쪽 = 외국인 콜·풋 그래프(사용자 2026-12-07 "좌우로 — 오른쪽이 비는데"). 좁은 화면은 아래로
        <div className="flex flex-wrap gap-x-3 mt-1">
        <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-[11.5px] shrink-0">
          <span className="text-gray-500">풋/콜 거래량</span><b className={pcr != null && pcr >= 1 ? "text-blue-600" : "text-rose-600"}>{pcr?.toFixed(2) ?? "-"}{tag(pcrWord(pcr))}</b>
          <span className="text-gray-500">풋/콜 미결제</span><b className={pcrOi != null && pcrOi >= 1 ? "text-blue-600" : "text-rose-600"}>{pcrOi?.toFixed(2) ?? "-"}{tag(pcrWord(pcrOi))}</b>
          <span className="text-gray-500">콜 미결제 증감</span><b className={up(opt.callOiChg)}>{eok(opt.callOiChg)}{tag(opt.callOiChg > 0 ? "상승 쪽 새 계약" : opt.callOiChg < 0 ? "상승 쪽 청산" : "")}</b>
          <span className="text-gray-500">풋 미결제 증감</span><b className={up(opt.putOiChg)}>{eok(opt.putOiChg)}{tag(opt.putOiChg > 0 ? "하락 대비 새 계약" : opt.putOiChg < 0 ? "하락 대비 청산" : "")}</b>
          {/* 최대는 현재가 위 콜·아래 풋에서만(전엔 전체에서 골라 현재가 아래 콜이 '저항'으로 나올 수 있었다) — 표의 선과 같은 값 */}
          <span className="text-gray-500">콜 미결제 최대</span><b className="text-rose-600">{lv?.callWall ?? opt.maxCallOi ?? "-"}{tag("위 저항")}</b>
          <span className="text-gray-500">풋 미결제 최대</span><b className="text-blue-600">{lv?.putWall ?? opt.maxPutOi ?? "-"}{tag("아래 지지")}</b>
          {lv?.maxPain != null && <><span className="text-gray-500">맥스페인</span><b className="text-violet-600">{lv.maxPain}{tag(px ? (Math.abs(px / lv.maxPain - 1) < 0.003 ? "지금 근처" : px > lv.maxPain ? "만기 전 눌릴 수 있음" : "만기 전 끌려 올라갈 수 있음") : "")}</b></>}
          {frgn && (frgn.call && frgn.put ? <>
            <span className="text-gray-500">외국인 콜</span><b className={up(frgn.call.amtEok)} title={`한투 ${frgn.call.mkt} · 순매수 ${frgn.call.qty.toLocaleString()}계약`}>{Number.isFinite(frgn.call.amtEok) ? `${sgn(frgn.call.amtEok, 0)}억` : "-"}{tag(`${frgn.call.qty.toLocaleString()}계약`)}</b>
            <span className="text-gray-500">외국인 풋</span><b className={up(frgn.put.amtEok)} title={`한투 ${frgn.put.mkt} · 순매수 ${frgn.put.qty.toLocaleString()}계약`}>{Number.isFinite(frgn.put.amtEok) ? `${sgn(frgn.put.amtEok, 0)}억` : "-"}{tag(`${frgn.put.qty.toLocaleString()}계약`)}</b>
          </> : frgn.idle ? <>
            <span className="text-gray-500">외국인 콜·풋</span><span className="text-[10px] text-gray-400" title={frgn.tried.join("\n")}>오늘 거래 전 (08:45~)</span>
          </> : <>
            <span className="text-gray-500">외국인 콜·풋</span>{frgn.tried.some(t => /잠겨/.test(t))
              ? <button type="button" onClick={() => openExtensionOptions()} className="text-left text-[10px] font-bold text-amber-700 hover:underline" title={frgn.tried.join("\n")}>🔒 한투 키 잠김 — 잠금 풀기</button>   // 긴 오류 대신(사용자 2026-12-17 키 잠김 팝업과 같이)
              : <span className="text-[10px] text-gray-400 break-all" title={frgn.tried.join("\n")}>한투 옵션 코드 못 찾음 · {frgn.tried.join(" / ")}</span>}
          </>)}
          <span className="text-gray-500">V-KOSPI</span><b className={vk ? up(vk.pct) : "text-gray-300"}>{vk ? `${vk.price.toFixed(2)} (${sgn(vk.pct)}%)` : "-"}{vk ? tag(vk.price >= 30 ? "공포" : vk.price >= 20 ? "경계" : "안정") : null}</b>
        </div>
        {frgn?.call && frgn.put ? <div className="flex-1 min-w-[150px]"><OptFrgnChart tape={tape ?? []} gross={gross} /></div> : null}
        </div>
      )}
      {opt?.strikes?.length ? <StrikeBars rows={opt.strikes} px={px} lv={lv} preOpen={"preOpen" in opt && !!opt.preOpen} /> : null}
      {opt && <div className="mt-1 border-t border-gray-100 pt-1 text-[10.5px] leading-snug text-gray-700 space-y-0.5">
        {(() => { const a = optAnalysis(opt, px, frgn);
          // 공용 풀이(쌓인 것 vs 오늘·덩어리 나이·붐빈 곳·만기, 사용자 2026-12-18 "다 같이 진행") — 끝의 ※ 줄 앞에 끼운다
          const ex = optRead({ rows: nearStrikes(opt.strikes ?? [], px).map(r => ({ k: r.k, cOi: r.callOi, pOi: r.putOi, cChg: r.callChg, pChg: r.putChg, cVol: r.callVol, pVol: r.putVol })),
            px, callWall: lv?.callWall, putWall: lv?.putWall, maxPain: lv?.maxPain, expiry: /^\d{8}$/.test(opt.month) ? `${opt.month.slice(0, 4)}-${opt.month.slice(4, 6)}-${opt.month.slice(6)}` : undefined });
          const all = [...a.lines.slice(0, -1), ...ex, ...a.lines.slice(-1)];
          return <>
          <div className="font-bold text-gray-800">분석 {a.head && <span className={`text-[12px] ${a.head.c}`}>— {a.head.t}</span>}</div>
          {all.map((x, i) => <div key={i} className={x.c}>· <OptHl t={x.t} /></div>)}
        </>; })()}
      </div>}
      {opt && <div className="mt-auto text-[10px] text-gray-400 truncate">행사가 {opt.range[0]}~{opt.range[1]} 합계{"src" in opt ? "(근월물 전체 · 한국투자)" : "(현재가 근처)"}</div>}
      {guide && (
        <div className="absolute inset-x-0 top-7 bottom-0 z-10 bg-white rounded-b-lg px-2 pb-2 overflow-auto text-[11px] leading-snug border-t">
          {OPTION_GUIDE.map(([k, v]) => (
            <div key={k} className="mt-1"><b className="text-gray-800">{k}</b> <span className="text-gray-600">{v}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}

// reg 가 있으면(정규장 밖) 큰 % = 통합(어제 종가 대비), ( ) 안에 정규·장외 둘 다(사용자 2026-12-03 "전체(정규장, 장외) 다 표시")
const sesShort = (s: string) => (/오버나잇|데이/.test(s) ? "데이" : /프리/.test(s) ? "프리" : /애프터/.test(s) ? "애프터" : s);
//   sort = 큰 %(통합) 높은 순(사용자 2026-12-03 "종목 정렬도 전체 % 기준으로") — 값 없는 건 끝
//   table = 제목 한 줄 + 두 칸 표(줄 맞춤) — 정렬 상자는 늘 표(사용자 2026-12-03 "해외 선물이랑 메모리 현물도 각 항목 라인 맞추고")
function ChipBox({ title, hint, items: raw, sort, table: tableIn, cols = 2 }: { title: string; hint?: string; items: { k: string; name: string; pct?: number; reg?: number; ses?: string; wide?: boolean }[]; sort?: boolean; table?: boolean; cols?: 2 | 3 }) {
  const table = tableIn || sort;
  const bigOf = (x: { pct?: number; reg?: number }) => (x.pct != null && x.reg != null ? comboPct(x.reg, x.pct) : x.pct);
  const anyBoth = raw.some(x => !x.wide && x.reg != null && x.pct != null);   // 한 줄 다 쓰는 항목(wide)은 따로
  const items = sort ? [...raw].sort((a, b) => (bigOf(b) ?? -Infinity) - (bigOf(a) ?? -Infinity)) : raw;
  return (
    // 정렬 상자는 제목 한 줄 + 아래 두 칸(왼쪽·오른쪽 사이 세로줄)(사용자 2026-12-03 "(간밤) 다음 한 줄 내리고 한 줄에 2개씩 좌우 구분되게")
    //   표 상자 제목은 왼쪽에 세로로(사용자 2026-12-03 "각 제목은 박스 왼쪽에 세로로")
    <div className={`pg-card rounded-lg border border-gray-200 bg-white px-2 py-1 ${table ? "flex items-stretch gap-2" : "flex flex-wrap items-baseline gap-x-3 gap-y-0.5"}`}>
      <span title={hint} className={`font-bold text-gray-800 ${table ? "shrink-0 [writing-mode:vertical-lr] tracking-widest text-center pr-1.5 border-r border-gray-300 self-stretch cursor-help" : ""}`}>{title}</span>
      <div className={table ? `flex-1 min-w-0 self-center grid ${cols === 3 ? "grid-cols-3" : "grid-cols-2"} gap-y-0.5` : "contents"}>
      {items.map((x, i) => {
        const big = bigOf(x);
        const both = x.reg != null && x.pct != null;
        if (table) return (
          // 칸 안도 줄을 맞춘다 — 이름 · 큰 % · (정규 · 장외) 자리를 고정 폭으로(사용자 2026-12-03 "각 항목 줄도 맞추자")
          <span key={x.k} className={`tabular-nums whitespace-nowrap min-w-0 overflow-hidden grid ${(x.wide ? both : anyBoth) ? "grid-cols-[5.6em_4.4em_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)_4.4em]"} items-baseline ${x.wide ? "col-span-full" : `${i % cols !== cols - 1 ? "pr-2 border-r border-gray-200" : ""} ${i % cols !== 0 ? "pl-2" : ""}`}`}>
            <span className={`truncate ${big == null ? "text-gray-600" : up(big)}`} title={x.name}>{x.name}</span>
            <b className={`text-right ${big == null ? "text-gray-300" : up(big)}`} title={x.reg != null ? "통합 = 어제 종가 대비(정규 + 장외)" : undefined}>{big == null ? "-" : `${sgn(big)}%`}</b>
            {both ? <span className="ml-1 text-[10.5px] text-gray-400 truncate" title="정규 = 정규장 등락(전일 종가 대비) · 장외 = 정규장 종가 뒤 움직임">(정규 <span className={`inline-block w-[3.7em] text-right ${up(x.reg!)}`}>{sgn(x.reg!)}%</span> · {x.ses ?? "장외"} <span className={`inline-block w-[3.7em] text-right ${up(x.pct!)}`}>{sgn(x.pct!)}%</span>)</span> : (x.wide ? both : anyBoth) ? <span /> : null}
          </span>
        );
        return (
        <span key={x.k} className="tabular-nums whitespace-nowrap">
          {/* 이름 색 = 지금 값(사용자 2026-11-12 "종목명은 현재가 기준 색상으로") */}
          <span className={big == null ? "text-gray-600" : up(big)}>{x.name}</span> <b className={big == null ? "text-gray-300" : up(big)} title={x.reg != null ? "통합 = 어제 종가 대비(정규 + 장외)" : undefined}>{big == null ? "-" : `${sgn(big)}%`}</b>
          {both && <span className="ml-0.5 text-[10.5px] text-gray-400" title="정규 = 정규장 등락(전일 종가 대비) · 장외 = 정규장 종가 뒤 움직임">(정규 <span className={up(x.reg!)}>{sgn(x.reg!)}%</span> · {x.ses ?? "장외"} <span className={up(x.pct!)}>{sgn(x.pct!)}%</span>)</span>}
        </span>
        );
      })}
      </div>
    </div>
  );
}

// 기업 밸류업 꼬리표 줄 — 저PBR·고배당·밸류업 우수 중 해당하는 게 있을 때만(사용자 2026-11-02)
function ValueupStrip({ code }: { code: string }) {
  if (!useValueupTags(code)) return null;
  return (
    <div className="flex items-center gap-1 shrink-0 text-[11px] text-gray-500">
      <span>거래소 밸류업</span><ValueupTags code={code} />
    </div>
  );
}

// 체결 출처 표시 — 한국투자 웹소켓이 살아 있으면 "한투 실시간", 실패면 사유(토스 5초가 이어받는다). 앱+한투 연동일 때만(사용자 2026-11-02)
function KisWsBadge({ sync }: { sync?: number | null }) {
  const [, setT] = useState(0);
  useEffect(() => { if (!kisWsAvailable()) return; const id = setInterval(() => setT(t => t + 1), 2_000); return () => clearInterval(id); }, []);
  if (!kisWsAvailable()) return null;
  const st = kisWsStatus();
  if (kisWsLive()) return <span className="ml-auto text-[10px] px-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-300" title="한국투자 웹소켓 — 체결이 나는 즉시(1초마다 화면 반영)">● 한투 실시간{sync != null && <b className="ml-1 text-indigo-700" title="창을 열기 전·닫았던 동안의 매수·매도를 한투에서 거슬러 채우는 중 — 막대가 채워지는 대로 나타납니다">sync {sync}%…</b>}</span>;
  if (st.startsWith("error")) return <span className="ml-auto text-[10px] text-amber-700 truncate max-w-[50%]" title={st}>한투 실시간 실패 — 토스 5초로 · {st.slice(7)}</span>;
  return <span className="ml-auto text-[10px] text-gray-400">한투 연결 중…{sync != null && <b className="ml-1 text-indigo-700">sync {sync}%…</b>}</span>;
}

// 체결 칸 오른쪽(수급 표 · 큰 체결 · 공매도 비중) — 종목정보 실시간 줄에선 옵션 칸 아래로 옮겨 그린다(stack)
function TickSide({ flow, inv, price, short, stack, part }: { flow: TickFlow; inv?: Investor; price?: number; short?: { date: string; ratio: number }[]; stack?: boolean; part?: "inv" | "big" }) {
  const bigThr = bigThreshold(flow.big);
  return (<>
    {inv && part !== "big" && <div className={stack ? "contents" : "hidden sm:contents"}><InvTable inv={inv} price={price} /></div>}
    {part === "big" && stack ? (
      // 종목정보 가운데 칸 아래 — 미국 칸처럼 여러 줄 격자로(사용자 2026-12-17 "큰체결 이런식으로")
      <div className="text-[11.5px] tabular-nums">
        <div className="font-bold text-gray-700 mb-0.5">큰 체결({wonStep(bigThr)}원 이상)</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-3">
          {flow.big.filter(b => b.amt >= bigThr).slice(0, 60).map((b, i) => (
            <div key={i} className="whitespace-nowrap">
              <span className="text-gray-500">{b.time}</span>{" "}
              <span className={b.side === "BUY" ? "text-rose-600" : "text-blue-600"}>{b.side === "BUY" ? "매수" : "매도"} {b.amt >= 1e8 ? `${(b.amt / 1e8).toFixed(1)}억` : `${Math.round(b.amt / 1e6).toLocaleString()}백만`}</span>
            </div>
          ))}
        </div>
        {!flow.big.some(b => b.amt >= bigThr) && <div className="text-gray-400">아직 없음</div>}
      </div>
    ) : part !== "inv" && <div className={`${stack ? "flex flex-col shrink-0" : "hidden sm:flex sm:flex-col w-[118px] shrink-0 overflow-hidden"} text-[11px] tabular-nums`}>
      <div className="text-gray-500 mb-0.5">큰 체결 ({wonStep(bigThr)}↑)</div>
      {flow.big.filter(b => b.amt >= bigThr).slice(0, 10).map((b, i) => (
        <div key={i} className={`flex justify-between ${b.side === "BUY" ? "text-rose-600" : "text-blue-600"}`}>
          <span>{b.time}</span><b>{b.side === "BUY" ? "+" : "-"}{b.amt >= 1e8 ? `${(b.amt / 1e8).toFixed(1)}억` : `${Math.round(b.amt / 1e6).toLocaleString()}백만`}</b>
        </div>
      ))}
      {/* 공매도 거래 비중 — 큰 체결 아래 오른쪽(미국 탭처럼, 사용자 2026-11-21 "공매도 그래프 오른쪽 아래로") */}
      <div className="mt-auto"><ShortRatioBox compact days={short} band={1}
        help={<>그날 거래량 중 '빌려서 판 것(공매도)'의 비중입니다(토스·거래소 집계, 장 마감 뒤 반영). 국내는 평소 몇 % 수준이라 <b>평소(20일 평균)보다 1%p 넘게 높아졌는지</b>를 봅니다. 공매도 '잔고'(대차)는 아닙니다.</>} /></div>
    </div>}
  </>);
}

// 투자자별 수급 표 — 종목 카드의 투자자 칸과 같은 항목(외국인보유·개인·외국인·기관·연기금…)을 억원으로, 그래프 오른쪽에(사용자 2026-11-11 "그래프에 현재 수급 정보도 표로")
//   토스 오늘 잠정치(수량) × 지금 가격. 개인은 장 마감 전엔 −(외국인+기관) 추정
const INV_ROWS: [string, keyof Investor][] = [["외국인", "외국인"], ["기관", "기관"], ["연기금", "연기금"], ["기타법인", "기타법인"], ["금융투자", "금융투자"], ["투신", "투신"], ["사모", "사모"], ["보험", "보험"], ["은행", "은행"], ["기타금융", "기타금융"]];
function InvTable({ inv, price }: { inv: Investor; price?: number }) {
  const px = price ?? inv.종가 ?? 0;
  const eok = (q: number) => (q * px) / 1e8;
  const f = (v: number) => fmtEok(v);   // lib/eokFmt 한 벌

  const est = !inv.개인있음;
  const indiv = est ? -(inv.외국인 + inv.기관 + (Number(inv.기타법인) || 0)) : inv.개인;   // 개인+외국인+기관+기타법인 ≈ 0 → 기타법인(자사주 매입 등)도 빼야 개인 추정이 맞다(사용자 2026-11-30)
  const hi = new Set(["외국인", "기관", "연기금", "기타법인", "개인"]);
  const row = (lb: string, q: number, note?: string) => {
    const v = eok(q);
    return (
      <div key={lb} className={`flex justify-between gap-1 px-1 rounded ${hi.has(lb) ? (v > 0 ? "bg-rose-50" : v < 0 ? "bg-blue-50" : "") : ""}`}>
        <span className={hi.has(lb) ? "font-bold text-gray-700" : "text-gray-500"}>{lb}{note}</span>
        {/* 주 · 억원 둘 다(사용자 2026-11-11 "금액이랑 둘 다") */}
        <span className="text-right">
          <b className={v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-400"}>{q ? f(v) : "0"}</b>
          {q !== 0 && <span className="block text-[9.5px] leading-[11px] text-gray-400">{q > 0 ? "+" : "−"}{Math.abs(Math.round(q)).toLocaleString()}주</span>}
        </span>
      </div>
    );
  };
  return (
    <div className="w-[128px] shrink-0 text-[10.5px] tabular-nums leading-[15px]"
         title={`토스(KRX 잠정치)${inv.갱신 ? ` ${inv.갱신.slice(11, 16)} 갱신` : ""} — 억원 = 주 × 지금 가격. 개인은 장 마감 뒤에 나와 그 전엔 −(외국인+기관+기타법인) 추정`}>
      <div className="text-gray-500 mb-0.5">수급{inv.갱신 ? ` ${inv.갱신.slice(11, 16)}` : ""}</div>
      {inv.외국인비율 > 0 && <div className="flex justify-between px-1 text-gray-500"><span>외국인보유</span><span className="text-gray-700">{inv.외국인비율.toFixed(2)}%</span></div>}
      {row("개인", indiv, est ? "(추정)" : "")}
      {INV_ROWS.map(([lb, k]) => row(lb, Number(inv[k]) || 0))}
    </div>
  );
}

/** 해외 선물(24h)·메모리 현물·미국 반도체(간밤) 칩 세 상자 — 국내·미국 반도체 수급 탭 공용(사용자 2026-12-02 "그대로 넣고").
 *  quotes·perps 를 안 주면 스스로 받는다(지수 탭과 같은 캐시 키) */
export function SemiChipRow({ quotes: qIn, perps: pIn, krInstead }: { quotes?: Map<string, UsIndex>; perps?: Map<string, unknown>; krInstead?: boolean } = {}) {
  // 미국 탭 — 세 번째 상자 = 한국 반도체(정규장 뒤엔 NXT 애프터 % 크게, 정규장 ( )) — 국내 칩과 같은 꼴
  const krCodes = KR_SEMI_CHIPS.map(x => x.code);
  const krPx = useQuery({ queryKey: ["semi-kr-chips-px"], queryFn: () => fetchTossPrices(krCodes), refetchInterval: 60_000, staleTime: 30_000, retry: 1, enabled: !!krInstead });
  const krAft = !!krInstead && isKrAfterWindow();
  const krReg = useQuery({ queryKey: ["semi-kr-chips-reg"], queryFn: () => fetchKrRegularPrices(krCodes), refetchInterval: 10 * 60_000, staleTime: 5 * 60_000, retry: 1, enabled: krAft });
  const krItems = KR_SEMI_CHIPS.map(x => {
    const t = krPx.data?.find(p => p.ticker === x.code);
    const r = krReg.data?.get(x.code);
    if (krAft && t && r?.fromYahoo && r.regularPrice > 0) {
      const ext = (t.price / r.regularPrice - 1) * 100;
      if (Math.abs(ext) >= 0.005 && Math.abs(ext) < 15) return { k: x.code, name: x.name, pct: ext, reg: r.regularPct, ses: "애프터" };
      return { k: x.code, name: x.name, pct: r.regularPct };
    }
    return { k: x.code, name: x.name, pct: t && t.prevClose > 0 ? (t.price / t.prevClose - 1) * 100 : undefined };
  });
  const REFRESH_MS = useAdaptiveRefreshMs(5_000);
  const yahooSymbols = allYahooSymbols();
  const own = useQuery({ queryKey: ["yahoo-batch", yahooSymbols.length], queryFn: () => fetchYahooBatch(yahooSymbols), refetchInterval: REFRESH_MS, enabled: !qIn });
  const ownP = useQuery({ queryKey: ["hl-xyz-perps"], queryFn: fetchHlXyzPerps, refetchInterval: useAdaptiveRefreshMs(15_000), staleTime: 5_000, enabled: !pIn });
  const quotes = qIn ?? own.data;
  const perps = (pIn ?? ownP.data) as Map<string, unknown> | undefined;
  const q = (s: string) => quotes?.get(s);
  return (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.6fr)] gap-1.5 shrink-0">
        {/* 선물(세 칸 표)·메모리(짧은 이름)·반도체(두 칸 표) — 메모리는 이름을 줄여 좁게(사용자 2026-12-03 "메모리 가격 다시 살리는데 이름을 줄이자") */}
        <ChipBox sort cols={3} title="선물" hint="해외 선물(24시간) — SOX·나스닥 선물 + 하이퍼리퀴드 무기한 선물" items={[
          ...(["SOX=F", "NQ=F"].map(s => q(s)).filter((x): x is UsIndex => !!x).map(x => ({ k: x.symbol, name: x.symbol === "SOX=F" ? "SOX선물" : "나스닥선물", pct: x.pct }))),
          ...PERPS.map(([c, n]) => ({ k: c, name: n, pct: (perps?.get(c) as HlPerp | undefined)?.changePct })),
        ]} />
        <ChipBox table title="메모리" hint="메모리 현물 가격 — D램지수(DRAM 현물 종합)·DDR5 16Gb·DDR4 8Gb·NAND 웨이퍼 + DRAM ETF(Roundhill)" items={MEM_ROW.map(s => q(s)).filter((x): x is UsIndex => !!x).map(x => {
          const e = usRegExtOf(x.symbol, x);   // DRAM ETF(미국 상장)만 해당 — 현물 가격은 null
          const name = MEM_NAME[x.symbol] ?? x.name.replace(/\(.*\)/, "");
          const wide = x.symbol === "DRAM";   // ETF 는 아래 두 칸 다(괄호 정규·장외가 안 잘리게, 사용자 2026-12-03)
          return e && Math.abs(e.aft) >= 0.005 ? { k: x.symbol, name, pct: e.aft, reg: e.reg, ses: sesShort(e.ses), wide } : { k: x.symbol, name, pct: x.symbol === "DRAM" ? (x.regularPct ?? x.pct) : x.pct, wide };
        })} />
        {/* 장 밖이면 애프터·프리 %(정규장 종가 대비)를 크게, 정규장은 ( ) 안에(사용자 2026-11-12 "여기 애프터도 넣자, 정규장을 () 안에") */}
        {krInstead ? <ChipBox sort title="반도체" hint={krAft ? "한국 반도체 — 정규장 뒤(NXT 애프터)" : "한국 반도체"} items={krItems} /> : <ChipBox sort title="반도체" hint="미국 반도체(간밤) — 큰 % = 통합, ( ) = 정규 · 장외" items={US_ROW.map(s => q(s)).filter((x): x is UsIndex => !!x).map(x => {
          const e = usRegExtOf(x.symbol, x);
          return e && Math.abs(e.aft) >= 0.005 ? { k: x.symbol, name: US_ROW_NAME[x.symbol] ?? x.name.replace(/\(.*\)/, ""), pct: e.aft, reg: e.reg, ses: sesShort(e.ses) } : { k: x.symbol, name: US_ROW_NAME[x.symbol] ?? x.name.replace(/\(.*\)/, ""), pct: x.regularPct ?? x.pct };
        })} />}
      </div>
  );
}
