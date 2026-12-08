import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openForeignStockInfo } from "../lib/foreignInfo";
import { ProxyFallbackNote, ProxyDownNote } from "./ProxyListNotes";
import { SectorTabBar, sectorAvg, sectionsForTab, sectorTabsOf, useSectorTab } from "./SectorTabBar";
import { useRecentDisc } from "../lib/recentDisclosures";
import { DiscTags } from "./DiscTags";
import { SobuGrid } from "./SobuGrid";
import { KisExpRankBox } from "./KisExpRankBox";
import { ValueupTags } from "./ValueupTags";
import { SeohakPage, SeohakTag } from "./SeohakBox";
import { HotNowTab } from "./HotNowTab";
import { CompareHost } from "./CompareHost";
import { TilePopupHost } from "./TilePopup";
import { ForeignStockInfoHost } from "./ForeignStockInfo";
import { startBackgroundTicks } from "../lib/tickStore";
import { startUsBackgroundTicks } from "../lib/usTickFlow";
import { useKisRadar, radarLabel } from "../lib/kisRadar";
import { useKisVi, viLabel, viActive } from "../lib/kisVi";
import { HoverTip } from "./HoverTip";
import { indicatorHelp, indicatorNow, indicatorBand } from "../lib/indicatorHelp";
import { tagsFor, useValueupFile } from "../lib/valueupTags";
import { BrokerLinkSection } from "./BrokerLinkSection";
import { KisLinkSection } from "./KisLinkSection";
import { isLinkedGroup, linkedGroupOf, BROKER_FOLDER, ensureLinkedGroupsInFolder } from "../lib/linkedGroups";
import { FolderIcon } from "./FolderIcon";
import { FolderMembersEditor } from "./FolderMembersEditor";
import { DisclosureFeed } from "./DisclosureFeed";
import { SettingsTabBar } from "./SettingsTabBar";
import { getLastSettingsTab, setLastSettingsTab, type SettingsTabKey } from "../lib/settingsTabs";
import { TOSS_TRADE_ID_PREFIX } from "../lib/tossTrades";
import { openGoogleAi, STOCK_ANALYSIS_PROMPT, aiNowStamp } from "../lib/googleAi";
import { canTickPopup } from "../lib/tickPopup";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMarketAlerts } from "../lib/marketAlerts";
import { dashboardCardDim } from "../lib/dashboardCardDim";
import { IndexWarnTag } from "./IndexWarnTag";
import {
  sortHoldings, loadSortKey, loadSortDir, saveSortKey, saveSortDir,
  type SortKey, type SortDirection,
} from "../lib/sortHoldings";
import { getHeldFirst, setHeldFirst } from "../lib/heldFirst";
import { SortSelector, makeSortHandlers } from "./SortSelector";
import { fetchYahooBatch, fetchKrFuturesMinute, fetchKrFuturesNightSession, fetchTossIntraday, daySparkPlan, fetchYahooSparkDay, fetchTossPrices, fetchNaverPrices, fetchNaverInfoLight, fetchWarning, fetchInvestorHistory, fetchYasunNightFutures, fetchKrRegularPrices, verifyKrMarkets, fetchDashboardChart, fetchKrPriceHistory, fetchYahooPriceHistory, fetchUsHoldingPrices, fetchTossUsStockCandles, fetchKrBondYieldSeries, fetchSinaMetalDay, SINA_DAY_SYMBOLS, fetchCnbcDay, CNBC_DAY_SYMBOLS, fetchKrIndexDay, KR_INDEX_DAY_SYMBOLS, type DaySpark } from "../lib/api";
import {
  US_PAIRS, DAY_SPARK_SYMBOLS,
} from "../lib/usMarketData";
import { Settings, Cpu, Menu, MoreVertical } from "lucide-react";
import type { ReactNode } from "react";
import { isSymbolSleeping, isMarketOpen, marketOfSymbol, holdingYesterdayBaseSum, isUsExtendedTradingOpen, krFuturesName, krFuturesDesc, isKrNightSession, isKrHoldingClosed, isUsRateSymbol, displayPctOf, isKrAfterRegularClose, isKrAfterWindow, nowKstDateStr } from "../lib/format";
import { getTodayProxyCalls, getRecentProxyCalls } from "../lib/usageCounter";
import { getPersonalProxies, setPersonalProxies, type PersonalProxy, fetchProxyUsage, type ProxyUsage, getEffectivePollMs, getPersonalPollMs, setPersonalPollMs, POLL_OPTIONS, PUBLIC_MIN_POLL_MS, pollLabel, getDimSleepingEnabled, setDimSleepingEnabled, getPersonalProxyUrl } from "../lib/proxyConfig";
import { useAdaptiveRefreshMs } from "../lib/proxyStatus";
import { useTossMaintenance, fmtUntil, getTossMaintenance } from "../lib/tossMaintenance";
import { getIndependentGroupsMode } from "../lib/groupMode";
import { useChartRange, pickCardChart, historyRange } from "../lib/chartRange";
import { ChartRangeToggle, AvgMarketToggle } from "./ChartRangeToggle";
import { PctViewToggle, PeriodToggle } from "./SectorSummaryBoard";
import { usePeriod, usePeriodVer, periodPctOf } from "../lib/periodPct";
import { usRegExtOf, rotRowAvg, rotRowOrder, usePctView, pickPct } from "../lib/avgMarket";
import { AftPill } from "./SectorTabBar";
import { SectorSummaryBoard } from "./SectorSummaryBoard";
import { useIntradayCharts } from "../lib/useIntradayCharts";
import { buildDashboardPage, buildIndexSections, dashboardGroupNav, dashboardTagTone, dashboardRowLabelTone, dashboardTagCard, leadRowOf, isLastLead, DASHBOARD_PAGES, sortedRows, loadLeaderSort, saveLeaderSort, type LeaderSort, type DashboardPage, type DashboardSection } from "../lib/dashboardGroups";
import { GroupNavBar, type GroupNavItem } from "./GroupNavBar";
import { StockMarketTab } from "./StockMarketTab";
import { useExtensionProxyReady, compareVersion } from "../lib/extensionProxy";
import { isNativeApp } from "../lib/nativeProxy";
import { getInstalledAppVersion, fetchLatestRelease, openApkDownload, APK_DOWNLOAD_URL, RELEASE_PAGE, type LatestRelease } from "../lib/appRelease";
import { ValuationTableTab } from "./ValuationTableTab";
import { EarningsCalendarTab } from "./EarningsCalendarTab";
import { normalizeAccount } from "../lib/account";
import { attachTodayBuys, lastTradeOf } from "../lib/tradeCalc";
import type { MarketIndexKey } from "../lib/api";
import { MarketFlowModal } from "./MarketFlowModal";

// PC UsMarketTab과 동일 — Yahoo .KS/.KQ 6자리 ETF 심볼 → 토스 compositions ticker
const KR_ETF_SYMBOL_RE = /^([\dA-Za-z]{6})\.K[SQ]$/;
function krEtfTicker(symbol: string): string | null {
  const m = KR_ETF_SYMBOL_RE.exec(symbol);
  return m ? m[1] : null;
}

// Toss / Yahoo 외부 링크 (UsMarketTab 와 동일 규칙)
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
import { RefreshIndicator } from "./RefreshIndicator";
import { forceUpdate, PreviewSwitch } from "./VersionBadge";
import { NewVersionToast } from "./NewVersionToast";
import { WatchTableBoard, WatchTableToggle } from "./WatchTable";
import { useWatchTableMode, watchPanelsOf } from "../lib/watchTable";
import { AppUpdateToast, ExtensionUpdateToast, DesktopUpdateToast, AppInstallHint } from "./AppUpdateToast";
import { appConfirm, appPrompt } from "../lib/appDialog";
import { setNightBg, useNightBg } from "../lib/nightBg";
import { NightToggle } from "./NightToggle";
import { getAppFullscreen, setAppFullscreen } from "../lib/systemBars";
import { DimToggle, useDimSleeping } from "./DimToggle";
import { OnboardingDialog } from "./OnboardingDialog";
import {
  exportAll, replaceAllHoldings, replaceAllPeaks, loadHoldings, loadMemos, loadAllTrades,
  deleteAllRowsForTicker, removeHolding, renameGroup, deleteGroup, applyImportedSettings, replaceAllMemos, replaceAllTrades,
} from "../lib/db";
import { detectPortfolioJson } from "../lib/portfolioImport";
import { handleTossLinkClick, TOSS_SYMBOL_URL, worldQuoteUrl } from "../lib/toss";
import { ExtLinks } from "./ExtLinks";
import { MobileStockCard } from "./MobileStockCard";
import { MemoDialog } from "./MemoDialog";
import { TotalRow } from "./TotalRow";
import { SemiCheckTab } from "./SemiCheckTab";
import { SemiDashTab } from "./SemiDashTab";
import { UsSemiDashTab } from "./UsSemiDashTab";
import { SectorRankingTab } from "./SectorRankingTab";
import { ConsensusTab, type ConsensusItem } from "./ConsensusTab";
import { filterByTab, realHoldingOf, CONSENSUS_TAB_KEY as CONSENSUS_KEY, DISCLOSURE_TAB_KEY as DISC_KEY, ETF_REVERSE_TAB_KEY as ETF_KEY, ETF_RANKING_TAB_KEY as ETF_RANK_KEY, ETF_COMPARE_TAB_KEY as ETF_COMPARE_KEY, HEATMAP_TAB_KEY as HEATMAP_KEY, SCREENER_TAB_KEY as SCREENER_KEY, CLOSE_BET_TAB_KEY as CLOSE_BET_KEY, VALUEUP_TAB_KEY as VALUEUP_KEY, ACCUM_TAB_KEY as ACCUM_KEY, INDEX_NIGHT_TAB_KEY as IDX_NIGHT_KEY, INDEX_ROT_TAB_KEY as IDX_ROT_KEY, INDEX_SOBU_TAB_KEY as IDX_SOBU_KEY, INDEX_KRX_TAB_KEY as IDX_KRX_KEY, INDEX_BATT_TAB_KEY as IDX_BATT_KEY, INDEX_US_TAB_KEY as IDX_US_KEY, INDEX_SEMI_TAB_KEY as IDX_SEMI_KEY, INDEX_LEADERS_TAB_KEY as IDX_LEADERS_KEY, VALUATION_TAB_KEY as VALUATION_KEY, EARNINGS_TAB_KEY as EARNINGS_KEY, MARKET_MONEY_TAB_KEY as MONEY_KEY, SEMI_DASH_TAB_KEY as SEMI_DASH_KEY, US_SEMI_DASH_TAB_KEY as US_SEMI_DASH_KEY, SEOHAK_TAB_KEY as SEOHAK_KEY, HOT_TAB_KEY as HOT_KEY } from "./Tabs";
import { EtfReverseTab } from "./EtfReverseTab";
import { EtfRankingTab } from "./EtfRankingTab";
import { ScreenerTab } from "./ScreenerTab";
import { CloseBetTab } from "./CloseBetTab";
import { ValueupTab } from "./ValueupTab";
import { AccumTab } from "./AccumTab";
import { RotationTab } from "./RotationTab";
import { EtfCompareTab } from "./EtfCompareTab";
import { HeatmapTab } from "./HeatmapTab";
import { ValueupMiniCard } from "./ValueupCard";
import { HlPerpCard } from "./HlPerpCard";
import { requestHeatmap, CARD_HEATMAP_LINK } from "../lib/heatmapNav";
import { GOTO_TAB_EVENT, requestTab, isTabVisible } from "../lib/tabNav";
import { OPEN_VALUATION_EVENT, type ValuationRequest } from "../lib/valuationNav";
import { TRADES_CHANGED_EVENT } from "../lib/tradeEvents";
import { startAutoSync, SYNC_PULLED_EVENT } from "../lib/syncManager";
import { SyncConflictBar } from "./SyncConflictBar";
import { MyTradesTab } from "./MyTradesTab";
import { AssetTrendTab } from "./AssetTrendTab";
import { CnnFearGreedTag, CnnFgPanel } from "./CnnFearGreedTag";
import { DriveRestorePanel } from "./DriveRestorePanel";
import { TickArrow } from "./TickArrow";
import { EtfCompositionDialog } from "./EtfCompositionDialog";
import { EtfReverseDialog } from "./EtfReverseDialog";
import { MobileTodayPnLLayer, MobileTodayRealizedCard } from "./TodayPnLTable";
import { SearchDialog } from "./SearchDialog";
import { FeedbackDialog } from "./FeedbackDialog";
import { DonateDialog } from "./DonateDialog";
import { EditHoldingDialog } from "./EditHoldingDialog";
import { MyStockEditDialog } from "./MyStockEditDialog";
import { markHelpSeen, shouldShowHelpFirstTime } from "./HelpDialog";
import { GuideTour } from "./GuideTour";
import { startGuide } from "../lib/guide";
import { Sparkline } from "./Sparkline";
import { KrDaySparkline } from "./KrDaySparkline";
import { ValuationModal } from "./ValuationModal";
import {
  getSyncState, getLastSyncedAt, enableSync, disableSync, pauseSync, resumeSync, reconcileOnEnable,
  uploadToDrive, downloadFromDrive,
  tryRestoreSession, peekPendingSyncAction,
} from "../lib/syncManager";
import { isSignedIn, getAccessToken, wasSignedIn } from "../lib/googleAuth";
import type { Stock } from "../types";
import { getTabVisibility, setTabVisibility, getMarketSplit, setMarketSplit, TAB_VIS_ITEMS } from "../lib/tabVisibility";
import { splitByMarket, splitHeldAndMarket, type MarketSection } from "../lib/marketSplit";
import { EtfTopCards } from "./EtfTopCards";
import { TicsSectorBoard } from "./TicsSectorBoard";
import { RealRateNote } from "./RealRateNote";
import { BreadthNote, UsBreadthNote } from "./BreadthNote";
import { ProxyStatusBadge } from "./ProxyStatusBadge";
import {
  getGroupFolders, setGroupFolders, type GroupFolder,
  folderAllKey, isFolderAllKey, folderNameOfAllKey, FOLDER_ALL_LABEL,
} from "../lib/groupFolders";

const KR_KEY = "__kr__";  // 한국 (KOSPI/KOSDAQ + 한국 섹터 + 짝 미국 섹터 ETF)
const SEMI_KEY = "__semi__";  // 반도체 점검 — MU·NVDA·장비주·환율
const SECTOR_KEY = "__sector__";  // 한국 섹터 순위 — 토스 TICS depth1 ranking
const MY_KEY = "__my-stocks__";  // 내주식(가상 합산) — 모든 그룹의 동일 ticker 를 shares 합/가중평균 평단
const MY_TRADES_KEY = "__my-trades__";  // 내거래 — 모든 종목 거래 기록 모아보기 (내주식과 한 묶음)
const MY_TRADES_TOSS_KEY = "__my-trades-toss__";   // 내거래(토스) — 토스 연동 그룹 거래만(PC 와 같은 키)
const ASSET_TREND_KEY = "__asset-trend__";  // 자산추이 — 일별 총자산·원금 대비 수익 (내자산 묶음 세 번째)

// 시스템 탭 목록 — **이 한 벌**로 드롭다운·스와이프·개별탭 숨김·isSystemTab 을 모두 만든다.
//   예전엔 같은 목록이 다섯 군데 따로 적혀 있어, 새 탭(종목찾기·AI순환매)을 넣을 때마다 몇 곳이
//   빠졌다 → 드롭다운과 탭 줄에 **두 번** 뜨고, 스와이프가 그 탭을 **건너뛰었다**.
//   새 시스템 탭은 여기에만 넣으면 된다. (탭 자체를 만드는 곳 — groupTabs 의 push — 은 별도)
const SYS_DROPDOWN_KEYS = new Set<string>([    // '투자도구' 드롭다운에 묶이는 탭
  SECTOR_KEY, SEMI_KEY, CONSENSUS_KEY, DISC_KEY, ETF_KEY, ETF_RANK_KEY, ETF_COMPARE_KEY,
  HEATMAP_KEY, SCREENER_KEY, CLOSE_BET_KEY, VALUEUP_KEY, ACCUM_KEY, VALUATION_KEY, EARNINGS_KEY,
]);
const MY_GROUP_KEYS_M = new Set<string>([MY_KEY, MY_TRADES_KEY, MY_TRADES_TOSS_KEY, ASSET_TREND_KEY]);   // '내자산' 드롭다운
// '지수' 드롭다운 — 주간(옛 지수 키 KR_KEY 를 그대로 써서 저장된 마지막 탭이 이어진다)·야간·반도체
const INDEX_KEYS_M = new Set<string>([KR_KEY, IDX_NIGHT_KEY, IDX_SOBU_KEY, IDX_KRX_KEY]);
const indexPageOfM = (k: string): DashboardPage => k === IDX_NIGHT_KEY ? "night" : k === IDX_SOBU_KEY ? "sobu" : k === IDX_KRX_KEY ? "krx" : "day";
const SYS_ALL_KEYS = new Set<string>([MONEY_KEY, SEMI_DASH_KEY, US_SEMI_DASH_KEY, SEOHAK_KEY, HOT_KEY, ...INDEX_KEYS_M, ...SYS_DROPDOWN_KEYS, ...MY_GROUP_KEYS_M]);
// 일부 심볼 sparkline 은 Yahoo 가 historical 안 줌 → 가까운 현물 차트로 폴백 (차트 목록 계산에도 쓴다)
const SPARKLINE_FALLBACK_M: Record<string, string> = { "SOX=F": "^SOX" };
const TAB_KEY = "portfolio-mobile-active-tab";  // 마지막 활성 탭 기억

// 지수 카드 순서·그룹은 PC 와 공용 정의 사용 (lib/dashboardGroups buildDashboardPage).

// 모바일 전용 단순 뷰 (v2 데스크톱 미국증시 표 형식 그대로 이식)
// 자동 갱신 X — 새로고침 버튼만. 자기 주식/그룹/검색 등 모든 추가 기능 없음.

function fmtPrice(symbol: string, price: number): string {
  if (symbol === "CNNFG") return Math.round(price).toString();
  if (symbol === "HYSPREAD") return `${price.toFixed(2)}%`;   // 하이일드 스프레드 — 국채 대비 가산금리(%)   // CNN 공포·탐욕 — 0~100 점수, CNN 표기처럼 정수
  if (symbol === "^TIPS10" || symbol === "^MOVE" || symbol === "^TNX" || symbol === "^TYX" || symbol === "^VIX" || symbol === "VKOSPI") return price.toFixed(2);
  // 원엔은 한국 관행대로 100엔 기준 표기 (Yahoo 는 1엔당 원 = 8.6원 꼴)
  if (symbol === "JPYKRW=X") return (price * 100).toFixed(2);
  if (symbol.includes("KRW")) return price.toFixed(2);
  if (price >= 1000) return Math.round(price).toLocaleString();
  return price.toFixed(2);
}

// 24시간 차트용 미국 종목·ETF 심볼(야후 spark) — 지수(^)·선물(=)·가상 심볼·한국은 빼고 대문자 티커만
const US_SPARK_SYMBOLS = DAY_SPARK_SYMBOLS;   // 목록은 lib 한 벌(usMarketData)

export function MobileSimpleView() {
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaderSort, setLeaderSort] = useState<LeaderSort>(loadLeaderSort);   // 대장주 줄 정렬(등락률순 기본, PC 와 같은 키)
  const chartRange = useChartRange();   // 카드 배경 차트 3개월 | 24시간 — 앱 전체 설정
  // 미국 종목·ETF 24시간 차트 — 야후 spark(20종목 1콜). '24시간' 을 골랐을 때만 받는다(5분마다).
  const sparkPlan = useMemo(() => daySparkPlan(US_SPARK_SYMBOLS), []);   // 앱=토스 1순위, 웹=야후 1순위(api.daySparkPlan)
  const { data: usSpark, isFetched: usSparkFetched } = useQuery({
    queryKey: ["us-spark-day", sparkPlan.yahoo.length],
    queryFn: () => fetchYahooSparkDay(sparkPlan.yahoo),
    enabled: chartRange === "day",
    refetchInterval: chartRange === "day" ? 5 * 60_000 : false,
    staleTime: 4 * 60_000, refetchOnWindowFocus: true,   // 다시 띄우면 새로(PC 와 같게 — 숨긴 동안 갱신이 멈췄다)
  });
  // 야후 spark 가 못 준 종목(앱은 네이티브 요청이 쿠키가 없어 야후 429 를 자주 맞는다) → 토스 5분봉 어제+오늘로(PC UsMarketTab 과 같은 폴백).
  //   야후가 된 종목은 안 부른다(종목당 2콜). 야후 응답이 끝난 뒤에만 빠진 종목을 센다.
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
  // 로그인 redirect 복귀 — 저장/불러오기 대기 동작이 있으면 설정 자동 오픈 → 자동 재개
  // 증권사 연동 그룹이 폴더 밖에 있으면 '증권사연결' 폴더로(한 번) — PC 에서 연동했어도 Drive 로 온 뒤 여기서도 보정
  useEffect(() => { ensureLinkedGroupsInFolder(); }, []);
  useEffect(() => {
    if (!peekPendingSyncAction()) return;
    const t = setTimeout(() => setSettingsOpen(true), 0);
    return () => clearTimeout(t);
  }, []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitQuery, setSearchInitQuery] = useState("");
  const [etfDialog, setEtfDialog] = useState<{ ticker: string; name: string } | null>(null);
  const marketAlerts = useMarketAlerts();   // 종목코드 → 투자주의·경고·위험
  const discMap = useRecentDisc();   // 종목코드 → 최근 5거래일 공시(카드 공시 종류 꼬리표)
  const valueupFile = useValueupFile();
  const [sectorTabM, setSectorTabM] = useSectorTab(sectorTabsOf(buildDashboardPage("sobu")));   // 지수(업종) 안 탭   // 종목코드 → 저PBR·고배당·밸류업 우수(거래소 KIND)
  const [etfReverseDialog, setEtfReverseDialog] = useState<{ ticker: string; name: string } | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // 상단 헤더 접기/펼치기 (PC 와 동일 키)
  const [headerCollapsed, setHeaderCollapsed] = useState(() => {
    try { return localStorage.getItem("portfolio_header_collapsed") === "1"; } catch { return false; }
  });
  const toggleHeader = () => setHeaderCollapsed(v => {
    const next = !v;
    try { localStorage.setItem("portfolio_header_collapsed", next ? "1" : "0"); } catch { /* noop */ }
    return next;
  });
  // 메인 탭바 높이 측정 — 지수 그룹 색인바를 탭바 바로 아래에 고정시키기 위함
  const navRef = useRef<HTMLElement>(null);
  const navScrollRef = useRef<HTMLDivElement>(null);   // 탭 바의 가로 스크롤 영역(☰ 버튼은 밖)
  const [navH, setNavH] = useState(33);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const update = () => setNavH(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 폴더 sub바 높이 — 시장분리 점프바를 폴더바 아래에 겹치지 않게 고정시키기 위함 (없으면 0)
  const [folderBarH, setFolderBarH] = useState(0);
  const folderBarEl = useRef<HTMLDivElement | null>(null);
  const folderBarRef = useCallback((el: HTMLDivElement | null) => { folderBarEl.current = el; setFolderBarH(el ? el.offsetHeight : 0); }, []);
  // 폴더 sub바 칩 — 그룹 이름변경/삭제 (tabMenu 와 동일 로직, 인라인 아이콘용)
  const renameGroupInline = async (g: string) => {
    const next = await appPrompt(`"${g}" → 새 이름:`, g);
    if (next == null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === g) return;
    await renameGroup(g, trimmed);   // 연동 그룹도 가능 — renameGroup 이 연동 메타 키까지 옮긴다
    if (activeTab === g) setActiveTab(trimmed);
    void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
  };
  const deleteGroupInline = async (g: string) => {
    if (isLinkedGroup(g)) { window.alert("토스 연동 그룹은 삭제할 수 없습니다 — PC 앱 설정에서 연동을 해제한 뒤 지우세요"); return; }
    if (!(await appConfirm(`"${g}" 그룹의 모든 항목을 삭제할까요?\n(되돌릴 수 없음)`))) return;
    await deleteGroup(g);
    if (activeTab === g) setActiveTab(KR_KEY);
    void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
  };
  const [moreOpen, setMoreOpen] = useState(false);   // 상단 더보기 메뉴(사용법/질문/후원/설정)
  const [donateOpen, setDonateOpen] = useState(false);
  // 첫 방문이면 사용법(빠른 시작)을 먼저 보여주고, 닫은 뒤에 프록시 안내를 노출(겹침 방지).
  // 첫 방문 순서 — 앱·프록시 안내가 먼저, 끝나면 사용법(PC 와 같다)
  //   사용법 = 실제 화면에서 검색해 담아 보는 '따라 해 보기'(lib/guide) — 모바일은 얇은 띠로(PC 와 같은 단계)
  const onboardDone = () => { if (shouldShowHelpFirstTime()) { markHelpSeen(); setTimeout(startGuide, 400); } };
  const [editing, setEditing] = useState<Stock | null>(null);
  const [editAllStock, setEditAllStock] = useState<{ ticker: string; name: string } | null>(null);
  const [memoTicker, setMemoTicker] = useState<string | null>(null);
  const [valuationTicker, setValuationTicker] = useState<string | null>(null);
  const [valuationName, setValuationName] = useState<string | null>(null);   // 비보유(ETF비교 등) 이름 폴백
  const [valuationSec, setValuationSec] = useState<"live" | "summary" | undefined>();   // 종목정보 처음 자리
  const [savedMsg, setSavedMsg] = useState("");
  const [todayPnLOpen, setTodayPnLOpen] = useState(false);
  // 하단 합계 카드 닫기 — 화면 아래를 늘 가려서 마지막 카드들이 안 보였다.
  //   닫으면 오른쪽 아래 작은 '합계 ▲' 알약만 남고, 누르면 다시 편다. 기기에 기억한다.
  const [totalsHidden, setTotalsHiddenState] = useState<boolean>(() => {
    try { return localStorage.getItem("m_totals_hidden") === "1"; } catch { return false; }
  });
  const setTotalsHidden = (v: boolean) => {
    setTotalsHiddenState(v);
    if (v) setTodayPnLOpen(false);
    try { localStorage.setItem("m_totals_hidden", v ? "1" : "0"); } catch { /* 저장 불가 — 이번 세션만 */ }
  };
  // 그룹 탭 길게 누르기 → 액션 시트 (이름 변경 / 삭제)
  const [tabMenu, setTabMenu] = useState<{ key: string; label: string } | null>(null);
  const longPressTimer = useRef<number | null>(null);


  // 구글 로그인/충돌 체크는 설정 다이얼로그 열 때만 수행 (아래 settings useEffect 내부).
  // 검색/편집/메모 등 일반 이동에선 Drive API 호출 안 함.
  const [activeTab, setActiveTab] = useState<string>(() => {
    const byTime = KR_KEY;   // 처음이면 '📈 지수'(한국/주간·미국/야간을 하나로, 2026-11-12)
    if (typeof localStorage === "undefined") return byTime;
    const saved = localStorage.getItem(TAB_KEY);
    // 옛 '지수(반도체)' 는 야간에(2026-10-07), '지수(대장주)' 는 주간에(2026-10-08) 합쳤다 — 저장돼 있으면 합친 쪽으로
    if (saved === IDX_BATT_KEY) return IDX_SOBU_KEY;    // 옛 지수(2차전지·ESS) → 지수(업종) 안 탭(2026-11-03)
    if (saved === IDX_SEMI_KEY || saved === IDX_ROT_KEY) return IDX_SOBU_KEY;   // 옛 반도체·순환매 → 지수(업종) 한눈에(2026-11-03)
    if (saved === IDX_US_KEY || saved === IDX_NIGHT_KEY) return KR_KEY;     // 옛 미국순환·미국/야간 → 📈 지수(2026-11-12)
    if (saved === IDX_LEADERS_KEY) return KR_KEY;
    return saved ?? byTime;
  });
  // 내주식(MY_KEY)만 뺀다 — 시스템 탭이지만 종목 카드 목록을 그리는 탭이라 그 경로를 탄다.
  const isSystemTab = SYS_ALL_KEYS.has(activeTab) && activeTab !== MY_KEY;
  const touchStart = useRef<{ x: number; y: number; sy: number; t: number } | null>(null);
  // 당겨서 놓기 — 옆으로 끄는 동안 가장자리에 '다음/이전 페이지' 표시가 자라고, 끝까지 당긴 채 놓으면 이동
  const [pull, setPull] = useState<{ dir: -1 | 1; p: number; label: string } | null>(null);
  const PULL_PX = 50;   // 이만큼 당기면 '놓으면 이동' (80은 둔했다)
  const PULL_SHOW_PX = 4;   // 옆으로 이만큼만 끌어도 표시가 뜬다
  // 파란 '놓으면 이동' 알약이 **화면에 뜬 상태**인가 — 이게 true 일 때 놓아야만 이동한다(보이는 것 = 동작).
  const pullReady = useRef(false);
  // 마지막 touchmove 위치 — 놓을 때 이걸로 판정(touchend 좌표는 브라우저가 보정해 표시와 어긋날 수 있다)
  const lastTouch = useRef<{ x: number; y: number } | null>(null);
  // 스와이프 시작이 가로 스크롤 영역(data-noswipe) 안이면 그 시작 scrollLeft 기억 — 실제 스크롤됐는지 판정용
  const swipeScroll = useRef<{ el: HTMLElement; left: number } | null>(null);


  // 활성 탭 변경 시 저장
  useEffect(() => {
    localStorage.setItem(TAB_KEY, activeTab);
  }, [activeTab]);

  // 카드의 히트맵 딥링크 → 팝업(App 루트의 HeatmapPopupHost). 탭은 옮기지 않는다

  // 자동 동기화 엔진 — PC 와 같은 규칙. 받아오면 쿼리를 무효화해 화면을 다시 읽는다.
  useEffect(() => {
    startAutoSync();
    const h = () => {
      void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
      void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
    };
    window.addEventListener(SYNC_PULLED_EVENT, h);
    return () => window.removeEventListener(SYNC_PULLED_EVENT, h);
  }, [queryClient]);

  // 거래 기록이 바뀌면 오늘 손익을 다시 계산한다 (PC 와 같은 규칙).
  useEffect(() => {
    const h = () => {
      void queryClient.invalidateQueries({ queryKey: ["m-trades"] });
      void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
    };
    window.addEventListener(TRADES_CHANGED_EVENT, h);
    return () => window.removeEventListener(TRADES_CHANGED_EVENT, h);
  }, [queryClient]);

  useEffect(() => { startBackgroundTicks(); startUsBackgroundTicks(); }, []);   // 앱(한국투자)이면 대표 종목 체결 배경 수집(PC 와 같음)

  // 깊은 화면 → 기업가치 팝업 딥링크 (PC 와 같은 규칙).
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<ValuationRequest>).detail;
      if (d?.ticker) { setValuationName(d.name); setValuationSec(d.section); setValuationTicker(d.ticker); }
    };
    window.addEventListener(OPEN_VALUATION_EVENT, h);
    return () => window.removeEventListener(OPEN_VALUATION_EVENT, h);
  }, []);

  // 카드 → 임의 탭 딥링크 (PC 와 같은 규칙).
  useEffect(() => {
    const h = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key) setActiveTab(key);
    };
    window.addEventListener(GOTO_TAB_EVENT, h);
    return () => window.removeEventListener(GOTO_TAB_EVENT, h);
  }, []);

  // PC 동일 자동 갱신 — 전용 프록시·확장 시 5/10/30/60초 / 공개 기본 60초(30초 선택 가능) + 다운/마감 시 자동 증가
  //   extReady 의존성 필수 — 확장 감지는 postMessage 핸드셰이크라 마운트 뒤에 켜질 수 있다.
  //   빼먹으면 확장이 붙어도 공개 기준(60초)에 묶인 채 새로고침 전까지 안 풀린다.
  const mainExtReady = useExtensionProxyReady();
  const BASE_REFRESH_MS = useMemo(() => getEffectivePollMs(), [mainExtReady]);
  const adaptiveRefreshMs = useAdaptiveRefreshMs(BASE_REFRESH_MS);
  const tossMaint = useTossMaintenance();   // 토스 점검 — 네이버 fallback(60s) / 워커 미지원 시 5분
  const REFRESH_MS = tossMaint.active
    ? (tossMaint.needsWorkerUpdate ? 300_000 : 60_000)
    : adaptiveRefreshMs;
  // 일 단위 확정 데이터(수급·뱃지)는 시세와 같은 주기로 돌리지 않는다 — PC(App.tsx)와 동일 기준.
  const slow = (floor: number) => (REFRESH_MS > 0 ? Math.max(REFRESH_MS, floor) : REFRESH_MS);
  const INVESTOR_REFRESH_MS = slow(120_000);
  const META_REFRESH_MS = slow(600_000);
  // 표시용 per-ticker 쿼리 게이팅 — 화면에 들어온 카드만 (PC 와 동일 기준).
  //  시세·마감정보는 배치라 게이팅 대상이 아니다 → 정렬·합계는 항상 완전.
  const [activeTickers, setActiveTickers] = useState<Set<string>>(new Set());
  const activateTicker = useCallback((t: string) => {
    setActiveTickers(prev => (prev.has(t) ? prev : new Set(prev).add(t)));
  }, []);

  // 하단 지수 티커바 펼침 여부 — 합계바(fixed bottom)를 그 높이만큼 올리는 데 사용

  // 보유 종목 로드 (그룹 탭 라벨 + 그룹 종목 표시)
  const { data: rawHoldings = [] } = useQuery({
    queryKey: ["m-holdings"],
    queryFn: loadHoldings,
    refetchOnWindowFocus: false,
  });
  const { data: memos } = useQuery({
    queryKey: ["m-memos"],
    queryFn: loadMemos,
    refetchOnWindowFocus: false,
  });
  // 거래 기록 개수 — 내거래 탭 노출/뱃지용
  const { data: allTrades = [] } = useQuery({
    queryKey: ["m-trades"],
    queryFn: loadAllTrades,
    refetchOnWindowFocus: false,
  });
  const tradeCount = allTrades.length;
  // 오늘 매수분 주입 — 추가매수로 buy_date 가 오늘이 돼도 '오늘 손익=전체'로 잡히지 않게.
  const holdings = useMemo(() => attachTodayBuys(rawHoldings, allTrades, getIndependentGroupsMode()), [rawHoldings, allTrades]);
  // ticker→이름 (전체 보유 기준) — 오늘 매도 카드에서 풀매도된 종목명 해석용
  const nameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of holdings) if (h.name) m.set(h.ticker, h.name);
    return m;
  }, [holdings]);

  // 그룹 목록 (account 별 카운트) — 한국 + 미국 + 보유 + 사용자 그룹들
  const groupTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of holdings) {
      const acc = normalizeAccount(s.account);
      counts.set(acc, (counts.get(acc) || 0) + 1);
    }
    const vis = getTabVisibility();
    const tabs: { key: string; label: string; count: number; icon?: ReactNode }[] = [];
    // 증시 — 지수 왼쪽. 증시 자금동향 + 실시간 지수·투자자 차트.
    if (vis.stockMarket) {
      tabs.push({ key: MONEY_KEY, label: "💰증시", count: 0 });
    }
    if (vis.usMarket) {
      // 지수 — 한국·미국·순환매 세 탭('지수' 드롭다운). 라벨은 PC 와 같은 한 벌(DASHBOARD_PAGES).
      const keyOf: Record<DashboardPage, string> = { day: KR_KEY, night: IDX_NIGHT_KEY, sobu: IDX_SOBU_KEY, krx: IDX_KRX_KEY };
      // PC 와 같은 순서 — 한국/주간 · 미국/야간 · 업종별 · …(사용자 2026-11-12)
      const pg = (k: DashboardPage) => DASHBOARD_PAGES.find(p => p.key === k)!;
      // 한국/주간·미국/야간 대신 '📈 지수' 하나(PC 서랍과 같은 묶음 — 지수·환율·금리·선물·현물), 그다음 업종별(사용자 2026-11-12)
      tabs.push({ key: keyOf.day, label: "📈지수", count: 0 });
      tabs.push({ key: keyOf.sobu, label: `${pg("sobu").emoji}${pg("sobu").tab}`, count: 0 });
      tabs.push({ key: keyOf.krx, label: `${pg("krx").emoji}${pg("krx").tab}`, count: 0 });
      tabs.push({ key: HOT_KEY, label: "🔔지수(지금 시끄러운 종목)", count: 0 });
      tabs.push({ key: SEMI_DASH_KEY, label: "💾지수(반도체 수급(국내))", count: 0 });
      tabs.push({ key: US_SEMI_DASH_KEY, label: "🇺🇸지수(반도체 수급(미국))", count: 0 });
      tabs.push({ key: SEOHAK_KEY, label: "🐜지수(서학개미)", count: 0 });
    }
    // 눌림목 — 시스템 묶음 첫 자리(섹터 위, PC buildTabs 와 같은 순서).
    // 투자도구 묶음 맨 위 = 최신공시, 두 번째 = 실적 일정(PC buildTabs 와 같은 순서, 사용자 요청 2026-10-29)
    if (vis.disclosures) tabs.push({ key: DISC_KEY, label: "📋최신공시", count: 0 });
    if (vis.earnings) tabs.push({ key: EARNINGS_KEY, label: "📅실적 일정", count: 0 });
    if (vis.consensus) tabs.push({ key: CONSENSUS_KEY, label: "🎯컨센서스(목표주가)", count: 0 });   // 세 번째(실적 아래)
    if (vis.valuation) {   // 종목찾기(섹터별)
      tabs.push({ key: VALUATION_KEY, label: "📊종목찾기(섹터별)", count: 0 });
    }
    if (vis.screener) {
      tabs.push({ key: SCREENER_KEY, label: "🔎종목찾기(눌림목)", count: 0 });
    }
    if (vis.valueup) {
      tabs.push({ key: VALUEUP_KEY, label: "🏷️밸류업 명단", count: 0 });
    }
    if (vis.closeBet) {
      tabs.push({ key: CLOSE_BET_KEY, label: "🌙종가배팅", count: 0 });
    }
    if (vis.accum) {
      tabs.push({ key: ACCUM_KEY, label: "🧲수급 매집", count: 0 });
    }
    if (vis.sectorRank) {
      tabs.push({ key: SECTOR_KEY, label: "🧩섹터별등락", count: 0 });
    }
    // 합산 그룹 — 보유 수량 있는 unique ticker 수
    const uniqHeld = new Set<string>();
    for (const s of holdings) {
      if (s.shares > 0 && s.avg_price > 0) uniqHeld.add(s.ticker);
    }
    if (vis.myStocks && uniqHeld.size > 0) {
      tabs.push({ key: MY_KEY, label: "📦내주식", count: uniqHeld.size });
    }
    // 내거래 — 내주식 바로 옆(한 묶음). 거래 기록 있거나 보유 종목 있을 때.
    if (vis.myTrades && (tradeCount > 0 || uniqHeld.size > 0)) {
      tabs.push({ key: MY_TRADES_KEY, label: "🧾내거래", count: tradeCount });
    }
    // 내거래(토스) — 토스 연동 그룹이 있을 때(연동은 PC 앱에서, 거래는 Drive 동기화로 온다)
    if (vis.myTrades && linkedGroupOf("toss")) {
      tabs.push({ key: MY_TRADES_TOSS_KEY, label: "🔗내거래(토스)", count: allTrades.filter(t => t.id.startsWith(TOSS_TRADE_ID_PREFIX)).length });
    }
    // 자산추이 — 거래 기록으로 역산하므로 기록이 있을 때만 (데스크톱 buildTabs 와 동일 조건)
    if (vis.assetTrend && tradeCount > 0) {
      tabs.push({ key: ASSET_TREND_KEY, label: "📈자산추이", count: 0 });
    }
    if (vis.etfReverse) {
      tabs.push({ key: ETF_KEY, label: "🍱ETF", count: 0 });
    }
    if (vis.etfRanking) {
      tabs.push({ key: ETF_RANK_KEY, label: "🏅ETF랭킹", count: 0 });
    }
    if (vis.etfCompare) {
      tabs.push({ key: ETF_COMPARE_KEY, label: "⚖️ETF미국", count: 0 });
    }
    if (vis.heatmap) {
      tabs.push({ key: HEATMAP_KEY, label: "🗺️히트맵", count: 0 });
    }
    // "보유" 도 일반 사용자 그룹과 동일하게 취급 — 별도 분기 없음
    const userGroups = Array.from(counts.keys())
      .filter(k => !["", "관심ETF"].includes(k))
      .sort();
    for (const g of userGroups) {
      tabs.push({ key: g, label: g, count: counts.get(g)! });
    }
    // 폴더 전체보기 — 멤버 2개 이상 폴더마다 가상 탭 하나. 탭바에는 안 그리고
    //  폴더 sub 링크바 칩으로만 노출하지만, 아래 '없는 탭이면 지수로' 가드를
    //  통과하려면 목록에 있어야 한다. count 는 중복 제거한 종목 수.
    for (const f of getGroupFolders()) {
      if (f.groups.filter(g => counts.has(g)).length < 1) continue;   // 멤버 1개 폴더(증권사연결)도 — 진입 기본이 전체보기
      const inFolder = new Set(f.groups);
      const uniq = new Set<string>();
      for (const s of holdings) if (inFolder.has(normalizeAccount(s.account))) uniq.add(s.ticker);
      tabs.push({ key: folderAllKey(f.name), label: FOLDER_ALL_LABEL, count: uniq.size });
    }
    return tabs;
    // settingsOpen 의존 — 설정 모달 닫힐 때 visibility 재평가
  }, [holdings, settingsOpen, tradeCount]);

  // 그룹 폴더 — 폴더에 담긴 그룹은 개별 탭 대신 📁 드롭다운으로 묶음
  const folders = useMemo(() => getGroupFolders(), [settingsOpen, holdings]);
  // 폴더 전체보기일 때의 소속 그룹들 — 예수금·오늘실현을 폴더 범위로만 집계 (PC 와 동일)
  const folderScope = useMemo(() => {
    const name = folderNameOfAllKey(activeTab);
    if (name == null) return undefined;
    return folders.find(f => f.name === name)?.groups;
  }, [activeTab, folders]);
  // 시장분리 보기 — 설정에서 토글, 설정 모달 닫힐 때 재반영
  const marketSplit = useMemo(() => getMarketSplit(), [settingsOpen]);
  const presentGroups = useMemo(
    () => new Set(groupTabs.map(t => t.key)), [groupTabs]);
  // 폴더에 담긴(표시 가능한) 그룹은 개별 탭에서 숨기고 폴더로 묶음.
  // 멤버 2개 이상 → 폴더명 + 드롭다운 / 1개 → 폴더명(그룹명) 단일 탭.
  const folderedGroups = useMemo(() => {
    const s = new Set<string>();
    for (const f of folders) for (const g of f.groups) if (presentGroups.has(g)) s.add(g);
    return s;
  }, [folders, presentGroups]);
  const countByKey = useMemo(
    () => new Map(groupTabs.map(t => [t.key, t.count])), [groupTabs]);
  // 화면에 보이는 탭바와 '동일 순서'로 스와이프 이동 키 구성.
  //  시각 순서: 지수 → (섹터·반도체·컨센서스·ETF 묶음) → (내주식·내거래 묶음) → 사용자그룹 → 폴더
  //  (groupTabs 원순서는 내거래가 컨센서스/ETF 앞이라 ETF에서 스와이프 시 내거래를 건너뛰던 문제 수정)
  // 탭이 바뀌면(스와이프·드롭다운) 상단 탭 바·폴더 칩 바에서 **켜진 탭을 가로 가운데로** — 스와이프로 넘기면
  //   페이지만 바뀌고 탭 바는 그대로라 켜진 탭이 화면 밖에 있곤 했다. 켜진 칸 = bg-blue-600(탭·드롭다운·칩 공통).
  //   scrollIntoView 는 세로 스크롤까지 건드려서 쓰지 않고 바 자체의 scrollLeft 만 옮긴다.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      for (const bar of [navScrollRef.current, folderBarEl.current]) {
        if (!bar) continue;
        const on = [...bar.querySelectorAll<HTMLElement>(".bg-blue-600")].find(el => el.parentElement === bar);
        if (!on) continue;
        const left = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
        bar.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [activeTab]);
  const navKeys = useMemo(() => {
    const has = (k: string) => groupTabs.some(t => t.key === k);
    const keys: string[] = [];
    // 드롭다운 안의 순서 = groupTabs 순서(드롭다운도 같은 순서로 그린다) — 하드코딩하면 어긋난다.
    for (const t of groupTabs) if (SYS_DROPDOWN_KEYS.has(t.key)) keys.push(t.key);   // 투자도구 묶음
    for (const t of groupTabs) if (MY_GROUP_KEYS_M.has(t.key)) keys.push(t.key);     // 내자산 묶음
    if (has(MONEY_KEY)) keys.push(MONEY_KEY);                            // 증시(별도 탭)
    for (const t of groupTabs) if (INDEX_KEYS_M.has(t.key) || t.key === SEMI_DASH_KEY || t.key === SEOHAK_KEY || t.key === US_SEMI_DASH_KEY || t.key === HOT_KEY) keys.push(t.key);   // 지수 묶음(주간·야간·순환매·반도체 수급)
    const pushFolder = (f: GroupFolder) => {
      const ms = f.groups.filter(g => presentGroups.has(g)).sort((a, b) => a.localeCompare(b, "ko"));
      // 전체보기는 폴더의 **첫자리**(칩 순서와 같게 — 사용자 결정 2026-10-26)
      if (ms.length >= 1) keys.push(folderAllKey(f.name));
      keys.push(...ms);
    };
    // 증권사연결 폴더는 탭 바에서 지수 바로 오른쪽 고정 — 넘기기 순서도 거기(예전엔 다른 폴더와 함께 맨 끝이라
    //   지수에서 오른쪽으로 넘기면 사용자 그룹으로 가고, 증권사연결은 맨 끝에서야 나왔다 — 사용자 2026-10-27)
    folders.filter(f => f.name === BROKER_FOLDER).forEach(pushFolder);
    for (const t of groupTabs) if (!SYS_ALL_KEYS.has(t.key) && !folderedGroups.has(t.key) && !isFolderAllKey(t.key)) keys.push(t.key);  // 사용자그룹(전체보기 가상탭 제외 — 폴더에서 넣음)
    folders.filter(f => f.name !== BROKER_FOLDER).forEach(pushFolder);
    return keys;
  }, [groupTabs, folderedGroups, folders, presentGroups]);

  // 컨센서스 탭 — 한국 6자리 보유 종목(중복 제거) + 속한 그룹들 (PC와 동일)
  const consensusItems = useMemo<ConsensusItem[]>(() => {
    const groupsBy = new Map<string, string[]>();
    for (const s of holdings) {
      const acc = s.account || "";
      if (!acc) continue;
      const arr = groupsBy.get(s.ticker) ?? [];
      if (!arr.includes(acc)) arr.push(acc);
      groupsBy.set(s.ticker, arr);
    }
    const seen = new Set<string>();
    const out: ConsensusItem[] = [];
    for (const s of holdings) {
      if (!/^[\dA-Za-z]{6}$/.test(s.ticker) || seen.has(s.ticker)) continue;
      seen.add(s.ticker);
      out.push({ ticker: s.ticker, name: s.name, groups: groupsBy.get(s.ticker) ?? [] });
    }
    return out;
  }, [holdings]);

  // 저장된 탭이 더이상 없으면 (그룹 삭제 등) 한국으로 fallback
  useEffect(() => {
    if (groupTabs.length === 0) return;
    if (!groupTabs.some(t => t.key === activeTab)) {
      setActiveTab(KR_KEY);
    }
  }, [groupTabs, activeTab]);

  // 선택된 그룹 종목들 (활성 탭이 그룹일 때만)
  const groupHoldingsUnsorted = useMemo(() => {
    if (isSystemTab) return [];
    if (activeTab === MY_KEY) {
      // 합산 — 모드별:
      //  · 독립 ON(다중 계좌): ticker별 shares 합·가중평균 평단
      //  · 독립 OFF(sync 기본): 같은 종목이 모든 그룹에 동기화돼 있으므로 첫 발견 하나만 채택
      //    (합산하면 그룹 수만큼 부풀려져 표시되던 버그)
      const independent = getIndependentGroupsMode();
      if (!independent) {
        const seen = new Map<string, Stock>();
        const earliest = new Map<string, string>();
        for (const h of holdings) {
          if (!(h.shares > 0) || !(h.avg_price > 0)) continue;
          if (!seen.has(h.ticker)) seen.set(h.ticker, h);
          if (h.buy_date) {
            const prev = earliest.get(h.ticker);
            if (!prev || h.buy_date < prev) earliest.set(h.ticker, h.buy_date);
          }
        }
        return Array.from(seen, ([ticker, h]) => ({
          ticker, name: h.name, shares: h.shares, avg_price: h.avg_price,
          invested: Math.round(h.shares * h.avg_price),
          buy_date: earliest.get(ticker) ?? h.buy_date,
          market: h.market, account: MY_KEY,
          // 오늘매수분은 거래로그 기반(attachTodayBuys)만 신뢰 — buy_date 로 재계산하면
          //  '오늘 일부만 산' 보유의 전량을 오늘매수로 잡아 오늘손익이 폭증함.
          todayShares: h.todayShares ?? 0,
          todayCost: h.todayCost ?? 0,
        } as Stock));
      }
      interface Acc { name: string; shares: number; investedSum: number; firstDate?: string; market?: string; todayShares: number; todayCost: number }
      const m = new Map<string, Acc>();
      for (const h of holdings) {
        if (!(h.shares > 0) || !(h.avg_price > 0)) continue;
        const cur = m.get(h.ticker);
        const invested = h.shares * h.avg_price;
        const tShares = h.todayShares ?? 0;   // 거래로그 기반 — buy_date 재계산 금지
        const tCost = h.todayCost ?? 0;
        if (!cur) {
          m.set(h.ticker, {
            name: h.name, shares: h.shares, investedSum: invested, firstDate: h.buy_date, market: h.market,
            todayShares: tShares, todayCost: tCost,
          });
        } else {
          cur.shares += h.shares;
          cur.investedSum += invested;
          cur.todayShares += tShares; cur.todayCost += tCost;
          if (h.buy_date && (!cur.firstDate || h.buy_date < cur.firstDate)) cur.firstDate = h.buy_date;
          if (!cur.market && h.market) cur.market = h.market;
        }
      }
      return Array.from(m, ([ticker, v]) => ({
        ticker, name: v.name, shares: v.shares,
        avg_price: v.investedSum / v.shares,
        invested: Math.round(v.investedSum),
        buy_date: v.firstDate, market: v.market,
        account: MY_KEY,
        todayShares: v.todayShares, todayCost: v.todayCost,
      } as Stock));
    }
    // 폴더 전체보기 — 폴더 안 모든 그룹 합쳐 중복 제거 (PC 와 같은 로직 재사용)
    if (isFolderAllKey(activeTab)) return filterByTab(holdings, activeTab);
    return holdings.filter(s => normalizeAccount(s.account) === activeTab);
  }, [holdings, activeTab, isSystemTab]);

  // 그룹 종목들의 KR 가격 fetch (수동 갱신만)
  const groupTickers = groupHoldingsUnsorted
    .filter(s => /^[\dA-Za-z]{6}$/.test(s.ticker))
    .map(s => s.ticker);
  const { data: groupPrices, dataUpdatedAt: groupAt } = useQuery({
    queryKey: ["m-group-prices", activeTab, groupTickers.join(",")],
    queryFn: async () => {
      try { return await fetchTossPrices(groupTickers); }
      catch (e) {
        if (getTossMaintenance().active) return await fetchNaverPrices(groupTickers);
        throw e;
      }
    },
    enabled: !isSystemTab && groupTickers.length > 0,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,   // 백그라운드에도 폴링 → 탭 제목 손익 계속 갱신
  });
  // 미국 종목(알파벳 1~5자) — 토스US 우선 + Yahoo 폴백
  const usGroupTickers = Array.from(new Set(
    groupHoldingsUnsorted.map(s => s.ticker).filter(t => /^[A-Za-z][A-Za-z.]{0,4}$/.test(t))));
  const { data: usGroupPrices } = useQuery({
    queryKey: ["m-us-prices", activeTab, usGroupTickers.join(",")],
    queryFn: () => fetchUsHoldingPrices(usGroupTickers),
    enabled: !isSystemTab && usGroupTickers.length > 0,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
  });
  const groupPriceMap = new Map((groupPrices ?? []).map(p => [p.ticker, p]));
  for (const p of usGroupPrices ?? []) groupPriceMap.set(p.ticker, p);   // 미국 종목 병합

  // 브라우저 탭 제목 — 전체금액 → 전체% → 오늘금액 → 오늘% 순서로 순환
  const titlePartsRef = useRef<string[]>([]);
  useEffect(() => {
    let invested = 0, cur = 0, yest = 0;
    for (const s of groupHoldingsUnsorted) {
      if (s.shares <= 0) continue;
      const p = groupPriceMap.get(s.ticker);
      if (!p) continue;
      const c = p.price || s.avg_price;
      invested += s.avg_price * s.shares;
      cur += c * s.shares;
      yest += holdingYesterdayBaseSum(s, p);
    }
    if (cur > 0 && invested > 0 && yest > 0) {
      const won = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n).toLocaleString()}원`;
      const pc = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
      titlePartsRef.current = [
        `${won(cur - invested)} ${pc(((cur - invested) / invested) * 100)} (전체)`,
        `${won(cur - yest)} ${pc(((cur - yest) / yest) * 100)} (오늘)`,
      ];
    } else {
      titlePartsRef.current = [];
    }
    // groupPriceMap 은 매 렌더 새 Map → 의존성은 groupPrices(쿼리 데이터)로
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupHoldingsUnsorted, groupPrices]);
  // 조각 순환 — 전체/금액/% → 오늘/금액/% 1.2초마다 번갈아 (짧아서 안 잘림, 매번 최신값)
  useEffect(() => {
    let i = 0;
    const tick = () => {
      const parts = titlePartsRef.current;
      document.title = parts.length ? parts[i++ % parts.length] : "portfolio-web";
    };
    tick();
    const id = window.setInterval(tick, 2000);
    return () => window.clearInterval(id);
  }, []);

  // 한국 종목 거래소 자동 검증 — Toss stock-infos API (24h localStorage 캐시) — PC 동일 로직
  const krxOnlyTickers = groupTickers.filter(t => /^[\dA-Za-z]{6}$/.test(t));
  const { data: verifiedMarketMap } = useQuery({
    queryKey: ["m-kr-markets-verified", krxOnlyTickers],
    queryFn: async () => {
      const cacheRaw = localStorage.getItem("kr_markets_verified") ?? "{}";
      const cache = JSON.parse(cacheRaw) as Record<string, "KOSPI" | "KOSDAQ">;
      const cacheTs = Number(localStorage.getItem("kr_markets_verified_ts") ?? "0");
      const isFresh = Date.now() - cacheTs < 24 * 3600 * 1000;
      const known = isFresh ? new Map(Object.entries(cache)) : new Map();
      const toVerify = krxOnlyTickers.filter(t => !known.has(t));
      if (toVerify.length === 0) return known;
      const fresh = await verifyKrMarkets(toVerify);
      for (const [t, mkt] of fresh) known.set(t, mkt);
      const obj: Record<string, string> = {};
      for (const [k, v] of known) obj[k] = v;
      localStorage.setItem("kr_markets_verified", JSON.stringify(obj));
      localStorage.setItem("kr_markets_verified_ts", String(Date.now()));
      return known;
    },
    enabled: krxOnlyTickers.length > 0,
    staleTime: 60 * 60 * 1000,
  });

  // 검증된 시장(KSP/KSQ) → fetchKrRegularPrices 입력 Map
  const krMarketMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of groupHoldingsUnsorted) {
      if (!/^[\dA-Za-z]{6}$/.test(s.ticker)) continue;
      const v = verifiedMarketMap?.get(s.ticker);
      if (v) m.set(s.ticker, v);
      else if (s.market) m.set(s.ticker, s.market);
    }
    return m;
  }, [groupHoldingsUnsorted, verifiedMarketMap]);

  // 한국 정규장 종가/변동률 (Yahoo .KS/.KQ batch) — 책갈피 표시용
  const { data: krRegMap } = useQuery({
    queryKey: ["m-kr-reg", krxOnlyTickers, Array.from(krMarketMap.entries()).flat().join(",")],
    queryFn: () => fetchKrRegularPrices(krxOnlyTickers, krMarketMap),
    enabled: krxOnlyTickers.length > 0 && krMarketMap.size > 0,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  // 비거래일 감지 (PC 와 동일) — 첫 종목 high 없으면 비거래일
  // 비거래일에만 일봉 차트 fetch — 카드 가격 박스 sparkline (PC 와 캐시 키 공유)
  const groupChartQs = useQueries({
    queries: groupTickers.map(t => ({
      queryKey: ["kr-price-history", t, historyRange(chartRange)],
      queryFn: () => fetchKrPriceHistory(t, historyRange(chartRange)),
      staleTime: 60 * 60 * 1000,    // 1시간 캐시 (장중 fetch 부담 최소화)
      refetchOnWindowFocus: false,
      enabled: !isSystemTab,  // 장중에도 fetch — AuxIndicators 의 3개월/변동성 표시
    })),
  });
  // 미국 종목 일봉(3개월) — 배경 sparkline + AuxIndicators 기간수익률용. 야후, 1시간 캐시.
  const usGroupChartQs = useQueries({
    queries: usGroupTickers.map(t => ({
      queryKey: ["us-price-history", t, historyRange(chartRange)],
      queryFn: () => fetchYahooPriceHistory(t, historyRange(chartRange)),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
      enabled: !isSystemTab,
    })),
  });
  const groupChartMap = new Map(
    groupChartQs.map((q, i) =>
      [groupTickers[i], (q.data ?? []).map(p => p.close)]
    )
  );
  usGroupChartQs.forEach((q, i) => groupChartMap.set(usGroupTickers[i], (q.data ?? []).map(p => p.close)));
  // 배경 그래프 '24시간' — PC 와 같은 훅·쿼리키. 화면에 들어온 종목만, 설정이 24시간일 때만.
  const groupIntradayMap = useIntradayCharts([...groupTickers, ...usGroupTickers].filter(t => activeTickers.has(t)), !isSystemTab);

  // 정렬 옵션 — 7가지 + asc/desc 토글 (PC 와 동일 localStorage 공유)
  const [sortKey, setSortKey] = useState<SortKey>(loadSortKey);
  const [sortDir, setSortDir] = useState<SortDirection>(loadSortDir);
  const sortHandlers = makeSortHandlers(
    setSortKey, setSortDir, saveSortKey, saveSortDir, sortDir,
  );

  // 종목별 위험 뱃지 (위험/관리/정지/경고/과열/환기/주의)
  const warningQs = useQueries({
    queries: groupTickers.map(t => ({
      queryKey: ["m-warning", t],
      queryFn: () => fetchWarning(t),
      enabled: !isSystemTab && activeTickers.has(t),
      refetchInterval: META_REFRESH_MS,
      staleTime: META_REFRESH_MS,
    })),
  });
  const warningMap = new Map(
    groupTickers.map((t, i) => [t, warningQs[i]?.data ?? ""])
  );

  // 종목별 60일 수급 — AuxIndicators (외국인/기관/연기금 60일 누적) 용
  const investorHistoryQs = useQueries({
    queries: groupTickers.map(t => ({
      queryKey: ["m-investor-history", t],
      queryFn: () => fetchInvestorHistory(t, 60),
      enabled: !isSystemTab && activeTickers.has(t),
      refetchInterval: INVESTOR_REFRESH_MS,
      staleTime: INVESTOR_REFRESH_MS,
    })),
  });
  const investorHistoryMap = new Map(
    groupTickers.map((t, i) => [t, investorHistoryQs[i]?.data ?? null])
  );

  // 종목별 sector + consensus (Naver) — 그룹 탭에서만 fetch (캐시)
  type NaverInfo = Awaited<ReturnType<typeof fetchNaverInfoLight>>;
  const naverInfos = useQuery({
    queryKey: ["m-naver-info", groupTickers.join(",")],
    queryFn: async () => {
      const map = new Map<string, NonNullable<NaverInfo>>();
      await Promise.all(groupTickers.map(async t => {
        try {
          const info = await fetchNaverInfoLight(t);
          if (info) map.set(t, info);
        } catch { /* ignore */ }
      }));
      return map;
    },
    enabled: !isSystemTab && groupTickers.length > 0,
    refetchOnWindowFocus: false,
  });

  // 정렬 적용 — sleeping 항상 맨 아래, 그 외엔 sortKey + sortDir 따라
  const [heldFirst, setHeldFirstState] = useState(getHeldFirst);
  const toggleHeldFirst = () => setHeldFirstState(v => { setHeldFirst(!v); return !v; });
  const groupHoldings = useMemo(() => {
    const sectorMap = new Map<string, string>();
    if (naverInfos.data) {
      for (const [t, info] of naverInfos.data.entries()) {
        if (info?.sector) sectorMap.set(t, info.sector);
      }
    }
    const base = sortHoldings(groupHoldingsUnsorted, groupPriceMap, sectorMap, sortKey, sortDir);
    if (!heldFirst) return base;   // 내꺼먼저 ON → 보유(shares>0) 위로
    return [...base.filter(s => s.shares > 0), ...base.filter(s => !(s.shares > 0))];
  }, [groupHoldingsUnsorted, groupPriceMap, naverInfos.data, sortKey, sortDir, heldFirst]);
  // 카드 / 표(관심종목 창) — 하나만 기억, 탭을 옮겨도 그대로·PC 와 같은 저장값(사용자 2026-12-04)
  const [watchTable, setWatchTable] = useWatchTableMode();

  // 같은 ticker 가 속한 그룹들 — 카드 상단 알약 표시용 (전체 holdings 기준)
  const tickerGroupsMap = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const h of holdings) {
      const acc = h.account || "";
      if (!acc) continue;
      const arr = m.get(h.ticker) ?? [];
      if (!arr.includes(acc)) arr.push(acc);
      m.set(h.ticker, arr);
    }
    return m;
  }, [holdings]);
  // 보유수량>0 인 (ticker→그룹) — 그룹 칩 붉은색 표시용
  const tickerHeldGroupsMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const h of holdings) {
      const acc = h.account || "";
      if (!acc || !(h.shares > 0)) continue;
      const set = m.get(h.ticker) ?? new Set<string>();
      set.add(acc);
      m.set(h.ticker, set);
    }
    return m;
  }, [holdings]);

  // Yahoo: 본물 + 선물 평탄화 (선행지수만 — ETF 제외). 야간선물(^KS200N/^KQ150N)은 yasun 별도.
  const YASUN_VIRTUAL = new Set<string>(["^KS200N", "^KQ150N"]);
  const yahooSymbols = US_PAIRS.flatMap(p => {
    if (YASUN_VIRTUAL.has(p.symbol)) return [];
    return p.future
      ? [{ symbol: p.symbol, name: p.name }, { symbol: p.future, name: `${p.name} 선물` }]
      : [{ symbol: p.symbol, name: p.name }];
  });

  const { data: usMapRaw, isFetching, dataUpdatedAt: usAt } = useQuery({
    queryKey: ["m-yahoo"],
    queryFn: () => fetchYahooBatch(yahooSymbols),
    refetchInterval: REFRESH_MS,
  });

  // 지수 카드의 한국 개별 종목 — 오늘 15:30 정규장 종가(마감 책갈피용). PC(UsMarketTab)와 같은 키라 캐시를 같이 쓴다.
  const krStockCodes = US_PAIRS.filter(p => p.krStock && /^[\dA-Za-z]{6}\.KS$/.test(p.symbol)).map(p => p.symbol.slice(0, 6));
  const krAfter = isKrAfterRegularClose();
  const { data: idxKrReg } = useQuery({
    queryKey: ["idx-kr-reg", nowKstDateStr()],
    queryFn: () => fetchKrRegularPrices(krStockCodes),
    enabled: (krAfter || isKrAfterWindow()) && krStockCodes.length > 0,   // 자정·주말에도 마지막 정규장 종가(애프터 꼬리표, 사용자 2026-11-07)
    staleTime: 6 * 60 * 60_000, refetchOnWindowFocus: false,
    // 야후 확인이 빠진 종목이 있으면(일시 실패) 5분 뒤 다시 — 다 채워지면 멈춘다
    refetchInterval: q => (q.state.data && [...q.state.data.values()].filter(v => !v.fromYahoo).length > 3 ? 5 * 60_000 : false),   // 야후에 없는 신규 상장 몇 개는 봐준다
  });

  // 야간선물 (yasun.gg) — 별도 fetch, usMap 에 병합
  const NIGHT_SYMS = ["^KS200N", "^KQ150N"] as const;
  const nightQs = useQueries({
    queries: NIGHT_SYMS.map(sym => ({
      queryKey: ["m-yasun-night", sym],
      queryFn: () => fetchYasunNightFutures(sym),
      refetchInterval: REFRESH_MS,
      staleTime: 60_000,
    })),
  });
  const usMap = new Map(usMapRaw ?? []);
  const nightClosesMap = new Map<string, number[]>();
  for (let i = 0; i < NIGHT_SYMS.length; i++) {
    const d = nightQs[i]?.data;
    if (d) {
      usMap.set(NIGHT_SYMS[i], d.index);
      nightClosesMap.set(NIGHT_SYMS[i], d.closes);
    }
  }

  // 활성 탭에 맞는 마지막 갱신 시각 (RefreshIndicator 사용)
  const lastAt = isSystemTab ? usAt : (groupAt ?? 0);

  // 캐시 + Service Worker 초기화 + 강제 새로고침 (확인 다이얼로그)
  const handleRefresh = () => void forceUpdate();

  // 좌우 스와이프로 그룹 탭 이동 (가로 dx > 세로 dy 일 때만 인정)
  //  가로 스크롤 영역에서 시작한 제스처는 **그룹 전환 안 함** — 표·차트를 밀다가 페이지가 넘어가 버렸다.
  //  (예전엔 끝까지 닿으면 허용했는데, 순환매 히트맵처럼 처음부터 오른쪽 끝에 있는 표는 첫 밀기에 넘어갔다)
  //  data-noswipe 를 안 단 표도 잡도록 조상 중 **실제로 가로로 넘치는 overflow-x 요소**를 자동으로 찾는다.
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, sy: window.scrollY, t: Date.now() };
    pullReady.current = false;
    lastTouch.current = null;
    let el = e.target as HTMLElement | null;
    let found: HTMLElement | null = null;
    while (el && el !== e.currentTarget) {
      if (el.hasAttribute("data-noswipe")) { found = el; break; }
      if (el.scrollWidth > el.clientWidth + 1) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll") { found = el; break; }
      }
      el = el.parentElement;
    }
    swipeScroll.current = found ? { el: found, left: found.scrollLeft } : null;
  };
  // 이 제스처가 '옆으로 넘기기' 인가 — 이동 중(당기기 표시)·놓을 때 같은 규칙.
  //   위아래 스크롤하다 비스듬히 간 손짓, 가로 스크롤 표·차트 위, 내거래(갠트) 에선 아니다.
  const pullTarget = (dx: number, dy: number) => {
    if (!touchStart.current || activeTab === MY_TRADES_KEY || activeTab === MY_TRADES_TOSS_KEY || swipeScroll.current) return null;
    if (Math.abs(dy) > Math.abs(dx) / 2 || Math.abs(dy) > 60) return null;
    if (Math.abs(window.scrollY - touchStart.current.sy) > 8) return null;
    const idx = navKeys.indexOf(activeTab);
    if (idx === -1) return null;
    const to = dx < 0 ? navKeys[idx + 1] : navKeys[idx - 1];
    return to ? { dir: (dx < 0 ? 1 : -1) as 1 | -1, to } : null;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const dx = e.touches[0].clientX - touchStart.current.x;
    const dy = e.touches[0].clientY - touchStart.current.y;
    lastTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    const tg = Math.abs(dx) >= PULL_SHOW_PX ? pullTarget(dx, dy) : null;   // 옆으로 조금만 끌어도 바로 표시
    if (!tg) { pullReady.current = false; if (pull) setPull(null); return; }
    const label = groupTabs.find(t => t.key === tg.to)?.label ?? "";
    // 거리만 채우면 즉시 '준비' — 예전 0.12초 대기는 늦게 뜨는 것처럼 보였다.
    pullReady.current = Math.abs(dx) >= PULL_PX;
    setPull({ dir: tg.dir, p: pullReady.current ? 1 : Math.min(0.95, (Math.abs(dx) - PULL_SHOW_PX) / (PULL_PX - PULL_SHOW_PX)), label });
  };
  const endPull = () => {
    touchStart.current = null;
    swipeScroll.current = null;
    setPull(null);
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStart.current) return;
    const end = lastTouch.current ?? { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    const dx = end.x - touchStart.current.x;
    const dy = end.y - touchStart.current.y;
    // 파란 '놓으면 이동' 알약이 떠 있을 때 놓은 경우에만 이동
    const tg = pullReady.current && Math.abs(dx) >= PULL_PX ? pullTarget(dx, dy) : null;
    pullReady.current = false;
    endPull();
    if (tg) setActiveTab(tg.to);
  };

  // ─── Tier 0 (대시보드 4개) ───
  const tier0 = US_PAIRS.filter(p => p.tier === "T0");
  // 종목 하나의 정규장 등락 + 그 뒤(애프터·프리) — PC(UsMarketTab regExtOf)와 같은 규칙
  const sectorPeriod = usePeriod(); usePeriodVer();   // 업종 칸 오늘·1주·1달(사용자 2026-12-08)
  const pctView = usePctView();   // 정규·장외·통합 — 업종 칸 카드 큰 %(사용자 2026-11-30)
  const regExtOfM = (sym: string): { reg: number; aft: number; ses?: "프리" | "애프터" | "데이" } | null => {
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
  const pctOfM = (sym: string) => (dimOf(sym) ? null : displayPctOf(sym, usMap.get(sym)));   // 흐린 국내 종목은 평균에서 뺀다(PC 와 같음)
  // 업종 칸(SobuGrid) 시세 — 업종 탭과 한눈에 요약판이 같이 쓴다. 국내는 15:30 뒤 정규장 종가 책갈피(야후 확인분), 미국 대장주는 장 밖이면 최근 정규장
  const sobuQuote = (sym: string) => {
    const q = usMap.get(sym); if (!q) return undefined;
    const r = isKrAfterWindow() && tier0.find(x => x.symbol === sym)?.krStock ? idxKrReg?.get(sym.slice(0, 6)) : undefined;
    const ux = usRegExtOf(sym, q);
    return { price: ux?.price ?? q.price, pct: displayPctOf(sym, q) ?? q.pct, reg: r?.fromYahoo ? { price: r.regularPrice, pct: r.regularPct } : ux ? { price: ux.regPrice, pct: ux.reg } : undefined };
  };


  // T0 3개월 추이 — 일봉, 1시간 캐시 (PC 와 동일 쿼리키·**동일 함수** — 캐시 공유)
  //   지수 탭일 때, **지금 페이지의 카드만** 받는다(예전엔 탭과 무관하게 tier0 전체를 받았다).
  const onIndexTab = INDEX_KEYS_M.has(activeTab);
  const t0ChartSyms = useMemo(() => {
    if (!onIndexTab) return [] as string[];
    const known = new Set(tier0.map(p => p.symbol));
    const set = new Set<string>();
    for (const sec of (activeTab === KR_KEY ? buildIndexSections(true) : buildDashboardPage(indexPageOfM(activeTab)))) {
      if (sec.render) continue;
      for (const sym of sec.rows.flat()) {
        if (!known.has(sym)) continue;
        set.add(sym);
        if (SPARKLINE_FALLBACK_M[sym]) set.add(SPARKLINE_FALLBACK_M[sym]);
      }
    }
    return [...set];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onIndexTab, activeTab]);
  const t0ChartQs = useQueries({
    queries: t0ChartSyms.map(sym => ({
      queryKey: ["yahoo-chart", sym, historyRange(chartRange)],   // 3개월 | 1년(앱 설정)
      queryFn: () => fetchDashboardChart(sym, historyRange(chartRange)),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
      // 빈 차트는 던진다(fetchDashboardChart) — 실패면 5분 뒤 다시(원래 차트가 없는 심볼이 매분 부르지 않게 1번만 재시도)
      retry: 1, refetchInterval: (q: { state: { status: string } }) => (q.state.status === "error" ? 5 * 60_000 : false),
    })),
  });
  // 야후 히스토리가 빈약한 신규 ADR(SKHY 등) — 야후 own 이 비면 토스 자체 일봉(c-chart) 폴백.
  const TOSS_CHART_SYMBOLS = ["SKHY"];
  const tossStockChartQs = useQueries({
    queries: TOSS_CHART_SYMBOLS.map(sym => ({
      queryKey: ["toss-us-candles", sym, historyRange(chartRange)],
      queryFn: () => fetchTossUsStockCandles(sym, ({ "3mo": 120, "6mo": 130, "1y": 252, "5y": 450 } as const)[historyRange(chartRange)]),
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
      queryKey: ["kr-bond-series", sym, historyRange(chartRange)],
      queryFn: () => fetchKrBondYieldSeries(KR_BOND_CODE[sym], ({ "3mo": 60, "6mo": 126, "1y": 252, "5y": 450 } as const)[historyRange(chartRange)]),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });
  const krBondChartMap = new Map(krBondSyms.map((s2, i) => [s2, krBondQs[i]?.data ?? []]));

  const SPARKLINE_FALLBACK = SPARKLINE_FALLBACK_M;
  const t0ChartByIndex = new Map<string, number[]>(t0ChartSyms.map((sym, i) => [sym, t0ChartQs[i]?.data ?? []]));
  const t0ChartMap = new Map(
    tier0.map(p => {
      // 야간선물 — yasun 캔들 close 시계열
      const yasunCloses = nightClosesMap.get(p.symbol);
      if (yasunCloses && yasunCloses.length > 1) return [p.symbol, yasunCloses];
      const own = t0ChartByIndex.get(p.symbol) ?? [];
      if (own.length > 1) return [p.symbol, own];
      // 야후 심볼 별칭(SOX=F→^SOX 등)
      const fb = SPARKLINE_FALLBACK[p.symbol];
      if (fb) {
        const fbArr = t0ChartByIndex.get(fb) ?? [];
        if (fbArr.length > 1) return [p.symbol, fbArr];
      }
      // 토스 자체 일봉 — 야후가 아직 안 주는 신규 ADR 의 본인 데이터 폴백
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

  // 장 마감 시 흐리게 표시 여부 (설정값)
  const dimEnabled = useDimSleeping();   // 헤더 💤 토글로 바뀌면 바로 다시 그린다
  // 흐린(장 안 열린) 카드는 줄 뒤로 — 카드 반복문과 같은 판정(dashboardCardDim, PC 와 한 벌)
  const dimOf = (sym: string) => { const tp = tier0.find(x => x.symbol === sym); return !!tp && dashboardCardDim(tp, usMap.get(sym), dimEnabled); };
  const radar = useKisRadar();   // 거래대금 급증(앱+한국투자) — 카드 꼬리표·업종 칸 정렬
  const viMap = useKisVi();      // VI 발동(앱+한국투자) — 카드 꼬리표

  // 시장 매매동향 모달
  const [marketFlowFor, setMarketFlowFor] = useState<MarketIndexKey | null>(null);

  // 폴더 탭(📁) — 멤버 1개면 단일 탭, 2개 이상이면 폴더명. 증권사연결 폴더는 지수 옆에 고정으로 따로 그린다
  const renderFolderTab = (folder: GroupFolder) => {
          const members = folder.groups.filter(g => presentGroups.has(g))
                                .sort((a, b) => a.localeCompare(b, "ko"));
          if (members.length === 0) return null;
          // 멤버 1개 → 폴더명(그룹명) 단일 탭. 증권사연결 폴더는 1개여도 폴더명 + 아래 칩(PC 와 같게)
          if (members.length === 1 && folder.name !== BROKER_FOLDER) {
            const g = members[0];
            const cnt = countByKey.get(g) ?? 0;
            const active = activeTab === g;
            return (
              <button key={`folder_${folder.name}`}
                      onClick={() => setActiveTab(g)}
                      className={`px-2 py-1 text-[11px] rounded-md shrink-0 transition
                                  ${active ? "bg-blue-600 text-white font-bold" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                <FolderIcon folder={folder.name} className="mr-0.5" />{folder.name}({g}){cnt > 0 ? ` ${cnt}` : ""}
              </button>
            );
          }
          // 폴더명 링크 — 클릭 시 폴더로 진입(현재 멤버 또는 첫 멤버). 멤버 전환은 아래 sub 링크바에서.
          // ★ 폴더 진입 기본은 '첫 그룹' (PC Tabs 와 동일). 이미 폴더 안 그룹이나 전체보기에
          //   있으면 그대로 유지. 기본을 전체보기로 두면 종목 많은 폴더에서 폴더를 누를 때마다
          //   전 종목을 불러온다 — 전체보기는 칩바 맨 끝에서 명시적으로 눌러야 켜진다.
          const allKey = folderAllKey(folder.name);
          // 폴더 진입 기본 = 전체보기(사용자 결정 2026-10-26, PC 와 같게)
          const current = (members.includes(activeTab) || activeTab === allKey)
            ? activeTab : allKey;
          const folderActive = members.includes(activeTab) || activeTab === allKey;
          // 폴더 탭 = 셀렉트(지수 묶음과 같은 모양, 사용자 결정 2026-10-26) — 전체보기 + 폴더 안 그룹. 수정/삭제는 아래 줄
          void current;
          return (
            <span key={`folder_${folder.name}`}
                  className={`shrink-0 inline-flex items-center rounded-md text-[11px] pl-1.5
                              ${folderActive ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>
              <FolderIcon folder={folder.name} className={folderActive && folder.name !== BROKER_FOLDER ? "!text-blue-200" : ""} />
              <select value={folderActive ? activeTab : ""}
                      onChange={e => { if (e.target.value) setActiveTab(e.target.value); }}
                      className={`bg-transparent text-[11px] py-1 pl-1 pr-1 rounded-md focus:outline-none
                                  ${folderActive ? "text-white font-bold" : "text-gray-700"}`}>
                {!folderActive && <option value="" disabled hidden className="text-gray-800">{folder.name}</option>}
                <optgroup label={folder.name}>
                  <option value={allKey} className="text-gray-800">{FOLDER_ALL_LABEL}{(countByKey.get(allKey) ?? 0) > 0 ? ` (${countByKey.get(allKey)})` : ""}</option>
                  {members.map(g => (
                    <option key={g} value={g} className="text-gray-800">{g}{(countByKey.get(g) ?? 0) > 0 ? ` (${countByKey.get(g)})` : ""}</option>
                  ))}
                </optgroup>
              </select>
            </span>
          );
  };

  // 지수 탭 종목 카드 한 장(모바일) — 그룹 격자와 업종(SobuGrid) 칸이 같이 쓴다(사용자 2026-11-03 "지수에 있는 종목 카드와 동일하게")
  const renderIdxCardM = (section: DashboardSection, symbol: string, rowHeads: Set<string> = new Set()): React.ReactNode => {
              if (symbol.startsWith("__pair__:")) {
                const ri = Number(symbol.slice(9));
                return (
                  <div key={symbol} className={`col-span-2 grid grid-cols-2 gap-x-2 ${ri > 0 ? "border-t border-gray-200 pt-2" : ""} -mb-2`}>
                    {[ri, ri + 1].map(i => (
                      <span key={i}>
                        <span className={`inline-block px-1.5 py-0.5 rounded-md border text-[11px] font-bold ${dashboardRowLabelTone(section, section.rowLabels?.[i] ?? "")}`}>
                          {section.rowLabels?.[i]}
                        </span>
                      </span>
                    ))}
                  </div>
                );
              }
              if (symbol.startsWith("__row__:")) {
                const ri = Number(symbol.slice(8));
                const lbl = section.rowLabels?.[ri] ?? "";
                return (
                  <div key={symbol} className={`col-span-2 ${ri > 0 ? "border-t border-gray-200 pt-2" : ""} -mb-2`}>
                    <span className={`pg-rowlabel inline-block px-1.5 py-0.5 rounded-md border text-[11px] font-bold ${dashboardRowLabelTone(section, lbl)}`}>
                      {lbl}
                    </span>
                    {section.id === "rotflow" && (() => {
                      // 줄 요약 — 해외 → 국내(PC 와 같은 값)
                      const { ov, kr } = rotRowAvg(section, ri, pctOfM, regExtOfM);
                      const part = (lb: string, v: typeof ov) => v && (
                        <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                          <span className="text-gray-500">{lb}</span>
                          <b className={v.avg > 0 ? "text-rose-600" : v.avg < 0 ? "text-blue-600" : "text-gray-600"}>{v.avg > 0 ? "+" : ""}{v.avg.toFixed(2)}%</b>
                          {v.aft != null && <AftPill v={v.aft} />}
                        </span>
                      );
                      return (ov || kr) ? <span className="ml-1.5 inline-flex items-baseline gap-1.5 text-[11px] tabular-nums">{part("해외", ov)}{ov && kr && <span className="text-gray-300">➜</span>}{part("국내", kr)}</span> : null;
                    })()}
                  </div>
                );
              }
              // 코리아 밸류업 — 네이버 KVALUE 전용 카드(Yahoo 미제공). 다른 지수 카드와 동일 크기 셀.
              if (symbol === "KVALUE") return <ValueupMiniCard key="KVALUE" />;
              if (symbol === "SKHY-PERP") return <HlPerpCard key="SKHY-PERP" coin="SKHY" name="SK하이닉스 24h" />;
              if (symbol === "SMSN-PERP") return <HlPerpCard key="SMSN-PERP" coin="SMSN" name="삼성전자 24h" />;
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
              // 메인 가격/변동률 (PC UsMarketTab 동일 로직) — 한국 입장 누적 변동률:
              // REGULAR → regularPct, 시간외 → postPrice + 어제 종가 대비 합산
              const offHoursStates = ["PRE", "POST", "POSTPOST", "PREPRE", "CLOSED"];
              const isOffHours = q?.marketState != null && offHoursStates.includes(q.marketState);
              // dim 처리 — 정규장 마감 후 모든 상태 (POST 부터). PRE 는 새 거래일 시작 직전이라 제외.
              // 24h 시장(환율·금/은·원유·암호화폐 등)은 Yahoo가 CLOSED 를 자주 반환하지만 흐림 제외.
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
              // 개장 전·마감 등 현재 세션 변동이 0(토스 base==close)이면 마지막 정규장 %로 폴백 표시 (PC 동일).
              const liveFlat = pct == null || Math.abs(pct) < 0.005;
              const showPct = (!usOffBase && sleeping && liveFlat && q?.regularPct != null && Math.abs(q.regularPct) >= 0.005)   // 미국 장 밖은 0% 도 그대로(토스처럼)
                ? q.regularPct : pct;
              // 메인 변동률(본문 큰 %) = showPct. 한국은 어제 종가 대비 누적(정규장 + NXT), 미국 종목은 장 밖이면 최근 정규장 종가 대비.
              //   정규장 마감가·마감 변동%는 상단 노란 책갈피가 담당. (PC UsMarketTab 동일)
              //   (예전엔 본문에 '애프터 변동분'만 떠서, 시간외 보합이면 0.00% 로 죽던 문제 → 누적으로 환원)
              // 업종 칸(sobuGrid) 카드는 위 단추(정규·장외·통합)를 따른다 — 장 밖에 정규·장외 값이 있을 때만(사용자 2026-11-30 "일반 종목은?")
              //   국내 큰 % 는 원래 통합(어제 종가 대비), 미국은 장외(정규장 종가 대비)라 엇갈렸다. 지수 탭 등 다른 곳은 그대로
              const vx = section.render === "sobuGrid" ? regExtOfM(p.symbol) : null;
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
              const isMemSpot = /=ML$/.test(p.symbol) || p.symbol === "CNNFG" || p.symbol === "HYSPREAD" || p.symbol === "VKOSPI";   // V-KOSPI 도 분봉 출처가 없다(CNBC 일봉뿐, 2026-11-02)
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
              // 정규장 종료(sleeping) 후 항상 마감가 책갈피. 시간외 거래값 있으면 그 값, 없으면 현재가를 마감가로 통일.
              // 미국 개별 종목은 프리장(04:00 ET)부터 '열림' 이라 sleeping 만 보면 프리장에 어제 종가가 사라졌다(2026-10-12).
              //   큰 숫자가 프리·애프터·오버나이트 가격인 동안(= 정규장 09:30~16:00 밖)은 정규장 마감 책갈피를 같이 보인다.
              const usOffRegular = marketOfSymbol(p.symbol) === "US" && !isMarketOpen("US_INDEX");
              // CNN 공포·탐욕은 '정규장 마감가' 개념이 없는 하루 점수라 책갈피를 안 단다
              // 한국 개별 종목은 15:30 뒤 NXT 애프터 중엔 안 흐려진다 — 그때도 **오늘 정규장 종가**(야후 15:30) 책갈피를 단다.
              //   ETF 는 애프터가 없어 이미 흐림(sleeping)으로 뜬다. 값은 krRegIdx(fetchKrRegularPrices)를 우선.
              // 야후로 확인된 값만 — 확인 못 했으면(야후 실패) 토스 meta 는 NXT 현재가라 정규장 종가로 보여주면 안 된다
              const krRegHere = p.krStock ? idxKrReg?.get(p.symbol.slice(0, 6)) : undefined;
              const krAfterTag = !!krRegHere?.fromYahoo && isKrAfterRegularClose();
              // 한국 지수·ETF 는 마감 뒤 거래가 없어 책갈피 = 큰 숫자와 같은 값 — 뺀다(PC 와 같은 규칙, 사용자 2026-11-13)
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
              // 마감 책갈피는 노란 배경(살짝 투명) + 흐림 제외 → dim 은 콘텐츠 자식에만
              const dimCls = dimNow ? "opacity-60" : "";
              return (
                <div key={p.symbol} className={`pg-card relative h-full ${rowHeads.has(p.symbol) ? "col-start-1" : ""}`}>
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
                                className={`${tag} text-violet-700 bg-violet-50 active:bg-violet-100 border-violet-300/40`}>
                          ETF
                        </button>
                        )}
                        {lv && <IndexWarnTag inline ticker={krTk!} name={p.name} level={lv} />}
                      </div>
                    );
                  })()}
                  {/* 정규장 마감가 책갈피 — 카드 위로 올림(-top-2). 노란 배경(살짝 투명) + 흐림 제외(z-20) */}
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

                    <KrDaySparkline code={krEtfTicker(p.symbol)!} fallback={chartArr} live={effPrice ?? undefined} width={300} height={70}

                                    color={sparkColor} dim={dimNow} className={`absolute inset-0 w-full h-full opacity-50
                                        pointer-events-none ${dimCls}`} />

                  ) : (

                  <Sparkline data={liveChart}

                             width={300} height={70}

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
                  <div className={`relative flex items-baseline gap-1.5 h-5 overflow-hidden ${dimCls}`}>
                    {sleeping && !inSession && (
                      <span className="text-[11px] text-gray-400">zZ</span>
                    )}
                    <a href={quoteUrl(p.symbol)}
                       target="_blank" rel="noopener noreferrer"
                       onClick={e => {
                         // 한국 종목·ETF — 종목명 = 앱 기업정보(기업가치) 팝업. 미국 등은 토스 페이지 그대로.
                         const krNameTk = krEtfTicker(p.symbol);
                         if (krNameTk) { e.preventDefault(); { setValuationName(p.name); setValuationTicker(krNameTk); }; return; }
                         // 미국·일본 종목도 종목명 = 해외 종목정보 창(사용자 2026-11-28 "국장은 종목명 눌러도 되는데 미장은 야후로 가 — 동일하게")
                         if (isForeignStockSym(p.symbol)) { e.preventDefault(); openForeignStockInfo(p.symbol, p.name); return; }
                         handleTossLinkClick(e, quoteUrl(p.symbol));
                       }}
                       title={krEtfTicker(p.symbol) || isForeignStockSym(p.symbol) ? `${p.name} 종목정보` : `${p.name} 자세히 보기`}
                       className={`text-sm font-bold ${nameColor} active:underline min-w-0 truncate`}>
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
                    {(p.symbol === "^KS11" || p.symbol === "^KQ11") && (
                      <button onClick={() =>
                                setMarketFlowFor(p.symbol === "^KS11" ? "KOSPI" : "KOSDAQ")}
                              title={`${p.name} 매매동향`}
                              className="ml-1 px-1 py-0.5 rounded text-[10px] text-gray-500
                                         bg-white/60 active:bg-white border border-gray-200">
                        📊
                      </button>
                    )}
                    {/* 히트맵 버튼은 카드 오른쪽 아래 책갈피로 내렸다(PC 와 동일) —
                        이름 줄에 있으면 ml-auto 로 밀려 긴 종목명을 잘라먹었다. */}
                  </div>
                  <div className={`relative text-[11px] text-gray-500 truncate ${dimCls}`}>
                    {p.desc}
                  </div>
                  <div className={`relative flex items-end mt-auto ${dimCls}`}>
                    <span className={`flex-1 text-left tabular-nums ${sign}`}>
                      {/* 달러 보조 줄 — 없는 카드도 같은 높이를 비워 둔다(미국 종목 카드만 한 줄 더 높아 그룹마다 카드 높이가 달랐다) */}
                      <span className={`block text-[9px] font-normal leading-tight text-gray-900 ${q?.currency === "KRW" && q?.priceUsd != null ? "" : "invisible"}`}>
                        {q?.currency === "KRW" && q?.priceUsd != null ? `$${q.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "$"}
                      </span>
                      <span className="text-sm">{effPrice != null ? `${usDollar ? "$" : ""}${fmtPrice(p.symbol, effPrice)}` : "—"}</span>
                    </span>
                    <span className={`flex-1 text-right font-bold tabular-nums ${perOn ? `whitespace-nowrap ${mainPct != null && Math.abs(mainPct) >= 10 ? "text-sm" : "text-base"}` : "text-base"} ${sign}`}>
                      {/* 직전 틱 대비 화살표 — 주식 카드와 같은 규칙, % 왼쪽 */}
                      {!perOn && <TickArrow value={effPrice} className="mr-1 text-xs" />}   {/* 1주·1달은 % 자리가 모자라 틱 화살표 생략 */}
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
                  </div>
                  {/* lead — 첫 카드(간밤 미국 대장주)가 '원인'. 카드 사이 틈 가운데에 큰 ➜ (원 없이). 틈은 다른 그룹과 같게 둬 카드 크기를 맞춘다.
                      강조는 테두리가 아니라 **카드 배경색**(그 줄 단계 색) — 오르내림은 글자·차트 색이 알려 준다. */}
                  {section.lead === 1 && section.render !== "sobuGrid" && isLastLead(section, p.symbol) && (
                    <div className="absolute top-1/2 left-full ml-1 -translate-x-1/2 -translate-y-1/2 z-30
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
                    if (!tag && !CARD_HEATMAP_LINK[p.symbol] && !isKrStock && !isUsStock && !vu && !hasDisc && !indicatorHelp(p.symbol)) return null;   // 지표 카드(VIX·MOVE 등)는 AI 버튼 줄이 있어야 한다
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
                        {CARD_HEATMAP_LINK[p.symbol] && (
                          <button onClick={() => requestHeatmap(CARD_HEATMAP_LINK[p.symbol], { sizeMode: "volume" })}
                                  title={`${p.name} 구성종목 히트맵(거래량) 보기`}
                                  className={`${pill} text-emerald-700 bg-emerald-50 border border-emerald-300/70 active:bg-emerald-100`}>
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
                                  className={`${pill} text-blue-700 bg-blue-50 border border-blue-300/70 active:bg-blue-100`}>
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

  return (
    <div className="min-h-screen bg-gray-50 pg-bg"
         onTouchStart={handleTouchStart}
         onTouchMove={handleTouchMove}
         onTouchEnd={handleTouchEnd}
         onTouchCancel={() => { pullReady.current = false; endPull(); }}>
      {/* 당겨서 놓기 표시 — 옆으로 끌기 시작하면 **바로** 가장자리에 뜬다. 아래 막대가 차오르고,
          다 차면 파랗게 '놓으면 이동'. 이동은 손을 놓을 때만. */}
      {pull && (
        <div className={`fixed top-1/2 z-[900] -translate-y-1/2 pointer-events-none overflow-hidden
                         flex items-center gap-1 px-3 py-2 rounded-full shadow-lg text-[12px] font-bold whitespace-nowrap
                         ${pull.p >= 1 ? "bg-blue-600 text-white" : "bg-white text-gray-700 border border-gray-200"}`}
             style={{ [pull.dir === 1 ? "right" : "left"]: 12 }}>
          {pull.dir === -1 && <span>◀</span>}
          <span>{pull.p >= 1 ? "놓으면 " : ""}{pull.label}</span>
          {pull.dir === 1 && <span>▶</span>}
          {pull.p < 1 && (
            <span className={`absolute bottom-0 h-0.5 bg-blue-500 ${pull.dir === 1 ? "right-0" : "left-0"}`}
                  style={{ width: `${pull.p * 100}%` }} />
          )}
        </div>
      )}
      <NewVersionToast />
      <AppUpdateToast />
      <DesktopUpdateToast />
      <AppInstallHint />
      <ExtensionUpdateToast />
      {tossMaint.active && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-[11px]
                        px-3 py-1.5 text-center leading-tight">
          {tossMaint.needsWorkerUpdate
            ? "🚧 토스 점검 중 — 네이버 우회는 워커 업데이트 필요"
            : tossMaint.naverWorking
              ? `🚧 토스 점검 — 네이버 시세 표시 중${tossMaint.until ? ` (~${fmtUntil(tossMaint.until)})` : ""}`
              : `🚧 토스 점검 중${tossMaint.until ? ` (~${fmtUntil(tossMaint.until)})` : ""} — 네이버로 우회`}
        </div>
      )}
      {!headerCollapsed && (
      <header className="pg-menu sticky top-0 z-50 bg-white border-b border-gray-200
                          px-3 py-2 flex items-center gap-1">
        <button onClick={toggleHeader} title="헤더 접기 (상단 메뉴 숨김)"
                className="shrink-0 p-1 rounded text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition">
          <Menu size={16} />
        </button>
        <h1 className="text-sm font-bold text-gray-800 shrink-0">📈</h1>
        {/* 갱신 시각 + 프록시 상태 — 남는 폭만 쓰고 넘치면 말줄임. 버튼(💤 등)이 늘어 좁은 폰(360px)에서
            헤더가 화면보다 넓어져 좌우로 밀렸다(사용자 지적 2026-10-25) */}
        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-hidden whitespace-nowrap [&>*]:min-w-0 [&>*]:truncate">
        <RefreshIndicator dataUpdatedAt={lastAt}
                          refetchIntervalMs={REFRESH_MS} hideTime
                          onRefresh={() => void queryClient.invalidateQueries()} />
        {/* 프록시 상태 — PC 헤더와 같은 배지. 지금까지는 설정을 열어야만 프록시가
            죽었는지 알 수 있었다(데이터가 안 오는데 이유를 화면이 말해주지 않았다). */}
        <ProxyStatusBadge baseRefreshMs={BASE_REFRESH_MS} compact
                          usePersonalProxy={!!getPersonalProxyUrl()}
                          onOpenSettings={() => setSettingsOpen(true)} />
        <PreviewSwitch />   {/* 🧪 미리보기 — 배포 전 수정이 올라가 있을 때만(사용자 2026-11-04) */}
        </div>
        <button onClick={handleRefresh}
                disabled={isFetching}
                title="최신 버전 적용 (캐시 초기화 + 새로고침)"
                className="shrink-0 p-1.5 rounded hover:bg-gray-100
                            disabled:opacity-50 transition">
          <span className={`inline-block ${isFetching ? "animate-spin" : ""}`}>✨</span>
        </button>
        {/* 모바일 상단 액션 — PC 와 동일한 색상 체계, 폰트만 작게.
            모든 버튼에 명확한 박스(bg/border)로 클릭 가능 영역 표시 */}
        <button data-guide="search-btn" onClick={() => setSearchOpen(true)}
                title="종목 검색 / 추가 — 검색 결과에서 수량·평단 입력 시 보유로 등록"
                className="px-2 py-1 rounded text-[11px] font-medium shrink-0
                           bg-blue-600 hover:bg-blue-700 text-white">
          검색
        </button>
        <NightToggle className="px-1.5 py-1 text-[12px]" />
        <DimToggle className="px-1.5 py-1 text-[12px]" />
        {/* 더보기 — 사용법/질문하기/후원하기/설정 묶음 (문구는 PC 동일) */}
        <div className="relative shrink-0">
          <button onClick={() => setMoreOpen(o => !o)}
                  title="더보기 — 사용법 / 질문하기 / 후원하기 / 설정"
                  className="px-1.5 py-1 rounded text-gray-600 shrink-0
                             bg-gray-100 hover:bg-gray-200 border border-gray-200">
            <MoreVertical size={15} />
          </button>
          {moreOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
              <div className="absolute right-0 top-full mt-1 z-50 min-w-[110px]
                              bg-white border border-gray-200 rounded-md shadow-lg py-1 text-[12px]">
                <button onClick={() => { startGuide(); setMoreOpen(false); }}
                        className="block w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-100">사용법</button>
                <button onClick={() => { setFeedbackOpen(true); setMoreOpen(false); }}
                        className="block w-full text-left px-3 py-1.5 text-emerald-700 hover:bg-emerald-50">질문하기</button>
                <button onClick={() => { setDonateOpen(true); setMoreOpen(false); }}
                        className="block w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-100">후원하기</button>
                <button onClick={() => { setSettingsOpen(true); setMoreOpen(false); }}
                        className="block w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-100">설정</button>
              </div>
            </>
          )}
        </div>
      </header>
      )}

      {/* ─── 그룹 탭 (가로 스크롤, 작은 폰트) — 길게 누르기 = 액션 시트 ─── */}
      <nav ref={navRef} style={{ top: headerCollapsed ? 0 : 44 }}
           className="pg-menu sticky z-40 bg-white border-b border-gray-200
                       px-2 py-1 flex items-center gap-1 whitespace-nowrap">
        {/* 헤더 접힘 시 펼치기(≡) 버튼 — 탭 바 맨 앞, 스크롤 영역 **밖**(탭이 버튼 밑으로 지나가지 않게, 사용자 요청 2026-10-25) */}
        {headerCollapsed && (
          <button onClick={toggleHeader} title="헤더 펼치기 (상단 메뉴 보이기)"
                  className="shrink-0 p-0.5 rounded text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition">
            <Menu size={16} />
          </button>
        )}
        {/* 탭들 — 가로 스크롤은 여기서만 */}
        <div ref={navScrollRef} className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto">
        {/* 시스템 탭 묶음 — 섹터/컨센서스/ETF/히트맵 (지수는 아래 3번째 별도 탭으로 분리, PC 동일) */}
        {(() => {
          const sys = groupTabs.filter(t => SYS_DROPDOWN_KEYS.has(t.key));
          if (sys.length === 0) return null;
          // 묶을 항목이 1개뿐이면 드롭다운 대신 일반 탭으로 바로 노출
          if (sys.length === 1) {
            const t = sys[0];
            const active = t.key === activeTab;
            return (
              <button onClick={() => setActiveTab(t.key)}
                      className={`px-2 py-1 text-[11px] rounded-md shrink-0 transition inline-flex items-center
                                  ${active ? "bg-blue-600 text-white font-bold" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                {t.icon && <span className="mr-0.5 inline-flex align-middle">{t.icon}</span>}
                {t.label}{t.count > 0 ? ` (${t.count})` : ""}
              </button>
            );
          }
          const current = sys.find(t => t.key === activeTab)?.key ?? sys[0].key;
          const curTab = sys.find(t => t.key === current);
          const on = sys.some(t => t.key === activeTab);
          return (
            <span className={`shrink-0 inline-flex items-center rounded-md text-[11px] pl-1.5
                              ${on ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>
              {curTab?.icon && <span className="inline-flex align-middle mr-0.5">{curTab.icon}</span>}
              <select value={on ? current : ""}
                      onChange={e => { if (e.target.value) setActiveTab(e.target.value); }}
                      className={`bg-transparent text-[11px] py-1 pl-1 pr-1 rounded-md focus:outline-none
                                  ${on ? "text-white" : "text-gray-700"}`}>
                {/* 비활성 시 placeholder — 첫 항목(지수)도 클릭 선택되게 */}
                {/* 목록 맨 위 선택 불가 제목 — 없으면 현재 탭(첫 항목)이 커서 바로 아래에 겹쳐
                    누르려던 게 이미 선택된 항목이라 아무 일도 안 일어난다. */}
                {!on && <option value="" disabled hidden className="text-gray-800">{curTab?.label}</option>}
                <optgroup label="투자도구(분석)">
                  {sys.map(t => (
                    <option key={t.key} value={t.key} className="text-gray-800">
                      {t.label}{t.count > 0 ? ` (${t.count})` : ""}
                    </option>
                  ))}
                </optgroup>
              </select>
            </span>
          );
        })()}
        {/* 내자산 묶음 — 내주식 + 내거래 드롭다운 하나로 (지수 묶음과 동일) */}
        {(() => {
          const my = groupTabs.filter(t => MY_GROUP_KEYS_M.has(t.key));
          if (my.length === 0) return null;
          // 묶을 항목이 1개뿐이면 드롭다운 대신 일반 탭으로 바로 노출
          if (my.length === 1) {
            const t = my[0];
            const active = t.key === activeTab;
            return (
              <button onClick={() => setActiveTab(t.key)}
                      className={`px-2 py-1 text-[11px] rounded-md shrink-0 transition inline-flex items-center
                                  ${active ? "bg-blue-600 text-white font-bold" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                {t.icon && <span className="mr-0.5 inline-flex align-middle">{t.icon}</span>}
                {t.label}{t.count > 0 ? ` (${t.count})` : ""}
              </button>
            );
          }
          const current = my.find(t => t.key === activeTab)?.key ?? my[0].key;
          const curTab = my.find(t => t.key === current);
          const on = my.some(t => t.key === activeTab);
          return (
            <span className={`shrink-0 inline-flex items-center rounded-md text-[11px] pl-1.5
                              ${on ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>
              <select value={on ? current : ""}
                      onChange={e => { if (e.target.value) setActiveTab(e.target.value); }}
                      className={`bg-transparent text-[11px] py-1 pl-1 pr-1 rounded-md focus:outline-none
                                  ${on ? "text-white" : "text-gray-700"}`}>
                {!on && <option value="" disabled hidden className="text-gray-800">{curTab?.label}</option>}
                <optgroup label="내자산">
                  {my.map(t => (
                    <option key={t.key} value={t.key} className="text-gray-800">
                      {t.label}{t.count > 0 ? ` (${t.count})` : ""}
                    </option>
                  ))}
                </optgroup>
              </select>
            </span>
          );
        })()}
        {/* 증시 — 지수 왼쪽 별도 탭 */}
        {[MONEY_KEY].map(k => {
          const t = groupTabs.find(x => x.key === k);
          if (!t) return null;
          const active = activeTab === k;
          return (
            <button key={k} onClick={() => setActiveTab(k)}
                    className={`px-2 py-1 text-[11px] rounded-md shrink-0 transition inline-flex items-center
                                ${active ? "bg-blue-600 text-white font-bold" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
              {t.label}
            </button>
          );
        })}
        {/* 지수 — 주간·야간·반도체 드롭다운 (투자도구·내자산과 같은 모양) */}
        {(() => {
          const idx = groupTabs.filter(t => INDEX_KEYS_M.has(t.key) || t.key === SEMI_DASH_KEY || t.key === SEOHAK_KEY || t.key === US_SEMI_DASH_KEY || t.key === HOT_KEY);
          if (idx.length === 0) return null;
          const on = idx.some(t => t.key === activeTab);
          const current = on ? activeTab : idx[0].key;
          const curTab = idx.find(t => t.key === current);
          return (
            <span className={`shrink-0 inline-flex items-center rounded-md text-[11px] pl-1.5
                              ${on ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`}>
              <select value={on ? current : ""}
                      onChange={e => { if (e.target.value) setActiveTab(e.target.value); }}
                      className={`bg-transparent text-[11px] py-1 pl-1 pr-1 rounded-md focus:outline-none
                                  ${on ? "text-white" : "text-gray-700"}`}>
                {!on && <option value="" disabled hidden className="text-gray-800">{curTab?.label}</option>}
                <optgroup label="시장">
                  {idx.map(t => (
                    <option key={t.key} value={t.key} className="text-gray-800">{t.label}</option>
                  ))}
                </optgroup>
              </select>
            </span>
          );
        })()}
        {/* 🏦 증권사연결 폴더 — 지수 바로 오른쪽 고정(사용자 결정 2026-10-26) */}
        {folders.filter(f => f.name === BROKER_FOLDER).map(renderFolderTab)}
        {groupTabs.map(t => {
          // 시스템·내자산 탭은 위 드롭다운/별도 버튼으로만 표시 (개별 탭 숨김)
          if (SYS_ALL_KEYS.has(t.key)) return null;
          // 폴더에 담긴 그룹은 개별 탭에서 숨김 (아래 📁 드롭다운으로)
          if (folderedGroups.has(t.key)) return null;
          // 폴더 전체보기 가상 탭도 숨김 (폴더 sub 링크바 칩으로만)
          if (isFolderAllKey(t.key)) return null;
          const active = t.key === activeTab;
          // 시스템 탭(한국/미국)은 길게 누르기 무시
          const editable = t.key !== KR_KEY && t.key !== CONSENSUS_KEY;
          const startLongPress = () => {
            if (!editable) return;
            longPressTimer.current = window.setTimeout(() => {
              setTabMenu({ key: t.key, label: t.label });
              longPressTimer.current = null;
            }, 500);
          };
          const cancelLongPress = () => {
            if (longPressTimer.current) {
              window.clearTimeout(longPressTimer.current);
              longPressTimer.current = null;
            }
          };
          return (
            <button key={t.key}
                    onClick={() => setActiveTab(t.key)}
                    onTouchStart={e => { e.stopPropagation(); startLongPress(); }}
                    onTouchMove={cancelLongPress}
                    onTouchEnd={cancelLongPress}
                    onTouchCancel={cancelLongPress}
                    onContextMenu={e => {
                      // 데스크톱 우클릭 / 일부 안드로이드 long-press 보조
                      if (editable) { e.preventDefault(); setTabMenu({ key: t.key, label: t.label }); }
                    }}
                    className={`px-2 py-1 text-[11px] rounded-md shrink-0 transition
                                ${active
                                  ? "bg-blue-600 text-white font-bold"
                                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
              {t.icon && <span className="mr-0.5 inline-flex align-middle">{t.icon}</span>}
              {t.label}
              {t.count > 0 && (
                <span className={`ml-1 ${active ? "text-blue-100" : "text-gray-400"}`}>
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
        {/* 📁 폴더 — 증권사연결은 위(지수 옆)에 고정, 나머지는 사용자 그룹 뒤 */}
        {folders.filter(f => f.name !== BROKER_FOLDER).map(renderFolderTab)}
        </div>
      </nav>


      {/* ─── 폴더 sub 링크바 — 폴더 안 그룹에 있을 때, 그 폴더의 그룹들을 칩으로 펼쳐 빠르게 전환 ─── */}
      {(() => {
        const activeFolder = folders.find(f =>
          f.groups.some(g => g === activeTab && presentGroups.has(g))
          || folderAllKey(f.name) === activeTab);
        if (!activeFolder) return null;
        const members = activeFolder.groups.filter(g => presentGroups.has(g))
                                    .sort((a, b) => a.localeCompare(b, "ko"));
        // 그룹 고르기는 위 폴더 셀렉트로 옮겼다(2026-10-26) — 여기는 고른 그룹의 ⚙️ 이름변경·🗑 삭제만
        if (!members.includes(activeTab)) return null;
        const sel = activeTab;
        const cnt = countByKey.get(sel) ?? 0;
        return (
          <div ref={folderBarRef} data-noswipe style={{ top: (headerCollapsed ? 0 : 44) + navH }}
               className="pg-menu sticky z-30 bg-white/95 backdrop-blur border-b border-gray-200
                          px-2 py-1 flex items-center gap-1.5 whitespace-nowrap text-[11px] text-gray-600">
            <span className="text-gray-400"><FolderIcon folder={activeFolder.name} className="mr-0.5" />{activeFolder.name} ›</span>
            <span className="font-bold text-gray-800">{sel}</span>
            {cnt > 0 && <span className="text-gray-400">{cnt}</span>}
            <button type="button" title="그룹명 변경" onClick={() => void renameGroupInline(sel)}
                    className="inline-flex items-center px-1 text-slate-500">
              <Settings size={13} strokeWidth={2.2} />
            </button>
            {!isLinkedGroup(sel) && (   /* 증권사 연동 그룹은 삭제 없음 */
              <button type="button" title="그룹 삭제" onClick={() => void deleteGroupInline(sel)}
                      className="text-[12px] px-1 text-slate-500">🗑</button>
            )}
          </div>
        );
      })()}

      {/* ─── 그룹 컨텐츠 (시스템 탭 외) ─── */}
      {!isSystemTab && (
        <>
          {/* 정렬 옵션 + 보기 모드 */}
          {groupHoldings.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 px-2 pt-2">   {/* 좁은 폰에서 글자가 세로로 꺾였다(사용자 2026-12-05) */}
              <WatchTableToggle on={watchTable} onChange={setWatchTable} small />
              <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 whitespace-nowrap shrink-0">
                그래프 <ChartRangeToggle small />
              </span>
              <SortSelector sortKey={sortKey} sortDir={sortDir}
                            onChangeKey={sortHandlers.onChangeKey}
                            onToggleDir={sortHandlers.onToggleDir} />
            </div>
          )}
          <div className="px-2 py-2 space-y-1.5 pb-32">
            {groupHoldings.length === 0 && (
              <div className="text-center text-[11px] text-gray-400 py-8">
                이 그룹에는 종목이 없습니다
              </div>
            )}
            {(() => {
              // 합산 그룹 row — 수정/삭제 비활성 (실제 그룹 탭에서만 수정 가능)
              const isAggregated = activeTab === MY_KEY;
              // 가격이 한 번도 안 들어온 종목(KRX300 처럼 유효하지 않은 코드)은 숨김.
              const shown = groupHoldings.filter(s =>
                groupPrices === undefined || groupPriceMap.size === 0 || groupPriceMap.has(s.ticker));
              // 표 보기 — 폴더 전체보기면 그룹마다 판(위아래로, 이름 눌러 접기)
              if (watchTable) return <WatchTableBoard stack panels={watchPanelsOf(activeTab, folderNameOfAllKey(activeTab) ?? activeTab, holdings, shown)} priceMap={groupPriceMap} krReg={krRegMap} />;
              const renderCard = (s: Stock) => (
              <MobileStockCard key={s.ticker + (s.account ?? "")}
                               stock={s}
                               lastBuy={lastTradeOf(allTrades, s.ticker, "buy", s.account)}
                               lastSell={lastTradeOf(allTrades, s.ticker, "sell", s.account)}
                               price={groupPriceMap.get(s.ticker)}
                               krReg={krRegMap?.get(s.ticker)}
                               sector={naverInfos.data?.get(s.ticker)?.sector}
                               market={krMarketMap.get(s.ticker)}
                               warning={warningMap.get(s.ticker) || undefined}
                               chart={groupChartMap.get(s.ticker)}
                               dayChart={groupIntradayMap.get(s.ticker)}
                               investorHistory={investorHistoryMap.get(s.ticker)}
                               onVisible={() => activateTicker(s.ticker)}
                               consensus={naverInfos.data?.get(s.ticker)?.consensus}
                               memo={memos?.get(s.ticker)}
                               otherGroups={isAggregated
                                 ? (tickerGroupsMap.get(s.ticker) ?? [])
                                 : (tickerGroupsMap.get(s.ticker) ?? [])
                                     .filter(g => g !== (s.account || ""))}
                               heldGroups={tickerHeldGroupsMap.get(s.ticker)}
                               onOpenValuation={setValuationTicker}
                               onOpenMemo={t => setMemoTicker(t)}
                               onOpenEtf={(tk, nm) => setEtfDialog({ ticker: tk, name: nm })}
                               onOpenEtfReverse={(tk, nm) => setEtfReverseDialog({ ticker: tk, name: nm })}
                               onEdit={isAggregated ? (st => setEditAllStock({ ticker: st.ticker, name: st.name })) : (st => setEditing(realHoldingOf(holdings, st)))}
                               onDelete={isAggregated ? undefined : (async st => {
                                 const indep = getIndependentGroupsMode();
                                 const msg = indep
                                   ? `"${st.name}" 을(를) "${st.account}" 그룹에서 삭제할까요?`
                                   : `"${st.name}" 을(를) 삭제할까요?\n(모든 그룹에서 제거됩니다)`;
                                 if (!(await appConfirm(msg))) return;
                                 if (indep) {
                                   await removeHolding(st.ticker, st.account || "");
                                 } else {
                                   await deleteAllRowsForTicker(st.ticker);
                                 }
                                 void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
                                 void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
                               })} />
              );
              if (!marketSplit) return <>{shown.map(renderCard)}</>;
              // 시장분리 — heldFirst 면 내꺼/내꺼아님 2단, 아니면 시장만. 세로 스택 + 점프바.
              const split = heldFirst
                ? { mode: "held" as const, ...splitHeldAndMarket(shown, krMarketMap) }
                : { mode: "flat" as const, sections: splitByMarket(shown, krMarketMap) };
              const navItems: GroupNavItem[] = split.mode === "flat"
                ? split.sections.map(sec => ({ id: `m-${sec.key}`, emoji: "", short: sec.label }))
                : [
                    ...(split.held.length ? [{ id: "lbl-held", emoji: "", short: "내꺼", label: true }, ...split.held.map(sec => ({ id: `held-${sec.key}`, emoji: "", short: sec.label }))] : []),
                    ...(split.notHeld.length ? [{ id: "lbl-nh", emoji: "", short: "내꺼아님", label: true }, ...split.notHeld.map(sec => ({ id: `nh-${sec.key}`, emoji: "", short: sec.label }))] : []),
                  ];
              const stickyTop = (headerCollapsed ? 0 : 44) + navH + folderBarH;
              const scrollMargin = stickyTop + 40;
              const colorCls = (v: number) => v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500";
              const sectionHead = (label: string, items: Stock[]) => {
                let invested = 0, current = 0;
                for (const s of items) {
                  if (!(s.shares > 0)) continue;
                  const cur = groupPriceMap.get(s.ticker)?.price || s.avg_price;
                  invested += s.shares * s.avg_price;
                  current += cur * s.shares;
                }
                const pnl = current - invested;
                const pct = invested > 0 ? (pnl / invested) * 100 : 0;
                return (
                  <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 px-1 mb-1 pb-0.5 border-b border-gray-200">
                    <span className="text-xs font-bold text-gray-700">{label}</span>
                    <span className="text-[10px] text-gray-400">{items.length}종목</span>
                    {invested > 0 && (
                      <span className={`text-[11px] tabular-nums ${colorCls(pnl)}`}>
                        {pnl >= 0 ? "+" : ""}{Math.round(pnl).toLocaleString()} ({pct >= 0 ? "+" : ""}{pct.toFixed(2)}%)
                      </span>
                    )}
                  </div>
                );
              };
              const renderSection = (sec: MarketSection, idp: string) => (
                <div key={`${idp}-${sec.key}`} id={`mmsplit-${idp}-${sec.key}`} style={{ scrollMarginTop: scrollMargin }}>
                  {sectionHead(sec.label, sec.stocks)}
                  <div className="space-y-1.5">{sec.stocks.map(renderCard)}</div>
                </div>
              );
              const groupHeader = (text: string) => (
                <div className="text-[11px] font-bold text-gray-500 px-1">{text}</div>
              );
              return (
                <>
                  <GroupNavBar items={navItems} idPrefix="mmsplit-" compact bleedClass="-mx-2 px-2"
                               stickyTop={stickyTop} scrollMarginTop={scrollMargin} />
                  <div className="space-y-3 pt-1">
                    {split.mode === "flat" ? (
                      split.sections.map(sec => renderSection(sec, "m"))
                    ) : (
                      <>
                        {split.held.length > 0 && (
                          <div id="mmsplit-held" className="space-y-2" style={{ scrollMarginTop: scrollMargin }}>
                            {groupHeader("📌 내꺼 (보유)")}
                            {split.held.map(sec => renderSection(sec, "held"))}
                          </div>
                        )}
                        {split.notHeld.length > 0 && (
                          <div id="mmsplit-nh" className="space-y-2 pt-1" style={{ scrollMarginTop: scrollMargin }}>
                            {groupHeader("👀 내꺼 아님 (관심)")}
                            {split.notHeld.map(sec => renderSection(sec, "nh"))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
          {/* 합계 — 화면 하단 fixed.
              합계 클릭 시 위로 오늘 수익/손해 레이어가 펼쳐짐, 다시 클릭 또는 바깥 탭 시 닫힘.
              관심종목만 있어 보유 0개면 TotalRow 가 null → 토글 불가. */}
          {groupHoldings.length > 0 && totalsHidden && (
            <button type="button" onClick={() => setTotalsHidden(false)}
                    style={{ bottom: 8 }}
                    title="합계 다시 보기"
                    className="fixed right-3 z-40 px-2.5 py-1 rounded-full bg-white/95
                               border border-gray-300 shadow text-[11px] font-bold text-gray-700">
              합계 ▲
            </button>
          )}
          {groupHoldings.length > 0 && !totalsHidden && (() => {
            const hasHoldings = groupHoldings.some(s => s.shares > 0);
            if (!hasHoldings) {
              // 보유 0 — TotalRow(예수금/총자산) 항상, 누르면 오늘 매도 실현 카드(보유 있을 때와 동일)
              return (
                <>
                  {todayPnLOpen && (
                    <div className="fixed inset-0 z-30" onClick={() => setTodayPnLOpen(false)} />
                  )}
                  <div style={{ bottom: 0 }}
                       className="fixed left-0 right-0 z-40
                                   pb-2 px-3 flex flex-col items-center gap-2
                                   pointer-events-none">
                    {todayPnLOpen && (
                      <div className="pointer-events-auto cursor-pointer flex flex-col items-center gap-2"
                           onClick={() => setTodayPnLOpen(false)}>
                        <MobileTodayRealizedCard trades={allTrades} account={activeTab}
                                                 aggregated={activeTab === MY_KEY}
                                                 scopeAccounts={folderScope}
                                                 holdings={groupHoldings} prices={groupPriceMap} nameMap={nameMap} />
                      </div>
                    )}
                    <div className="relative pointer-events-auto cursor-pointer"
                         onClick={() => setTodayPnLOpen(o => !o)}
                         title={todayPnLOpen ? "닫기" : "샀더라면 보기"}>
                      <button type="button"
                              onClick={e => { e.stopPropagation(); setTotalsHidden(true); }}
                              title="합계 닫기"
                              className="absolute -top-2 -left-2 z-10 w-5 h-5 rounded-full bg-white
                                         border border-gray-300 shadow text-[11px] leading-none text-gray-500">
                        ✕
                      </button>
                      <TotalRow holdings={groupHoldings} prices={groupPriceMap}
                                account={activeTab}
                                aggregated={activeTab === MY_KEY}
                                scopeAccounts={folderScope}
                                heldFirst={heldFirst} onToggleHeldFirst={toggleHeldFirst}
                                onDepositChange={() => {
                                  void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
                                }} />
                    </div>
                  </div>
                </>
              );
            }
            return (
              <>
                {/* 바깥 클릭 닫힘용 backdrop (열렸을 때만) */}
                {todayPnLOpen && (
                  <div className="fixed inset-0 z-30"
                       onClick={() => setTodayPnLOpen(false)} />
                )}
                <div style={{ bottom: 0 }}
                     className="fixed left-0 right-0 z-40
                                 pb-2 px-3 flex flex-col items-center gap-2
                                 pointer-events-none">
                  {todayPnLOpen && (
                    <div className="pointer-events-auto cursor-pointer flex flex-col items-center gap-2"
                         onClick={() => setTodayPnLOpen(false)}>
                      <MobileTodayRealizedCard trades={allTrades} account={activeTab}
                                               aggregated={activeTab === MY_KEY}
                                               scopeAccounts={folderScope}
                                               holdings={groupHoldings} prices={groupPriceMap} nameMap={nameMap} />
                      <MobileTodayPnLLayer holdings={groupHoldings} prices={groupPriceMap} />
                    </div>
                  )}
                  <div className="relative pointer-events-auto cursor-pointer"
                       onClick={() => setTodayPnLOpen(o => !o)}
                       title={todayPnLOpen ? "닫기" : "오늘 수익/손해 보기"}>
                    <button type="button"
                            onClick={e => { e.stopPropagation(); setTotalsHidden(true); }}
                            title="합계 닫기"
                            className="absolute -top-2 -left-2 z-10 w-5 h-5 rounded-full bg-white
                                       border border-gray-300 shadow text-[11px] leading-none text-gray-500">
                      ✕
                    </button>
                    <TotalRow holdings={groupHoldings} prices={groupPriceMap}
                              account={activeTab}
                              aggregated={activeTab === MY_KEY}
                              scopeAccounts={folderScope}
                              heldFirst={heldFirst} onToggleHeldFirst={toggleHeldFirst}
                              onDepositChange={() => {
                                void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
                              }} />
                  </div>
                </div>
              </>
            );
          })()}
        </>
      )}

      {/* ─── 한국 / 미국 / 반도체 점검 / 섹터 순위 시스템 탭 ─── */}
      {isSystemTab && (() => {
        if (activeTab === MONEY_KEY) {
          return <div className="px-3 py-2 pb-32"><StockMarketTab onOpenValuation={(code, n2) => { setValuationName(n2); setValuationTicker(code); }} /></div>;
        }
        if (activeTab === SEMI_DASH_KEY) {
          return <div className="pb-32"><SemiDashTab /></div>;
        }
        if (activeTab === US_SEMI_DASH_KEY) {
          return <div className="px-2 py-2 pb-32"><UsSemiDashTab /></div>;
        }
        if (activeTab === HOT_KEY) {
          return <div className="px-2 py-2 pb-32"><HotNowTab compact /></div>;
        }
        if (activeTab === SEOHAK_KEY) {
          return <div className="px-2 py-2 pb-32"><SeohakPage compact /></div>;
        }
        if (activeTab === ASSET_TREND_KEY) {
          return <div className="px-2 py-2 pb-32"><AssetTrendTab trades={allTrades} holdings={holdings} /></div>;
        }
        if (activeTab === MY_TRADES_KEY) {
          return <div className="px-2 py-2 pb-32"><MyTradesTab holdings={holdings} prices={groupPriceMap} onOpenValuation={setValuationTicker} /></div>;
        }
        if (activeTab === MY_TRADES_TOSS_KEY) {
          return <div className="px-2 py-2 pb-32"><MyTradesTab holdings={holdings} prices={groupPriceMap} onOpenValuation={setValuationTicker}
                                                               onlyAccount={linkedGroupOf("toss")?.group ?? "토스(연동)"} defaultPeriod="all" /></div>;
        }
        if (activeTab === SEMI_KEY) {
          return <div className="px-2 py-2"><SemiCheckTab /></div>;
        }
        if (activeTab === CONSENSUS_KEY) {
          return <div className="px-1 py-2">
            <ConsensusTab items={consensusItems}
                          onOpenValuation={setValuationTicker}
                          onSelectGroup={setActiveTab}
                            onEdit={(ticker) => {
                            const s = holdings.find(h => h.ticker === ticker);
                            if (s) setEditing(s);
                          }} />
          </div>;
        }
        if (activeTab === DISC_KEY) {
          return <div className="px-1 py-2"><DisclosureFeed items={consensusItems} onSelectGroup={setActiveTab} /></div>;
        }
        if (activeTab === SECTOR_KEY) {
          return <div className="px-2 py-2">
            <SectorRankingTab onRequestSearch={(q) => {
              setSearchInitQuery(q);
              setSearchOpen(true);
            }} />
          </div>;
        }
        if (activeTab === ETF_KEY) {
          return <div className="px-2 py-2">
            <EtfReverseTab holdings={holdings}
                           onOpenEtfComposition={(code, n) => setEtfDialog({ ticker: code, name: n })}
                           onRequestAdd={q => { setSearchInitQuery(q); setSearchOpen(true); }} />
          </div>;
        }
        if (activeTab === ETF_RANK_KEY) {
          return <div className="px-2 py-2">
            <EtfRankingTab onOpenEtfComposition={(code, n) => setEtfDialog({ ticker: code, name: n })} />
          </div>;
        }
        if (activeTab === ETF_COMPARE_KEY) {
          return <div className="px-2 py-2 pb-32">
            <EtfCompareTab onOpenValuation={(code, n) => { setValuationName(n); setValuationTicker(code); }} />
          </div>;
        }
        if (activeTab === SCREENER_KEY) {
          return <div className="px-2 py-2 pb-32">
            <ScreenerTab onOpenValuation={setValuationTicker} />
          </div>;
        }
        if (activeTab === ACCUM_KEY) {
          return <div className="px-2 py-2 pb-32">
            <AccumTab onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
          </div>;
        }
        if (activeTab === VALUEUP_KEY) {
          return <div className="px-2 py-2 pb-32"><ValueupTab /></div>;
        }
        if (activeTab === CLOSE_BET_KEY) {
          return <div className="px-2 py-2 pb-32">
            <CloseBetTab onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
          </div>;
        }
        if (activeTab === HEATMAP_KEY) {
          return <div className="px-1 py-2 pb-32"><HeatmapTab /></div>;
        }
        if (activeTab === VALUATION_KEY) {
          return <div className="px-1 py-2 pb-32">
            <ValuationTableTab items={consensusItems} onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
          </div>;
        }
        if (activeTab === EARNINGS_KEY) {
          return <div className="px-1 py-2 pb-32">
            <EarningsCalendarTab items={consensusItems} onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
          </div>;
        }
        // 지수 — PC(UsMarketTab)와 동일한 공용 그룹 정의를 그룹 헤더 + 2열 카드로 렌더 (단일 통합 뷰)
        //   한·미 섹터 판도 그대로 넣는다 — TicsSectorBoard 는 lg 미만에서 좌우 2판이
        //   **위아래 1판씩으로 알아서 접힌다**(grid-cols-1 lg:grid-cols-2). 폭 걱정은 없다.
        const pageSecs = activeTab === KR_KEY ? buildIndexSections(true) : buildDashboardPage(indexPageOfM(activeTab));   // '📈 지수' = PC 서랍과 같은 묶음
        const isSectorPage = indexPageOfM(activeTab) === "sobu";
        const sections = isSectorPage ? sectionsForTab(pageSecs, sectorTabM) : pageSecs;
        const idxStickyTop = (headerCollapsed ? 0 : 44) + navH;   // 헤더(44) + 메인 탭바 아래
        const idxScrollMargin = idxStickyTop + 38;                // + 색인바 높이 만큼 더 내려 착지
        return (
          <div className="px-3 py-2 space-y-3">
            {isSectorPage
              ? <div style={{ top: idxStickyTop }}
                     className="pg-menu sticky z-[35] -mx-3 px-3 -mt-2 pt-2 pb-1 space-y-1 bg-white/95 backdrop-blur border-b border-gray-200">
                  {/* 업종 탭 줄까지 위에 고정, 아래만 세로 스크롤(사용자 2026-12-03) */}
                  {/* 해외/국내 단추는 탭 줄 위 한 줄 — 탭 줄 끝에 붙어 너무 오른쪽이라 안 보였다(사용자 2026-11-18) */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500"><AvgMarketToggle /><PeriodToggle /><PctViewToggle /><span className="whitespace-nowrap">기준으로 평균·정렬</span><WatchTableToggle on={watchTable} onChange={setWatchTable} small /></div>
                  <SectorTabBar sections={sectorTabsOf(pageSecs)} active={sectorTabM} onChange={setSectorTabM} compact
                                avgOf={s => sectorAvg(s, sym => displayPctOf(sym, usMap.get(sym)), dimOf, regExtOfM)} />
                </div>
              : <GroupNavBar items={dashboardGroupNav(sections)} idPrefix="midx-" compact floating
                             stickyTop={idxStickyTop} scrollMarginTop={idxScrollMargin} />}
            <KisExpRankBox compact />
            {sections.map(section => {
              // 한눈에 — AI 순환매 카드 줄 대신 업종 요약판(PC 와 같은 컴포넌트, 사용자 2026-11-07)
              if (isSectorPage && section.id === "rotflow") return (
                <div key="sector-summary" className="relative rounded-xl border border-gray-300 bg-white pg-box p-2 pt-3.5 mt-1.5">
                  <span className="pg-title absolute -top-3 left-3 z-10 px-2 py-0.5 rounded-md border border-gray-300 bg-gray-50 text-[13px] font-bold text-gray-700 whitespace-nowrap">📋 업종 한눈에 — 해외 ➜ 국내</span>
                  <SectorSummaryBoard compact sections={sectorTabsOf(pageSecs).filter(x => x.id !== "overview")} pctOf={pctOfM} rawPctOf={sym => displayPctOf(sym, usMap.get(sym))} priceOf={sym => usMap.get(sym)?.price ?? null} regExtOf={regExtOfM}
                                      nameOf={sym => tier0.find(x => x.symbol === sym)?.name ?? sym} onOpen={id => { setSectorTabM(id); window.scrollTo({ top: 0 }); }}  renderDetail={(sec: DashboardSection) => <SobuGrid headersOnly rows={sec.rows} labels={sec.rowLabels ?? []} leadByRow={sec.leadByRow ?? []} quote={sobuQuote} dimOf={dimOf} />} />
                </div>
              );
              // keepRows — 줄마다 첫 카드를 새 줄 1열에서 시작(col-start-1)해 PC 처럼 줄이 유지된다
              const rowHeads = new Set(section.keepRows ? section.rows.map(r => r[0]) : []);
              return (
              <div key={section.label} id={`midx-${section.id}`}
                   style={{ scrollMarginTop: idxScrollMargin }}
                   className={`relative space-y-1.5 rounded-xl border border-gray-300 bg-white ${section.render === "rotation" ? "" : section.render ? "pg-box pg-render" : "pg-box"} p-2 pt-3.5 mt-1.5`}>
                {/* 섹터명 책갈피 — 카드 상단에 겹치게 */}
                <span hidden={section.render === "sobuGrid"} className="pg-title absolute -top-2.5 left-2.5 z-10 px-1.5 py-0.5 rounded-md border border-gray-300 bg-gray-50
                                 text-[11px] font-bold text-gray-700 whitespace-nowrap">
                  {section.label}
                  {section.link && isTabVisible(section.link.vis) && (
                    <button onClick={() => requestTab(section.link!.tab)}
                            className="ml-1 text-[10px] font-bold text-indigo-600 hover:underline">
                      자세히 →
                    </button>
                  )}
                  {/* 정렬 버튼은 페이지에 하나 — 첫 정렬 그룹 제목에만(누르면 페이지 전체가 바뀐다) */}
{section.sortable && section.id === sections.find(x => x.sortable)?.id && (
                    <span className="ml-1.5 inline-flex rounded border border-gray-300 overflow-hidden align-middle text-[10px] font-bold">
                      {(["pct", "value"] as const).map(v => (
                        <button key={v} onClick={() => { setLeaderSort(v); saveLeaderSort(v); }}
                                className={`px-1 py-0 ${leaderSort === v ? "bg-indigo-600 text-white" : "bg-white text-gray-500"}`}>
                          {v === "pct" ? "등락률순" : "거래대금순"}
                        </button>
                      ))}
                    </span>
                  )}
                  {/* 배경 차트 기간 — 페이지에 하나, 첫 그룹 제목에 */}
                  {section.id === sections[0]?.id && (
                    <ChartRangeToggle small className="ml-1.5" />
                  )}
                </span>
                {section.render === "etfTop" && (
                  <EtfTopCards onOpenEtf={(code, name) => setEtfDialog({ ticker: code, name })} />
                )}
                {(section.note || section.extLinks) && <div className="text-[10px] text-gray-500 leading-snug flex flex-wrap items-center gap-x-2 gap-y-1">{section.note && <span>{section.note}</span>}<ExtLinks links={section.extLinks} /></div>}
                {section.id === "krfx" && <RealRateNote usMap={usMap} small />}
                {section.id === "kr" && <BreadthNote usMap={usMap} small />}
                {section.id === "macro" && <UsBreadthNote usMap={usMap} small />}
                {section.render === "rotation" && (
                  <RotationTab embedded extrasOnly onOpenValuation={t => setValuationTicker(t)} />
                )}
                {section.render === "sobuGrid" && (
                  <SobuGrid rows={section.rows} labels={section.rowLabels ?? []} leadByRow={section.leadByRow ?? []} etfs={section.etfs}
                            quote={sobuQuote}   /* 장 전·마감 뒤엔 마지막 정규장 % — 다른 지수 카드와 같은 규칙(자정 지나 0.00% 였다) */ dimOf={dimOf} renderCard={sym => renderIdxCardM(section, sym)} sparkOf={sym => usMap.get(sym)?.sparkline} hotOf={sym => radar.get(sym.slice(0, 6))?.ratio ?? 0} />
                )}
                {section.render === "sectorFlow" && (
                  <TicsSectorBoard onOpenValuation={setValuationTicker}
                                   krClosed={indexPageOfM(activeTab) !== "day"} />
                )}
                <div className={`grid grid-cols-2 gap-y-4 gap-x-2`}>
                  {(section.render ? []
                    : section.id === "sector"
                    // 폴백 고정 카드(한국 섹터·반도체 TOP2+·소부장) — 오늘 등락률(%) 내림차순 정렬 (PC 동일)
                    ? section.rows.flat().sort((a, b) => Number(dimOf(a)) - Number(dimOf(b)) ||
                        (displayPctOf(b, usMap.get(b)) ?? -Infinity) - (displayPctOf(a, usMap.get(a)) ?? -Infinity))
                    : section.mobilePair
                    // 좌 미국·우 한국 — 미국 줄(rows[0])과 한국 줄(rows[1])을 열 단위로 zip → [US0,KR0, US1,KR1, …]
                    ? (() => {
                        const out: string[] = [];
                        for (let r = 0; r < section.rows.length; r += 2) {
                          const us = section.rows[r], kr = section.rows[r + 1];
                          if (!kr) { out.push(...us); break; }   // 홀수 마지막 줄 → 그대로 펼침
                          const n = Math.max(us.length, kr.length);
                          for (let i = 0; i < n; i++) { if (us[i]) out.push(us[i]); if (kr[i]) out.push(kr[i]); }
                        }
                        return out;
                      })()
                    : section.rowLabels
                    // 줄 이름이 있으면 줄마다 책갈피 머리('__row__:i')를 앞에 끼운다 — 모바일은 한 그리드라
                    //   줄을 상자로 감쌀 수 없어서, 머리가 새 줄에서 시작하며 위에 구분선을 긋는다.
                    //   카드 1장짜리 줄이 연달아 오면(설계·파운드리 등) 두 줄을 한 줄에 — 머리도 좌우 둘('__pair__:i' = i·i+1 줄).
                    ? (() => {
                        const out: string[] = [];
                        const rows = sortedRows(section, leaderSort, sym => displayPctOf(sym, usMap.get(sym)), dimOf);
                        // 순환매(한눈에)는 해외 평균 큰 순으로 줄을 세운다 — PC 와 같은 순서(사용자 2026-11-07)
                        if (section.id === "rotflow") {
                          for (const ri of rotRowOrder(section, pctOfM, regExtOfM)) out.push(`__row__:${ri}`, ...rows[ri]);
                          return out;
                        }
                        for (let ri = 0; ri < rows.length; ri++) {
                          const row = rows[ri], next = rows[ri + 1];
                          if (row.length === 1 && next?.length === 1) { out.push(`__pair__:${ri}`, row[0], next[0]); ri++; continue; }
                          out.push(`__row__:${ri}`, ...row);
                        }
                        return out;
                      })()
                    : section.rows.flat()
                  ).map(symbol => renderIdxCardM(section, symbol, rowHeads))}
                  {/* 공포·탐욕 카드(마지막 카드) 옆 빈 칸 — 구성 지표 7개(사용자 2026-11-03) */}
                  {section.id === "krfx" && <CnnFgPanel small split className="!contents" />}   {/* PC 처럼 카드 한 장 크기 상자 둘 — contents 로 그리드 칸에 바로 들어간다 */}
                </div>
              </div>
            ); })}
            <div className="text-[10px] text-gray-400 text-center mt-1 mb-2">
              {Math.round(REFRESH_MS / 1000)}초마다 자동 갱신
            </div>
          </div>
        );
      })()}

      {settingsOpen && (
        <SettingsModal savedMsg={savedMsg} setSavedMsg={setSavedMsg}
                       onClose={() => setSettingsOpen(false)}
                       groups={Array.from(new Set(
                         holdings.map(h => normalizeAccount(h.account)).filter(a => a && a !== "관심ETF")
                       )).sort()} />
      )}

      {/* 종목 검색 / 추가 */}
      <SearchDialog
        isOpen={searchOpen}
        onClose={() => { setSearchOpen(false); setSearchInitQuery(""); }}
        initialQuery={searchInitQuery}
        onAdded={() => {
          void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
          void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
        }} />


      {/* 기능 요청 / 건의사항 — Padlet 임베드 */}
      <FeedbackDialog isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} />

      {/* 후원 — PC 와 동일한 모달 (설명 + QR + 직접 열기) */}
      <DonateDialog isOpen={donateOpen} onClose={() => setDonateOpen(false)} />

      {etfReverseDialog && (
        <EtfReverseDialog ticker={etfReverseDialog.ticker} name={etfReverseDialog.name}
                          onClose={() => setEtfReverseDialog(null)}
                          onOpenEtfComposition={(code, n) => {
                            // 목록은 닫지 않는다 — 구성 창을 닫으면 보던 목록으로 돌아온다(구성 창이 아래에 그려져 위로 뜬다)
                            setEtfDialog({ ticker: code, name: n });
                          }}
                          onRequestAdd={q => {
                            setEtfReverseDialog(null);
                            setSearchInitQuery(q); setSearchOpen(true);
                          }} />
      )}

      {etfDialog && (
        <EtfCompositionDialog isOpen={true}
                              ticker={etfDialog.ticker} etfName={etfDialog.name}
                              onClose={() => setEtfDialog(null)}
                              onRequestSearch={(q) => {
                                // ETF 구성 창은 닫지 않고 검색만 위에 띄움 (z-[60] > ETF z-50)
                                setSearchInitQuery(q);
                                setSearchOpen(true);
                              }} />
      )}

      {/* 보유 편집 (매수 / 매도 / 직접수정 / 삭제) */}
      <EditHoldingDialog
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        stock={editing}
        curPrice={editing ? groupPriceMap.get(editing.ticker)?.price : undefined}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
          void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
        }} />

      {editAllStock && (
        <MyStockEditDialog
          ticker={editAllStock.ticker}
          name={editAllStock.name}
          onClose={() => setEditAllStock(null)}
          onChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
            void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
          }} />
      )}

      {/* 자동 동기화 충돌 — 양쪽 다 바뀌었을 때만 뜬다 */}
      <SyncConflictBar onChanged={() => {
        void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
        void queryClient.invalidateQueries({ queryKey: ["m-group-prices"] });
      }} />

      {/* 메모 편집 */}
      <MemoDialog
        isOpen={!!memoTicker}
        onClose={() => setMemoTicker(null)}
        ticker={memoTicker}
        stockName={memoTicker
          ? holdings.find(h => h.ticker === memoTicker)?.name
          : undefined}
        curPrice={memoTicker ? groupPriceMap.get(memoTicker)?.price : undefined}
        avgPrice={memoTicker
          ? (() => {
              const h = holdings.find(s => s.ticker === memoTicker && s.shares > 0);
              return h?.avg_price;
            })()
          : undefined}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["m-memos"] });
        }} />

      {/* 첫 접속 안내 팝업 — 전용 프록시 미설정 시 자동 표시. 첫 방문은 사용법 닫은 뒤 노출 */}
      <OnboardingDialog onOpenSettings={() => setSettingsOpen(true)} onDone={onboardDone} />

      {/* 시장 매매동향 모달 — KOSPI/KOSDAQ 카드 📊 클릭 시 */}
      {marketFlowFor && (
        <MarketFlowModal
          isOpen={true}
          indexKey={marketFlowFor}
          onClose={() => setMarketFlowFor(null)}
        />
      )}

      <GuideTour mobile />
      <CompareHost />
      <TilePopupHost />
      <ForeignStockInfoHost />

      {/* 기업가치 모달 — 📊 버튼으로 호출 */}
      {valuationTicker && (() => {
        const s = groupHoldingsUnsorted.find(h => h.ticker === valuationTicker);
        const nm = s?.name ?? valuationName ?? valuationTicker;
        return (
          <ValuationModal
            isOpen={true}
            onClose={() => { setValuationTicker(null); setValuationName(null); setValuationSec(undefined); }}
            initialSection={valuationSec ?? "live"}   // 첫 화면 = 실시간(사용자 요청 2026-10-23)
            ticker={valuationTicker}
            name={nm}
            curPrice={groupPriceMap.get(valuationTicker)?.price}
            todayBar={(() => { const p = groupPriceMap.get(valuationTicker); return p ? { open: p.open, high: p.high, low: p.low } : undefined; })()}
            myAvgPrice={s && s.shares > 0 ? s.avg_price : undefined}
            entryPrice={memos?.get(valuationTicker)?.entryPrice}
            onRequestSearch={(q) => { setSearchInitQuery(q); setSearchOpen(true); }}
          />
        );
      })()}

      {/* 그룹 탭 길게 누르기 — 액션 시트 */}
      {tabMenu && (
        <div className="fixed inset-0 z-40 flex items-end justify-center
                         bg-black/40 animate-fade-in"
             onClick={() => setTabMenu(null)}>
          <div className="bg-white rounded-t-xl w-full max-w-md
                           shadow-xl pb-safe"
               onClick={e => e.stopPropagation()}>
            <div className="px-4 py-3 border-b">
              <div className="text-xs text-gray-500">그룹</div>
              <div className="text-base font-bold text-gray-800 truncate">
                📁 {tabMenu.label}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const oldKey = tabMenu.key;
                const oldLabel = tabMenu.label;
                setTabMenu(null);
                const next = await appPrompt(`"${oldLabel}" → 새 이름:`, oldLabel);
                if (next == null) return;
                const trimmed = next.trim();
                if (!trimmed || trimmed === oldKey) return;
                await renameGroup(oldKey, trimmed);
                if (activeTab === oldKey) setActiveTab(trimmed);
                void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
              }}
              className="w-full px-4 py-3.5 text-left text-sm
                         hover:bg-gray-50 border-b flex items-center gap-3">
              <Settings size={18} strokeWidth={2.2} className="text-slate-700" />
              <span>이름 변경</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const k = tabMenu.key;
                const l = tabMenu.label;
                setTabMenu(null);
                if (!(await appConfirm(
                  `"${l}" 그룹의 모든 항목을 삭제할까요?\n(되돌릴 수 없음)`
                ))) return;
                if (isLinkedGroup(k)) { window.alert("토스 연동 그룹은 삭제할 수 없습니다 — PC 앱 설정에서 연동 해제 후"); return; }
                await deleteGroup(k);
                if (activeTab === k) setActiveTab(KR_KEY);
                void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
              }}
              className="w-full px-4 py-3.5 text-left text-sm
                         hover:bg-rose-50 text-rose-600 font-medium
                         border-b flex items-center gap-3">
              <span className="text-lg">🗑</span>
              <span>그룹 삭제</span>
            </button>
            <button
              type="button"
              onClick={() => setTabMenu(null)}
              className="w-full px-4 py-3.5 text-center text-sm text-gray-500">
              취소
            </button>
          </div>
        </div>
      )}

      {/* 하단 고정 지수 티커바 — PC(App)와 동일 컴포넌트. 합계바는 이 높이만큼 위로 올라간다 */}
    </div>
  );
}

interface SettingsModalProps {
  savedMsg: string;
  setSavedMsg: (v: string) => void;
  onClose: () => void;
  groups: string[];   // 폴더 관리용 사용자 그룹 목록
}

function SettingsModal({
  savedMsg, setSavedMsg, onClose, groups: mgmtGroups,
}: SettingsModalProps) {
  const downOnBackdropRef = useRef(false);
  const queryClient = useQueryClient();
  const nightBg = useNightBg();   // 헤더 🌙 와 같은 값
  const [busy, setBusy] = useState(false);
  const [dataMsg, setDataMsg] = useState("");
  const [proxies, setProxies] = useState<PersonalProxy[]>(() => getPersonalProxies());
  const [usage, setUsage] = useState<Record<string, ProxyUsage | "unsupported" | "loading">>({});
  const [folderDraft, setFolderDraft] = useState<GroupFolder[]>([]);
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>(getLastSettingsTab());
  const pickSettingsTab = (t: SettingsTabKey) => { setSettingsTab(t); setLastSettingsTab(t); };
  const [newFolderName, setNewFolderName] = useState("");
  const [pollMs, setPollMs] = useState(getPersonalPollMs());
  const extReady = useExtensionProxyReady();
  const [syncStateLocal, setSyncStateLocal] = useState(getSyncState());
  const [syncBusyLocal, setSyncBusyLocal] = useState(false);
  const [syncBusyMsgLocal, setSyncBusyMsgLocal] = useState("");
  const [lastSyncedAtLocal, setLastSyncedAtLocal] = useState<string | null>(getLastSyncedAt());

  // 모달 열릴 때 현재 데이터 export 해서 textarea 채움
  // + 토큰 만료 감지 시 자동 logout
  useEffect(() => {
    void (async () => {
      setFolderDraft(getGroupFolders());
      const data = await exportAll();
      setDataMsg(`현재: 종목 ${data.holdings.length}건`);

      // 로그인 상태 검증 → 진짜 만료 시 자동 logout (설정 안에서만 표시)
      const initial = getSyncState();
      if (initial === "unconfigured") return;
      if (isSignedIn()) {
        void tryRestoreSession();   // 백그라운드 silent refresh
        return;
      }
      if (!wasSignedIn()) return;
      const token = await getAccessToken();
      if (!token) {
        await disableSync();
        setSyncStateLocal("unconfigured");
        setLastSyncedAtLocal(null);
        setDataMsg("ℹ️ 로그인이 만료되어 자동 로그아웃 — 다시 로그인해 주세요");
      }
    })();
  }, []);

  const handlePollChange = (ms: number) => {
    setPollMs(ms);
    setPersonalPollMs(ms);
    setSavedMsg(ms === 0
      ? "✅ 수동 모드 — 자동 갱신 끔 (갱신 버튼/탭 진입 시). 새로고침 후 적용"
      : `✅ 폴링 주기 ${ms / 1000}초 적용 — 새로고침 후 적용`);
    setTimeout(() => setSavedMsg(""), 2500);
  };

  const updateProxy = (i: number, patch: Partial<PersonalProxy>) =>
    setProxies(ps => ps.map((p, idx) => idx === i ? { ...p, ...patch } : p));
  const removeProxy = (i: number) => setProxies(ps => ps.filter((_, idx) => idx !== i));
  const addProxy = () => setProxies(ps => [...ps, { url: "", enabled: true }]);
  const hasEnabledProxy = proxies.some(p => p.enabled && p.url.trim() !== "");
  // 5·10초 빠른 폴링 허용 조건 — 공개 인프라를 안 쓰는 경우(전용 프록시 또는 확장).
  //   확장은 브라우저가 직접 요청하므로 워커 호출 한도가 아예 없다.
  //   (확장은 크롬 안드로이드에서 안 되지만, 이 뷰는 좁은 데스크톱 창에서도 뜬다)
  // 앱은 네이티브가 직접 부르므로(CORS 없음) 공개 인프라를 아예 안 쓴다 → 빠른 폴링 허용.
  const nativeApp = isNativeApp();
  const fastPollAllowed = hasEnabledProxy || extReady || nativeApp;

  // 앱 버전 / 최신 릴리스 — 설정을 열 때 1회. 실패하면 조용히 숨긴다(없어도 동작에 지장 없음).
  const [appVer, setAppVer] = useState<string | null>(null);
  const [latest, setLatest] = useState<LatestRelease | null>(null);
  useEffect(() => {
    void getInstalledAppVersion().then(setAppVer);
    void fetchLatestRelease().then(setLatest);
  }, []);
  const appOutdated = !!appVer && !!latest && compareVersion(appVer, latest.version) < 0;

  const refreshUsage = (list: PersonalProxy[]) => {
    for (const p of list) {
      const url = p.url.trim().replace(/\/+$/, "");
      if (!p.enabled || !url) continue;
      setUsage(u => ({ ...u, [url]: "loading" }));
      void fetchProxyUsage(url).then(r => setUsage(u => ({ ...u, [url]: r ?? "unsupported" })));
    }
  };
  // 모달 열릴 때 1회 사용량 조회
  useEffect(() => { refreshUsage(getPersonalProxies()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const saveProxies = () => {
    for (const p of proxies) {
      const v = p.url.trim();
      if (!v) continue;
      try {
        const u = new URL(v);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("proto");
      } catch {
        alert(`❌ 잘못된 URL 형식\n입력: ${v}`);
        return;
      }
    }
    const cleaned = proxies
      .map(p => ({ url: p.url.trim().replace(/\/+$/, ""), enabled: !!p.enabled }))
      .filter(p => p.url);
    setPersonalProxies(cleaned);
    const n = cleaned.filter(p => p.enabled).length;
    setSavedMsg(n === 0 ? "✅ 공개 4-way 사용" : `✅ 전용 프록시 ${n}개 적용${n > 1 ? " (랜덤 분산)" : ""}`);
    onClose();
    location.reload();
  };

  // 파일로 저장 — 현재 데이터를 .json 다운로드
  const handleDownloadFile = async () => {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `portfolio_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDataMsg("💾 파일로 저장됨");
  };

  // 파일에서 불러오기 — 파싱 → 확인 → 전체 덮어쓰기
  const handleLoadFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      let parsed;
      try { parsed = detectPortfolioJson(await f.text()); }
      catch { window.alert("❌ 파일 읽기 실패"); return; }
      if (!parsed || parsed.kind === "error") {
        window.alert(`❌ 불러올 수 없는 파일입니다\n${parsed?.kind === "error" ? parsed.error : ""}`);
        return;
      }
      if (!(await appConfirm(
        "이 파일로 덮어쓸까요?\n현재 보유·예수금·그룹·폴더·탭 등 모든 데이터/설정이 교체됩니다."
      ))) return;
      setBusy(true);
      try {
        if (parsed.kind === "holdings" || parsed.kind === "combined") await replaceAllHoldings(parsed.stocks);
        if (parsed.kind === "peaks" || parsed.kind === "combined") await replaceAllPeaks(parsed.peaks);
        if (parsed.kind === "holdings" || parsed.kind === "combined") {
          applyImportedSettings(parsed.settings);
          if (parsed.memos) await replaceAllMemos(parsed.memos);
          if (parsed.trades) await replaceAllTrades(parsed.trades);
        }
        onClose();
        location.reload();
      } catch (e) {
        window.alert(`❌ 적용 실패: ${e instanceof Error ? e.message : ""}`);
        setBusy(false);
      }
    };
    input.click();
  };

  // 폴더 관리 — 즉시 저장
  const persistFolders = (next: GroupFolder[]) => {
    setFolderDraft(next);
    setGroupFolders(next);
  };
  const addFolder = () => {
    const n = newFolderName.trim();
    if (!n || folderDraft.some(f => f.name === n)) return;
    persistFolders([...folderDraft, { name: n, groups: [] }]);
    setNewFolderName("");
  };


  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center
                     justify-center bg-black/40 p-3"
         onMouseDown={e => { downOnBackdropRef.current = e.target === e.currentTarget; }}
         onClick={e => {
           if (e.target === e.currentTarget && downOnBackdropRef.current) onClose();
         }}>
      <div className="relative bg-white rounded-lg shadow-xl w-full max-w-sm
                       max-h-[90vh] flex flex-col">
        {/* 진행 중 오버레이 — 업로드/다운로드/로그인 */}
        {syncBusyLocal && syncBusyMsgLocal && (
          <div className="absolute inset-0 z-10 bg-white/80 backdrop-blur-sm
                          rounded-lg flex items-center justify-center">
            <div className="bg-white border border-gray-200 rounded-lg shadow-lg
                            px-5 py-3 flex items-center gap-3">
              <span className="inline-block w-5 h-5 border-2 border-blue-500
                               border-t-transparent rounded-full animate-spin" />
              <span className="text-sm font-medium text-gray-800">
                {syncBusyMsgLocal}
              </span>
            </div>
          </div>
        )}
        <header className="px-4 py-3 border-b bg-gray-50 flex items-center gap-2">
          <h2 className="text-base font-bold">⚙️ 설정</h2>
          {/* 지금 화면이 어느 빌드인지 — 앱은 배포된 웹을 원격으로 불러오므로(server.url)
              "웹을 배포했는데 앱에 반영됐나?" 를 눈으로 확인할 방법이 필요하다. */}
          <span className="text-[10px] text-gray-400 tabular-nums whitespace-nowrap"
                title={`실행 중인 빌드\ncommit ${__COMMIT_HASH__}\nbuild ${__BUILD_TIME__}`}>
            {__COMMIT_HASH__}
          </span>
          {/* 개발이력 — GitHub commit 로그 (외부 링크: 새 탭). 헤더 우측 border 박스 */}
          <a href="https://github.com/hanjungwoo3/portfolio-web/commits/main/"
             target="_blank" rel="noopener noreferrer"
             className="ml-auto inline-flex items-center gap-1 px-2 py-1
                        border border-blue-200 rounded
                        text-[10px] text-blue-700 bg-blue-50/50 whitespace-nowrap">
            GitHub 변경/수정 commit 목록 <span className="text-[9px]">↗</span>
          </a>
          <button onClick={onClose}
                  className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </header>
        <SettingsTabBar tab={settingsTab} onChange={pickSettingsTab} compact />
        <div className="px-4 py-3 space-y-4 overflow-y-auto flex-1">

          {settingsTab === "sync" && (<>
          {/* 0) Google Drive 동기화 */}
          <div className="border border-gray-200 rounded p-3 bg-emerald-50/40 space-y-1.5">
            <div className="text-xs font-bold text-gray-700">
              💾 Google Drive 동기화
            </div>
            <div className="text-[11px] text-gray-500 leading-relaxed">
              내 드라이브에 저장하고 다른 기기에서 불러와 공유합니다.
            </div>
            {syncStateLocal === "unconfigured" && (
              <button disabled={syncBusyLocal}
                onClick={async () => {
                  setSyncBusyLocal(true);
                  setSyncBusyMsgLocal("Google 로그인 중...");
                  setDataMsg("Google 로그인 중...");
                  try {
                    await enableSync();
                    setSyncStateLocal("off");
                    setSyncBusyMsgLocal("Drive 데이터 확인 중...");
                    const downloaded = await downloadFromDrive();
                    if (downloaded) {
                      void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
                      setDataMsg("✅ Drive 에서 불러옴 (자동 sync OFF)");
                    } else {
                      setSyncBusyMsgLocal("첫 저장 중...");
                      await uploadToDrive();
                      setDataMsg("✅ 첫 저장 (자동 sync OFF)");
                    }
                    setLastSyncedAtLocal(getLastSyncedAt());
                  } catch (e) {
                    setDataMsg(`⚠️ ${(e as Error).message}`);
                  } finally { setSyncBusyLocal(false); setSyncBusyMsgLocal(""); }
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700
                           disabled:opacity-50 text-white text-xs rounded">
                🔐 Google 로그인
              </button>
            )}
            {(syncStateLocal === "on" || syncStateLocal === "off") && (
              <div className="space-y-1.5">
                {/* ── 자동 동기화 스위치 (PC 설정과 같은 동작) ──────────────
                    켜면 변경은 알아서 올라가고, 다른 기기 변경은 앱을 다시 볼 때 내려온다.
                    양쪽이 다 바뀐 경우에만 배너로 물어본다. */}
                <label className={`flex items-start gap-2 rounded border px-2 py-1.5
                                   ${syncStateLocal === "on" ? "border-emerald-300 bg-emerald-50"
                                                             : "border-gray-200 bg-white"}
                                   ${syncBusyLocal ? "opacity-50 pointer-events-none" : ""}`}>
                  <input type="checkbox" className="mt-0.5" checked={syncStateLocal === "on"}
                         disabled={syncBusyLocal}
                         onChange={async e => {
                           if (!e.target.checked) { pauseSync(); setSyncStateLocal("off"); return; }
                           setSyncBusyLocal(true);
                           setSyncBusyMsgLocal("Drive 와 맞추는 중...");
                           try {
                             resumeSync();
                             const r = await reconcileOnEnable();
                             setSyncStateLocal("on");
                             setLastSyncedAtLocal(getLastSyncedAt());
                             setDataMsg(r === "skip" ? "🔐 로그인이 필요합니다"
                                      : r === "conflict" ? "⚠️ 이 기기와 Drive 가 다릅니다 — 배너에서 골라주세요"
                                      : "✅ 자동 동기화 켜짐");
                           } catch (err) {
                             pauseSync(); setSyncStateLocal("off");
                             setDataMsg(`⚠️ ${(err as Error).message}`);
                           } finally { setSyncBusyLocal(false); setSyncBusyMsgLocal(""); }
                         }} />
                  <span className="text-[11px] leading-snug">
                    <b className="text-gray-700">자동 동기화</b>
                    <span className="text-gray-500">
                      {" "}— 변경하면 알아서 올리고, 다른 기기에서 바꾼 건 앱을 다시 볼 때 받아옵니다.
                    </span>
                  </span>
                </label>
                {lastSyncedAtLocal && (
                  <div className="text-[11px] text-gray-500">
                    마지막 동기화: {new Date(lastSyncedAtLocal).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  </div>
                )}
                <div className="flex gap-1 flex-wrap">
                  <button disabled={syncBusyLocal}
                    onClick={async () => {
                      setSyncBusyLocal(true);
                      setSyncBusyMsgLocal("Drive 에 저장 중...");
                      try { await uploadToDrive(); setLastSyncedAtLocal(getLastSyncedAt()); setDataMsg("✅ 저장됨"); }
                      catch (e) {
                        const msg = (e as Error).message;
                        // 토큰 만료 / 미로그인 — 자동 redirect 없이 로그아웃 상태로
                        if (/Not signed in|401|invalid.?token/i.test(msg)) {
                          await disableSync();
                          setSyncStateLocal("unconfigured");
                          setLastSyncedAtLocal(null);
                          setDataMsg("ℹ️ 로그인이 만료되어 자동 로그아웃 — 다시 로그인해 주세요");
                          return;
                        }
                        setDataMsg(`⚠️ ${msg}`);
                      }
                      finally { setSyncBusyLocal(false); setSyncBusyMsgLocal(""); }
                    }}
                    className="px-2 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs rounded">
                    ↑ 저장하기
                  </button>
                  <button disabled={syncBusyLocal}
                    onClick={async () => {
                      if (!(await appConfirm("Drive 의 데이터로 덮어쓸까요?"))) return;
                      setSyncBusyLocal(true);
                      setSyncBusyMsgLocal("Drive 에서 불러오는 중...");
                      try {
                        const ok = await downloadFromDrive();
                        if (ok) {
                          void queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
                          setLastSyncedAtLocal(getLastSyncedAt());
                          setDataMsg("✅ 불러옴");
                        } else { setDataMsg("⚠️ Drive 데이터 없음"); }
                      } catch (e) {
                        const msg = (e as Error).message;
                        if (/Not signed in|401|invalid.?token/i.test(msg)) {
                          await disableSync();
                          setSyncStateLocal("unconfigured");
                          setLastSyncedAtLocal(null);
                          setDataMsg("ℹ️ 로그인이 만료되어 자동 로그아웃 — 다시 로그인해 주세요");
                          return;
                        }
                        setDataMsg(`⚠️ ${msg}`);
                      }
                      finally { setSyncBusyLocal(false); setSyncBusyMsgLocal(""); }
                    }}
                    className="px-2 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs rounded">
                    ↓ 가져오기
                  </button>
                  <button disabled={syncBusyLocal}
                    onClick={async () => {
                      if (!(await appConfirm("로그아웃?"))) return;
                      setSyncBusyLocal(true);
                      try { await disableSync(); setSyncStateLocal("unconfigured"); setLastSyncedAtLocal(null); }
                      finally { setSyncBusyLocal(false); }
                    }}
                    className="px-2 py-1 bg-rose-100 text-rose-700 text-xs rounded ml-auto">🚪 로그아웃</button>
                </div>
                {/* 덮어쓰기 사고 복구 — Drive 가 보관한 이전 버전 (PC 설정과 같은 패널) */}
                <DriveRestorePanel onRestored={() => window.location.reload()} />
              </div>
            )}
          </div>

          {/* 파일 백업 — GD 아래 (PC 동일 위치) */}
          <div className="border border-gray-200 rounded p-3 space-y-2">
            <label className="text-xs font-bold text-gray-700 block">📁 파일 백업 (전체 데이터·설정)</label>
            <div className="flex gap-1.5">
              <button onClick={() => void handleDownloadFile()}
                      className="flex-1 px-2 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs rounded">
                💾 파일로 저장
              </button>
              <button onClick={handleLoadFile} disabled={busy}
                      className="flex-1 px-2 py-1.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-40
                                 text-gray-700 text-xs rounded">
                📂 파일 가져오기
              </button>
            </div>
            <p className="text-[10px] text-gray-500">{dataMsg || "보유·예수금·그룹·폴더·탭 등 .json 백업/복원 (가져오기 = 전체 덮어쓰기)"}</p>
          </div>

          </>)}

          {settingsTab === "proxy" && (<>
          {/* 앱이면 프록시가 필요 없다 — 확장과 같은 자리에서 같은 방식으로 알린다 */}
          {nativeApp && (
            <div className="border border-emerald-300 rounded p-3 bg-emerald-50 space-y-1">
              <div className="text-xs font-bold text-emerald-800">📱 앱이 직접 연결 중 — 프록시 불필요</div>
              <p className="text-[11px] text-emerald-700 leading-relaxed">
                브라우저에서 프록시가 필요한 이유는 CORS 입니다. 앱은 네이티브로 직접 받아오므로
                프록시 서버가 필요 없고, 호출 한도도 남의 IP 공유도 없습니다. 5·10초 갱신도 열립니다.
              </p>
              <p className="text-[11px] text-emerald-600">
                아래 전용 프록시는 <b>비워 두셔도 됩니다</b> — 앱이 야후 crumb 까지 직접 처리하므로
                평소에는 쓰이지 않습니다.
              </p>
              {/* 앱 버전 — 최신이면 확인만, 낡았으면 받는 곳까지 */}
              <div className="pt-1 border-t border-emerald-200 text-[11px]">
                {appVer && <span className="text-emerald-800">앱 버전 <b>v{appVer}</b></span>}
                {appVer && latest && (
                  appOutdated
                    ? <span className="text-amber-700">
                        {" "}· 새 버전 <b>v{latest.version}</b> 있음{" "}
                        <button onClick={() => { void openApkDownload(latest.apkUrl ?? APK_DOWNLOAD_URL); }}
                                className="underline font-bold">APK 받기 ↗</button>
                      </span>
                    : <span className="text-emerald-600"> · 최신입니다</span>
                )}
                {appVer && !latest && <span className="text-gray-500"> · 배포된 APK 릴리스 없음</span>}
              </div>
            </div>
          )}

          {/* 브라우저로 보는 중이면 앱 설치 안내 — 안드로이드에서 프록시 없이 쓰는 유일한 길 */}
          {!nativeApp && (
            <div className="border border-gray-200 rounded p-3 bg-gray-50 space-y-1">
              <div className="text-xs font-bold text-gray-700">📱 안드로이드 앱 (APK)</div>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                앱으로 쓰면 프록시가 필요 없습니다 — 네이티브로 직접 받아오므로 호출 한도도,
                남의 IP 공유도 없고 5·10초 갱신이 열립니다. 안드로이드 크롬은 확장을 지원하지 않아
                모바일에선 이 방법뿐입니다.
              </p>
              {/* APK 자산이 실제로 있을 때만 링크를 건다.
                  없는데 릴리스 목록으로 보내면 확장(zip) 릴리스가 보여서 엉뚱한 걸 받게 된다. */}
              {latest?.apkUrl ? (<>
                {/* target="_blank" 를 쓰면 크롬이 빈 탭을 열었다 닫아버려 다운로드가 시작되지 않는다.
                    APK 를 gh-pages(같은 출처)에 두면서 download 속성이 실제로 먹으므로 그걸 쓴다.
                    (download 는 동일 출처에서만 동작 — GitHub 릴리스로 폴백되면 그냥 이동한다) */}
                <a href={latest.apkUrl} download
                   className="text-[11px] text-blue-600 underline block font-bold">
                  ⬇️ APK 내려받기 (v{latest.version})
                </a>
                <p className="text-[10px] text-gray-400">
                  플레이스토어가 아니라 직접 설치라 "출처를 알 수 없는 앱" 허용이 필요합니다. iOS 는 미지원.
                </p>
              </>) : (
                <p className="text-[11px] text-gray-400">
                  아직 배포된 APK 가 없습니다 — 준비되면 여기에 다운로드 링크가 표시됩니다.{" "}
                  <a href={RELEASE_PAGE} target="_blank" rel="noopener noreferrer"
                     className="text-gray-500 underline">릴리스 목록 ↗</a>
                </p>
              )}
            </div>
          )}

          </>)}

          {settingsTab === "broker" && (<>
          {/* 증권사 연결 — 휴대폰에선 안내만(연결은 PC 데스크톱 앱) */}
          <BrokerLinkSection compact />
          <KisLinkSection compact />
          </>)}

          {/* 1) 전용 프록시 — 여러 개 가능 */}
          {/* 폴링 주기·호출 수는 프록시·앱 탭으로(PC 와 같게, 사용자 2026-11-19) */}
          {settingsTab === "proxy" && (
          <div className="border border-gray-200 rounded p-3 bg-blue-50/30 space-y-1">
            {/* 폴링 주기 — 공개는 5분·수동만. 그보다 빠른 건 전용 전송일 때만 enabled */}
            <div className="flex items-center gap-1 mt-2 flex-wrap">
              <span className={`text-[11px] ${fastPollAllowed ? "text-gray-700" : "text-gray-400"}`}>
                폴링 주기:
              </span>
              {POLL_OPTIONS.map(ms => {
                const active = pollMs === ms;
                // 수동(0)·공개 허용 주기(30초 이상=30/60초)는 프록시 무관 선택 가능.
                const enabled = ms === 0 || ms >= PUBLIC_MIN_POLL_MS ? true : fastPollAllowed;
                return (
                  <button key={ms}
                          onClick={() => handlePollChange(ms)}
                          disabled={!enabled}
                          className={`px-2 py-0.5 text-[11px] rounded border transition
                                      ${active
                                        ? "bg-blue-600 text-white border-blue-700 font-bold"
                                        : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}
                                      ${!enabled ? "opacity-40 cursor-not-allowed" : ""}`}>
                    {pollLabel(ms)}
                  </button>
                );
              })}
              {!fastPollAllowed && (
                <span className="text-[10px] text-gray-400 w-full mt-0.5">
                  (공개는 5분 고정 — 무료 워커 한도 보호. 더 빠르게는 확장·앱·개인 프록시)
                </span>
              )}
            </div>

            {/* 이 브라우저 호출량 — 일자별 (cache 히트 제외) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-gray-600">
              <span className="text-gray-500">이 브라우저 호출</span>
              <span className="tabular-nums">
                오늘 <b className="text-gray-800">{getTodayProxyCalls().toLocaleString()}</b>회
              </span>
              <span className="tabular-nums">
                최근 7일 <b className="text-gray-800">{getRecentProxyCalls(7).toLocaleString()}</b>회
              </span>
            </div>

          </div>)}
          {settingsTab === "proxy" && (
          <div className="border border-gray-200 rounded p-3 bg-blue-50/30 space-y-1">
            <label className="text-xs font-bold text-gray-700 block">
              🔧 내 전용 프록시 (여러 개 가능){nativeApp && " — 예비"}
            </label>
            <p className="text-[11px] text-gray-500">
              {nativeApp
                ? "앱에서는 평소 쓰이지 않습니다. 네이티브로 못 받는 요청이 있을 때만 예비 경로로 씁니다."
                : "없으면 공개 4-way. 본인 worker URL 등록 시 본인만 사용. 여러 개 등록·각각 켜고 끄기 가능, 켜진 게 여러 개면 요청마다 랜덤 분산."}
            </p>
            <a href="https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/DEPLOY-USER.md"
               target="_blank" rel="noopener noreferrer"
               className="text-[11px] text-blue-600 underline block">
              📖 배포 가이드 보기
            </a>
            <div className="space-y-1.5">
              {!nativeApp && extReady && proxies.length > 0 && <ProxyFallbackNote via="확장" anyEnabled={proxies.some(p => p.enabled)} />}
              {proxies.length === 0 && (
                <div className="text-[11px] text-gray-400 py-1">등록된 전용 프록시 없음 — 공개 4-way 사용 중</div>
              )}
              {proxies.map((p, i) => {
                const url = p.url.trim().replace(/\/+$/, "");
                const u = p.enabled && url ? usage[url] : undefined;
                return (
                  <div key={i} className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <input type="checkbox" checked={p.enabled}
                             onChange={e => updateProxy(i, { enabled: e.target.checked })}
                             className="shrink-0 w-4 h-4 accent-blue-600" />
                      <input type="text" value={p.url}
                             onChange={e => updateProxy(i, { url: e.target.value })}
                             placeholder="https://your-proxy.workers.dev"
                             className={`flex-1 border rounded px-2 py-1.5 text-xs font-mono
                                         focus:outline-none focus:border-blue-500
                                         ${p.enabled ? "" : "opacity-50 line-through"}`} />
                      <button onClick={() => removeProxy(i)} title="삭제"
                              className="shrink-0 px-1.5 py-1 text-gray-400 hover:text-rose-600 text-sm">✕</button>
                    </div>
                    <ProxyDownNote url={url} enabled={p.enabled} />
                    {u && u !== "loading" && (
                      u === "unsupported" ? (
                        <div className="text-[10px] text-amber-600 pl-6">
                          사용량 표시하려면 워커 업데이트 필요(/usage).&nbsp;
                          <a href="https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/PROXY-USAGE.md"
                             target="_blank" rel="noopener noreferrer" className="underline">가이드 ↗</a>
                        </div>
                      ) : (() => {
                        const pct = u.limit > 0 ? Math.min(100, (u.requests / u.limit) * 100) : 0;
                        return (
                          <div className="pl-6 flex items-center gap-1.5">
                            <span className="text-[10px] text-gray-600 tabular-nums shrink-0">
                              오늘 {u.requests.toLocaleString()} / {u.limit.toLocaleString()}
                            </span>
                            <span className="flex-1 h-1 bg-gray-200 rounded overflow-hidden">
                              <span className={`block h-full ${pct > 90 ? "bg-rose-500" : pct > 70 ? "bg-amber-500" : "bg-emerald-500"}`}
                                    style={{ width: `${pct}%` }} />
                            </span>
                            <span className="text-[9px] text-gray-400 shrink-0" title="00:00 UTC = 09:00 KST 리셋">09시 리셋</span>
                          </div>
                        );
                      })()
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2">
              <button onClick={addProxy}
                      className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs
                                 rounded border border-gray-200">
                ➕ 프록시 추가
              </button>
              <button onClick={saveProxies}
                      className="ml-auto px-3 py-1.5 bg-blue-600 hover:bg-blue-700
                                 text-white text-sm rounded font-medium">
                저장
              </button>
            </div>
            {savedMsg && (
              <p className="text-[11px] text-emerald-700">{savedMsg}</p>
            )}

          </div>)}

          {settingsTab === "general" && (
          <div className="border border-gray-200 rounded p-3 bg-blue-50/30 space-y-1">
            {/* 장 마감 종목 흐리게 표시 */}
            <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
              <input type="checkbox" defaultChecked={getDimSleepingEnabled()}
                     onChange={e => {
                       setDimSleepingEnabled(e.target.checked);
                       setSavedMsg(`✅ 장 마감 흐리게: ${e.target.checked ? "ON" : "OFF"}`);
                       setTimeout(() => setSavedMsg(""), 2000);
                     }}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  장 마감 시 종목 흐리게 표시
                </span>
                <span className="text-[10px] text-gray-500">
                  마지막 체결로부터 시간이 지난 종목이나 정규장 외 시간에
                  카드를 60% 투명도로 표시합니다. 끄면 항상 또렷하게 보입니다.
                </span>
              </span>
            </label>

            {/* 야간 배경 — 카드 바깥만 어둡게(카드는 흐림 기능 그대로) */}
            <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
              <input type="checkbox" checked={nightBg}
                     onChange={e => {
                       setNightBg(e.target.checked);
                       setSavedMsg(`✅ 야간 배경: ${e.target.checked ? "ON" : "OFF"}`);
                       setTimeout(() => setSavedMsg(""), 2000);
                     }}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  🌙 야간 배경 (카드 바깥만 어둡게)
                </span>
                <span className="text-[10px] text-gray-500">
                  페이지 바탕과 그룹 상자만 어둡게 합니다. 카드는 그대로 — 장 마감으로 흐려진 카드는
                  어두운 바탕에 가라앉고 열린 시장 카드만 밝게 보입니다.
                </span>
              </span>
            </label>

            {/* 전체 화면 — 안드로이드 앱만. 위아래 시스템 막대를 숨긴다(야간에 막대가 너무 밝다, 사용자 요청 2026-10-25) */}
            {isNativeApp() && (
              <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
                <input type="checkbox" defaultChecked={getAppFullscreen()}
                       onChange={e => {
                         setAppFullscreen(e.target.checked);
                         setSavedMsg(`✅ 전체 화면: ${e.target.checked ? "ON" : "OFF"}`);
                         setTimeout(() => setSavedMsg(""), 2000);
                       }}
                       className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
                <span className="flex-1">
                  <span className="text-[11px] text-gray-700 font-medium block">📱 전체 화면 (위아래 막대 숨김)</span>
                  <span className="text-[10px] text-gray-500">
                    시계·배터리 줄과 아래 버튼 줄을 숨깁니다. 화면 위·아래 끝을 쓸어내리면 잠깐 나타납니다.
                  </span>
                </span>
              </label>
            )}

            {/* 코스피/코스닥 분리 보기 */}
            <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
              <input type="checkbox" defaultChecked={getMarketSplit()}
                     onChange={e => {
                       setMarketSplit(e.target.checked);
                       setSavedMsg(`✅ 시장 분리 보기: ${e.target.checked ? "ON" : "OFF"}`);
                       setTimeout(() => setSavedMsg(""), 2000);
                     }}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  코스피 / 코스닥 분리 보기
                </span>
                <span className="text-[10px] text-gray-500">
                  ON: 보유 종목을 코스피·코스닥·ETF·기타(미국상장 등)로 나눠 보여주고
                  상단 점프바로 각 섹션으로 이동합니다. 끄면 한 목록으로 봅니다.
                </span>
              </span>
            </label>

            {/* 시스템 탭 표시/숨김 — 지수/반도체/내주식.
                모달 닫힐 때 groupTabs useMemo 재계산되어 반영됨. */}
            <div className="mt-3 pt-2 border-t border-gray-200">
              <div className="text-[11px] text-gray-700 font-medium mb-1.5">
                상단 탭 표시
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {/* 목록은 lib/tabVisibility 의 TAB_VIS_ITEMS 하나 — PC 설정과 같은 배열이다 */}
                {TAB_VIS_ITEMS.map(({ key, label, sep }) => ({
                  key, label,
                  icon: key === "semiCheck"
                    ? <Cpu size={12} strokeWidth={2.2} className="text-slate-600" />
                    : null as ReactNode | null,
                  cls: sep ? "pl-3 ml-1 border-l border-gray-200" : "",
                })).map(({ key, label, icon, cls }) => (
                  <label key={key} className={`flex items-center gap-1.5 cursor-pointer select-none ${cls}`}>
                    <input type="checkbox" defaultChecked={getTabVisibility()[key]}
                           onChange={e => {
                             setTabVisibility({ [key]: e.target.checked });
                             setSavedMsg(`✅ ${label}: ${e.target.checked ? "표시" : "숨김"}`);
                             setTimeout(() => setSavedMsg(""), 2000);
                           }}
                           className="w-4 h-4 accent-blue-600" />
                    <span className="text-[11px] text-gray-700 inline-flex items-center gap-1">
                      {icon}{label}
                    </span>
                  </label>
                ))}
              </div>
              <div className="text-[10px] text-gray-500 mt-1">
                꺼두면 해당 탭이 상단에서 사라집니다 (모달 닫을 때 반영).
              </div>
            </div>
          </div>)}

          {/* 그룹 폴더 관리 */}
          {settingsTab === "folders" && mgmtGroups.length === 0 && (
            <div className="text-xs text-gray-400">그룹이 아직 없습니다 — 검색으로 종목을 그룹에 넣으면 여기서 폴더로 묶을 수 있습니다.</div>
          )}
          {settingsTab === "folders" && mgmtGroups.length > 0 && (
            <div className="border border-gray-200 rounded p-3 space-y-2">
              <label className="text-xs font-bold text-gray-700 block">📁 그룹 폴더</label>
              <FolderMembersEditor folders={folderDraft} groups={mgmtGroups} onChange={persistFolders} deleteLabel="삭제" />
              <div className="flex items-center gap-1.5">
                <input value={newFolderName} onChange={e => setNewFolderName(e.target.value)}
                       placeholder="새 폴더 이름"
                       className="flex-1 border border-gray-300 rounded px-2 py-1 text-xs
                                  focus:outline-none focus:border-blue-400" />
                <button onClick={addFolder}
                        className="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-medium">추가</button>
              </div>
              <div className="text-[10px] text-gray-500">
                폴더에 담은 그룹은 상단 탭에서 📁 드롭다운으로 묶여 보입니다. (모달 닫을 때 반영)
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
