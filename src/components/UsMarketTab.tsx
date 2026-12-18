import { useEffect, useState, useMemo } from "react";
import { openForeignStockInfo } from "../lib/foreignInfo";
import { openGoogleAi, STOCK_ANALYSIS_PROMPT, aiNowStamp } from "../lib/googleAi";
import { SectorTabBar, type TabExtra, sectorAvg, sectionsForTab, sectorTabsOf, useSectorTab } from "./SectorTabBar";
import { SectorSummaryBoard } from "./SectorSummaryBoard";
import { useRecentDisc } from "../lib/recentDisclosures";
import { DiscTags } from "./DiscTags";
import { SobuGrid } from "./SobuGrid";
import { KisExpRankBox } from "./KisExpRankBox";
import { ValueupTags } from "./ValueupTags";
import { useKisRadar, radarLabel } from "../lib/kisRadar";
import { useKisVi, viLabel, viActive } from "../lib/kisVi";
import { HoverTip } from "./HoverTip";
import { indicatorHelp, indicatorNow, indicatorBand } from "../lib/indicatorHelp";
import { SeohakTag } from "./SeohakBox";
import { tagsFor, useValueupFile } from "../lib/valueupTags";
import { canTickPopup } from "../lib/tickPopup";
import { useQueries, useQuery } from "@tanstack/react-query";
import { fetchUpDown } from "../lib/upDown";
import { useDrawerPins, toggleDrawerPin } from "../lib/drawerPins";
import { useMarketAlerts } from "../lib/marketAlerts";
import { dashboardCardDim } from "../lib/dashboardCardDim";
import { IndexWarnTag } from "./IndexWarnTag";
import { fetchYahooBatch, fetchKrFuturesMinute, fetchKrFuturesNightSession, fetchKrRegularPrices, daySparkPlan, fetchYahooSparkDay, fetchDashboardChart, fetchYasunNightFutures, fetchTossUsStockCandles, fetchKrBondYieldSeries, fetchTossIntraday, fetchSinaMetalDay, SINA_DAY_SYMBOLS, fetchCnbcDay, CNBC_DAY_SYMBOLS, fetchKrIndexDay, KR_INDEX_DAY_SYMBOLS, fetchHeatmapPreferServer, fetchTossUsPricesBySymbol, type DaySpark } from "../lib/api";
import type { UsIndex, MarketIndexKey } from "../lib/api";
import { isSymbolSleeping, isMarketOpen, marketOfSymbol, isUsExtendedTradingOpen, krFuturesName, krFuturesDesc, isKrNightSession, isKrHoldingClosed, isUsRateSymbol, displayPctOf, isKrAfterRegularClose, isKrAfterWindow, nowKstDateStr, krSessionPhase, dayChangePct } from "../lib/format";
import { getDimSleepingEnabled, checkPersonalProxyYasunSupport, hasDirectTransport } from "../lib/proxyConfig";
import { useChartRange, pickCardChart, historyRange } from "../lib/chartRange";
import { ChartRangeToggle, AvgMarketToggle, SobuShowToggle } from "./ChartRangeToggle";
import { PctViewToggle, PeriodToggle } from "./SectorSummaryBoard";
import { usePeriod, usePeriodVer, periodPctOf } from "../lib/periodPct";
import { WatchTableToggle } from "./WatchTable";
import { useWatchTableMode } from "../lib/watchTable";
import { AftPill } from "./SectorTabBar";
import { usRegExtOf, rotRowAvg, useAvgMarket, usePctView, pickPct } from "../lib/avgMarket";
import { DRAWER_SECTION_IDS, buildDashboardPage, dashboardGroupNav, dashboardTagTone, dashboardRowLabelTone, dashboardTagCard, leadRowOf, isLastLead, rowLead, sortedRows, loadLeaderSort, saveLeaderSort, type LeaderSort, type DashboardPage, type DashboardSection } from "../lib/dashboardGroups";
import { RotationTab } from "./RotationTab";
import { requestTab, isTabVisible } from "../lib/tabNav";
import { GroupNavBar } from "./GroupNavBar";
import { US_PAIRS, allYahooSymbols, DAY_SPARK_SYMBOLS } from "../lib/usMarketData";
import { useAdaptiveRefreshMs } from "../lib/proxyStatus";
import { reportRefresh } from "../lib/lastRefresh";
import { handleTossLinkClick, TOSS_SYMBOL_URL, worldQuoteUrl } from "../lib/toss";
import { ExtLinks } from "./ExtLinks";
import { Sparkline } from "./Sparkline";
import { KrDaySparkline } from "./KrDaySparkline";
import { MarketFlowModal } from "./MarketFlowModal";
import { EtfCompositionDialog } from "./EtfCompositionDialog";
import { TicsSectorBoard } from "./TicsSectorBoard";
import { RealRateNote } from "./RealRateNote";
import { BreadthNote, UsBreadthNote } from "./BreadthNote";
import { EtfTopCards } from "./EtfTopCards";
import { ValueupMiniCard } from "./ValueupCard";
import { HlPerpCard } from "./HlPerpCard";
import { CnnFearGreedTag, CnnFgPanel } from "./CnnFearGreedTag";
import { TickArrow } from "./TickArrow";
import { requestHeatmap, CARD_HEATMAP_LINK } from "../lib/heatmapNav";

// KR ETF Yahoo 심볼 패턴 (예: "091160.KS") — 토스 compositions API 지원 대상
const KR_ETF_SYMBOL_RE = /^([\dA-Za-z]{6})\.K[SQ]$/;

const WORKER_UPDATE_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/UPDATE-POST-SUPPORT.md";
function krEtfTicker(symbol: string): string | null {
  const m = KR_ETF_SYMBOL_RE.exec(symbol);
  return m ? m[1] : null;
}

const BASE_REFRESH_MS = 10_000;
// 지수 카드에 오르는 한국 개별 종목 코드(정규장 종가 조회용) — 목록은 usMarketData 한 벌
// 24시간 차트용 미국 종목·ETF 심볼(야후 spark) — 지수(^)·선물(=)·가상 심볼·한국은 빼고 대문자 티커만
const US_SPARK_SYMBOLS = DAY_SPARK_SYMBOLS;   // 목록은 lib 한 벌(usMarketData)
const KR_STOCK_CODES = US_PAIRS.filter(p => p.krStock && /^[\dA-Za-z]{6}\.KS$/.test(p.symbol)).map(p => p.symbol.slice(0, 6));

function fmtPrice(symbol: string, price: number): string {
  // 원엔은 한국 관행대로 100엔 기준 표기 (Yahoo 는 1엔당 원 = 8.6원 꼴)
  if (symbol === "JPYKRW=X") return (price * 100).toFixed(2);
  if (symbol.includes("KRW")) return price.toFixed(2);
  if (symbol === "CNNFG") return Math.round(price).toString();
  if (symbol === "HYSPREAD") return `${price.toFixed(2)}%`;   // 하이일드 스프레드 — 국채 대비 가산금리(%)   // CNN 공포·탐욕 — 0~100 점수, CNN 표기처럼 정수
  if (symbol === "^TIPS10" || symbol === "^MOVE" || symbol === "^VIX" || symbol === "^TNX" || symbol === "^TYX" || symbol === "^US2Y") return price.toFixed(2);
  if (price >= 1000) return Math.round(price).toLocaleString();
  return price.toFixed(2);
}

/** 종목명 → 해외 종목정보 창으로 열 종목인가 — 미국 상장 주식·ETF(지표·지수 제외) · 도쿄 상장 */
const isForeignStockSym = (s: string) => (/^[A-Z][A-Z.]{0,5}$/.test(s) && marketOfSymbol(s) === "US" && s !== "CNNFG") || /^\d{4}[A-Z]?\.T$/.test(s);
function quoteUrl(symbol: string): string {
  // 야간선물 — yasun.gg
  if (symbol === "^KS200N") return "https://yasun.gg/kospi200";
  if (symbol === "^KQ150N") return "https://yasun.gg/kosdaq150";
  // 명시 매핑 우선 (VKOSPI=investing 등) — krMatch 보다 먼저 (VKOSPI 가 6자리 영숫자라 토스로 오인되던 문제)
  if (TOSS_SYMBOL_URL[symbol]) return TOSS_SYMBOL_URL[symbol];
  // 한국 보유 종목 (6자리) 또는 KODEX/.KS ETF (6자리.KS) — 모두 토스
  const krMatch = /^([\dA-Za-z]{6})(?:\.KS)?$/.exec(symbol);
  if (krMatch) return `https://tossinvest.com/stocks/A${krMatch[1]}`;
  return worldQuoteUrl(symbol);   // 도쿄 상장·닛케이 = 네이버, 그 밖 = 야후
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

interface UsMarketTabProps {
  // ETF 구성종목 모달의 "한번에 추가" → 전역 검색창으로 전달
  onRequestSearch?: (q: string) => void;
  // 📊 기업가치 모달 열기 — 섹터 흐름 팝업에서 종목을 누를 때 쓴다.
  //   모달 자체는 App 이 들고 있어서(보유 평단·메모 진입가를 붙여야 한다) 여기선 요청만 올린다.
  onOpenValuation?: (ticker: string, name: string) => void;
  page?: DashboardPage;   // 주간·야간·반도체 — 메뉴의 지수 탭 셋 중 어느 것인지
  // 그룹 색인바 sticky 고정 위치(px) — App 의 헤더+탭바 아래. 미지정 시 0.
  navStickyTop?: number;
  // 지수 서랍(IndexSideDrawer) — 이 묶음들만 그대로 카드로(색인바·동시호가 칸 없이)(사용자 2026-11-09 "지금 있는 카드를 그대로")
  sectionsOverride?: DashboardSection[];
  // 지수 서랍이 닫혀 있을 때 오른쪽 고정 카드 — 지수 창 카드 **그대로**를 세로 한 줄로, 흐린 카드는 빼고(사용자 2026-11-19 "크기와 내용 모두")
  cardsColumn?: boolean;
  // 오른쪽 고정 카드에서 실제로 보이는(흐리지 않은) 카드 수 — 0 이면 서랍 손잡이를 다시 띄운다(사용자 2026-11-21 "토요일 다 흐림인 경우")
  onVisibleCount?: (n: number) => void;
}

export function UsMarketTab({ onRequestSearch, onOpenValuation, navStickyTop = 0, page = "day", sectionsOverride, cardsColumn, onVisibleCount }: UsMarketTabProps = {}) {
  const yahooSymbols = allYahooSymbols();
  const REFRESH_MS = useAdaptiveRefreshMs(BASE_REFRESH_MS);

  const { data: usMapRaw, dataUpdatedAt: usUpdatedAt } = useQuery({
    queryKey: ["yahoo-batch", yahooSymbols.length],
    queryFn: () => fetchYahooBatch(yahooSymbols),
    refetchInterval: REFRESH_MS,
  });

  // 지수 카드의 한국 개별 종목 — 오늘 15:30 정규장 종가(마감 책갈피용). 장 마감 뒤 **한 번만** 받는다(그 뒤로 안 바뀐다).
  //   토스 1콜 + 야후 .KS/.KQ ~9콜(179종목). 정규장 중엔 부르지 않는다.
  const krStockCodes = KR_STOCK_CODES;
  const krAfter = isKrAfterRegularClose();
  const { data: idxKrReg } = useQuery({
    queryKey: ["idx-kr-reg", nowKstDateStr()],
    queryFn: () => fetchKrRegularPrices(krStockCodes),
    enabled: (krAfter || isKrAfterWindow()) && krStockCodes.length > 0,   // 자정·주말에도 마지막 정규장 종가(애프터 꼬리표, 사용자 2026-11-07)
    staleTime: 6 * 60 * 60_000, refetchOnWindowFocus: false,
    // 야후 확인이 빠진 종목이 있으면(일시 실패) 5분 뒤 다시 — 다 채워지면 멈춘다
    refetchInterval: q => (q.state.data && [...q.state.data.values()].filter(v => !v.fromYahoo).length > 3 ? 5 * 60_000 : false),   // 야후에 없는 신규 상장 몇 개는 봐준다
  });

  // 야간선물(yasun.gg) — 코스피200/코스닥150. Yahoo 와 분리된 별도 fetch.
  const NIGHT_SYMS = ["^KS200N", "^KQ150N"] as const;
  const nightQs = useQueries({
    queries: NIGHT_SYMS.map(sym => ({
      queryKey: ["yasun-night", sym],
      queryFn: () => fetchYasunNightFutures(sym),
      refetchInterval: REFRESH_MS,
      staleTime: 60_000,
    })),
  });
  // Yahoo + 야선 통합 — 카드 렌더는 usMap?.get(symbol) 그대로 사용
  const usMap = new Map(usMapRaw ?? []);
  // 야선 캔들 close 시계열 — 스파크라인용 (^KS200N/^KQ150N)
  const nightClosesMap = new Map<string, number[]>();
  for (let i = 0; i < NIGHT_SYMS.length; i++) {
    const d = nightQs[i]?.data;
    if (d) {
      usMap.set(NIGHT_SYMS[i], d.index);
      nightClosesMap.set(NIGHT_SYMS[i], d.closes);
    }
  }

  useEffect(() => { if (usUpdatedAt > 0) reportRefresh(usUpdatedAt); }, [usUpdatedAt]);

  const tier0 = US_PAIRS.filter(p => p.tier === "T0");
  // 종목 하나의 '정규장 등락 + 그 뒤(애프터·프리) 움직임' — 국내는 15:30 뒤 정규장 종가 책갈피, 미국은 장 밖이면 최근 정규장 종가 기준
  const sectorPeriod = usePeriod(); usePeriodVer();   // 업종 칸 오늘·1주·1달(사용자 2026-12-08)
  const pctView = usePctView();   // 정규·장외·통합 — 업종 칸 카드 큰 %(사용자 2026-11-30)
  const [watchTable, setWatchTable] = useWatchTableMode();   // 업종 칸 카드/표 — 관심종목과 같은 기억값(사용자 2026-12-05)
  const regExtOf = (sym: string): { reg: number; aft: number; ses?: "프리" | "애프터" | "데이" } | null => {
    const q = usMap.get(sym);
    const r = isKrAfterWindow() && tier0.find(x => x.symbol === sym)?.krStock ? idxKrReg?.get(sym.slice(0, 6)) : undefined;
    const e = q && r?.fromYahoo && r.regularPrice > 0 ? { reg: r.regularPct, aft: (q.price / r.regularPrice - 1) * 100, ses: "애프터" as const } : usRegExtOf(sym, q);
    // 흐린 종목 — 장 마감 뒤면 정규장 등락은 그대로 세고(이미 끝난 값), 그 뒤(애프터·프리) 움직임만 뺀다.
    //   장중 흐림(아직 체결 없음)은 정규장 값이 없어 여기서도 빠진다(사용자 2026-11-12 "% 는 흐리지 않은 것만" → "정규장 끝나서 국내 값이 안 나와")
    if (dimOf(sym)) {
      // 장 마감 뒤엔 시간만으로 흐려진다(NXT 로 거래 중이어도) — 애프터 움직임(정규장 종가 대비)은 그대로 둔다.
      //   aft 를 0 으로 지웠더니 국내 애프터 구분이 통째로 사라졌다(사용자 2026-11-12 "종목 카드에는 있는데?"). 움직임이 없으면 0 이라 어차피 평균에서 빠진다
      if (e) return e;
      // 정규장 종가 확인(야후)이 아직 없으면 카드 % 그대로(마감 뒤엔 어제 대비 = 정규장 등락에 가깝다)
      if (isKrAfterWindow() && /\.(KS|KQ)$/.test(sym)) { const p = displayPctOf(sym, q); return p != null ? { reg: p, aft: 0 } : null; }
      return null;
    }
    return e;
  };
  // 국내 종목이 흐리면(프리장에 아직 체결 없음·장 마감) 평균에서 뺀다 — 마감 뒤엔 regExtOf 의 정규장 등락이 대신 들어간다
  //   (사용자 2026-11-11 "프리장에 오픈 안 된 것도 포함해서 국내 % 가 나와")
  const pctOfSym = (sym: string) => (dimOf(sym) ? null : displayPctOf(sym, usMap.get(sym)));   // 해외도 흐리면 뺀다(사용자 2026-11-12 "% 는 흐리지 않은 것만")
  // 업종 칸(SobuGrid) 시세 — 업종 탭과 한눈에 요약판이 같이 쓴다. 국내는 15:30 뒤 정규장 종가 책갈피(야후 확인분), 미국 대장주는 장 밖이면 최근 정규장
  // 업종 탭 맨 위 기준선 — KODEX 200·코스닥150 등락률 + 구성종목 상승/하락 수(히트맵 판, 사용자 2026-11-13). 업종 화면에서만 받는다
  const heatQs = useQueries({ queries: (["kospi200", "kosdaq150"] as const).map(src => ({
    queryKey: ["side-heat", src], queryFn: () => fetchHeatmapPreferServer(src, 300), enabled: page === "sobu" || !!sectionsOverride, staleTime: 60_000, refetchInterval: 120_000, retry: 1,
  })) });
  // 지수 서랍 카드의 오른·내린 수 — 코스피·코스닥 = 시장 전체(네이버), KODEX 200·코스닥150 = 구성종목(위 히트맵 판)(사용자 2026-11-13)
  const udQ = useQuery({ queryKey: ["updown"], queryFn: fetchUpDown, refetchInterval: 120_000, staleTime: 60_000, retry: 1, enabled: !!sectionsOverride });
  // 미국 지수 카드도(사용자 2026-12-18 "나스닥 s&p500 도 상승 하락 숫자 넣자") — S&P 500 = 구성종목 500, 나스닥 = 종합지수 시가총액 상위 1000(서버 수집 한도)
  //   히트맵과 같은 숫자로(사용자 2026-12-18 "S&P500 상승/하락 숫자가 달라") — 히트맵은 확장·앱이면 등락률을 토스 실시간으로 덮어쓴다(스캐너는 느림). 여기도 같게
  const US_IDX_SRC = [["^GSPC", "us_sp500", 510], ["^NDX", "us_ndx", 400], ["^IXIC", "us_nasdaq", 1000]] as const;
  const usIdxHeatQs = useQueries({ queries: US_IDX_SRC.map(([, src, n]) => ({
    queryKey: ["side-heat", src], queryFn: () => fetchHeatmapPreferServer(src, n), enabled: !!sectionsOverride, staleTime: 60_000, refetchInterval: 120_000, retry: 1,
  })) });
  const usIdxToss = useQueries({ queries: US_IDX_SRC.map(([, src], i) => {
    const codes = (usIdxHeatQs[i].data?.items ?? []).map(x => x.code).filter(c => /^[A-Z][A-Z.]{0,6}$/.test(c));
    return { queryKey: ["side-heat-toss", src, codes.length], queryFn: () => fetchTossUsPricesBySymbol(codes), enabled: !!sectionsOverride && hasDirectTransport() && codes.length > 0,
             staleTime: 60_000, refetchInterval: 120_000, retry: false };
  }) });
  const breadthOf = (sym: string): { up: number; down: number } | undefined => {
    const ui = US_IDX_SRC.findIndex(x => x[0] === sym);
    if (ui >= 0) {
      const tp = new Map((usIdxToss[ui].data ?? []).map(p => [p.ticker, p]));
      const pcts = (usIdxHeatQs[ui].data?.items ?? []).map(x => { const p = tp.get(x.code); return p && p.price > 0 ? (dayChangePct(p) ?? x.changePct) : x.changePct; });
      return pcts.length ? { up: pcts.filter(v => v > 0).length, down: pcts.filter(v => v < 0).length } : undefined;
    }
    if (sym === "^KS11" || sym === "^KQ11") { const u = sym === "^KS11" ? udQ.data?.kospi : udQ.data?.kosdaq; return u ? { up: u.rise, down: u.fall } : undefined; }
    const i = sym === "069500.KS" ? 0 : sym === "229200.KS" ? 1 : -1;
    const it = i >= 0 ? heatQs[i].data?.items ?? [] : [];
    return it.length ? { up: it.filter(x => x.changePct > 0).length, down: it.filter(x => x.changePct < 0).length } : undefined;
  };
  // 해외 기준이면 S&P 500(SPY)·나스닥100(QQQ) — 국내 KODEX 200·코스닥150 자리(사용자 2026-11-14 "해외일 때는 s&p500 과 나스닥100")
  //   등락은 업종 칸과 같은 규칙(장 밖이면 정규장 % 작게 + 프리·애프터 크게), 오른·내린 수는 구성종목(히트맵 판)
  const avgMkt = useAvgMarket();
  const drawerPins = useDrawerPins();   // 지수 서랍 📌(닫혀 있을 때 오른쪽에 보일 값)
  const usHeatQs = useQueries({ queries: (["us_sp500", "us_ndx"] as const).map(src => ({
    queryKey: ["side-heat", src], queryFn: () => fetchHeatmapPreferServer(src, src === "us_sp500" ? 510 : 400), enabled: page === "sobu" && avgMkt === "US", staleTime: 60_000, refetchInterval: 120_000, retry: 1,
  })) });
  const idxExtras: TabExtra[] = avgMkt === "US"
    ? ([["SPY", "S&P 500", "us_sp500"], ["QQQ", "나스닥100", "us_ndx"]] as const).map(([sym, label, src], i) => {
        const it = usHeatQs[i].data?.items ?? [];
        const q = usMap.get(sym), ux = usRegExtOf(sym, q);
        return { id: sym, label, pct: ux ? ux.reg : q ? (displayPctOf(sym, q) ?? q.pct) : null, aft: ux && Math.abs(ux.aft) >= 0.005 ? ux.aft : null,
                 up: it.filter(x => x.changePct > 0).length, down: it.filter(x => x.changePct < 0).length,
                 onClick: () => requestHeatmap(src), hint: `${label}(${sym}) 구성종목 상승·하락 수 — 누르면 히트맵` };
      })
    : (["069500.KS", "229200.KS"] as const).map((sym, i) => {
    const it = heatQs[i].data?.items ?? [];
    return { id: sym, label: sym === "069500.KS" ? "KODEX 200" : "코스닥150", pct: usMap.get(sym) ? (displayPctOf(sym, usMap.get(sym)) ?? usMap.get(sym)!.pct) : null,
             up: it.filter(x => x.changePct > 0).length, down: it.filter(x => x.changePct < 0).length,
             onClick: () => requestHeatmap(CARD_HEATMAP_LINK[sym]), hint: `${sym === "069500.KS" ? "KOSPI 200" : "KOSDAQ 150"} 구성종목 상승·하락 수 — 누르면 히트맵` };
  });
  const sobuQuote = (sym: string) => {
    const q = usMap.get(sym); if (!q) return undefined;
    const r = isKrAfterWindow() && tier0.find(x => x.symbol === sym)?.krStock ? idxKrReg?.get(sym.slice(0, 6)) : undefined;
    const ux = usRegExtOf(sym, q);
    return { price: ux?.price ?? q.price, pct: displayPctOf(sym, q) ?? q.pct, reg: r?.fromYahoo ? { price: r.regularPrice, pct: r.regularPct } : ux ? { price: ux.regPrice, pct: ux.reg } : undefined };
  };

  const rotAvg = (section: DashboardSection, gi: number) => rotRowAvg(section, gi, pctOfSym, regExtOf);
  // 지수 대시보드 그룹 — 데스크톱·모바일 공용 정의(lib/dashboardGroups).
  //   주간·야간·반도체 중 어느 페이지인지는 메뉴 탭이 정한다(page).
  // 지수(한국/주간)·(미국/야간)은 서랍으로 옮긴 위쪽 묶음(한국·미국 지수·환율·금리·선물·원자재)을 뺀다(사용자 2026-11-09)
  const movedToDrawer = !sectionsOverride && (page === "day" || page === "night");
  const PAGE_SECTIONS = sectionsOverride ?? buildDashboardPage(page).filter(s => !movedToDrawer || !DRAWER_SECTION_IDS.has(s.id));
  // 지수(업종) — 업종 블록 중 하나만(페이지 안 탭, 사용자 2026-11-03)
  const SECTOR_TABS = page === "sobu" ? sectorTabsOf(PAGE_SECTIONS) : [];
  const [sectorTab, setSectorTab] = useSectorTab(SECTOR_TABS);
  const T0_SECTIONS = page === "sobu" ? sectionsForTab(PAGE_SECTIONS, sectorTab) : PAGE_SECTIONS;

  // T0 카드 sparkline — 일부 심볼 (SOX=F) 은 Yahoo 가 historical 안 줌 → 가장 가까운 현물 차트로 폴백
  const SPARKLINE_FALLBACK: Record<string, string> = {
    "SOX=F": "^SOX",   // 필반 선물 → 필반 현물
  };
  // 스파크라인 — **지금 페이지에 있는 카드만** 받는다(예전엔 US_PAIRS 전체를 페이지와 무관하게 받았다).
  //   페이지가 셋으로 나뉘어 한 번에 보이는 건 일부다. 대체 차트(SOX=F → ^SOX)와 선물도 같이.
  const pairBySym = new Map(US_PAIRS.map(p => [p.symbol, p]));
  const chartSet = new Set<string>();
  for (const sec of T0_SECTIONS) {
    // 업종 칸(sobuGrid)도 같은 지수 카드를 그린다 — 예전엔 render 가 있는 블록을 다 건너뛰어 업종별 3개월·1년 그래프가 비었다
    //   (24시간은 다른 경로라 보였다, 사용자 2026-11-10 "종목별은 되는데 업종별에 3개월/1년 안 나와")
    if (sec.render && sec.render !== "sobuGrid") continue;
    for (const sym of [...sec.rows.flat(), ...(sec.etfs ?? [])]) {
      const p = pairBySym.get(sym);
      if (!p) continue;
      chartSet.add(sym);
      if (p.future) chartSet.add(p.future);
      if (SPARKLINE_FALLBACK[sym]) chartSet.add(SPARKLINE_FALLBACK[sym]);
    }
  }
  const allYahooForCharts = [...chartSet];
  const chartHist = historyRange(useChartRange());   // 3개월 | 1년 — 아래 chartRange 선언보다 먼저 쓰여 따로 읽는다
  const yahooChartQs = useQueries({
    queries: allYahooForCharts.map(sym => ({
      queryKey: ["yahoo-chart", sym, chartHist],   // 3개월 | 1년(앱 설정)
      queryFn: () => fetchDashboardChart(sym, chartHist),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
      // 빈 차트는 던진다(fetchDashboardChart) — 실패면 5분 뒤 다시(원래 차트가 없는 심볼이 매분 부르지 않게 1번만 재시도)
      retry: 1, refetchInterval: (q: { state: { status: string } }) => (q.state.status === "error" ? 5 * 60_000 : false),
    })),
  });
  const yahooChartMap = new Map(
    allYahooForCharts.map((sym, i) => [sym, yahooChartQs[i]?.data ?? []])
  );

  // 야후 히스토리가 빈약한 신규 ADR(SKHY 등) — 야후 own 이 비면 토스 자체 일봉(c-chart) 폴백.
  const TOSS_CHART_SYMBOLS = ["SKHY"];
  const tossStockChartQs = useQueries({
    queries: TOSS_CHART_SYMBOLS.map(sym => ({
      queryKey: ["toss-us-candles", sym, chartHist],
      queryFn: () => fetchTossUsStockCandles(sym, ({ "3mo": 120, "6mo": 130, "1y": 252, "5y": 450 } as const)[chartHist]),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });
  const tossStockChartMap = new Map(
    TOSS_CHART_SYMBOLS.map((sym, i) => [sym, tossStockChartQs[i]?.data ?? []])
  );

  // 한국 국고채 스파크라인 — 토스 overview 가 이 셋만 miniChart 를 빈 배열로 준다.
  //   종목 일봉과 같은 c-chart/kr-s 가 국고채 코드도 받아서 그걸로 받는다(3콜, 1시간 캐시).
  const KR_BOND_CODE: Record<string, string> = {
    "^KR2Y": "KR1BENCH0002", "^KR10Y": "KR1BENCH0010", "^KR30Y": "KR1BENCH0030",
  };
  const krBondSyms = Object.keys(KR_BOND_CODE);
  const krBondQs = useQueries({
    queries: krBondSyms.map(sym => ({
      queryKey: ["kr-bond-series", sym, chartHist],
      queryFn: () => fetchKrBondYieldSeries(KR_BOND_CODE[sym], ({ "3mo": 60, "6mo": 126, "1y": 252, "5y": 450 } as const)[chartHist]),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });
  const krBondChartMap = new Map(krBondSyms.map((s, i) => [s, krBondQs[i]?.data ?? []]));

  const t0ChartMap = new Map(
    tier0.map(p => {
      // 야선 — yasun 캔들 close 시계열
      const yasunCloses = nightClosesMap.get(p.symbol);
      if (yasunCloses && yasunCloses.length > 1) return [p.symbol, yasunCloses];
      const own = yahooChartMap.get(p.symbol) ?? [];
      if (own.length > 1) return [p.symbol, own];
      // 야후 심볼 별칭(SOX=F→^SOX 등) — 카드 심볼과 야후 심볼이 다를 때
      const fb = SPARKLINE_FALLBACK[p.symbol];
      if (fb) {
        const fbArr = yahooChartMap.get(fb) ?? [];
        if (fbArr.length > 1) return [p.symbol, fbArr];
      }
      // 토스 자체 일봉(c-chart) — 야후가 아직 안 주는 신규 ADR 의 본인 데이터 폴백
      const tossOwn = tossStockChartMap.get(p.symbol);
      if (tossOwn && tossOwn.length > 1) return [p.symbol, tossOwn];
      // Yahoo 가 차트 안 주는 심볼(^US2Y) — 토스 overview mini-chart 시계열로 폴백
      const tossSpark = usMap?.get(p.symbol)?.sparkline;
      if (tossSpark && tossSpark.length > 1) return [p.symbol, tossSpark];
      // 한국 국고채 — overview miniChart 가 비어 있어 c-chart 일봉으로 따로 받는다
      const krBond = krBondChartMap.get(p.symbol);
      if (krBond && krBond.length > 1) return [p.symbol, krBond];
      return [p.symbol, own];
    })
  );

  const dimEnabled = getDimSleepingEnabled();
  // 흐린(장 안 열린) 카드는 줄 뒤로 — 카드 반복문과 같은 판정(dashboardCardDim)
  const dimOf = (sym: string) => { const tp = tier0.find(x => x.symbol === sym); return !!tp && dashboardCardDim(tp, usMap.get(sym), dimEnabled); };
  const radar = useKisRadar();   // 거래대금 급증(앱+한국투자) — 카드 꼬리표·업종 칸 정렬
  const viMap = useKisVi();      // VI 발동(앱+한국투자) — 카드 꼬리표
  const [marketFlowFor, setMarketFlowFor] = useState<MarketIndexKey | null>(null);
  const [leaderSort, setLeaderSort] = useState<LeaderSort>(loadLeaderSort);   // 대장주 줄 정렬(등락률순 기본)
  const chartRange = useChartRange();   // 카드 배경 차트 3개월 | 1년 | 24시간 — 앱 전체 설정
  // 미국 종목·ETF 24시간 차트 — 야후 spark(20종목 1콜). '24시간' 을 골랐을 때만 받는다(5분마다).
  const sparkPlan = useMemo(() => daySparkPlan(US_SPARK_SYMBOLS), []);   // 앱=토스 1순위, 웹=야후 1순위(api.daySparkPlan)
  const { data: usSpark, isFetched: usSparkFetched } = useQuery({
    queryKey: ["us-spark-day", sparkPlan.yahoo.length],
    queryFn: () => fetchYahooSparkDay(sparkPlan.yahoo),
    enabled: chartRange === "day",
    refetchInterval: chartRange === "day" ? 5 * 60_000 : false,
    // 창을 다시 띄우면(4분 지났을 때만) 바로 새로 — 숨겨진 동안은 5분 갱신이 멈춰, 앱을 다시 열면 장 시작 전 그래프
    //   (오늘 시작 점선 없음)가 그대로 남아 있었다(사용자 지적 2026-10-23). 40종목당 1콜이라 부담 작다
    staleTime: 4 * 60_000, refetchOnWindowFocus: true,
  });
  // 야후 spark 가 못 준 종목(데스크톱 앱은 네이티브 요청이 쿠키가 없어 야후 429 를 자주 맞는다 — 2026-10-26 "앱에서만 세로선이 안 보여")
  //   → 토스 5분봉 어제+오늘(fetchTossIntraday)로. 정규장 시작·종가 세로선·끊김·기준선을 같이 만들어 야후와 같은 모양.
  //   야후가 된 종목은 안 부른다(종목당 2콜이라). 야후 응답이 끝난 뒤에만 빠진 종목을 센다(대기 중엔 전부 빠진 걸로 보이므로)
  const usSparkMissing = chartRange === "day"
    ? [...sparkPlan.toss, ...(usSparkFetched ? sparkPlan.yahoo.filter(sym => !usSpark?.get(sym)?.closes?.length) : [])]
    : [];
  const tossUsDayQs = useQueries({
    queries: usSparkMissing.map(sym => ({
      queryKey: ["toss-us-day", sym],
      queryFn: () => fetchTossIntraday(sym),
      staleTime: 4 * 60_000, refetchInterval: 5 * 60_000, refetchOnWindowFocus: true, retry: 1,
    })),
  });
  const tossUsSpark = (sym: string) => {
    const i = usSparkMissing.indexOf(sym);
    const d = i >= 0 ? tossUsDayQs[i]?.data : undefined;
    return d && d.closes.length > 1 ? { markXs: d.markXs, rolling: d.rolling, closes: d.closes, xs: d.xs, openIdx: d.openIdx, closeIdx: d.closeIdx, prevOpenIdx: d.prevOpenIdx, prevCloseIdx: d.prevCloseIdx, prevClose: d.base, breakIdx: d.breakIdx, prevBase: d.prevBase, nextBase: d.nextBase } : undefined;
  };
  // 코스피200·코스닥150 **주간**선물 — 낮엔 한경 1분봉 어제+오늘(야선은 당일 세션뿐). 야간장(18~05시)엔 야선 그대로.
  // 야간장 동안엔 주간(한경)+야간(yasun) 세션 그래프 — 다른 선물처럼(사용자 2026-11-02)
  const krNight = isKrNightSession();
  const krFutDayOn = chartRange === "day";
  const krFutDay = useQueries({
    queries: (["kospi200", "kosdaq150"] as const).map(k => ({
      queryKey: krNight ? ["kr-fut-night-sess", k] : ["hk-futures-min", k], queryFn: () => krNight ? fetchKrFuturesNightSession(k) : fetchKrFuturesMinute(k),
      enabled: krFutDayOn, refetchInterval: krFutDayOn ? 60_000 : (false as const), staleTime: 30_000, refetchOnWindowFocus: false,
    })),
  });
  // 리튬·니켈 — 시나 분봉 24시간(fetchSinaMetalDay, 1분마다). 야후·토스엔 분봉이 없다(사용자 2026-10-30)
  //   + CNBC 5일 분봉(미국 10년 실질금리 등 — api.fetchCnbcDay). 같은 모양이라 한 목록으로
  //   + 코스피·코스닥 지수(토스 5분봉 — api.fetchKrIndexDay)
  const EXTRA_DAY_SYMBOLS = [...CNBC_DAY_SYMBOLS, ...KR_INDEX_DAY_SYMBOLS];   // 리튬·니켈(시나)은 카드를 뺐다(2026-11-02)
  const sinaDayQs = useQueries({
    queries: EXTRA_DAY_SYMBOLS.map(sym => ({
      queryKey: ["extra-day", sym], queryFn: () => SINA_DAY_SYMBOLS.includes(sym) ? fetchSinaMetalDay(sym) : KR_INDEX_DAY_SYMBOLS.includes(sym) ? fetchKrIndexDay(sym) : fetchCnbcDay(sym),
      enabled: chartRange === "day", refetchInterval: chartRange === "day" ? 60_000 : (false as const), staleTime: 30_000, refetchOnWindowFocus: false,
    })),
  });
  const sinaSpark = (sym: string): DaySpark | undefined => {
    const d = sinaDayQs[EXTRA_DAY_SYMBOLS.indexOf(sym)]?.data;
    return d && d.closes.length > 1 ? { rolling: d.rolling, closes: d.closes, xs: d.xs, prevClose: d.base, breakIdx: d.breakIdx, prevBase: d.prevBase, markXs: d.markXs, openIdx: d.openIdx, closeIdx: d.closeIdx, prevOpenIdx: d.prevOpenIdx, prevCloseIdx: d.prevCloseIdx } : undefined;
  };
  const krFutSpark = (sym: string) => {
    if (!krFutDayOn) return undefined;
    const d = (sym === "^KS200N" ? krFutDay[0] : sym === "^KQ150N" ? krFutDay[1] : undefined)?.data;
    return d && d.closes.length > 1 ? { markXs: d.markXs, rolling: d.rolling, closes: d.closes, xs: d.xs, openIdx: d.openIdx, closeIdx: d.closeIdx, prevOpenIdx: d.prevOpenIdx, prevCloseIdx: d.prevCloseIdx, prevClose: d.base, breakIdx: d.breakIdx, prevBase: d.prevBase, nextBase: d.nextBase } : undefined;
  };
  const [etfDialog, setEtfDialog] = useState<{ ticker: string; name: string } | null>(null);
  const marketAlerts = useMarketAlerts();   // 종목코드 → 투자주의·경고·위험
  const discMap = useRecentDisc();   // 종목코드 → 최근 5거래일 공시(카드 공시 종류 꼬리표)
  const valueupFile = useValueupFile();   // 종목코드 → 저PBR·고배당·밸류업 우수(거래소 KIND)
  // 야간선물(yasun.gg)은 프록시를 타므로 구버전 개인 워커면 값이 빈다 → 그때만 업데이트 안내.
  //   "값이 없다"만으로 워커를 탓하면 업스트림 차단(예: investing.com Cloudflare 챌린지)까지
  //   워커 탓으로 오진한다. 반드시 실제 화이트리스트 검사 결과("outdated")로만 띄운다.
  const [yasunOutdated, setYasunOutdated] = useState(false);
  useEffect(() => {
    void checkPersonalProxyYasunSupport().then(s => setYasunOutdated(s === "outdated"));
  }, []);

  // 그룹 색인 칩바 — 헤더+탭바 아래(navStickyTop)에 고정. 섹션 앵커 = "usidx-" + section.id
  const navItems = dashboardGroupNav(T0_SECTIONS);
  const idxScrollMargin = navStickyTop + 44;

  // 지수 탭 종목 카드 한 장 — 그룹 줄과 업종(SobuGrid) 칸이 같이 쓴다(사용자 2026-11-03 "지수에 있는 종목 카드와 동일하게, 똑같은 기능으로")
  const renderIdxCard = (section: DashboardSection, symbol: string): React.ReactNode => {
              // 코리아 밸류업 — 네이버 KVALUE 전용 카드(Yahoo 미제공). 다른 지수 카드와 동일 크기 셀.
              if (symbol === "KVALUE") return <ValueupMiniCard key="KVALUE" />;
              // 24시간 선물(하이퍼리퀴드) — 따로 그리는 카드라 📌 단추가 빠졌었다(사용자 2026-11-23 "고정핀이 없는 선물?")
              if (symbol === "SKHY-PERP" || symbol === "SMSN-PERP") {
                const card = symbol === "SKHY-PERP" ? <HlPerpCard coin="SKHY" name="SK하이닉스 24h" /> : <HlPerpCard coin="SMSN" name="삼성전자 24h" />;
                if (!sectionsOverride || cardsColumn) return <div key={symbol} className="contents">{card}</div>;
                const on = drawerPins.includes(symbol);
                return (
                  <div key={symbol} className="relative h-full">
                    {card}
                    <button type="button" data-no-peek onClick={e => { e.stopPropagation(); toggleDrawerPin(symbol); }}
                            title={on ? "닫혀 있을 때 보이기 — 끄기" : "서랍이 닫혀 있을 때 오른쪽에 이 값 보이기"}
                            className={`absolute -bottom-1 left-1 z-20 px-1 rounded border text-[9px] leading-tight font-bold ${on ? "border-indigo-400 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-400 hover:text-indigo-600"}`}>
                      📌{on ? " 고정" : ""}
                    </button>
                  </div>
                );
              }
              const rawP = tier0.find(x => x.symbol === symbol);
              if (!rawP) return null;
              // 한국 선물(^KS200N/^KQ150N)은 현재 KST 세션에 따라 주간/야간선물로 표시명 변경
              const p = marketOfSymbol(rawP.symbol) === "KR_NIGHT"
                ? { ...rawP, name: krFuturesName(rawP.symbol), desc: krFuturesDesc() }   // 값 출처 작게(사용자 2026-11-19)
                : rawP;
              const q = usMap?.get(p.symbol);
              // 한국 종목·ETF(.KS) — **보유 종목 카드와 같은 규칙**(isKrHoldingClosed): 프리(08:00~)·애프터(~20:00)에
              //   실제 체결이 들어오면 열림, 단일가 진행 중이면 열림, ETF·ETN 은 15:30 이후 바로 마감.
              //   (정규장 09:00~15:30 만 보던 때는 08시 NXT 프리장에 시세가 움직이는데도 흐렸다)
              const sleeping = /^[\dA-Za-z]{6}\.KS$/.test(p.symbol)
                ? isKrHoldingClosed(undefined, undefined, q?.singlePrice, q?.freshTime ?? 0, !p.krStock)   // 체결 시각 없으면(개장 전 ETF) 시간외엔 마감
                : isSymbolSleeping(p.symbol);
              // 메인 가격/변동률 — 한국 입장(미국장 마감 후 아침에 확인):
              // · REGULAR: regularPct (어제 종가 대비)
              // · 시간외(PRE/POST/POSTPOST/PREPRE/CLOSED): postPrice + 기준 종가 대비
              //   미국 종목 = 최근 정규장 종가(토스식, 아래 usOffBase) · 그 외 = 어제 종가(prevClose)
              // 시간외 진입~마감 전체 구간에서 postPrice 일관 사용 → POST↔POSTPOST 전환 시 점프 없음
              const offHoursStates = ["PRE", "POST", "POSTPOST", "PREPRE", "CLOSED"];
              const isOffHours = q?.marketState != null && offHoursStates.includes(q.marketState);
              // dim 처리(흐리게) — 정규장 마감 후 모든 상태 (POST 부터). PRE 는 새 거래일 시작 직전이라 제외.
              // 24h 시장(환율 KRW=X, 달러 인덱스, 선물·암호화폐 등)은 Yahoo가 CLOSED 를 자주 반환하지만 흐림 제외.
              // 거래중('열림')이면 흐림 제외 — 정규/시간외 marketState 또는 미국 개별종목 24h 거래창(토스).
              //   (정규장 마감은 별도 '마감 책갈피'로 표시되므로 흐림과 무관)
              const inSession = !!(q?.marketState
                  && ["REGULAR", "PRE", "POST", "POSTPOST", "PREPRE"].includes(q.marketState))
                || (marketOfSymbol(p.symbol) === "US" && isUsExtendedTradingOpen());
              // 한국 야간선물(KR_NIGHT) — 거래중(REGULAR)이면 inSession 으로 흐림 제외,
              //   개장 대기·마감 구간(marketState CLOSED + sleeping)이면 다른 종목과 동일하게 흐림.
              // 갱신 정체(흐림) — 24h 거래(시각창) 중에도 '진짜 멈춘' 종목(VIX·데이터 끊김)을 freshTime 90분+ 정체로 잡음.
              //   미국 종목/ETF 는 토스 실측 체결시각이 24h 갱신돼 통과(밝게), 주말·VIX 마감은 정체/시각창으로 흐림.
              // 국채 yield(2Y/10Y 등)는 출처(토스·Yahoo)가 섞여도 표현 통일 — 흐림 제외.
              // 24h 시장(외환·선물·달러인덱스)의 주말 휴장 — isMarketOpen("OTHER") 이 늘 true 라
              //   sleeping/isClosed 로는 안 잡힌다. 암호화폐는 진짜 24/7 이라 제외된다.
              // 미 국채 yield 는 **미국 정규장에만 움직이는 게 아니다** — 아시아·런던 세션에도
              //   거래된다(한국 낮에도 값이 바뀐다, 실측). sleeping(미국 정규장)으로 흐리면
              //   멀쩡히 살아 있는 값을 죽은 것처럼 보여준다.
              //   출처(토스·Yahoo)가 섞여 freshTime·marketState 는 못 믿으니 외환·선물과 같은
              //   **주말 휴장**만 본다 — 셋이 같은 근거라 2Y 만 흐리는 일도 없다.
              const dimNow = dashboardCardDim(p, q, dimEnabled);   // lib 한 벌 — 줄 정렬(흐린 카드 뒤로)도 같은 판정
              const effPrice = isOffHours && q?.postPrice ? q.postPrice : q?.price;
              // 미국 종목이 정규장 밖(애프터·데이마켓·프리)이면 기준 = **최근 정규장 종가**(토스·내 주식 카드와 같은 규칙).
              //   야후 prevClose 는 다음 날 프리장(04:00 ET)이 열려야 넘어가, 그 사이(정규장 마감~다음 프리) 큰 % 가
              //   이틀치 누적으로 떴다(NVDA 데이마켓 토스 −2.00% ↔ 우리 +0.49%, 사용자 지적 2026-10-22).
              // 미 국채(^US2Y·^TNX·^TYX·^TIPS10)는 빼다 — 토스 지표라 regularPrice = 지금 값이라 기준이 되면 % 가 0 으로 사라졌다(사용자 2026-11-02 "채권 % 가 없어?")
              const usOffBase = marketOfSymbol(p.symbol) === "US" && !isUsRateSymbol(p.symbol) && !isMarketOpen("US_INDEX") && q?.regularPrice && q.regularPrice > 0
                ? q.regularPrice : undefined;
              const effBase = usOffBase ?? q?.prevClose;
              const pct = (q?.marketState === "REGULAR" && q.regularPct != null)
                ? q.regularPct
                : (effPrice != null && effBase != null && effBase > 0
                   ? ((effPrice - effBase) / effBase) * 100
                   : null);
              // 개장 전·마감 등 현재 세션 변동이 0(토스 base==close)이면 마지막 정규장 %로 폴백 표시.
              //   한국 지수·ETF 가 개장 전 % 가 비는 문제 — 미국 종목은 마감 후에도 마지막 % 가 노출되므로 동일하게 맞춤.
              const liveFlat = pct == null || Math.abs(pct) < 0.005;
              const showPct = (!usOffBase && sleeping && liveFlat && q?.regularPct != null && Math.abs(q.regularPct) >= 0.005)   // 미국 장 밖은 0% 도 그대로(토스처럼)
                ? q.regularPct : pct;
              // 메인 변동률(본문 큰 %) = showPct. 한국은 어제 종가 대비 누적(정규장 + NXT), 미국 종목은 장 밖이면 최근 정규장 종가 대비.
              //   정규장 마감가·마감 변동%는 상단 노란 책갈피가 담당.
              //   (예전엔 본문에 '애프터 변동분'만 떠서, 시간외 보합이면 0.00% 로 죽던 문제 → 누적으로 환원)
              // 업종 칸(sobuGrid) 카드는 위 단추(정규·장외·통합)를 따른다 — 장 밖에 정규·장외 값이 있을 때만(사용자 2026-11-30 "일반 종목은?")
              //   국내 큰 % 는 원래 통합(어제 종가 대비), 미국은 장외(정규장 종가 대비)라 엇갈렸다. 지수 탭 등 다른 곳은 그대로
              const vx = section.render === "sobuGrid" ? regExtOf(p.symbol) : null;
              // 업종 칸 1주·1달(사용자 2026-12-08) — 그때 종가 대비 지금(lib/periodPct, 기준가 없으면 빈칸)
              const perOn = section.render === "sobuGrid" && sectorPeriod !== "day";
              const mainPct = perOn ? periodPctOf(p.symbol, effPrice)
                : vx && Number.isFinite(vx.reg) && Number.isFinite(vx.aft) ? pickPct(vx.reg, vx.aft, pctView) : showPct;
              // direction === "inverse"(공포지수·환율·달러인덱스·금리 등) → 상승=한국 위험 → 색 반전
              // (빨강=좋음 / 파랑=나쁨 기준). SemiCheckTab 과 동일 규칙.
              const isInverse = false;   // 색 반전 없음 — 모든 카드 오르면 빨강·내리면 파랑(사용자 결정 2026-10-21). direction 은 설명용으로만 남긴다
              const effUp = isInverse ? (mainPct != null && mainPct < 0) : (mainPct != null && mainPct > 0);
              const effDn = isInverse ? (mainPct != null && mainPct > 0) : (mainPct != null && mainPct < 0);
              const dayArr = krFutSpark(p.symbol)?.closes ?? nightClosesMap.get(p.symbol) ?? sinaSpark(p.symbol)?.closes ?? usSpark?.get(p.symbol)?.closes ?? tossUsSpark(p.symbol)?.closes ?? usMap?.get(p.symbol)?.sparkline;   // 야후 어제+오늘이 있으면 그걸 먼저, 없으면 토스 5분봉(세로선 포함)
              const chartArr = pickCardChart(chartRange, t0ChartMap.get(p.symbol) ?? [], dayArr);
              // 24시간 차트가 야후 spark 에서 왔으면 '오늘 정규장 시작' 위치를 표시
              const daySpark = chartRange === "day" ? (krFutSpark(p.symbol) ?? (!nightClosesMap.get(p.symbol) ? (sinaSpark(p.symbol) ?? usSpark?.get(p.symbol) ?? tossUsSpark(p.symbol)) : undefined)) : undefined;
              const markIdx = daySpark && chartArr === daySpark.closes ? daySpark.openIdx : undefined;
              const closeIdx = daySpark && chartArr === daySpark.closes ? daySpark.closeIdx : undefined;   // 오늘 정규장 종가 세로선
              const prevMarks = daySpark && chartArr === daySpark.closes ? [daySpark.prevOpenIdx, daySpark.prevCloseIdx] : undefined;   // 어제 정규장 시작·종가 세로선
              const breakIdx = daySpark && chartArr === daySpark.closes ? daySpark.breakIdx : undefined;   // 어제·오늘 사이 끊기
              // 24시간 차트의 기준선·색 기준 = 어제 종가(카드 큰 숫자와 같은 기준). 야후 spark 는 달러라 그 응답의 전일 종가를,
              //   토스·야선 당일 봉은 카드 값과 같은 단위라 카드의 전일 종가(prevClose)를 쓴다. 3개월 차트엔 안 쓴다.
              const isDayChart = chartRange === "day" && !!dayArr && chartArr === dayArr;
              // 24시간 차트 끝에 **지금 가격**을 붙인다 — 분봉 이력은 5분마다지만 현재가는 5초마다라, 큰 숫자가 바뀔 때
              //   그래프 끝도 같이 움직이게(추가 호출 0). 단위가 같은 경우만: 미국 종목(달러)·토스 지수·야간선물.
              const liveChart = isDayChart && effPrice != null && effPrice > 0 ? [...chartArr, effPrice] : chartArr;
              // 어제 50%·오늘 50% 시간 축(야후·한경 자료에 xs 가 있을 때) — 끝에 붙인 지금 가격은 마지막 점 바로 뒤
              const dayXs = daySpark?.xs && chartArr === daySpark.closes
                ? (liveChart.length > chartArr.length ? [...daySpark.xs, daySpark.rolling ? 1 : Math.min(1, daySpark.xs[daySpark.xs.length - 1] + 0.002)] : daySpark.xs) : undefined;
              // 메모리 현물가(=ML) — 하루·주 단위 값이라 24시간 그래프가 없다. 직전 값이 찍힌 자리에 종가 세로선만(사용자 2026-11-02).
              //   기준선 색칠은 하지 않는다 — 몇 달 치 일봉을 오늘 기준 위·아래로 칠하면 지난 구간 색이 가짜다(사용자 "붉은 부분은 가짜 아냐?")
              //   CNN 공포·탐욕(CNNFG)도 하루 한 번 점수라 같은 방식(사용자 2026-11-02)
              const isMemSpot = /=ML$/.test(p.symbol) || p.symbol === "CNNFG" || p.symbol === "HYSPREAD" || (p.symbol === "VKOSPI" && !(daySpark && chartArr === daySpark.closes));   // V-KOSPI 는 CNBC 일봉일 때만 — 앱+한투면 분봉 이틀치라 기준선·세로선을 보통 카드처럼(사용자 2026-12-10 "지수창 vkospi 옛날꺼")
              const dayBase = !isDayChart ? undefined
                : daySpark && chartArr === daySpark.closes && marketOfSymbol(p.symbol) === "US" ? daySpark.prevClose   // 미국만 야후 값(달러 단위) — 한국·아시아 지수는 야후 전일 종가가 틀릴 때가 있어(^KQ11 이 그저께 값, 2026-10-21) 카드 값으로
                : (q?.prevClose && q.prevClose > 0 ? q.prevClose : undefined);
              const sparkColor = dimNow ? "#94a3b8"
                : (isInverse && chartArr.length > 1 && dayBase == null)
                  // 거꾸로 칠하는 카드(VIX·환율·금리)의 3개월 차트 — 첫 점 기준 한 색. 24시간이면 아래 Sparkline 이
                  //   어제 종가 선 위·아래를 나눠 칠한다 — 이때는 반전하지 않는다(위=빨강·아래=파랑, 사용자 결정 2026-10-21)
                  ? (chartArr[chartArr.length - 1] > chartArr[0] ? "#2563eb" : "#dc2626")
                  : undefined;
              // 미국 종목·ETF — 달러로만 표시(원화 환산 없음, 사용자 결정 2026-10-21) → 가격에 $ 를 붙인다
              const usDollar = q?.currency === "USD" && /^[A-Z][A-Z.]{0,5}$/.test(p.symbol) && marketOfSymbol(p.symbol) === "US" && p.symbol !== "CNNFG";
              const isFuture = p.symbol.endsWith("=F") || p.symbol === "^KS200N" || p.symbol === "^KQ150N";
              const bg = dimNow
                ? "bg-gray-100 border-transparent"
                : effUp ? "bg-rose-50 border-rose-200"
                : effDn ? "bg-blue-50 border-blue-200"   // 불투명 — 반투명(/70)이면 야간 배경이 비쳐 칙칙했다(사용자 지적 2026-10-23)
                : "bg-white border-gray-200";
              const sign =
                effUp ? "text-rose-600"
                : effDn ? "text-blue-600"
                : "text-gray-900";
              const isKospi  = p.symbol === "^KS11";
              const isKosdaq = p.symbol === "^KQ11";
              const hasFlow  = isKospi || isKosdaq;
              const indexKey = isKospi ? "KOSPI" : isKosdaq ? "KOSDAQ" : null;
              // 정규장 종료(sleeping) 후 항상 마감가 책갈피 표시.
              // 시간외 거래값(regularPrice 별도)이 있으면 그 값을, 없으면 현재가를 마감가로 통일 표시.
              // 미국 개별 종목은 프리장(04:00 ET)부터 '열림' 이라 sleeping 만 보면 프리장에 어제 종가가 사라졌다(2026-10-12).
              //   큰 숫자가 프리·애프터·오버나이트 가격인 동안(= 정규장 09:30~16:00 밖)은 정규장 마감 책갈피를 같이 보인다.
              const usOffRegular = marketOfSymbol(p.symbol) === "US" && !isMarketOpen("US_INDEX");
              // CNN 공포·탐욕은 '정규장 마감가' 개념이 없는 하루 점수라 책갈피를 안 단다
              // 한국 개별 종목은 15:30 뒤 NXT 애프터 중엔 안 흐려진다 — 그때도 **오늘 정규장 종가**(야후 15:30) 책갈피를 단다.
              //   ETF 는 애프터가 없어 이미 흐림(sleeping)으로 뜬다. 값은 krRegIdx(fetchKrRegularPrices)를 우선.
              // 야후로 확인된 값만 — 확인 못 했으면(야후 실패) 토스 meta 는 NXT 현재가라 정규장 종가로 보여주면 안 된다
              const krRegHere = p.krStock ? idxKrReg?.get(p.symbol.slice(0, 6)) : undefined;
              const krAfterTag = !!krRegHere?.fromYahoo && isKrAfterRegularClose();
              // 한국 지수·ETF 는 장 마감 뒤 거래가 없어(NXT 없음) 마감 책갈피 = 아래 큰 숫자와 같은 값 — 빼서 오른·내린 수 자리를 비운다(사용자 2026-11-13 "정규장 마치고 위에 가려진 값이 필요해?")
              const krNoAfter = marketOfSymbol(p.symbol) === "KR" && (p.symbol.startsWith("^") || p.symbol === "VKOSPI" || (/^[\dA-Za-z]{6}\.KS$/.test(p.symbol) && !p.krStock));
              const showCloseTag = (sleeping || usOffRegular || krAfterTag) && !krNoAfter && effPrice != null && p.symbol !== "CNNFG" && p.symbol !== "HYSPREAD";   // 하이일드는 일별 지표라 마감 책갈피 없음
              const krRegOk = krRegHere?.fromYahoo ? krRegHere : undefined;
              const closeVal = krRegOk?.regularPrice ?? q?.regularPrice ?? effPrice;
              const regPct = krRegOk?.regularPct ?? q?.regularPct ?? (usOffBase ? null : pct);   // 미국 장 밖이면 pct 는 정규장 종가 대비라 정규장 등락이 아니다 — 모르면 비운다
              const regSign = regPct == null ? "text-gray-700"
                : (isInverse ? regPct < 0 : regPct > 0) ? "text-rose-600"
                : (isInverse ? regPct > 0 : regPct < 0) ? "text-blue-600" : "text-gray-700";
              // 종목명 색 — 정규장 마감 책갈피가 떠 있을 때(큰 숫자 = 애프터·프리장)만 정규장 등락 색(2026-10-09).
              //   그 밖엔 큰 숫자와 같은 색 — 한국 NXT 프리마켓(08~08:50)엔 책갈피 없이 '지난 정규장' 색이 이름에 남아
              //   엘앤에프(이름 파랑·+2.15%)처럼 서로 엇갈렸다(2026-10-12). 선물은 주황 그대로.
              // 업종 칸 카드는 위 단추(정규·장외·통합)로 고른 큰 % 색을 따른다(사용자 2026-12-03 "장외로 하면 종목명색도 장외 기준으로")
              const pickedVx = !!vx && Number.isFinite(vx.reg) && Number.isFinite(vx.aft);
              const nameColor = isFuture ? "text-amber-700" : pickedVx ? sign : showCloseTag && regPct != null ? regSign : sign;
              // 마감 책갈피는 노란 배경 + 흐림 제외 → dim 은 콘텐츠 자식에만 적용
              const dimCls = dimNow ? "opacity-60" : "";
              return (
                <div key={p.symbol} className={`pg-card relative h-full`}>   {/* pg-card — 야간 배경에서 카드·책갈피·버튼 함께 톤 낮춤 */}
                  {/* 왼쪽 위 책갈피 줄 — [ETF] [투자주의…]. 해당되는 것만, 한 줄로 붙여 겹치지 않게.
                      기업정보는 아이콘 대신 **종목명 클릭**으로 연다(아이콘이 마감 책갈피와 겹쳐 화면을 가렸다 — 사용자 결정 2026-10-21). */}
                  {(() => {
                    const krTk = krEtfTicker(p.symbol);                         // 한국 6자리(.KS) — 종목·ETF 모두
                    const isKrEtf = !!krTk && !p.krStock;
                    const lv = krTk ? marketAlerts.get(krTk) : undefined;
                    if (!krTk || (!isKrEtf && !lv)) return null;
                    const tag = "px-1.5 py-0 rounded text-[10px] font-bold leading-tight border";
                    return (
                      <div className="absolute -top-2 left-1 z-30 flex items-center gap-0.5">   {/* 마감 책갈피(z-20)가 길어도 위로 */}
                        {isKrEtf && (
                          <button onClick={() => setEtfDialog({ ticker: krTk!, name: p.name })}
                                title="ETF 구성 종목 보기"
                                className={`${tag} text-violet-700 bg-violet-50 hover:bg-violet-100 border-violet-300/40`}>
                          ETF
                        </button>
                        )}
                        {lv && <IndexWarnTag inline ticker={krTk!} name={p.name} level={lv} />}
                      </div>
                    );
                  })()}
                  {/* 정규장 마감가 책갈피 — 카드 위로 올림(-top-2). 노란 배경 + 흐림 제외(z-20) */}
                  {showCloseTag && closeVal != null && (
                    <div className="absolute -top-2 right-1 z-20 px-1.5 py-0
                                    border rounded bg-yellow-50 border-yellow-400/60
                                    text-[10px] font-medium leading-tight whitespace-nowrap">
                      {q?.currency === "KRW" && q?.regularPriceUsd != null && (
                        <span className={`tabular-nums mr-1 text-gray-900 ${dimNow ? "opacity-50" : ""}`}>
                          (${q.regularPriceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })})
                        </span>
                      )}
                      <span className={`tabular-nums ${regSign}`}>
                        {usDollar ? "$" : ""}{closeVal < 1000 ? closeVal.toFixed(2) : Math.round(closeVal).toLocaleString()}
                      </span>
                      {regPct != null && (
                        <span className={`tabular-nums ml-1 font-bold text-[11px] ${regSign}`}>
                          ({regPct >= 0 ? "+" : ""}{regPct.toFixed(2)}%)
                        </span>
                      )}
                      {/* 정규장 종가 → 지금(아래 큰 숫자) 차이 — 애프터·프리·NXT 에서 얼마나 더 움직였나(사용자 요청 2026-10-20) */}
                      {(() => {
                        if (effPrice == null || !(closeVal > 0)) return null;
                        // 큰 숫자 % 의 기준이 이미 이 정규장 종가면(미국 종목 장 마감 뒤 — 토스식) 같은 값을 두 번 쓰게 된다 → 생략
                        if (!vx && effBase != null && effBase > 0 && Math.abs(effBase / closeVal - 1) < 0.0005) return null;   // 업종 칸 카드(vx)는 늘 — 큰 숫자가 단추(정규·통합)를 따라 미국도 국내처럼 장외 배지가 필요(사용자 2026-11-30 "샌디스크 장외 국내처럼 위쪽에")
                        const gap = (effPrice / closeVal - 1) * 100;
                        if (!Number.isFinite(gap) || Math.abs(gap) < 0.005) return null;
                        const gapCls = (isInverse ? gap < 0 : gap > 0) ? "bg-rose-600/60" : "bg-blue-600/60";   // 마감 후 변동 — 색 배경·흰 글자 배지로 눈에 띄게(사용자 요청)
                        return (
                          <span className={`tabular-nums ml-1 font-bold text-[11px] text-white px-1 rounded ${gapCls}`}
                                title="정규장 종가 대비 지금(아래 큰 숫자) 차이">
                            {gap > 0 ? "+" : "−"}{Math.abs(gap).toFixed(2)}%
                          </span>
                        );
                      })()}
                    </div>
                  )}
                  <div className={`relative overflow-hidden h-full flex flex-col gap-0.5
                                  rounded-lg border px-3 py-1.5
                                  ${section.render !== "sobuGrid" && leadRowOf(section, p.symbol) >= 0 ? dashboardTagCard(section.rowLabels?.[leadRowOf(section, p.symbol)]) : bg}`}>
                  {chartRange === "day" && krEtfTicker(p.symbol) ? (

                    // 한국 종목·ETF 24시간 — 토스 10분봉(NXT 포함), 보이는 카드만 받는다

                    <KrDaySparkline code={krEtfTicker(p.symbol)!} fallback={chartArr} live={effPrice ?? undefined} width={400} height={80}

                                    color={sparkColor} dim={dimNow} className={`absolute inset-0 w-full h-full opacity-50
                                        pointer-events-none ${dimCls}`} />

                  ) : (

                  <Sparkline data={liveChart}

                             width={400} height={80}

                             markIndex={markIdx}

                             closeIndex={p.symbol === "CNNFG" ? undefined : isMemSpot && chartArr.length > 2 ? chartArr.length - 2 : closeIdx}   /* 공포·탐욕은 장 마감이 없는 점수라 세로선 뺌(사용자 2026-11-02) */

                             extraMarks={prevMarks}
                             markXs={daySpark && chartArr === daySpark.closes ? daySpark.markXs : undefined}

                             xs={dayXs}

                             breakIndex={breakIdx}
                             prevBaseline={breakIdx != null ? daySpark?.prevBase : undefined}
                             nextBaseline={daySpark && chartArr === daySpark.closes ? daySpark.nextBase : undefined}

                             baseline={isMemSpot ? undefined : dayBase}

                             color={sparkColor}

                             className={`absolute inset-0 w-full h-full opacity-50
                                        pointer-events-none ${dimCls}`} />

                  )}
                  <div className={`relative z-10 flex items-baseline gap-1.5 h-5 overflow-hidden ${dimCls}`}>
                    {/* 오른쪽 고정 카드(cardsColumn)는 제목 줄 첫 칸만 남기는데 zZ 가 첫 칸이면 이름이 숨었다(사용자 2026-11-23 "맨 위에 뭐지?") — 거기선 zZ 안 붙임 */}
                    {sleeping && !inSession && !cardsColumn && (
                      <span className="text-[11px] text-gray-400">zZ</span>
                    )}
                    {/* 종목명 자체가 외부 링크 (Toss/Yahoo) */}
                    <a href={quoteUrl(p.symbol)}
                       target="_blank" rel="noopener noreferrer"
                       onClick={e => {
                         // 한국 종목·ETF — 종목명 = 앱 기업정보(기업가치) 팝업. 미국 등은 토스 페이지 그대로.
                         const krNameTk = krEtfTicker(p.symbol);
                         if (krNameTk) { e.preventDefault(); onOpenValuation?.(krNameTk, p.name); return; }
                         // 미국·일본 종목도 종목명 = 해외 종목정보 창(사용자 2026-11-28 "국장은 종목명 눌러도 되는데 미장은 야후로 가 — 동일하게")
                         if (isForeignStockSym(p.symbol)) { e.preventDefault(); openForeignStockInfo(p.symbol, p.name); return; }
                         handleTossLinkClick(e, quoteUrl(p.symbol));
                       }}
                       title={krEtfTicker(p.symbol) || isForeignStockSym(p.symbol) ? `${p.name} 종목정보` : `${p.name} 자세히 보기`}
                       className={`text-sm font-bold ${nameColor} hover:underline min-w-0 truncate`}>
                      {p.name}
                    </a>
                    {p.symbol === "CNNFG" && <CnnFearGreedTag />}
                    {/* 지금 구간 꼬리표 — 오른쪽 위에 잘 보이게(사용자 2026-11-07 "평온을 카드 오른쪽 위에") */}
                    {p.symbol !== "CNNFG" && (() => { const bd = indicatorBand(p.symbol, effPrice); return bd && (
                      <span className={`ml-auto shrink-0 px-1 rounded border text-[10px] font-bold leading-tight ${bd.level === 0 ? "border-emerald-300 bg-emerald-50 text-emerald-700" : bd.level === 1 ? "border-gray-300 bg-gray-50 text-gray-600" : bd.level === 2 ? "border-amber-300 bg-amber-50 text-amber-700" : "border-rose-400 bg-rose-600 text-white"}`}>{bd.name}</span>
                    ); })()}
                    {/* 지표 설명 ? — 마우스를 올리면 레이어(사용자 2026-11-07) */}
                    {indicatorHelp(p.symbol) && (
                      <HoverTip tip={[indicatorHelp(p.symbol), indicatorNow(p.symbol, effPrice, (() => { const c = p.symbol === "HYSPREAD" ? q?.diff : (mainPct != null && Math.abs(mainPct) >= 0.005 ? mainPct : q?.regularPct ?? mainPct); return c != null && Number.isFinite(c) ? `${c >= 0 ? "+" : ""}${c.toFixed(2)}${p.symbol === "HYSPREAD" ? "%p" : "%"}` : undefined; })())].filter(Boolean).join("\n")} width={300}>
                        <span className="shrink-0 w-4 h-4 inline-flex items-center justify-center rounded-full border border-gray-300 bg-white text-[10px] font-bold text-gray-500 cursor-help leading-none">?</span>
                      </HoverTip>
                    )}
                    {/* 매매동향 📊 버튼은 오른쪽 아래 책갈피 줄로 내렸다(사용자 2026-11-13 "종목명 옆 버튼도 아래로") */}
                    {/* 히트맵 버튼은 카드 오른쪽 아래 책갈피로 내렸다(아래 참조) —
                        이름 줄에 있으면 ml-auto 로 밀려 긴 종목명을 잘라먹었다. */}
                  </div>
                  {/* 오른쪽 고정 카드(cardsColumn)는 설명 줄을 빼 세로를 줄인다(사용자 2026-11-19 "중간 글자 사이 공백은 필요 없어") */}
                  {!cardsColumn && <div className={`relative z-10 text-[11px] text-gray-500 truncate ${dimCls}`}>
                    {p.desc}
                  </div>}
                  {(p.symbol === "^KS200N" || p.symbol === "^KQ150N")
                    && effPrice == null && yasunOutdated ? (
                    /* 개인 워커 구버전 — yasun.gg(야선) 화이트리스트 누락 */
                    <div className="relative z-10 flex items-center mt-auto min-h-[1.75rem]">
                      <a href={WORKER_UPDATE_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                         title={`개인 워커가 구버전이라 ${p.name} 미표시 — 업데이트 가이드`}
                         className="text-[12px] font-bold text-amber-700 underline hover:text-amber-900">
                        ⚠️ 워커 업데이트 ↗
                      </a>
                    </div>
                  ) : (
                  <div className={`relative z-10 flex items-end mt-auto ${dimCls}`}>
                    <span className={`flex-1 text-left tabular-nums ${sign}`}>
                      {/* 달러 보조 줄 — 없는 카드도 같은 높이를 비워 둔다(미국 종목 카드만 한 줄 더 높아 그룹마다 카드 높이가 달랐다) */}
                      <span className={`block text-[10px] font-normal leading-tight text-gray-900 ${q?.currency === "KRW" && q?.priceUsd != null ? "" : "invisible"}`}>
                        {q?.currency === "KRW" && q?.priceUsd != null ? `$${q.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "$"}
                      </span>
                      <span className="text-sm">{effPrice != null ? `${usDollar ? "$" : ""}${fmtPrice(p.symbol, effPrice)}` : "—"}</span>
                    </span>
                    <span className={`flex-1 text-right font-bold tabular-nums ${perOn ? `whitespace-nowrap ${mainPct != null && Math.abs(mainPct) >= 10 ? "text-base" : "text-lg"}` : "text-xl"} ${sign}`}>   {/* 1주·1달은 두 자리 % 가 흔해 한 단계 작게·한 줄로 */}
                      {/* 직전 틱 대비 화살표 — 주식 카드와 같은 규칙, % 왼쪽 */}
                      {!perOn && <TickArrow value={effPrice} className="mr-1 text-sm" />}   {/* 1주·1달은 % 자리가 모자라 틱 화살표 생략 */}
                      {p.symbol === "CNNFG" && effPrice != null && effBase != null
                        // 0~100 점수라 % 가 아니라 점수 차(전일 대비). 31→18 이 "−43%" 로 찍히면 과장돼 보인다
                        ? (() => { const d = Math.round(effPrice - effBase); return `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d)}점`; })()
                        // 하이일드 스프레드 — 이미 % 인 값이라 변화율 대신 %p 변화(3.32→3.48 = +0.16%p)(사용자 2026-11-07)
                        : p.symbol === "HYSPREAD" && effPrice != null && effBase != null
                        ? (() => { const d = effPrice - effBase; return `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d).toFixed(2)}%p`; })()
                        : mainPct != null && Math.abs(mainPct) >= 0.005   /* = showPct, 업종 칸이면 고른 기준(정규·장외·통합) */
                        ? `${mainPct >= 0 ? "+" : ""}${mainPct.toFixed(2)}%`
                        : ""}
                    </span>
                  </div>
                  )}
                  </div>
                  {/* lead — 첫 카드(간밤 미국 대장주)가 '원인'. 카드 사이 틈 가운데에 큰 ➜ (원 없이). 틈은 다른 그룹과 같게 둬 카드 크기를 맞춘다.
                      강조는 테두리가 아니라 **카드 배경색**(그 줄 단계 색) — 오르내림은 글자·차트 색이 알려 준다. */}
                  {/* 지수 서랍 — 📌 로 고르면 서랍이 닫혀 있을 때 오른쪽 손잡이 아래에 작게(사용자 2026-11-19) */}
                  {sectionsOverride && !cardsColumn && (   /* 오른쪽 고정 카드엔 📌 단추 없음(사용자 2026-11-19) */
                    <button type="button" data-no-peek onClick={e => { e.stopPropagation(); toggleDrawerPin(p.symbol); }}
                            title={drawerPins.includes(p.symbol) ? "닫혀 있을 때 보이기 — 끄기" : "서랍이 닫혀 있을 때 오른쪽에 이 값 보이기"}
                            className={`absolute -bottom-1 left-1 z-20 px-1 rounded border text-[9px] leading-tight font-bold ${drawerPins.includes(p.symbol) ? "border-indigo-400 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-400 hover:text-indigo-600"}`}>
                      📌{drawerPins.includes(p.symbol) ? " 고정" : ""}
                    </button>
                  )}
                  {section.render !== "sobuGrid" && isLastLead(section, p.symbol) && (   /* 업종 칸은 해외·국내를 블럭으로 나눠 화살표가 빈 칸을 가리켰다(사용자 2026-12-03) */
                    <div className="absolute top-1/2 left-full ml-1 lg:ml-[22px] -translate-x-1/2 -translate-y-1/2 z-30
                                    text-4xl font-black text-gray-400 opacity-20 leading-none pointer-events-none">➜</div>
                  )}
                  {/* 오른쪽 아래 책갈피 줄 — 역할 태그 · 🗺️ 히트맵 · ⚡체결(국내 종목) · 🔍AI(국내·미국 종목)를 한 줄로(겹치지 않게).
                      카드 **바깥** 아래에 걸친다(카드 안은 overflow-hidden 이라 잘린다). ⚡체결은 AI 옆(사용자 요청 2026-10-22) */}
                  {(() => {
                    const krCode = p.symbol.replace(/\.(KS|KQ)$/, "");   // 지수 탭 국내 종목은 005930.KS 꼴
                    const isKrStock = krCode !== p.symbol && canTickPopup(krCode);
                    const isUsStock = /^[A-Z][A-Z.]{0,5}$/.test(p.symbol) && marketOfSymbol(p.symbol) === "US" && p.symbol !== "CNNFG";
                    const tag = section.tags?.[p.symbol];
                    const pill = "px-1.5 py-0 rounded text-[9px] leading-tight whitespace-nowrap font-bold transition";
                    // 밸류업 꼬리표(저PBR·고배당·밸류업★)는 아래 줄 맨 앞(사용자 2026-11-02 "아래로 내리자")
                    const vu = isKrStock ? tagsFor(valueupFile, krCode) : undefined;
                    const hasDisc = isKrStock && !!discMap.get(krCode)?.length;   // 공시 종류 꼬리표(사용자 2026-11-03)
                    if (!tag && !CARD_HEATMAP_LINK[p.symbol] && !(hasFlow && indexKey) && !isKrStock && !isUsStock && !vu && !hasDisc && !indicatorHelp(p.symbol)) return null;   // 지표 카드(VIX·MOVE 등)는 AI 버튼 줄이 있어야 한다
                    return (
                      <div data-no-peek className="absolute -bottom-1 right-1 z-20 flex items-center gap-0.5">
                        {/* 거래대금 급증(한국투자 1분 레이더, 사용자 2026-11-03) — 맨 앞에 */}
                        {isKrStock && radar.get(krCode) && (() => { const l = radarLabel(radar.get(krCode)!); return (
                          <HoverTip tip={l.title}><span className="px-1 py-0 rounded text-[9px] leading-tight whitespace-nowrap font-bold border border-orange-400 bg-orange-500 text-white animate-pulse">{l.text}</span></HoverTip>); })()}
                        {isKrStock && viMap.get(krCode) && (() => { const v = viMap.get(krCode)!, l = viLabel(v); return (
                          <HoverTip tip={l.title}><span className={`px-1 py-0 rounded text-[9px] leading-tight whitespace-nowrap font-bold border ${v.dir === "up" ? "border-rose-400" : "border-blue-400"} ${viActive(v) ? `${v.dir === "up" ? "bg-rose-600" : "bg-blue-600"} text-white animate-pulse` : v.dir === "up" ? "bg-rose-50 text-rose-700" : "bg-blue-50 text-blue-700"}`}>{l.text}</span></HoverTip>); })()}
                        {hasDisc && <DiscTags code={krCode} name={p.name} max={2} />}
                        {vu && <ValueupTags code={krCode} flat />}
                        {isUsStock && <SeohakTag symbol={p.symbol} flat />}
                        {tag && <span className={`${pill} border ${dashboardTagTone(tag)}`}>{tag}</span>}
                        {/* 매매동향 — KOSPI/KOSDAQ 만 */}
                        {hasFlow && indexKey && (
                          <button onClick={() => setMarketFlowFor(indexKey)} title={`${p.name} 투자자별 매매동향`}
                                  className={`${pill} text-gray-600 bg-white border border-gray-300 hover:bg-gray-50`}>
                            📊 매매동향
                          </button>
                        )}
                        {CARD_HEATMAP_LINK[p.symbol] && (
                          <button onClick={() => requestHeatmap(CARD_HEATMAP_LINK[p.symbol], { sizeMode: "volume" })}
                                  title={`${p.name} 구성종목 히트맵(거래량) 보기`}
                                  className={`${pill} text-emerald-700 bg-emerald-50 border border-emerald-300/70 hover:bg-emerald-100`}>
                            🗺️ 히트맵
                          </button>
                        )}
                        {/* 📊 종목정보 단추는 뺐다 — 종목명을 누르면 연다(국내·해외 같게, 사용자 2026-11-28 "아래 버튼은 삭제하자 둘다") */}
                        {/* 지표 카드(EWY·VIX·MOVE·하이일드 등) AI — 지금 값이 무슨 뜻인지(사용자 2026-11-07) */}
                        {indicatorHelp(p.symbol) && !isKrStock && !isUsStock && (
                          <button onClick={() => openGoogleAi(`${aiNowStamp()} 기준. ${p.name}(${p.symbol}) 지금 ${effPrice != null ? fmtPrice(p.symbol, effPrice) : "?"}${mainPct != null ? ` (전일 대비 ${mainPct >= 0 ? "+" : ""}${mainPct.toFixed(2)}${p.symbol === "HYSPREAD" ? "%p" : "%"})` : ""}. ① 이 수준이 역사적으로 어느 구간인지(평온·경계·위기) ② 최근 며칠 흐름이 말하는 것 ③ 한국 증시(코스피·반도체)에 주는 의미를 각각 한 줄로.`)}
                                  title="구글 AI에 이 지표가 지금 무슨 뜻인지 묻기 (팝업)"
                                  className={`${pill} text-blue-700 bg-blue-50 border border-blue-300/70 hover:bg-blue-100`}>
                            AI
                          </button>
                        )}
                        {(isKrStock || isUsStock) && (
                          <button onClick={() => openGoogleAi(`${STOCK_ANALYSIS_PROMPT}\n\n[기준시각] ${aiNowStamp()}\n[분석 대상] ${p.name}(${isKrStock ? krCode : p.symbol}) — ${p.desc}`
                                    + (effPrice != null ? (isKrStock ? `, 현재가 ${Math.round(effPrice).toLocaleString()}원` : `, 현재가 $${effPrice.toFixed(2)}`) : "")
                                    + (mainPct != null ? ` (${mainPct >= 0 ? "+" : ""}${mainPct.toFixed(2)}%)` : ""))}
                                  title="구글 AI에 현재상태 분석 요청 (팝업)"
                                  className={`${pill} text-blue-700 bg-blue-50 border border-blue-300/70 hover:bg-blue-100`}>
                            AI
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  {/* 마감 경과 꼬리표("17시간전 정규장 마감")는 뺐다 — 아래 버튼을 덮고 카드마다 필요 없다(사용자 2026-11-07). 흐림(zZ)이 이미 마감을 알린다 */}
                </div>
              );
  };

  // 오른쪽 고정 카드 — 흐린 카드는 숨기되, 국내 카드는 국내 장(프리 08:00 ~ 애프터 20:00) 동안 흐려도 남긴다
  //   (사용자 2026-12-17 "국장이 8시까지인데 3시30분이면 미장으로 바뀌어버려" — 15:30 에 코스피 등이 흐려지며 사라졌다)
  const krDayOpen = krSessionPhase() !== "CLOSED";
  const colHidden = (sym: string) => dimOf(sym) && !(krDayOpen && marketOfSymbol(sym) === "KR");
  const visCount = cardsColumn ? T0_SECTIONS.reduce((a, sec) => a + sec.rows.flat().filter(sym => !colHidden(sym)).length, 0) : -1;
  useEffect(() => { if (visCount >= 0) onVisibleCount?.(visCount); }, [visCount, onVisibleCount]);
  if (cardsColumn) return (
    <div className="pg-cardscol flex flex-col gap-2.5 pt-2">   {/* 맨 위 카드의 ▲▼ 책갈피(-top-2)가 스크롤 상자에 잘려 시간표 밑에 가렸다(사용자 2026-11-20 "위에 가려진다") */}   {/* 글자 한 단계씩 작게 — index.css .pg-cardscol(사용자 2026-11-19) */}
      {T0_SECTIONS.map(sec => {
        const syms = sec.rows.flat().filter(sym => !colHidden(sym));
        if (!syms.length) return null;
        return (
          <div key={sec.id} title={sec.label} className="flex flex-col gap-1 shrink-0">   {/* 묶음 판 없이 — 묶음 사이는 간격만(사용자 2026-11-19 "블럭 레이어도 없애자") */}
            {syms.map(sym => {
              const b = breadthOf(sym);
              return (
                <div key={sym} className={`relative min-w-0 ${b && b.up + b.down > 0 ? "mt-1.5 first:mt-0" : ""}`}>   {/* ▲▼ 책갈피가 위 카드에 겹치지 않게 */}
                  {renderIdxCard(sec, sym)}
                  {/* 카드 전체를 덮는 단추 — 누르면 지수 창(카드 안 링크·단추 대신, 사용자 2026-11-19 "클릭하면 지수창으로") */}
                  <button type="button" aria-label="지수 창 열기" title="지수 창 열기 (`)"
                          onClick={() => window.dispatchEvent(new Event("open-index-drawer"))}
                          className="absolute inset-0 z-40 rounded-lg hover:ring-2 hover:ring-indigo-300" />
                  {b && b.up + b.down > 0 && (
                    <span className="absolute right-1.5 -top-2 z-20 px-1 rounded border border-gray-200 bg-white text-[10.5px] font-bold tabular-nums leading-[15px] pointer-events-none">
                      <span className="text-rose-600">▲{b.up}</span> <span className="text-blue-600">▼{b.down}</span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-3">
      {/* 차트 기간(3개월|24시간)은 그룹 칩 줄 끝에 — 스크롤해도 늘 보이는 자리(사용자 결정 2026-10-20) */}
      {page === "sobu"
        ? <div className="lg:hidden sticky z-30 bg-gray-50 pg-bg py-1.5" style={{ top: navStickyTop }}>
            {/* 좁은 화면은 가로 탭, 넓은 화면(lg)은 아래 왼쪽 세로 탭(사용자 2026-11-03 "탭을 왼쪽에") — 여기엔 차트 기간만 */}
            <div className="lg:hidden">
              <SectorTabBar sections={SECTOR_TABS} active={sectorTab} onChange={setSectorTab} trailing={<span className="inline-flex gap-1"><WatchTableToggle on={watchTable} onChange={setWatchTable} /><AvgMarketToggle /><ChartRangeToggle /></span>}
                            avgOf={s => sectorAvg(s, sym => displayPctOf(sym, usMap.get(sym)), dimOf, regExtOf)} priceOf={sym => usMap.get(sym)?.price} />
            </div>
          </div>
        : sectionsOverride ? null : <GroupNavBar items={navItems} idPrefix="usidx-"
                   stickyTop={navStickyTop} scrollMarginTop={idxScrollMargin}
                   />}
      {/* ─── Tier 0 — 한국시장 영향 관계 기준 그룹 (라벨 헤더 + 한 화면 표시) ─── */}
      {/* 다른 탭과 같은 전체 폭 — 예전엔 lg 에서 75% 로 줄여 PC 에서만 좁아 보였다 */}
      <div className={page === "sobu" ? "lg:flex lg:items-start lg:gap-2" : ""}>
      {page === "sobu" && (
        <aside className="hidden lg:flex lg:flex-col lg:gap-2 sticky shrink-0 w-[116px] overflow-y-auto overscroll-contain [scrollbar-width:thin] pr-0.5" style={{ top: navStickyTop + 8, maxHeight: `calc(100vh - ${navStickyTop + 16}px)` }}>   {/* 왼쪽 줄만 따로 스크롤(사용자 2026-12-07 "left 도 별도로 스크롤 — 모바일 top 처럼") */}   {/* 위 빈 줄 없이 — 차트 기간 단추도 왼쪽 줄 맨 위(사용자 2026-11-03) */}
          <SectorTabBar vertical sections={SECTOR_TABS} active={sectorTab} onChange={setSectorTab} extras={idxExtras}
                        avgOf={s => sectorAvg(s, sym => displayPctOf(sym, usMap.get(sym)), dimOf, regExtOf)} priceOf={sym => usMap.get(sym)?.price} />
        </aside>
      )}
      <div className={`space-y-4 ${page === "sobu" ? "lg:flex-1 lg:min-w-0" : ""}`}>
        {/* 동시호가 예상 순위 — 앱+한국투자, 동시호가 동안만(사용자 2026-11-02) */}
        {!sectionsOverride && <KisExpRankBox />}
        {movedToDrawer && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[12.5px] text-indigo-900 flex items-center gap-2">
            {/* '「📈 지수」' 글자를 누르면 바로 열린다(따로 '지금 열기' 단추 없이, 사용자 2026-11-09) */}
            <span>📈 한국·미국 지수, 환율·금리·투심, 선물, 원자재는 화면 오른쪽 가장자리의{" "}
              <button onClick={() => window.dispatchEvent(new Event("open-index-drawer"))} title="지금 열기"
                      className="font-bold text-indigo-700 underline decoration-dotted underline-offset-2 hover:text-indigo-900">「📈 지수」</button>
              {" "}버튼을 누르면 어느 탭에서든 열어 볼 수 있습니다.</span>
          </div>
        )}
        {T0_SECTIONS.map((section) => page === "sobu" && section.id === "rotflow" ? (
          // 한눈에 — AI 순환매 카드 줄 대신 업종 요약판(사용자 2026-11-07 "한눈에는 요약만, 카드는 섹터별로")
          <div key="sector-summary" id="usidx-sector-summary" style={{ scrollMarginTop: idxScrollMargin }}
               className="relative rounded-xl border border-gray-300 bg-white pg-box p-2.5 pt-4 mt-1.5">
            <span className="pg-title absolute -top-3 left-3 z-10 px-2 py-0.5 rounded-md border border-gray-300 bg-gray-50 text-sm font-bold text-gray-700 whitespace-nowrap">📋 업종 한눈에 — 해외 ➜ 국내</span>
            <SectorSummaryBoard toggle={<AvgMarketToggle />} sections={SECTOR_TABS.filter(x => x.id !== "overview")} pctOf={pctOfSym} rawPctOf={sym => displayPctOf(sym, usMap.get(sym))} priceOf={sym => usMap.get(sym)?.price ?? null} regExtOf={regExtOf}
                                nameOf={sym => tier0.find(x => x.symbol === sym)?.name ?? sym} onOpen={id => { setSectorTab(id); window.scrollTo({ top: 0 }); }}  renderDetail={(sec: DashboardSection) => <SobuGrid headersOnly rows={sec.rows} labels={sec.rowLabels ?? []} leadByRow={sec.leadByRow ?? []} quote={sobuQuote} dimOf={dimOf} />} />
          </div>
        ) : (
          <div key={section.label} id={`usidx-${section.id}`}
               style={{ scrollMarginTop: idxScrollMargin }}
               className={`relative space-y-2 rounded-xl border border-gray-300 bg-white ${section.render === "rotation" ? "" : section.render ? "pg-box pg-render" : "pg-box"} p-2.5 pt-4 mt-1.5`}>
            {/* 섹터명 책갈피 — 카드 상단에 겹치게 */}
            <span hidden={section.render === "sobuGrid" && page === "sobu"} className="pg-title absolute -top-3 left-3 z-10 px-2 py-0.5 rounded-md border border-gray-300 bg-gray-50
                             text-sm font-bold text-gray-700 whitespace-nowrap">
              {section.label}
              {section.link && isTabVisible(section.link.vis) && (
                <button onClick={() => requestTab(section.link!.tab)}
                        className="ml-1.5 text-[11px] font-bold text-indigo-600 hover:underline">
                  자세히 →
                </button>
              )}
              {/* 정렬 버튼은 페이지에 하나 — 첫 정렬 그룹 제목에만(누르면 페이지 전체가 바뀐다) */}
{section.sortable && section.id === T0_SECTIONS.find(x => x.sortable)?.id && (
                <span className="ml-2 inline-flex rounded border border-gray-300 overflow-hidden align-middle text-[11px] font-bold">
                  {(["pct", "value"] as const).map(v => (
                    <button key={v} onClick={() => { setLeaderSort(v); saveLeaderSort(v); }}
                            className={`px-1.5 py-0 ${leaderSort === v ? "bg-indigo-600 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>
                      {v === "pct" ? "등락률순" : "거래대금순"}
                    </button>
                  ))}
                </span>
              )}
            </span>
            {/* 폴백 고정 카드(한국 섹터·반도체 TOP2+·소부장)는 오늘 등락률(%) 내림차순 정렬 (6개씩 줄바꿈) */}
            {/* 한국 섹터 — 토스 TICS 분류. 미국 블록과 **같은 한글 분류**라 이름으로 맞출 수 있다. */}
            {section.render === "etfTop" && (
                  <EtfTopCards onOpenEtf={(code, name) => setEtfDialog({ ticker: code, name })} />
                )}
                {/* 업종 탭 안에서도 그래프 기간·해외/국내 단추를 설명 줄 앞에(사용자 2026-11-12 "로봇 안으로 들어가도 국내/해외 옮겨야지, 24시간 박스도 옆으로") */}
                {(section.note || (page === "sobu" && section.render === "sobuGrid")) && (
                  <div className="text-[11px] text-gray-500 leading-snug flex items-center gap-2 flex-wrap">
                    {page === "sobu" && section.render === "sobuGrid" && <span className="hidden lg:inline-flex gap-1 shrink-0"><SobuShowToggle /><span className="self-center text-[10.5px] text-gray-400 ml-1">기준</span><AvgMarketToggle /><PeriodToggle /><PctViewToggle /><WatchTableToggle on={watchTable} onChange={setWatchTable} small /></span>}
                    {section.note && <span>{section.note}</span>}
                    <ExtLinks links={section.extLinks} />
                  </div>
                )}
                {section.id === "krfx" && <RealRateNote usMap={usMap} />}
                {section.id === "kr" && <BreadthNote usMap={usMap} noBars={!!sectionsOverride} />}
                {section.id === "macro" && <UsBreadthNote usMap={usMap} />}
                {section.render === "rotation" && (
              <RotationTab embedded extrasOnly onOpenValuation={(t, n) => onOpenValuation?.(t, n ?? "")} />
            )}
                {section.render === "sobuGrid" && (
                  <SobuGrid rows={section.rows} labels={section.rowLabels ?? []} leadByRow={section.leadByRow ?? []} etfs={section.etfs}
                            quote={sobuQuote}   /* 장 전·마감 뒤엔 마지막 정규장 % — 다른 지수 카드와 같은 규칙(자정 지나 0.00% 였다) */ dimOf={dimOf} renderCard={sym => renderIdxCard(section, sym)} sparkOf={sym => usMap.get(sym)?.sparkline} hotOf={sym => radar.get(sym.slice(0, 6))?.ratio ?? 0} />
                )}
                {section.render === "sectorFlow" && (
              <TicsSectorBoard onOpenValuation={onOpenValuation}
                                krClosed={page !== "day"} />
            )}
            {(arr => !section.pairRows ? arr : (
              // 짝 줄 — 상자 둘을 좌우로 **붙여서**. 상자 폭은 카드 수에 비례(flex-grow), 남는 자리는 오른쪽 빈칸(한 줄 8장 기준)
              <div className="space-y-0">
                {(() => {
                  // 줄마다 상자 묶음 — boxLines([2,3]) 가 있으면 그대로, 없으면 boxesPerLine(기본 2)씩
                  const per = section.boxesPerLine ?? 2;
                  const sizes = section.boxLines ?? Array.from({ length: Math.ceil(arr.length / per) }, () => per);
                  let at = 0;
                  return sizes.map(n => { const idx = Array.from({ length: n }, (_, j) => at + j).filter(i => i < arr.length); at += n; return idx; });
                })().map((idx, k, lines) => {
                  // 상자 폭 = 카드 n장 + 카드 사이 틈 + 상자 안쪽 여백(왼쪽 책갈피 36 + 오른쪽 8 + 테두리 2).
                  //   카드 한 장 = 전체 폭 8칸 카드((100% - 7×8px)/8)와 같게 맞춘다 — 상자가 몇 개든 카드 크기가 다른 그룹과 같다.
                  //   단, 상자 여백 때문에 한 줄에 다 안 들어가는 줄이 있으면 **그룹 전체** 카드 폭을 그 줄에 맞춰 줄인다
                  //   (줄마다 따로 눌리면 상자가 하나뿐인 줄만 카드가 커 보인다). 줄 하나(C장·B상자) 필요 폭 = C·w + 8C + 46B − 8.
                  const fits = lines.map(l => {
                    const c = l.reduce((s, i) => s + section.rows[i].length, 0);
                    return `(100% - ${8 * c + 46 * l.length - 8}px) / ${c}`;
                  });
                  const card = `min((100% - 56px) / 8, ${fits.join(", ")})`;
                  const boxW = (n: number) => `calc(${n} * ${card} + ${(n - 1) * 8}px + 46px)`;
                  return (
                    <div key={k} className="flex gap-2">
                      {idx.map(i => <div key={i} className="min-w-0" style={{ flex: `0 1 ${boxW(section.rows[i].length)}` }}>{arr[i]}</div>)}
                    </div>
                  );
                })}
              </div>
            ))((section.render ? []
              : section.id === "sector"
              ? chunk(
                  section.rows.flat().sort((a, b) => Number(dimOf(a)) - Number(dimOf(b)) ||
                    (displayPctOf(b, usMap.get(b)) ?? -Infinity) - (displayPctOf(a, usMap.get(a)) ?? -Infinity)),
                  6)
              : sortedRows(section, leaderSort, sym => displayPctOf(sym, usMap.get(sym)), dimOf)
            ).map((group, gi) => [group, gi] as const)
              // 순환매 줄은 해외(간밤 미국) 평균이 큰 순 — 간밤 가장 강했던 분야가 맨 위(사용자 2026-11-07). 값 없는 줄은 뒤로, 같으면 원래 순서
              .sort((x, y) => section.id !== "rotflow" ? 0 : ((rotAvg(section, y[1]).ov?.avg ?? -Infinity) - (rotAvg(section, x[1]).ov?.avg ?? -Infinity)) || x[1] - y[1])
              .map(([group, gi]) => (
              // 6열 그리드 — 화면은 전체 폭이지만 카드 줄만 lg 75% 로 묶어 카드 크기는 예전 그대로(왼쪽 정렬)
              <div key={gi} className={section.rowLabels ? `relative ${section.pairRows ? "" : "-mr-[9px]"} rounded-lg border border-gray-200 bg-gray-50/50 pg-row pl-9 pr-2 pb-2 pt-4 mt-2` : ""}>
                {/* 줄 책갈피 — 이 줄이 어느 단계인지(반도체·전공정…). 위에 얹으면 카드 위 가격 띠와 겹쳐
                    안 보여서, 상자 **왼쪽에 세로 띠**로 따로 뺐다(글자는 위→아래로 세워 쓴다). */}
                {section.rowLabels?.[gi] && (
                  <span className={`pg-rowlabel absolute left-0 inset-y-0 w-7 flex items-center justify-center border-0 border-r rounded-l-lg
                                    text-xs font-bold tracking-widest [writing-mode:vertical-rl] [text-orientation:upright]
                                    ${dashboardRowLabelTone(section, section.rowLabels[gi])}`}>
                    {section.rowLabels[gi]}
                  </span>
                )}
                {section.id === "rotflow" && (() => {
                  // 줄 요약 — 해외 → 국내, 각각 정규장%(애프터·프리%) · ▲▼(사용자 2026-11-07)
                  const { ov, kr } = rotAvg(section, gi);
                  const part = (lb: string, v: ReturnType<typeof rotAvg>["ov"]) => v && (
                    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                      <span className="text-gray-500 font-normal">{lb}</span>
                      <b className={v.avg > 0 ? "text-rose-600" : v.avg < 0 ? "text-blue-600" : "text-gray-600"}>{v.avg > 0 ? "+" : ""}{v.avg.toFixed(2)}%</b>
                      {v.aft != null && <AftPill v={v.aft} />}
                      <span className="text-[10px] text-gray-500 font-normal">▲{v.up}·▼{v.dn}</span>
                    </span>
                  );
                  if (!ov && !kr) return null;
                  return (
                    <span className="absolute -top-2.5 left-9 z-10 inline-flex items-baseline gap-2 px-1.5 rounded border border-gray-200 bg-white text-[11.5px] tabular-nums leading-[18px]"
                          title="해외 = 이 줄 미국 대장주 평균(장 밖이면 정규장 등락 + 꼬리표 = 프리·애프터), 국내 = 한국 종목 평균(참고 ETF 제외, 마감 뒤면 정규장 + 애프터 꼬리표)">
                      {part("해외", ov)}{ov && kr && <span className="text-gray-300">➜</span>}{part("국내", kr)}
                    </span>
                  );
                })()}
              {(() => {
                // 미국 지수 카드(S&P 500·나스닥)도 오른·내린 수 책갈피(사용자 2026-12-18) — 코스피 카드와 같은 꼴
                const cards = group.map(symbol => {
                  const ub = sectionsOverride && (symbol === "^GSPC" || symbol === "^IXIC" || symbol === "^NDX") ? breadthOf(symbol) : undefined;
                  if (!ub || ub.up + ub.down === 0) return renderIdxCard(section, symbol);
                  return (
                    <div key={symbol} className="relative min-w-0">
                      {renderIdxCard(section, symbol)}
                      <span className="absolute right-1.5 -top-2 z-20 px-1 rounded border border-gray-200 bg-white text-[10.5px] font-bold tabular-nums leading-[15px] pointer-events-none"
                            title={`${symbol === "^GSPC" ? "S&P 500 구성종목" : symbol === "^NDX" ? "나스닥100 구성종목" : "나스닥 시가총액 상위 1000종목"}${hasDirectTransport() ? " · 등락은 토스 실시간(히트맵과 같은 기준)" : " · TradingView 기준"}`}>
                        <span className="text-rose-600">▲{ub.up}</span> <span className="text-blue-600">▼{ub.down}</span>
                      </span>
                    </div>
                  );
                });
                // 지수 서랍 첫 줄 — 코스피 묶음(코스피·KODEX 200·동일가중)·코스닥 묶음(코스닥·코스닥150)을 배경 판으로, 카드마다 오른·내린 수(사용자 2026-11-13)
                if (sectionsOverride && section.id === "kr" && group.includes("^KS11")) {
                  const KSG = ["^KS11", "069500.KS", "252650.KS"], KQG = ["^KQ11", "229200.KS"];
                  const one = (sym: string) => {
                    const b = breadthOf(sym);
                    return (
                      <div key={sym} className="relative min-w-0">
                        {renderIdxCard(section, sym)}
                        {b && b.up + b.down > 0 && (
                          <span className="absolute right-1.5 -top-2 z-20 px-1 rounded border border-gray-200 bg-white text-[10.5px] font-bold tabular-nums leading-[15px] pointer-events-none">   {/* 위 테두리에 걸쳐 — 이름을 안 가린다 */}
                            <span className="text-rose-600">▲{b.up}</span> <span className="text-blue-600">▼{b.down}</span>
                          </span>
                        )}
                      </div>
                    );
                  };
                  const rest = group.filter(x => !KSG.includes(x) && !KQG.includes(x));
                  return (
                    <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-8 gap-y-4 gap-x-2">
                      <div className="col-span-full lg:col-span-3 grid grid-cols-3 gap-x-2 gap-y-4 p-1.5 pt-3 rounded-xl border bg-indigo-50 border-indigo-200 pg-mktgroup">{KSG.filter(x => group.includes(x)).map(one)}</div>
                      <div className="col-span-full lg:col-span-2 grid grid-cols-2 gap-x-2 gap-y-4 p-1.5 pt-3 rounded-xl border bg-emerald-50 border-emerald-200 pg-mktgroup">{KQG.filter(x => group.includes(x)).map(one)}</div>
                      {rest.map(sym => renderIdxCard(section, sym))}
                    </div>
                  );
                }
                if (!section.extras) return (
                  <div style={section.pairRows ? { gridTemplateColumns: `repeat(${group.length}, minmax(0, 1fr))` } : undefined}
                       className={`grid grid-cols-3 sm:grid-cols-4 gap-y-4 gap-x-2 ${section.pairRows ? "" : section.wide || group.includes("CNNFG") || group.includes("HYSPREAD") ? "lg:grid-cols-8" : `lg:max-w-[75%] ${section.lead ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.75rem_repeat(4,minmax(0,1fr))]" : "lg:grid-cols-6"}`}`}>
                    {cards}
                    {/* 공포·탐욕 카드 오른쪽 빈 칸 — 구성 지표 7개(사용자 2026-11-03 "오른쪽 빈곳에") */}
                    {group.includes("CNNFG") && <CnnFgPanel split className="col-span-full sm:col-span-2 lg:col-span-2" />}
                  </div>
                );
                // 순환매 줄 — 블록 셋: [미국 대장주] ➜ [한국] [국내 상장 미국 ETF(참고, 따로 상자)].
                //   블록 폭을 카드 수에 비례(flex-grow)하게 주고 나머지는 빈칸으로 채워, 줄마다 카드 크기가 같다(한 줄 8장 기준).
                const n = rowLead(section, gi);
                const exAt = group.findIndex(x => section.extras!.includes(x));
                const krEnd = exAt < 0 ? group.length : exAt;
                const lead = cards.slice(0, n), kr = cards.slice(n, krEnd), ex = exAt < 0 ? [] : cards.slice(exAt);
                // 한국 쪽 최대 장 수(모든 줄 기준) — 한국 틀을 이 칸 수로 고정해 참고 상자가 줄마다 같은 자리에서 시작한다
                const krMax = Math.max(...section.rows.map((r, ri) => r.slice(rowLead(section, ri)).filter(x => !section.extras!.includes(x)).length));
                const col = (k: number) => ({ flex: `${k} 1 0`, gridTemplateColumns: `repeat(${k}, minmax(0, 1fr))` });
                return (
                  <div className="flex items-stretch gap-2">
                    {/* 앞 칸이 없는 줄(맞는 ETF 가 없는 섹터)도 한 칸 비워 다른 줄과 자리를 맞춘다 */}
                    {lead.length > 0
                      ? <div className="grid gap-x-2" style={col(lead.length)}>{lead}</div>
                      : <div style={{ flex: "1 1 0" }} />}
                    <div className="w-7 shrink-0" />
                    {/* 한국 쪽은 늘 krMax 칸짜리 보이지 않는 틀 — 카드가 적으면 왼쪽부터 채우고 나머지는 빈칸 */}
                    <div className="grid gap-x-2" style={col(krMax)}>{kr}</div>
                    {ex.length > 0 && (
                      <div className="relative grid gap-x-2 rounded-lg border border-sky-200 bg-sky-50/60 px-1.5 pb-1.5 pt-3 -mt-[13px] -mb-[7px]" style={col(ex.length)}
                           title={`${section.extraTag?.[group[exAt]] ?? "🇺🇸 미국"} ETF — 참고용(통계엔 안 들어간다)`}>
                        {/* 상자 여백(위 12+1·아래 6+1)은 음수 마진으로 **바깥으로** 뺀다 — 상자가 줄 높이를 키우면 같은 줄 카드가
                            전부 늘어나(items-stretch) 순환매 카드만 다른 그룹보다 키가 컸다 */}
                        {ex}
                      </div>
                    )}
                    {8 - Math.max(n, 1) - krMax - ex.length > 0 && <div style={{ flex: `${8 - Math.max(n, 1) - krMax - ex.length} 1 0` }} />}
                  </div>
                );
              })()}
              </div>
            )))}
          </div>
        ))}
      </div>
      </div>

      {/* 시장 매매동향 모달 — KOSPI/KOSDAQ 카드 📊 클릭 시 */}
      {marketFlowFor && (
        <MarketFlowModal
          isOpen={true}
          indexKey={marketFlowFor}
          onClose={() => setMarketFlowFor(null)}
        />
      )}

      {/* ETF 구성종목 모달 — KR ETF 카드 ETF 책갈피 클릭 시 */}
      {etfDialog && (
        <EtfCompositionDialog isOpen={true}
                              ticker={etfDialog.ticker} etfName={etfDialog.name}
                              onClose={() => setEtfDialog(null)}
                              onRequestSearch={onRequestSearch} />
      )}
    </div>
  );
}

export type _UnusedUsIndex = UsIndex;
