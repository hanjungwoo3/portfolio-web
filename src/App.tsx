import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BrokerLockPopup } from "./components/BrokerLockPopup";
import { useChartRange, historyRange } from "./lib/chartRange";
import { QueryClient, QueryClientProvider, useQueries, useQuery } from "@tanstack/react-query";
import {
  fetchTossPrices, fetchInvestorHistory, pickTodayInvestor, fetchKrRegularPrices, verifyKrMarkets,
  fetchWarning, fetchNaverInfoLight, fetchKrPriceHistory, fetchYahooPriceHistory,
  fetchInvestorHistorySafe, fetchNaverPrices, fetchKrStockName, fetchUsHoldingPrices,
} from "./lib/api";
import { loadHoldings, loadMemos, loadAllTrades, removeHolding, renameGroup, deleteGroup, cleanupReservedAccounts, migrateEmptyAccountToHolding, pruneOrphanDeposits, repairBrokenNames, purgeDerivedHoldingFields, saveAssetSnapshot } from "./lib/db";
import { attachTodayBuys, lastTradeOf } from "./lib/tradeCalc";
import { getIndependentGroupsMode } from "./lib/groupMode";
import { StockCard } from "./components/StockCard";
import { MemoDialog } from "./components/MemoDialog";
import { useIncrementalRender } from "./lib/useIncrementalRender";
import { Tabs, buildTabs, filterByTab, realHoldingOf, SYSTEM_TAB_KEYS, MY_GROUP_KEYS, MARKET_MONEY_TAB_KEY, US_MARKET_TAB_KEY, INDEX_NIGHT_TAB_KEY, SEMI_CHECK_TAB_KEY, INDEX_SOBU_TAB_KEY, SEMI_DASH_TAB_KEY, US_SEMI_DASH_TAB_KEY, SEOHAK_TAB_KEY, HOT_TAB_KEY, SECTOR_RANK_TAB_KEY, MY_STOCKS_TAB_KEY, MY_TRADES_TAB_KEY, MY_TRADES_TOSS_TAB_KEY, CONSENSUS_TAB_KEY, DISCLOSURE_TAB_KEY, ETF_REVERSE_TAB_KEY, ETF_RANKING_TAB_KEY, ETF_COMPARE_TAB_KEY, HEATMAP_TAB_KEY, SCREENER_TAB_KEY, CLOSE_BET_TAB_KEY, VALUEUP_TAB_KEY, ACCUM_TAB_KEY, VALUATION_TAB_KEY, EARNINGS_TAB_KEY, ASSET_TREND_TAB_KEY } from "./components/Tabs";
import { DisclosureFeed } from "./components/DisclosureFeed";
import { MyTradesTab } from "./components/MyTradesTab";
import { EtfReverseTab } from "./components/EtfReverseTab";
import { EtfRankingTab } from "./components/EtfRankingTab";
import { ScreenerTab } from "./components/ScreenerTab";
import { CloseBetTab } from "./components/CloseBetTab";
import { ValueupTab } from "./components/ValueupTab";
import { SeohakPage } from "./components/SeohakBox";
import { HotNowTab } from "./components/HotNowTab";
import { CompareHost } from "./components/CompareHost";
import { TilePopupHost } from "./components/TilePopup";
import { ForeignStockInfoHost } from "./components/ForeignStockInfo";
import { DesktopVersionBadge } from "./components/DesktopVersionBadge";
import { startBackgroundTicks } from "./lib/tickStore";
import { startUsBackgroundTicks } from "./lib/usTickFlow";
import { AccumTab } from "./components/AccumTab";
import { INDEX_GROUP_KEYS, indexPageOf } from "./lib/dashboardGroups";
import { EtfCompareTab } from "./components/EtfCompareTab";
import { HeatmapTab } from "./components/HeatmapTab";
import { FindBar } from "./components/FindBar";
import { ValuationTableTab } from "./components/ValuationTableTab";
import { EarningsCalendarTab } from "./components/EarningsCalendarTab";
import { ConsensusTab, type ConsensusItem } from "./components/ConsensusTab";
import { SimpleViewModal } from "./components/SimpleViewModal";
import { SectorRankingTab } from "./components/SectorRankingTab";
import { getTabVisibility, getMarketSplit } from "./lib/tabVisibility";
import { getHeldFirst, setHeldFirst } from "./lib/heldFirst";
import { Menu } from "lucide-react";
import { getGroupFolders, folderNameOfAllKey, isFolderAllKey } from "./lib/groupFolders";
import { TotalRow } from "./components/TotalRow";
import { TodayPnLTable, TodayRealizedCard } from "./components/TodayPnLTable";
import type { Trade } from "./lib/db";
import { holdingYesterdayBaseSum, signColor, formatSigned, nowKstDateStr } from "./lib/format";
import { splitByMarket, splitHeldAndMarket, type MarketSection } from "./lib/marketSplit";
import { GroupNavBar, type GroupNavItem } from "./components/GroupNavBar";
import { SettingsDialog } from "./components/SettingsDialog";
import { peekPendingSyncAction } from "./lib/syncManager";
import { FeedbackDialog, useOpenQnaAllListener } from "./components/FeedbackDialog";
import { QnaFab, QnaCountBadge } from "./components/QnaFab";
import { setQnaPage, qnaPageOf } from "./lib/qna";
import { DonateDialog } from "./components/DonateDialog";
import { EtfCompositionDialog } from "./components/EtfCompositionDialog";
import { EtfReverseDialog } from "./components/EtfReverseDialog";
import { useIntradayCharts } from "./lib/useIntradayCharts";
import { ChartRangeToggle } from "./components/ChartRangeToggle";
import { OnboardingDialog } from "./components/OnboardingDialog";
import { enterDemo, exitDemo, isDemoActive, DEMO_GROUP } from "./lib/demoMode";
import { AssetTrendTab } from "./components/AssetTrendTab";
import { getTotalDeposits } from "./lib/deposits";
import { SearchDialog } from "./components/SearchDialog";
import { EditHoldingDialog } from "./components/EditHoldingDialog";
import { MyStockEditDialog } from "./components/MyStockEditDialog";
import { UsMarketTab } from "./components/UsMarketTab";
import { StockMarketTab } from "./components/StockMarketTab";
import { SemiCheckTab } from "./components/SemiCheckTab";
import { SemiDashTab } from "./components/SemiDashTab";
import { UsSemiDashTab } from "./components/UsSemiDashTab";
import { RefreshIndicator } from "./components/RefreshIndicator";
import { forceUpdate, PreviewSwitch } from "./components/VersionBadge";
import { AppUpdateToast, ExtensionUpdateToast, DesktopUpdateToast, AppInstallHint } from "./components/AppUpdateToast";
import { NewVersionToast } from "./components/NewVersionToast";
import { WatchTableBoard, WatchTableToggle } from "./components/WatchTable";
import { useWatchTableMode, watchPanelsOf } from "./lib/watchTable";
import { ProxyStatusBadge } from "./components/ProxyStatusBadge";
import { useAdaptiveRefreshMs } from "./lib/proxyStatus";
import { useTossMaintenance, fmtUntil, getTossMaintenance } from "./lib/tossMaintenance";
import {
  sortHoldings, loadSortKey, loadSortDir, saveSortKey, saveSortDir,
  type SortKey, type SortDirection,
} from "./lib/sortHoldings";
import { SortSelector, makeSortHandlers } from "./components/SortSelector";
import { reportRefresh, useLastRefresh } from "./lib/lastRefresh";
import { getEffectivePollMs, getPersonalProxyUrl } from "./lib/proxyConfig";
import { HeatmapPopupHost } from "./components/HeatmapPopup";
import { GOTO_TAB_EVENT } from "./lib/tabNav";
import { OPEN_VALUATION_EVENT, type ValuationRequest } from "./lib/valuationNav";
import { TRADES_CHANGED_EVENT } from "./lib/tradeEvents";
import { startAutoSync, SYNC_PULLED_EVENT } from "./lib/syncManager";
import { SyncConflictBar } from "./components/SyncConflictBar";
import { IndexSideDrawer } from "./components/IndexSideDrawer";
import { ValuationModal } from "./components/ValuationModal";
import { MobileSimpleView } from "./components/MobileSimpleView";
import { NightToggle } from "./components/NightToggle";
import { DimToggle, useDimSleeping } from "./components/DimToggle";
import { isLinkedGroup, linkedGroupOf, ensureLinkedGroupsInFolder, BROKER_FOLDER } from "./lib/linkedGroups";
import { TOSS_TRADE_ID_PREFIX } from "./lib/tossTrades";
import { useTossAutoSync } from "./lib/tossSync";
import { useKisAutoSync } from "./lib/kisSync";
import { useExtensionProxyReady } from "./lib/extensionProxy";
import { markHelpSeen, shouldShowHelpFirstTime } from "./components/HelpDialog";
import { GuideTour } from "./components/GuideTour";
import { startGuide } from "./lib/guide";
import type { Stock, Memo } from "./types";

// viewport 감지 — 폰 (≤ 640px) 자동 모바일 뷰
function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(max-width: 640px)").matches;
  });
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 640px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

// 기본 폴링 — 공개 4-way: 10초 / 전용 프록시 사용 시: localStorage 설정값 (5/10/30/60초)
// 다운 시 자동 증가 (base × (1 + downCount))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
  },
});

function Dashboard() {
  const [holdings, setHoldings] = useState<Stock[]>([]);
  const [memos, setMemos] = useState<Map<string, Memo>>(new Map());
  const [tradeCount, setTradeCount] = useState(0);
  const [allTrades, setAllTrades] = useState<Trade[]>([]);   // 오늘 매도(실현) 집계용 — 무영속, 로드시 갱신
  // 기본 페이지 = 지수 — 시간으로 주간/야간(한국 07~18시 = 주간)
  // 새로고침해도 보던 탭 그대로(사용자 2026-11-05) — sessionStorage 라 창을 새로 열면 다시 시간 기준 기본값
  const [activeTab, setActiveTab] = useState<string>(() => {
    // 한국/주간·미국/야간 탭은 없앴다(2026-11-12) — 저장돼 있으면 업종별로
    try { const v = sessionStorage.getItem("pc_active_tab"); if (v && v !== US_MARKET_TAB_KEY && v !== INDEX_NIGHT_TAB_KEY) return v; } catch { /* 없음 */ }
    return INDEX_SOBU_TAB_KEY;
  });
  useEffect(() => { try { sessionStorage.setItem("pc_active_tab", activeTab); } catch { /* noop */ } }, [activeTab]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitQuery, setSearchInitQuery] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [etfDialog, setEtfDialog] = useState<{ ticker: string; name: string } | null>(null);
  const [etfReverseDialog, setEtfReverseDialog] = useState<{ ticker: string; name: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useTossAutoSync();
  useKisAutoSync();   // 토스 연동(데스크톱 앱) — 켤 때·5분마다 보유·예수금 갱신(바뀌면 TRADES_CHANGED 로 다시 읽음)
  useDimSleeping();   // 흐림 설정이 바뀌면 화면 전체를 다시 그린다(헤더 💤 토글)
  // 데모 모드 — 켜져 있으면 하단에 '데모 데이터' 배너를 띄워 실제 보유와 헷갈리지 않게 한다.
  const [demoOn, setDemoOn] = useState(isDemoActive);
  // 새로고침으로 되살린 탭이 그룹 탭이면 목록이 늦게 와서 첫 탭으로 튕긴다 → 목록에 나타날 때까지 기다린다
  const [pendingTab, setPendingTab] = useState<string | null>(() => { try { return sessionStorage.getItem("pc_active_tab"); } catch { return null; } });
  const [valuationTicker, setValuationTicker] = useState<string | null>(null);
  const [valuationName, setValuationName] = useState<string | null>(null);   // 비보유 종목(ETF비교 등) 이름 폴백
  const [valuationSec, setValuationSec] = useState<"live" | "summary" | undefined>();   // 종목정보 처음 자리
  const [editing, setEditing] = useState<Stock | null>(null);
  const [editAllStock, setEditAllStock] = useState<{ ticker: string; name: string } | null>(null);
  const [memoTicker, setMemoTicker] = useState<string | null>(null);
  const [donateOpen, setDonateOpen] = useState(false);
  // 첫 방문 순서 — 앱·프록시 안내(OnboardingDialog)가 먼저, 그 창이 끝나면 사용법(겹침 방지, 2026-10-23 바꿈).
  //   공용 프록시 사용자에게 가장 중요한 건 '앱을 받으면 직접 받는다'는 안내라서.
  //   사용법 = 실제 화면에서 종목을 검색해 담아 보는 '따라 해 보기'(lib/guide, 사용자 2026-10-30) — 설명 슬라이드 대신
  const onboardDone = () => { if (shouldShowHelpFirstTime()) { markHelpSeen(); setTimeout(startGuide, 400); } };
  const [simpleOpen, setSimpleOpen] = useState(false);
  const [codesCopied, setCodesCopied] = useState(false);


  // 로그인 redirect 복귀 — 저장/불러오기 대기 동작이 있으면 설정 자동 오픈 → 자동 재개
  useEffect(() => {
    if (!peekPendingSyncAction()) return;
    const t = setTimeout(() => setSettingsOpen(true), 0);
    return () => clearTimeout(t);
  }, []);

  const extReady = useExtensionProxyReady();
  // 자동 동기화 제거됨 — 백업은 설정의 파일 저장/불러오기 또는 수동 구글 업·다운로드 사용.
  // 설정 변경 시 reloadKey 증가 → BASE_REFRESH_MS / usePersonalProxy 재계산
  // extReady 도 의존성 — 확장 감지는 postMessage 핸드셰이크라 마운트 뒤에 켜질 수 있다.
  //   빼먹으면 확장이 붙어도 공개 기준(60초)에 묶인 채 새로고침 전까지 안 풀린다.
  const BASE_REFRESH_MS = useMemo(() => getEffectivePollMs(), [reloadKey, extReady]);
  // 수동 모드 — 자동 폴링 전면 중단 (버튼/탭 진입 시에만 갱신)
  const manualPoll = BASE_REFRESH_MS === 0;
  // extReady 의존성 — 확장은 전용 프록시 목록에 합성되어 들어오는데, 그 감지가
  //   마운트 뒤에 켜진다. 빼먹으면 확장을 써도 헤더가 "프록시 추가하세요" 를 계속 띄운다.
  const usePersonalProxy = useMemo(() => !!getPersonalProxyUrl(), [reloadKey, extReady]);
  const adaptiveRefreshMs = useAdaptiveRefreshMs(BASE_REFRESH_MS);
  // 하단 지수 티커바 펼침 여부 — 합계 sticky 행을 그 높이만큼 위로 올리는 데 사용
  // 하단 합계 바 접기 — 합계·손익 카드·오늘 매도·샀더라면을 **한 번에**. 바가 카드들을 가린다.
  //   접으면 바가 **아래로 내려가 숨고** 화면 아래 가장자리에 '합계 ▲' 책갈피만 남는다.
  //   모바일과 따로 기억한다(기기별로 원하는 게 다르다).
  const [totalsHidden, setTotalsHiddenState] = useState<boolean>(() => {
    try { return localStorage.getItem("pc_totals_hidden") === "1"; } catch { return false; }
  });
  const setTotalsHidden = (v: boolean) => {
    setTotalsHiddenState(v);
    try { localStorage.setItem("pc_totals_hidden", v ? "1" : "0"); } catch { /* 이번 세션만 */ }
  };
  // 토스 점검 중 — 네이버 fallback(60초), 워커 미지원 시 5분 백오프
  const tossMaint = useTossMaintenance();
  const REFRESH_MS = tossMaint.active
    ? (tossMaint.needsWorkerUpdate ? 300_000 : 60_000)
    : adaptiveRefreshMs;
  // 일 단위로 확정되는 데이터는 시세와 같은 주기로 폴링할 이유가 없다.
  //   수급(80KB/종목)·뱃지·네이버 info 를 5초마다 돌리면 종목 10개에 분당 500건이 넘어
  //   상류가 400 으로 끊고, 그 여파로 시세 배치까지 실패해 카드 전체가 스켈레톤이 된다.
  //   수동 모드(0)는 그대로 0 을 유지해 자동 폴링 없음을 보존.
  const slow = (floor: number) => (REFRESH_MS > 0 ? Math.max(REFRESH_MS, floor) : REFRESH_MS);
  const INVESTOR_REFRESH_MS = slow(120_000);   // 수급 — 장중 추정치라 2분이면 충분
  const META_REFRESH_MS = slow(600_000);       // 위험뱃지·섹터/컨센서스 — 거의 안 변함
  // 토스 점검 해제 시 — 토스 기반 쿼리(투자자/마감/공매도/기업가치 차트) 즉시 갱신
  useEffect(() => {
    if (tossMaint.active) return;
    queryClient.invalidateQueries({ predicate: q => {
      const k = String(q.queryKey[0]);
      return k.startsWith("investor-history") || k === "kr-reg"
          || k === "short-selling-modal" || k === "price-history-modal-with-events";
    }});
  }, [tossMaint.active]);

  // IndexedDB 로드 — 마이그레이션은 AppRoot 에서 1회 완료 후 진입하므로 여기선 단순 로드
  useEffect(() => {
    void (async () => {
      const [h, m, t] = await Promise.all([loadHoldings(), loadMemos(), loadAllTrades()]);
      // eslint-disable-next-line no-console
      console.log(`[v3 load] holdings=${h.length}, memos=${m.size}, trades=${t.length}`);
      // 오늘 매수분 주입 — 추가매수로 buy_date 가 오늘이 돼도 '오늘 손익=전체'로 잡히지 않게.
      setHoldings(attachTodayBuys(h, t, getIndependentGroupsMode()));
      setMemos(m);
      setTradeCount(t.length);
      setAllTrades(t);
      // 증권사 연동 그룹이 폴더 밖에 있으면 '증권사연결' 폴더로(바뀌었을 때만 한 번 더 읽는다)
      if (ensureLinkedGroupsInFolder()) setReloadKey(k => k + 1);
    })();
  }, [reloadKey]);

  // reloadKey 의존성 — 설정에서 시스템 탭 visibility 변경 시 즉시 반영
  const tossTradeCount = useMemo(() => allTrades.filter(t => t.id.startsWith(TOSS_TRADE_ID_PREFIX)).length, [allTrades]);
  const tabs = useMemo(() => buildTabs(holdings, getTabVisibility(), tradeCount, { count: tossTradeCount, linked: !!linkedGroupOf("toss") }),
    [holdings, reloadKey, tradeCount, tossTradeCount]);
  // 게시판 — 지금 보는 탭을 페이지 이름으로(글에 붙는다)
  const qTabLabel = tabs.find(t => t.key === activeTab)?.label ?? "";
  useEffect(() => { const q = qnaPageOf(activeTab, qTabLabel); setQnaPage(q.key, q.label); }, [activeTab, qTabLabel]);
  useOpenQnaAllListener(useCallback(() => setFeedbackOpen(true), []));
  // PC 좌우 화살표로 넘기는 순서 — 탭 줄에 **보이는 순서 그대로**(모바일 스와이프와 같은 역할).
  //   투자도구 묶음 → 내자산 묶음 → 증시 → 지수 묶음 → 사용자 그룹. 폴더 '전체' 가상 탭은 뺀다.
  const navKeys = useMemo(() => {
    const sys = tabs.filter(t => SYSTEM_TAB_KEYS.has(t.key) && t.key !== US_MARKET_TAB_KEY && t.key !== MARKET_MONEY_TAB_KEY && t.key !== SEMI_DASH_TAB_KEY && t.key !== SEOHAK_TAB_KEY && t.key !== US_SEMI_DASH_TAB_KEY && t.key !== HOT_TAB_KEY);
    const my = tabs.filter(t => MY_GROUP_KEYS.has(t.key));
    const money = tabs.filter(t => t.key === MARKET_MONEY_TAB_KEY);
    const idx = tabs.filter(t => INDEX_GROUP_KEYS.has(t.key) || t.key === SEMI_DASH_TAB_KEY || t.key === SEOHAK_TAB_KEY || t.key === US_SEMI_DASH_TAB_KEY || t.key === HOT_TAB_KEY);
    const rest = tabs.filter(t => !SYSTEM_TAB_KEYS.has(t.key) && !MY_GROUP_KEYS.has(t.key)
      && !INDEX_GROUP_KEYS.has(t.key) && !isFolderAllKey(t.key));
    // 탭 줄과 같은 자리 — 증권사연결 폴더는 지수 바로 오른쪽, 폴더 밖 그룹, 그다음 나머지 폴더(폴더 안은 가나다).
    //   예전엔 폴더를 무시하고 그룹 이름순으로 섞어 넘겨 증권사연결이 엉뚱한 자리에서 나왔다(사용자 2026-10-27, 모바일과 같은 문제)
    const folders = getGroupFolders();
    const inFolder = new Set(folders.flatMap(f => f.groups));
    const byKey = new Map(rest.map(t => [t.key, t]));
    const ofFolder = (f: { groups: string[] }) => [...f.groups].sort((x, y) => x.localeCompare(y, "ko")).flatMap(g => byKey.get(g) ?? []);
    const broker = folders.filter(f => f.name === BROKER_FOLDER).flatMap(ofFolder);
    const loose = rest.filter(t => !inFolder.has(t.key));
    const others = folders.filter(f => f.name !== BROKER_FOLDER).flatMap(ofFolder);
    return [...sys, ...my, ...money, ...idx, ...broker, ...loose, ...others];
  }, [tabs, reloadKey]);
  const groupFolders = useMemo(() => getGroupFolders(), [reloadKey]);
  const [folderSlot, setFolderSlot] = useState<HTMLDivElement | null>(null);   // 카드/표 줄 왼쪽 — 폴더 그룹 선택 상자 자리
  // 사용자 그룹 이름들 (폴더 관리용) — 빈 계좌·관심ETF 제외
  const userGroups = useMemo(() => {
    const set = new Set<string>();
    for (const h of holdings) {
      const a = h.account || "";
      if (a && a !== "관심ETF") set.add(a);
    }
    return Array.from(set).sort();
  }, [holdings]);
  // ticker→이름 (전체 보유 기준) — 오늘 매도 카드에서 풀매도된 종목명 해석용
  const nameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of holdings) if (h.name) m.set(h.ticker, h.name);
    return m;
  }, [holdings]);

  // 데이터 로드 후 첫 탭 자동 선택 + 예약된 탭으로 이동.
  //   pendingTab 은 '아직 없는 탭으로 가고 싶다'는 예약 — 데모 시작처럼 그룹을 만들고
  //   그리로 가는 경우, 아래 가드가 없는 탭을 첫 탭으로 되돌려 버리므로
  //   탭 목록에 실제로 나타난 뒤에 선택해야 한다. (가드보다 먼저 검사)
  // 기다리던 탭이 끝내 안 나타나면(지운 그룹 등) 5초 뒤 포기 — 아래 가드가 첫 탭으로 돌린다
  useEffect(() => { if (!pendingTab) return; const id = setTimeout(() => setPendingTab(p => (p === pendingTab ? null : p)), 5000); return () => clearTimeout(id); }, [pendingTab]);
  useEffect(() => {
    if (pendingTab) {
      if (tabs.find(t => t.key === pendingTab)) {
        setActiveTab(pendingTab);
        setPendingTab(null);
      }
      return;
    }
    if (tabs.length > 0 && !tabs.find(t => t.key === activeTab)) {
      setActiveTab(tabs[0].key);
    }
  }, [tabs, activeTab, pendingTab]);

  // 카드의 히트맵 딥링크 → 탭 이동 대신 팝업(HeatmapPopupHost, 사용자 요청 2026-10-23 — 보던 화면으로 돌아가기 쉽게)

  // 자동 동기화 엔진 — 모드가 꺼져 있으면 내부에서 아무것도 하지 않는다(매 검사마다 재확인).
  //   자동으로 받아와 DB 가 바뀌면 화면을 다시 읽는다.
  useEffect(() => {
    startAutoSync();
    const h = () => setReloadKey(k => k + 1);
    window.addEventListener(SYNC_PULLED_EVENT, h);
    return () => window.removeEventListener(SYNC_PULLED_EVENT, h);
  }, []);

  // 거래 기록이 바뀌면 오늘 손익을 다시 계산한다 — 거래 로그가 그 계산의 뿌리다.
  useEffect(() => {
    const h = () => setReloadKey(k => k + 1);
    window.addEventListener(TRADES_CHANGED_EVENT, h);
    return () => window.removeEventListener(TRADES_CHANGED_EVENT, h);
  }, []);

  // 깊은 화면(ETF 구성 팝업 등) → 기업가치 팝업 딥링크.
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<ValuationRequest>).detail;
      if (!d?.ticker) return;
      setValuationName(d.name);
      setValuationSec(d.section);
      setValuationTicker(d.ticker);
    };
    window.addEventListener(OPEN_VALUATION_EVENT, h);
    return () => window.removeEventListener(OPEN_VALUATION_EVENT, h);
  }, []);

  // 앱(한국투자 연동)이면 창을 안 열어도 삼성전자·SK하이닉스 체결을 계속 받아 둔다(사용자 2026-11-10)
  useEffect(() => { startBackgroundTicks(); startUsBackgroundTicks(); }, []);

  // 카드 → 임의 탭 딥링크 (예: 지수 탭의 ETF 등락 제목 → ETF랭킹 탭).
  useEffect(() => {
    const h = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key) setActiveTab(key);
    };
    window.addEventListener(GOTO_TAB_EVENT, h);
    return () => window.removeEventListener(GOTO_TAB_EVENT, h);
  }, []);

  const visible = useMemo(
    () => filterByTab(holdings, activeTab),
    [holdings, activeTab]
  );
  // 폴더 전체보기일 때의 소속 그룹들 — 예수금·오늘실현을 '전역 합계'가 아니라
  //  이 폴더 범위로만 집계하기 위함. 전체보기가 아니면 undefined.
  const folderScope = useMemo(() => {
    const name = folderNameOfAllKey(activeTab);
    if (name == null) return undefined;
    return groupFolders.find(f => f.name === name)?.groups;
  }, [activeTab, groupFolders]);

  // 보이는 종목만 KRX 6자리 필터링 (가격 fetch 대상)
  const krxTickers = useMemo(
    () => visible
      .map(s => s.ticker)
      .filter(t => /^[\dA-Za-z]{6}$/.test(t)),
    [visible]
  );
  // 미국 종목(알파벳 티커 1~5자) — 토스US/Yahoo 로 별도 fetch
  const usTickers = useMemo(
    () => Array.from(new Set(visible
      .map(s => s.ticker)
      .filter(t => /^[A-Za-z][A-Za-z.]{0,4}$/.test(t)))),
    [visible]
  );
  // 거래소 분류 대상 — 활성 탭(visible)이 아닌 "전체 보유" KR 6자리.
  //  컨센서스 탭은 visible 이 비어(계좌 그룹 아님) krxTickers=[] → 검증 쿼리가 꺼지면
  //  consensusItems 가 거래소를 분류 못 해 코스닥이 코스피로 흘러간다. 그래서 전체 기준.
  const allKrTickers = useMemo(
    () => Array.from(new Set(holdings
      .map(s => s.ticker)
      .filter(t => /^[\dA-Za-z]{6}$/.test(t)))),
    [holdings]
  );

  // 가격 — 항상 토스 먼저(복구 자동 감지), 점검(490)이면 네이버 fallback
  const { data: prices, dataUpdatedAt: pricesUpdatedAt } = useQuery({
    queryKey: ["prices", krxTickers],
    queryFn: async () => {
      try { return await fetchTossPrices(krxTickers); }
      catch (e) {
        if (getTossMaintenance().active) return await fetchNaverPrices(krxTickers);
        throw e;
      }
    },
    enabled: krxTickers.length > 0,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,   // 탭 비활성(백그라운드)에도 폴링 → 탭 제목 손익 계속 갱신
  });

  // 미국 종목 가격 — 토스US 우선 + Yahoo 폴백 (보유 priceMap 에 병합)
  const { data: usPrices } = useQuery({
    queryKey: ["us-prices", usTickers],
    queryFn: () => fetchUsHoldingPrices(usTickers),
    enabled: usTickers.length > 0,
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
  });

  // 한국 종목 거래소 자동 검증 — 토스 stock-infos API 사용 (market.code: KSP/KSQ).
  // 결과는 localStorage 캐시 (24시간) — 매번 검증 부담 회피.
  const { data: verifiedMarketMap } = useQuery({
    queryKey: ["kr-markets-verified", allKrTickers],
    queryFn: async () => {
      const cacheRaw = localStorage.getItem("kr_markets_verified") ?? "{}";
      const cache = JSON.parse(cacheRaw) as Record<string, "KOSPI" | "KOSDAQ">;
      const cacheTs = Number(localStorage.getItem("kr_markets_verified_ts") ?? "0");
      const isFresh = Date.now() - cacheTs < 24 * 3600 * 1000;
      const known = isFresh ? new Map(Object.entries(cache)) : new Map();
      const toVerify = allKrTickers.filter(t => !known.has(t));
      if (toVerify.length === 0) return known;
      const fresh = await verifyKrMarkets(toVerify);
      for (const [t, mkt] of fresh) known.set(t, mkt);
      const obj: Record<string, string> = {};
      for (const [k, v] of known) obj[k] = v;
      localStorage.setItem("kr_markets_verified", JSON.stringify(obj));
      localStorage.setItem("kr_markets_verified_ts", String(Date.now()));
      return known;
    },
    enabled: allKrTickers.length > 0,
    staleTime: 60 * 60 * 1000,
  });

  // 한국 주식 정규장 종가 — 검증된 거래소 사용 (없으면 Stock.market fallback)
  const krMarketMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of holdings) {
      if (!/^[\dA-Za-z]{6}$/.test(s.ticker)) continue;
      const v = verifiedMarketMap?.get(s.ticker);
      if (v) m.set(s.ticker, v);
      else if (s.market) m.set(s.ticker, s.market);
    }
    return m;
  }, [holdings, verifiedMarketMap]);
  const { data: krRegMap } = useQuery({
    queryKey: ["kr-reg", krxTickers, Array.from(krMarketMap.entries()).flat().join(",")],
    queryFn: () => fetchKrRegularPrices(krxTickers, krMarketMap),
    enabled: krxTickers.length > 0 && krMarketMap.size > 0,
    refetchInterval: manualPoll ? false : 60_000,
    staleTime: 30_000,
  });


  // 갱신 시각 글로벌 보고
  useEffect(() => {
    if (pricesUpdatedAt > 0) reportRefresh(pricesUpdatedAt);
  }, [pricesUpdatedAt]);

  // 정렬 옵션 state — 7가지 + asc/desc 토글 (localStorage 저장)
  const [sortKey, setSortKey] = useState<SortKey>(loadSortKey);
  const [sortDir, setSortDir] = useState<SortDirection>(loadSortDir);
  const sortHandlers = makeSortHandlers(
    setSortKey, setSortDir, saveSortKey, saveSortDir, sortDir,
  );

  // 표시용 per-ticker 쿼리(수급·뱃지·섹터·차트) 게이팅 — 화면에 들어온 카드만 받는다.
  //  이게 없으면 비용이 카드 수에 정비례해, 200종목 폴더 전체보기가 첫 로드에서 수백 요청이 된다.
  //  시세(prices)·마감정보(kr-reg)는 전 종목 배치라 게이팅 대상이 아니다 → 정렬·합계는 항상 완전.
  const [activeTickers, setActiveTickers] = useState<Set<string>>(new Set());
  const activateTicker = useCallback((t: string) => {
    setActiveTickers(prev => (prev.has(t) ? prev : new Set(prev).add(t)));
  }, []);
  // 종목별 수급 (60일 history) — 5초
  const investorQs = useQueries({
    queries: krxTickers.map(t => ({
      queryKey: ["investor-history", t],
      queryFn: () => fetchInvestorHistory(t, 60),
      enabled: activeTickers.has(t),
      refetchInterval: INVESTOR_REFRESH_MS,
      staleTime: INVESTOR_REFRESH_MS,
    })),
  });

  // 종목별 long history (200일) — 카드 hover tooltip 의 5/20/60/120/200일 누적용
  // 1시간 캐시 (느림, 폴링 X)
  //  ⚠️ 종목당 ~270KB. 전 종목을 처음부터 받으면 폴더 전체보기(수십~수백 종목)에서
  //     초기 로드가 수 MB·수백 요청으로 불어나 시세 배치까지 밀린다 → 카드 전체 스켈레톤.
  //     오직 툴팁에서만 쓰이므로 카드에 마우스가 처음 올라온 종목만 받는다.
  const [longHistoryPrimed, setLongHistoryPrimed] = useState<Set<string>>(new Set());
  const primeLongHistory = useCallback((t: string) => {
    setLongHistoryPrimed(prev => (prev.has(t) ? prev : new Set(prev).add(t)));
  }, []);
  const longHistoryQs = useQueries({
    queries: krxTickers.map(t => ({
      queryKey: ["investor-history-long", t],
      queryFn: () => fetchInvestorHistorySafe(t, [200, 120, 60]),
      enabled: longHistoryPrimed.has(t),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });

  // 경고 뱃지 — 5초
  const warningQs = useQueries({
    queries: krxTickers.map(t => ({
      queryKey: ["warning", t],
      queryFn: () => fetchWarning(t),
      enabled: activeTickers.has(t),
      refetchInterval: META_REFRESH_MS,
      staleTime: META_REFRESH_MS,
    })),
  });

  // Naver info (섹터 + 컨센서스) — 5초
  const naverQs = useQueries({
    queries: krxTickers.map(t => ({
      queryKey: ["naver", t],
      queryFn: () => fetchNaverInfoLight(t),
      enabled: activeTickers.has(t),
      refetchInterval: META_REFRESH_MS,
      staleTime: META_REFRESH_MS,
    })),
  });

  // 일봉 차트 (3개월) 항상 fetch — 1시간 캐시, 카드 가격 박스 배경 sparkline
  // 장 중엔 옅게, 비거래일엔 진하게 (CSS opacity)
  const chartRange = useChartRange();   // 카드 배경 3개월 | 1년 | 24시간(앱 설정) — 일봉 기간은 historyRange
  const chartQs = useQueries({
    queries: krxTickers.map(t => ({
      queryKey: ["kr-price-history", t, historyRange(chartRange)],   // 카드 배경 3개월 | 1년(앱 설정)
      queryFn: () => fetchKrPriceHistory(t, historyRange(chartRange)),
      enabled: activeTickers.has(t),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });
  // 미국 종목 일봉(3개월) — 배경 sparkline + AuxIndicators 기간수익률용. 야후, 1시간 캐시.
  const usChartQs = useQueries({
    queries: usTickers.map(t => ({
      queryKey: ["us-price-history", t, historyRange(chartRange)],
      queryFn: () => fetchYahooPriceHistory(t, historyRange(chartRange)),
      enabled: activeTickers.has(t),
      staleTime: 60 * 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });

  // 배경 그래프 '24시간' — 화면에 들어온 종목만(활성), 설정이 24시간일 때만 받는다.
  const intradayMap = useIntradayCharts([...krxTickers, ...usTickers].filter(t => activeTickers.has(t)));

  const priceMap = useMemo(() => {
    const m = new Map((prices ?? []).map(p => [p.ticker, p]));
    for (const p of usPrices ?? []) m.set(p.ticker, p);   // 미국 종목 가격 병합
    return m;
  }, [prices, usPrices]);

  // 일별 자산 스냅샷 — 그날의 실측 기록. 역산(assetHistory)이 못 담는 값을 남겨,
  //   시간이 지날수록 자산추이 곡선이 실측으로 대체되게 한다. 데모 데이터는 기록하지 않는다.
  //   합산 기준은 '내주식' 탭과 동일(filterByTab) — 그룹 미러 중복 제거·미국 보유 포함(원화).
  //
  // ★ 시세가 다 붙기 전에 남기면 안 된다.
  //   시세 없는 종목은 평단으로 대신 세므로 그 종목의 평가손익이 0 이 된다. 프록시가 막혀
  //   일부만 받아온 날이 하루씩 섞이면, 매매가 없어도 곡선이 원금 쪽으로 내려갔다 올라온다.
  //   → 몇 종목을 받았는지(priced/held)를 같이 남기고, 차트는 전부 받은 날만 쓴다.
  //   장중엔 계속 갱신되므로 '그날 마지막 조회 시점' 값이 남게 덮어쓰되(60초 간격),
  //   커버리지가 떨어지는 값으로는 덮지 않는다(saveAssetSnapshot 가 막는다).
  const snapshotRef = useRef({ day: "", priced: -1, at: 0 });
  useEffect(() => {
    const today = nowKstDateStr();
    if (demoOn || holdings.length === 0 || priceMap.size === 0) return;
    let value = 0, principal = 0, held = 0, priced = 0;
    for (const h of filterByTab(holdings, MY_STOCKS_TAB_KEY)) {
      if (!(h.shares > 0)) continue;
      const p = priceMap.get(h.ticker);
      // 원화로 셀 수 있는 시세만 실측으로 인정 — Yahoo 폴백(달러)을 그대로 더하면 1/1400 로 꺼진다.
      const px = p && p.price > 0 && p.currency !== "USD" ? p.price : 0;
      held++;
      if (px > 0) priced++;
      principal += h.shares * h.avg_price;
      value += h.shares * (px > 0 ? px : h.avg_price);
    }
    if (held === 0 || value <= 0) return;
    const prev = snapshotRef.current;
    const fresh = prev.day !== today;
    // 같은 날이면: 커버리지가 올라갔거나(더 정확해짐) 60초 지났을 때만 다시 남긴다.
    if (!fresh && priced < prev.priced) return;
    if (!fresh && priced === prev.priced && Date.now() - prev.at < 60_000) return;
    snapshotRef.current = { day: today, priced, at: Date.now() };
    void saveAssetSnapshot({
      date: today, value, principal, deposit: getTotalDeposits(), held, priced,
    });
  }, [holdings, priceMap, demoOn]);


  // 브라우저 탭 제목 — 전체금액 → 전체% → 오늘금액 → 오늘% 순서로 순환 (좁은 탭에서도 안 잘림)
  const titlePartsRef = useRef<string[]>([]);
  useEffect(() => {
    let invested = 0, cur = 0, yest = 0;
    for (const s of visible) {
      if (s.shares <= 0) continue;
      const p = priceMap.get(s.ticker);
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
  }, [visible, priceMap]);
  // 조각 순환 — 전체/금액/% → 오늘/금액/% 를 1.2초마다 번갈아 (각 조각이 짧아 안 잘림).
  // 매 조각마다 최신 값을 읽으므로 갱신도 자연스럽게 반영.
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
  const investorMap = useMemo(
    () => new Map(investorQs.map((q, i) =>
      [krxTickers[i], q.data ? pickTodayInvestor(q.data) : null]
    )),
    [investorQs, krxTickers]
  );
  const longHistoryMap = useMemo(
    () => new Map(longHistoryQs.map((q, i) => [krxTickers[i], q.data ?? null])),
    [longHistoryQs, krxTickers]
  );
  const investorHistoryMap = useMemo(
    () => new Map(investorQs.map((q, i) => [krxTickers[i], q.data ?? null])),
    [investorQs, krxTickers]
  );
  const warningMap = useMemo(
    () => new Map(warningQs.map((q, i) => [krxTickers[i], q.data ?? ""])),
    [warningQs, krxTickers]
  );
  const naverMap = useMemo(
    () => new Map(naverQs.map((q, i) => [krxTickers[i], q.data])),
    [naverQs, krxTickers]
  );
  // 컨센서스 탭 — 추가 종목 전체(중복 제거, 6자리). 데이터는 탭이 직접 fetch.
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
      // 거래소 — 검증맵(토스 market.code) 우선, 없으면 저장된 Stock.market 정규화
      const market = verifiedMarketMap?.get(s.ticker)
        ?? (/코스닥|KOSDAQ/i.test(s.market ?? "") ? "KOSDAQ"
          : /코스피|KOSPI/i.test(s.market ?? "") ? "KOSPI" : undefined);
      out.push({ ticker: s.ticker, name: s.name, groups: groupsBy.get(s.ticker) ?? [], market });
    }
    return out;
  }, [holdings, verifiedMarketMap]);
  // "내꺼먼저" — 켜면 보유(shares>0) 종목을 위로
  const [heldFirst, setHeldFirstState] = useState(getHeldFirst);
  const toggleHeldFirst = () => setHeldFirstState(v => { setHeldFirst(!v); return !v; });
  // 오늘/전체 이익·손해 표(TodayPnLTable) 접기 — 합계 카드 오른쪽 책갈피(사용자 요청 2026-10-23). 합계는 그대로
  const [pnlOpen, setPnlOpen] = useState<boolean>(() => { try { return localStorage.getItem("pnl_tables_open") !== "0"; } catch { return true; } });
  const togglePnl = () => setPnlOpen(v => { try { localStorage.setItem("pnl_tables_open", v ? "0" : "1"); } catch { /* 이번 화면만 */ } return !v; });

  // 정렬 적용 — sleeping 은 항상 맨 아래, 그 외엔 sortKey + sortDir 따라.
  //  내꺼먼저 ON 이면 보유(shares>0) 를 맨 위로(그 안에서는 기존 정렬 유지).
  const sortedVisible = useMemo(() => {
    const sectorMap = new Map<string, string>();
    for (const [t, info] of naverMap.entries()) {
      if (info?.sector) sectorMap.set(t, info.sector);
    }
    const base = sortHoldings(visible, priceMap, sectorMap, sortKey, sortDir);
    if (!heldFirst) return base;
    return [...base.filter(s => s.shares > 0), ...base.filter(s => !(s.shares > 0))];
  }, [visible, priceMap, naverMap, sortKey, sortDir, heldFirst]);

  // 점진 렌더 — 200종목짜리 폴더를 한 번에 그리면 메인 스레드가 묶여 첫 화면이 늦다.
  //  ConsensusTab 과 같은 훅 사용: 처음 20개만 그리고 하단 sentinel 이 보이면 20씩 추가.
  //  합계·정렬·심플보기는 전체(sortedVisible) 기준이라 영향 없다 — 여기선 DOM 개수만 제어.
  const incReset = `${activeTab}|${sortKey}|${sortDir}|${heldFirst}`;
  const { count: renderCount, sentinelRef: incSentinelRef, hasMore: incHasMore } =
    useIncrementalRender<HTMLDivElement>(sortedVisible.length, 20, incReset);
  // 카드 / 표(관심종목 창) — 하나만 기억, 탭을 옮겨도 그대로(사용자 2026-12-04)
  const [watchTable, setWatchTable] = useWatchTableMode();
  const renderVisible = useMemo(
    () => sortedVisible.slice(0, renderCount),
    [sortedVisible, renderCount]
  );

  const chartMap = useMemo(
    () => {
      const m = new Map(chartQs.map((q, i) =>
        [krxTickers[i], (q.data ?? []).map(p => p.close)]
      ));
      usChartQs.forEach((q, i) => m.set(usTickers[i], (q.data ?? []).map(p => p.close)));
      return m;
    },
    [chartQs, krxTickers, usChartQs, usTickers]
  );
  // OHLC 포함 원본 — StockCard 가격 박스 호버 툴팁의 1개월 캔들차트용
  const priceHistoryMap = useMemo(
    () => {
      const m = new Map(chartQs.map((q, i) => [krxTickers[i], q.data ?? []]));
      usChartQs.forEach((q, i) => m.set(usTickers[i], q.data ?? []));
      return m;
    },
    [chartQs, krxTickers, usChartQs, usTickers]
  );

  // 같은 ticker 가 속한 그룹들 — 카드 상단 알약 표시용
  // Map<ticker, account[]>  ("" 빈 그룹은 "기본" 으로 표시되고 다중그룹 표시 제외 — 메인 카운트 안 됨)
  const tickerGroupsMap = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const h of holdings) {
      const acc = h.account || "";
      if (!acc) continue;            // 그룹 없는(빈) 항목은 다중그룹 표시에서 제외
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

  // 상단 헤더 접기/펼치기 (localStorage 지속)
  const [headerCollapsed, setHeaderCollapsed] = useState(() => {
    try { return localStorage.getItem("portfolio_header_collapsed") === "1"; } catch { return false; }
  });
  const toggleHeader = () => setHeaderCollapsed(v => {
    const next = !v;
    try { localStorage.setItem("portfolio_header_collapsed", next ? "1" : "0"); } catch { /* noop */ }
    return next;
  });

  // 종목 목록 보기 모드 — 일괄(전체) / 시장분리(코스피·코스닥·ETF). 정렬 툴바 선택박스.
  // 시장분리(코스피/코스닥/ETF/기타) 보기 — 설정에서 토글, reloadKey 로 재반영
  const marketSplit = useMemo(() => getMarketSplit(), [reloadKey]);
  // 시장분리 섹션 — 점프바·콘텐츠 공용 (가격 들어온 종목 기준)
  const marketSplitData = useMemo(() => {
    if (!marketSplit) return null;
    const shown = renderVisible.filter(s =>
      prices === undefined || priceMap.size === 0 || priceMap.has(s.ticker));
    return heldFirst
      ? { mode: "held" as const, ...splitHeldAndMarket(shown, krMarketMap) }
      : { mode: "flat" as const, sections: splitByMarket(shown, krMarketMap) };
  }, [marketSplit, heldFirst, renderVisible, prices, priceMap, krMarketMap]);
  // PC 점프바 칩 — 행 단위 묶음(코스피·코스닥 / ETF·기타). heldFirst 면 그룹 라벨 칩 추가.
  const pcRowItems = (sections: MarketSection[], idp: string) => {
    const mk = (rowName: string, pairs: [string, string][]) => {
      const present = pairs.filter(([k]) => sections.some(s => s.key === k));
      return present.length ? [{ id: `${idp}-${rowName}`, emoji: "", short: present.map(([, l]) => l).join("·") }] : [];
    };
    return [
      ...mk("row1", [["KOSPI", "코스피"], ["KOSDAQ", "코스닥"]]),
      ...mk("row2", [["ETF", "ETF"], ["기타", "기타"]]),
    ];
  };
  const marketNavItems: GroupNavItem[] = !marketSplitData ? []
    : marketSplitData.mode === "flat"
      ? pcRowItems(marketSplitData.sections, "m")
      : [
          ...(marketSplitData.held.length ? [{ id: "lbl-held", emoji: "", short: "내꺼", label: true }, ...pcRowItems(marketSplitData.held, "held")] : []),
          ...(marketSplitData.notHeld.length ? [{ id: "lbl-nh", emoji: "", short: "내꺼아님", label: true }, ...pcRowItems(marketSplitData.notHeld, "nh")] : []),
        ];

  // 헤더/탭 높이를 측정해 sticky top 을 동적 계산 (헤더 접힘·탭 wrap 대응).
  const headerRef = useRef<HTMLElement>(null);
  const [headerH, setHeaderH] = useState(56);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const update = () => setHeaderH(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [headerCollapsed]);

  const tabsStickyRef = useRef<HTMLDivElement>(null);
  const [tabsH, setTabsH] = useState(0);
  useLayoutEffect(() => {
    const el = tabsStickyRef.current;
    if (!el) return;
    const update = () => setTabsH(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tabs.length]);

  return (
    <div className="min-h-screen bg-gray-50 pg-bg">
      <NewVersionToast />
      <AppUpdateToast />
      <DesktopUpdateToast />
      <AppInstallHint />
      <ExtensionUpdateToast />
      {tossMaint.active && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-xs
                        px-4 py-1.5 text-center">
          {tossMaint.needsWorkerUpdate ? (
            <>🚧 토스 점검 중 — 네이버 시세 우회는 워커 업데이트가 필요합니다.{" "}
              <a href="https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/UPDATE-POST-SUPPORT.md"
                 target="_blank" rel="noopener noreferrer" className="underline font-bold">워커 업데이트 안내 ↗</a>
            </>
          ) : tossMaint.naverWorking ? (
            <>🚧 토스 점검 중{tossMaint.until ? ` (~${fmtUntil(tossMaint.until)})` : ""} — 네이버 시세로 표시 중 (정밀도 일부 낮을 수 있음)</>
          ) : (
            <>🚧 토스증권 점검 중{tossMaint.until ? ` (~${fmtUntil(tossMaint.until)})` : ""} — 종목 시세는 네이버로 우회됩니다</>
          )}
        </div>
      )}
      {!headerCollapsed && (
      <header ref={headerRef} className="pg-menu bg-white border-b border-gray-200 sticky top-0 z-50">   {/* 카드 책갈피(z-30)보다 위 */}
        <div className="max-w-[1600px] mr-auto flex items-center gap-3 px-6 py-3">
          <button onClick={toggleHeader} title="헤더 접기 (포트폴리오~설정 숨김)"
                  className="shrink-0 p-1 rounded text-gray-500
                             hover:text-gray-800 hover:bg-gray-100 transition">
            <Menu size={18} />
          </button>
          <h1 className="text-xl font-bold text-gray-900 shrink-0">
            📈 포트폴리오
          </h1>
          <RefreshIndicatorGlobal refetchIntervalMs={REFRESH_MS} />
          <ProxyStatusBadge baseRefreshMs={BASE_REFRESH_MS}
                            usePersonalProxy={usePersonalProxy}
                            onOpenSettings={() => setSettingsOpen(true)} />
          <DesktopVersionBadge />
          <PreviewSwitch />   {/* 🧪 미리보기 — 배포 전 수정이 올라가 있을 때만(사용자 2026-11-04) */}
          <div className="flex items-center gap-3 ml-auto">
            <button
              onClick={() => void forceUpdate()}
              title={`최신 버전 적용 (캐시 초기화 + 새로고침)\ncommit: ${__COMMIT_HASH__}`}
              className="px-2 py-1.5 rounded text-sm
                         text-gray-500 hover:text-blue-600
                         hover:bg-gray-100 transition">
              ✨
            </button>
            {/* 모바일 헤더와 통일 — 아이콘 제거, 짧은 한글 라벨 */}
            <button
              data-guide="search-btn"
              onClick={() => setSearchOpen(true)}
              title="종목 검색 / 추가 — 검색 결과에서 수량·평단 입력 시 보유로 등록"
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700
                         text-white rounded text-sm">
              검색
            </button>
            <button
              onClick={() => startGuide()}
              title="사용법 — 화면에서 직접 종목을 검색해 담아 보기"
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200
                         text-gray-700 rounded text-sm">
              사용법
            </button>
            <button
              onClick={() => setFeedbackOpen(true)}
              title="게시판 — 질문·요청·의견, 모든 페이지 글 한번에 보기 (가입 없이 작성) · 숫자 = 답변 기다리는 글"
              className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100
                         text-emerald-700 rounded text-sm border border-emerald-200 whitespace-nowrap">
              게시판<QnaCountBadge />
            </button>
            <button
              onClick={() => setDonateOpen(true)}
              title="후원하기 (카카오페이)"
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200
                         text-gray-700 rounded text-sm">
              후원하기
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              title="설정"
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200
                         text-gray-700 rounded text-sm">
              설정
            </button>
            <NightToggle className="px-2 py-1.5 text-sm" />
            <DimToggle className="px-2 py-1.5 text-sm" />
            {/* 그래프 기간 — 화면마다 따로 있던 단추를 헤더 오른쪽 끝 하나로(사용자 2026-11-13 "프로그램 맨 위쪽으로") */}
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">그래프 <ChartRangeToggle /></span>
          </div>
        </div>
      </header>
      )}

      {/* 데모 배너 — 실제 보유와 헷갈리지 않도록 항상 눈에 띄게. 하단 티커바와 겹치지 않게 상단 배치 */}
      {demoOn && (
        <div className="sticky top-0 z-20 bg-amber-500 text-white px-3 py-1.5
                        text-xs flex items-center justify-center gap-3 shadow">
          <span>🎬 <b>데모 데이터</b>로 보는 중입니다 — 실제 보유가 아닙니다</span>
          <button
            onClick={async () => {
              await exitDemo();
              setDemoOn(false);
              setReloadKey(k => k + 1);
            }}
            className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 font-bold">
            데모 지우기
          </button>
        </div>
      )}

      {/* 좌우 화살표 — 이전/다음 탭(모바일 스와이프와 같은 순서). 마우스를 올리면 갈 탭 이름이 보인다 */}
      {(() => {
        const i = navKeys.findIndex(t => t.key === activeTab);
        if (i < 0) return null;
        const prev = navKeys[i - 1], next = navKeys[i + 1];
        const btn = (t: typeof prev, side: "left" | "right") => t && (
          <button onClick={() => setActiveTab(t.key)}
                  className={`group fixed top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 h-16 px-1.5
                              ${side === "left" ? "left-0 rounded-r-lg" : "right-0 rounded-l-lg flex-row-reverse"}
                              bg-white/70 hover:bg-white border border-gray-200 shadow-sm text-gray-400 hover:text-gray-800
                              opacity-60 hover:opacity-100 transition`}
                  title={`${t.emoji ?? ""} ${t.label}`}>
            <span className="text-lg leading-none">{side === "left" ? "‹" : "›"}</span>
            <span className="hidden group-hover:inline text-[12px] font-bold whitespace-nowrap">{t.emoji ?? ""} {t.label}</span>
          </button>
        );
        return <>{btn(prev, "left")}{btn(next, "right")}</>;
      })()}
      <main className="max-w-[1600px] mr-auto p-3">   {/* 왼쪽에 붙임 — 넓은 화면에서 왼쪽이 비고 오른쪽 고정 카드와 겹쳤다(사용자 2026-11-19) */}
        <div ref={tabsStickyRef}
             style={{ top: headerCollapsed ? 0 : headerH }}
             className="pg-menu sticky z-40 bg-white/95 backdrop-blur -mx-3 px-3 pt-1 mb-3 [&>nav]:!mb-0">
          <Tabs tabs={tabs} activeKey={activeTab} onChange={setActiveTab}
                 onRename={async (oldName, newName) => {
                   await renameGroup(oldName, newName);   // 연동 그룹도 가능 — 연동 메타 키까지 같이 옮긴다
                   if (activeTab === oldName) setActiveTab(newName);
                   setReloadKey(k => k + 1);
                 }}
                 onDelete={async name => {
                   if (isLinkedGroup(name)) { window.alert("토스 연동 그룹은 삭제할 수 없습니다 — 설정 → 증권사 연결에서 연동을 해제한 뒤 지우세요"); return; }
                   await deleteGroup(name);
                   if (activeTab === name) setActiveTab("");
                   setReloadKey(k => k + 1);
                 }}
                 folders={groupFolders} folderSlot={folderSlot}
                 leading={headerCollapsed ? (
                   <button onClick={toggleHeader}
                           title="헤더 펼치기 (포트폴리오~설정 보이기)"
                           className="p-1 rounded text-gray-500
                                      hover:text-gray-800 hover:bg-gray-100 transition">
                     <Menu size={18} />
                   </button>
                 ) : undefined} />
        </div>

        {activeTab === MARKET_MONEY_TAB_KEY ? (
          <StockMarketTab onOpenValuation={(code, n2) => { setValuationName(n2); setValuationTicker(code); }} />
        ) : INDEX_GROUP_KEYS.has(activeTab) ? (
          <UsMarketTab page={indexPageOf(activeTab)} navStickyTop={(headerCollapsed ? 0 : headerH) + tabsH}
            onRequestSearch={(q) => {
              setSearchInitQuery(q);
              setSearchOpen(true);
            }}
            onOpenValuation={(code, n) => { setValuationName(n); setValuationTicker(code); }} />
        ) : activeTab === SECTOR_RANK_TAB_KEY ? (
          <SectorRankingTab onRequestSearch={(q) => {
            setSearchInitQuery(q);
            setSearchOpen(true);
          }} />
        ) : activeTab === SEMI_DASH_TAB_KEY ? (
          <SemiDashTab />
        ) : activeTab === US_SEMI_DASH_TAB_KEY ? (
          <UsSemiDashTab />
        ) : activeTab === HOT_TAB_KEY ? (
          <HotNowTab />
        ) : activeTab === SEOHAK_TAB_KEY ? (
          <SeohakPage />
        ) : activeTab === SEMI_CHECK_TAB_KEY ? (
          <SemiCheckTab />
        ) : activeTab === MY_TRADES_TAB_KEY ? (
          <MyTradesTab holdings={holdings} pc prices={priceMap} onOpenValuation={setValuationTicker} />
        ) : activeTab === MY_TRADES_TOSS_TAB_KEY ? (
          <MyTradesTab holdings={holdings} pc prices={priceMap} onOpenValuation={setValuationTicker}
                       onlyAccount={linkedGroupOf("toss")?.group ?? "토스(연동)"} defaultPeriod="all" />
        ) : activeTab === CONSENSUS_TAB_KEY ? (
          <ConsensusTab items={consensusItems} onOpenValuation={setValuationTicker}
                        onSelectGroup={setActiveTab}
                        onEdit={(ticker) => {
                          const s = holdings.find(h => h.ticker === ticker);
                          if (s) setEditing(s);
                        }} />
        ) : activeTab === DISCLOSURE_TAB_KEY ? (
          <DisclosureFeed items={consensusItems} onSelectGroup={setActiveTab} />
        ) : activeTab === ETF_REVERSE_TAB_KEY ? (
          <EtfReverseTab holdings={holdings}
                         onOpenEtfComposition={(code, n) => setEtfDialog({ ticker: code, name: n })}
                         onRequestAdd={q => { setSearchInitQuery(q); setSearchOpen(true); }} />
        ) : activeTab === ETF_RANKING_TAB_KEY ? (
          <EtfRankingTab onOpenEtfComposition={(code, n) => setEtfDialog({ ticker: code, name: n })} />
        ) : activeTab === ETF_COMPARE_TAB_KEY ? (
          <EtfCompareTab onOpenValuation={(code, n) => { setValuationName(n); setValuationTicker(code); }} />
        ) : activeTab === SCREENER_TAB_KEY ? (
          <ScreenerTab onOpenValuation={setValuationTicker} />
        ) : activeTab === VALUEUP_TAB_KEY ? (
          <ValueupTab />
        ) : activeTab === CLOSE_BET_TAB_KEY ? (
          <CloseBetTab onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
        ) : activeTab === ACCUM_TAB_KEY ? (
          <AccumTab onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
        ) : activeTab === HEATMAP_TAB_KEY ? (
          <HeatmapTab />
        ) : activeTab === ASSET_TREND_TAB_KEY ? (
          <AssetTrendTab trades={allTrades} holdings={holdings} />
        ) : activeTab === VALUATION_TAB_KEY ? (
          <ValuationTableTab items={consensusItems} onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
        ) : activeTab === EARNINGS_TAB_KEY ? (
          <EarningsCalendarTab items={consensusItems} onOpenValuation={(code, n) => { setValuationName(n ?? null); setValuationTicker(code); }} />
        ) : visible.length === 0 ? (
          holdings.length === 0 ? (
            <div className="text-center py-16 text-gray-500">
              <div className="text-4xl mb-3">📥</div>
              <p className="mb-4">
                아직 등록된 종목이 없습니다.<br />
                상단 [⚙️ 설정]에서 JSON 붙여넣기로 가져오세요.
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  onClick={() => setSettingsOpen(true)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700
                             text-white rounded text-sm font-medium">
                  ⚙️ 설정 열기
                </button>
                {/* 처음 온 사람용 — 대형주 10종목을 넣어 채워진 화면을 보여준다. 언제든 되돌릴 수 있음 */}
                <button
                  onClick={async () => {
                    const r = await enterDemo();
                    if (!r.ok) { alert(r.reason ?? "데모를 시작할 수 없습니다"); return; }
                    setDemoOn(true);
                    setPendingTab(DEMO_GROUP);   // 탭이 생긴 뒤 자동 이동
                    setReloadKey(k => k + 1);
                  }}
                  title="대형주 10종목을 임시로 넣어 화면을 채웁니다. 내 데이터는 건드리지 않고, 언제든 지울 수 있습니다."
                  className="px-4 py-2 border border-gray-300 hover:bg-gray-100
                             text-gray-700 rounded text-sm font-medium">
                  🎬 데모로 둘러보기
                </button>
              </div>
              <p className="mt-3 text-[11px] text-gray-400">
                데모는 대형주 10종목을 임시로 넣어 보여줍니다 · 언제든 한 번에 지울 수 있습니다
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-center py-8 text-gray-500">
                이 탭에는 종목이 없습니다.
              </div>
              {/* 종목 없어도 예수금은 입력/수정 가능 (그룹 탭) */}
              <TotalRow holdings={visible} prices={priceMap}
                        account={activeTab}
                        aggregated={activeTab === MY_STOCKS_TAB_KEY}
                        scopeAccounts={folderScope}
                        onDepositChange={() => setReloadKey(k => k + 1)} />
              {/* 오늘 전량 매도해 보유 0이어도 오늘 실현은 보이게 */}
              <TodayRealizedCard trades={allTrades} account={activeTab}
                                 aggregated={activeTab === MY_STOCKS_TAB_KEY}
                                 scopeAccounts={folderScope}
                                 holdings={visible} prices={priceMap} nameMap={nameMap} />
            </div>
          )
        ) : (
          <>
            {/* 정렬 옵션 + 히트맵(옛 심플 보기) + 추가지표 일괄 토글 — sticky. 탭 바 바로 아래에 고정
                (탭이 여러 줄로 wrap 되므로 top 을 헤더+탭 높이로 동적 계산) */}
            <div style={{ top: (headerCollapsed ? 0 : headerH) + tabsH }}
                 className="pg-menu sticky z-30 bg-white/95 backdrop-blur
                            flex items-center justify-end gap-2 mb-2 py-1.5
                            -mx-3 px-3 border-b border-gray-200">
              <div ref={setFolderSlot} className="empty:hidden shrink-0" />   {/* 폴더 그룹 선택 상자(Tabs 가 portal 로 넣음) */}
              {/* 시장분리 점프바 (좌측) — 코스피/코스닥/ETF/기타 섹션으로 스크롤. 분리 OFF 면 스페이서만 */}
              {marketSplit && marketNavItems.length > 0 ? (
                <GroupNavBar items={marketNavItems} idPrefix="pcmsplit-" sticky={false}
                             scrollMarginTop={(headerCollapsed ? 0 : headerH) + tabsH + 44}
                             className="mr-auto" />
              ) : <div className="mr-auto" />}
              <WatchTableToggle on={watchTable} onChange={setWatchTable} small />
              <button onClick={() => setSimpleOpen(true)}
                      title="히트맵 — 이 그룹 종목을 크기·색으로 한눈에(팝업, 카드 보기로 전환 가능)"
                      className="px-2.5 py-1 rounded text-xs font-bold border transition
                                 bg-white text-gray-600 border-gray-300 hover:bg-gray-50">
                🗺️ 히트맵
              </button>
              <button onClick={async () => {
                        const codes = krxTickers.join(", ");
                        if (!codes) return;
                        try {
                          await navigator.clipboard.writeText(codes);
                          setCodesCopied(true);
                          setTimeout(() => setCodesCopied(false), 1500);
                        } catch { /* ignore */ }
                      }}
                      title="이 그룹의 모든 종목 코드를 클립보드로 복사"
                      className="px-2.5 py-1 rounded text-xs font-bold border transition
                                 bg-white text-gray-600 border-gray-300 hover:bg-gray-50">
                {codesCopied ? "✓ 복사됨" : "📋 코드 복사"}
              </button>
              <SortSelector sortKey={sortKey} sortDir={sortDir}
                            onChangeKey={sortHandlers.onChangeKey}
                            onToggleDir={sortHandlers.onToggleDir} />
            </div>
            {(() => {
              // 합산 그룹 row — 실제 holdings 가 아니라 가상으로 합쳐진 항목.
              // 수정/삭제는 실제 그룹 탭에서만 가능 (어느 그룹을 수정할지 모호).
              const isAggregated = activeTab === MY_STOCKS_TAB_KEY;
              // 가격이 한 번도 안 들어온 종목(KRX300 처럼 유효하지 않은 코드)은 숨김.
              // 단 ① 첫 로딩(prices 미정) ② 전체 실패(priceMap 비어있음) 시엔 모두 표시.
              // 표 보기 — 점진 렌더 없이 전부(한 줄씩이라 가볍다). 폴더 전체보기면 그룹마다 판
              if (watchTable) {
                const all = sortedVisible.filter(stock =>
                  prices === undefined || priceMap.size === 0 || priceMap.has(stock.ticker));
                return <WatchTableBoard panels={watchPanelsOf(activeTab, folderNameOfAllKey(activeTab) ?? activeTab, holdings, all)} priceMap={priceMap} krReg={krRegMap} />;
              }
              const shown = renderVisible.filter(stock =>
                prices === undefined || priceMap.size === 0 || priceMap.has(stock.ticker));
              const renderCard = (stock: Stock) => (
                <StockCard
                  key={`${stock.ticker}_${stock.account || ""}`}
                  stock={stock}
                  price={priceMap.get(stock.ticker)}
                  krReg={krRegMap?.get(stock.ticker)}
                  investor={investorMap.get(stock.ticker)}
                  investorHistory={investorHistoryMap.get(stock.ticker)}
                  warning={warningMap.get(stock.ticker)}
                  sector={naverMap.get(stock.ticker)?.sector}
                  market={krMarketMap.get(stock.ticker)}
                  consensus={naverMap.get(stock.ticker)?.consensus ?? null}
                  chart={chartMap.get(stock.ticker)}
                  dayChart={intradayMap.get(stock.ticker)}
                  priceHistory={priceHistoryMap.get(stock.ticker)}
                  longHistory={longHistoryMap.get(stock.ticker)}
                  onNeedLongHistory={() => primeLongHistory(stock.ticker)}
                  onVisible={() => activateTicker(stock.ticker)}
                  memo={memos.get(stock.ticker)}
                  lastBuy={lastTradeOf(allTrades, stock.ticker, "buy", stock.account)}
                  lastSell={lastTradeOf(allTrades, stock.ticker, "sell", stock.account)}
                  otherGroups={isAggregated
                    ? (tickerGroupsMap.get(stock.ticker) ?? [])
                    : (tickerGroupsMap.get(stock.ticker) ?? [])
                        .filter(g => g !== (stock.account || ""))}
                  heldGroups={tickerHeldGroupsMap.get(stock.ticker)}
                  onOpenValuation={setValuationTicker}
                  onEdit={isAggregated ? (s => setEditAllStock({ ticker: s.ticker, name: s.name })) : (s => setEditing(realHoldingOf(holdings, s)))}
                  onDelete={isAggregated ? undefined : (async s => {
                    await removeHolding(s.ticker, s.account || "");
                    setReloadKey(k => k + 1);
                  })}
                  onOpenMemo={t => setMemoTicker(t)}
                  onOpenEtf={(tk, nm) => setEtfDialog({ ticker: tk, name: nm })}
                  onOpenEtfReverse={(tk, nm) => setEtfReverseDialog({ ticker: tk, name: nm })}
                />
              );
              if (!marketSplit || !marketSplitData) {
                // 시장 분리 OFF. 내꺼먼저 ON 이면 PC 에서 좌(보유)/우(관심) 2단 분할.
                // (모바일은 좁아서 MobileSimpleView 가 세로 스택으로 별도 처리)
                const heldCards = shown.filter(s => s.shares > 0);
                const notHeldCards = shown.filter(s => !(s.shares > 0));
                if (heldFirst && heldCards.length > 0 && notHeldCards.length > 0) {
                  return (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-3 gap-y-2 items-start">
                      <div className="space-y-2">
                        <div className="text-[11px] font-bold text-gray-500 px-0.5">📌 내꺼 (보유) <span className="text-gray-400">{heldCards.length}종목</span></div>
                        <div className="grid grid-cols-1 gap-2">{heldCards.map(renderCard)}</div>
                      </div>
                      <div className="space-y-2">
                        <div className="text-[11px] font-bold text-gray-500 px-0.5">👀 내꺼 아님 (관심) <span className="text-gray-400">{notHeldCards.length}종목</span></div>
                        <div className="grid grid-cols-1 gap-2">{notHeldCards.map(renderCard)}</div>
                      </div>
                    </div>
                  );
                }
                return <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">{shown.map(renderCard)}</div>;
              }
              // 시장 분리 보기 — heldFirst 면 내꺼/내꺼아님 2단, 아니면 시장만.
              const splitScrollMargin = (headerCollapsed ? 0 : headerH) + tabsH + 44;
              const subtotal = (items: Stock[]) => {
                let invested = 0, current = 0, yesterday = 0;
                for (const s of items) {
                  if (!(s.shares > 0)) continue;
                  const p = priceMap.get(s.ticker);
                  const cur = p?.price || s.avg_price;
                  invested += s.shares * s.avg_price;
                  current += cur * s.shares;
                  yesterday += holdingYesterdayBaseSum(s, p ?? { price: s.avg_price, base: 0 });
                }
                const pnl = current - invested;
                const dayDiff = current - yesterday;
                return {
                  invested, current, pnl,
                  pct: invested > 0 ? (pnl / invested) * 100 : 0,
                  dayDiff, dayPct: yesterday > 0 ? (dayDiff / yesterday) * 100 : 0,
                };
              };
              const sectionHead = (label: string, items: Stock[]) => {
                const t = subtotal(items);
                return (
                  <div className="border-b border-gray-300 pb-1 mb-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-bold text-gray-600">{label}</span>
                      <span className="text-[11px] text-gray-400">{items.length}종목</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-[11px] tabular-nums text-gray-500">
                      <span>원금 <b className="text-gray-700">{Math.round(t.invested).toLocaleString()}</b></span>
                      <span>현재 <b className={signColor(t.pnl)}>{Math.round(t.current).toLocaleString()}</b></span>
                      <span>전체 <b className={signColor(t.pnl)}>{formatSigned(Math.round(t.pnl))} ({t.pct >= 0 ? "+" : ""}{t.pct.toFixed(2)}%)</b></span>
                      <span>오늘 <b className={signColor(t.dayDiff)}>{formatSigned(Math.round(t.dayDiff))} ({t.dayPct >= 0 ? "+" : ""}{t.dayPct.toFixed(2)}%)</b></span>
                    </div>
                  </div>
                );
              };
              const block = (sections: MarketSection[], key: string, label: string) => {
                const sec = sections.find(s => s.key === key);
                return sec ? (
                  <div key={key}>
                    {sectionHead(label, sec.stocks)}
                    <div className="grid grid-cols-1 gap-2">{sec.stocks.map(renderCard)}</div>
                  </div>
                ) : null;
              };
              // 행(2단 페어) — 앵커는 행 div 에 (PC 점프바가 행 단위). 둘 다 없으면 생략.
              const rowDiv = (sections: MarketSection[], idp: string, rowName: string, pairs: [string, string][]) => {
                if (!pairs.some(([k]) => sections.some(s => s.key === k))) return null;
                return (
                  <div id={`pcmsplit-${idp}-${rowName}`} style={{ scrollMarginTop: splitScrollMargin }}
                       className="grid grid-cols-1 lg:grid-cols-2 gap-x-3 gap-y-3 items-start">
                    {pairs.map(([k, l]) => block(sections, k, l))}
                  </div>
                );
              };
              const marketGrid = (sections: MarketSection[], idp: string) => (
                <>
                  {rowDiv(sections, idp, "row1", [["KOSPI", "코스피"], ["KOSDAQ", "코스닥"]])}
                  {rowDiv(sections, idp, "row2", [["ETF", "ETF"], ["기타", "기타"]])}
                </>
              );
              const groupHeader = (text: string) => (
                <div className="text-[11px] font-bold text-gray-500 px-0.5">{text}</div>
              );
              if (marketSplitData.mode === "flat") {
                // 내꺼먼저 OFF — 시장만 분리 (보유/관심 섞임)
                return <div className="space-y-3">{marketGrid(marketSplitData.sections, "m")}</div>;
              }
              // 내꺼먼저 ON — 내꺼(보유) / 내꺼아님(관심) 으로 먼저, 각 안에서 시장
              const { held, notHeld } = marketSplitData;
              return (
                <div className="space-y-3">
                  {held.length > 0 && (
                    <div id="pcmsplit-held" className="space-y-3" style={{ scrollMarginTop: splitScrollMargin }}>
                      {groupHeader("📌 내꺼 (보유)")}
                      {marketGrid(held, "held")}
                    </div>
                  )}
                  {notHeld.length > 0 && (
                    <div id="pcmsplit-nh" className="space-y-3 pt-1" style={{ scrollMarginTop: splitScrollMargin }}>
                      {groupHeader("👀 내꺼 아님 (관심)")}
                      {marketGrid(notHeld, "nh")}
                    </div>
                  )}
                </div>
              );
            })()}
            {/* 점진 렌더 sentinel — 여기가 보이면 다음 20개를 그린다 */}
            {incHasMore && <div ref={incSentinelRef} className="h-1" />}
            {/* 하단 티커바 위에 붙도록 bottom 오프셋 — 티커바 접으면 0 */}
            {/* 합계 바 — 접으면 **아래로 내려가 숨는다**(서랍). 바 위쪽 왼쪽에 붙은 '합계' 책갈피가 같이 내려와
                화면 아래 가장자리에 걸린다 — 책갈피 하나로 접고 편다(사용자 요청 2026-10-23, 옛 ◀ / 합계 ▶).
                clip-path — 내려간 바는 잘라 숨기되 위로 삐져나온 책갈피·'내꺼먼저' 배지는 보이게 위로 40px 여유. */}
            <div style={{ bottom: 0 }}
                 className="sticky z-40 mt-3 w-full [clip-path:inset(-40px_0_0_0)] pointer-events-none">
              <div className={`relative w-full flex flex-wrap items-start gap-2 pointer-events-auto
                               transition-transform duration-300 ease-out
                               ${totalsHidden ? "translate-y-full" : "translate-y-0"}`}>
                <button type="button" onClick={() => setTotalsHidden(!totalsHidden)}
                        title={totalsHidden ? "합계 다시 보기" : "합계 바 아래로 접기"}
                        className={`absolute bottom-full left-3 px-2.5 py-0.5 rounded-t-md text-[11px] font-bold
                                    border border-b-0 shadow-sm whitespace-nowrap
                                    ${totalsHidden ? "bg-indigo-50 text-indigo-700 border-indigo-300" : "bg-gray-100 text-gray-500 border-gray-300 hover:bg-gray-200"}`}>
                  합계 {totalsHidden ? "▲" : "▼"}
                </button>
                <TotalRow holdings={visible} prices={priceMap}
                          account={activeTab}
                          aggregated={activeTab === MY_STOCKS_TAB_KEY}
                          scopeAccounts={folderScope}
                          heldFirst={heldFirst} onToggleHeldFirst={toggleHeldFirst}
                          pnlOpen={pnlOpen} onTogglePnl={togglePnl}
                          onDepositChange={() => setReloadKey(k => k + 1)} />
                {pnlOpen && <TodayPnLTable holdings={visible} prices={priceMap} />}
                <TodayRealizedCard trades={allTrades} account={activeTab}
                                   aggregated={activeTab === MY_STOCKS_TAB_KEY}
                                   scopeAccounts={folderScope}
                                   holdings={visible} prices={priceMap} nameMap={nameMap} />
              </div>
            </div>
          </>
        )}
      </main>

      {/* 하단 고정 지수 티커바 (S&P500·선물·러셀·다우·필반·VIX) — 폴링 주기마다 자동 갱신 */}

      {/* 자동 동기화 충돌 — 양쪽 다 바뀌었을 때만 뜬다 */}
      <SyncConflictBar onChanged={() => setReloadKey(k => k + 1)} />
      {/* 지수 서랍 — 어느 탭에서든 지금 탭을 둔 채 오른쪽에서 꺼내 본다(사용자 2026-11-09) */}
      <IndexSideDrawer />

      <OnboardingDialog onOpenSettings={() => setSettingsOpen(true)} onDone={onboardDone} />

      <GuideTour />

      <SettingsDialog
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onChanged={() => setReloadKey(k => k + 1)}
        groups={userGroups}
      />

      <FeedbackDialog
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
      <QnaFab />

      <SearchDialog
        isOpen={searchOpen}
        onClose={() => { setSearchOpen(false); setSearchInitQuery(""); }}
        onAdded={() => setReloadKey(k => k + 1)}
        initialQuery={searchInitQuery}
      />

      <EditHoldingDialog
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        stock={editing}
        curPrice={editing ? priceMap.get(editing.ticker)?.price : undefined}
        onChanged={() => setReloadKey(k => k + 1)}
      />

      {editAllStock && (
        <MyStockEditDialog
          ticker={editAllStock.ticker}
          name={editAllStock.name}
          onClose={() => setEditAllStock(null)}
          onChanged={() => setReloadKey(k => k + 1)}
        />
      )}

      <MemoDialog
        isOpen={!!memoTicker}
        onClose={() => setMemoTicker(null)}
        ticker={memoTicker}
        stockName={memoTicker
          ? (holdings.find(h => h.ticker === memoTicker)?.name)
          : undefined}
        curPrice={memoTicker ? priceMap.get(memoTicker)?.price : undefined}
        avgPrice={memoTicker
          ? (() => {
              const h = holdings.find(s => s.ticker === memoTicker && s.shares > 0);
              return h?.avg_price;
            })()
          : undefined}
        onChanged={() => setReloadKey(k => k + 1)}
      />

      <DonateDialog isOpen={donateOpen} onClose={() => setDonateOpen(false)} />
      <SimpleViewModal isOpen={simpleOpen} onClose={() => setSimpleOpen(false)}
                       title={tabs.find(t => t.key === activeTab)?.label ?? activeTab}
                       stocks={sortedVisible} priceMap={priceMap} chartMap={chartMap}
                       targetMap={new Map(krxTickers.map(t => [t, naverMap.get(t)?.consensus?.target]))}
                       onOpenValuation={setValuationTicker} krRegMap={krRegMap} />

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
                                // ETF 구성 창은 닫지 않고 검색만 위에 띄움 (SearchDialog z-[60] > ETF z-50)
                                setSearchInitQuery(q);
                                setSearchOpen(true);
                              }} />
      )}

      <CompareHost />
      <TilePopupHost />
      <ForeignStockInfoHost />
      {valuationTicker && (() => {
        // 보유종목이면 평단/이름 사용, 비보유(예: ETF비교에서 연 ETF)면 전달받은 이름 폴백.
        const s = holdings.find(h => h.ticker === valuationTicker);
        const nm = s?.name ?? valuationName ?? valuationTicker;
        return (
          <ValuationModal
            isOpen={true}
            onClose={() => { setValuationTicker(null); setValuationName(null); setValuationSec(undefined); }}
            ticker={valuationTicker}
            name={nm}
            curPrice={priceMap.get(valuationTicker)?.price}
            todayBar={(() => { const p = priceMap.get(valuationTicker); return p ? { open: p.open, high: p.high, low: p.low } : undefined; })()}
            myAvgPrice={s && s.shares > 0 ? s.avg_price : undefined}
            entryPrice={memos.get(valuationTicker)?.entryPrice}
            onRequestSearch={(q) => { setSearchInitQuery(q); setSearchOpen(true); }}
            initialSection={valuationSec ?? "live"}   // 첫 화면 = 실시간(사용자 요청 2026-10-23)
          />
        );
      })()}
    </div>
  );
}

// 글로벌 lastRefresh 기반 RefreshIndicator — 클릭 시 전체 쿼리 갱신(수동 모드 핵심)
function RefreshIndicatorGlobal({ refetchIntervalMs }: { refetchIntervalMs: number }) {
  const ts = useLastRefresh();
  if (ts === 0) return null;
  return <RefreshIndicator dataUpdatedAt={ts} refetchIntervalMs={refetchIntervalMs}
                           onRefresh={() => void queryClient.invalidateQueries()} />;
}

function AppRoot() {
  const isMobile = useIsMobile();
  const [ready, setReady] = useState(false);

  // PC/모바일 공통 — 부팅 1회: 레거시 데이터 정리 + 마이그레이션
  // 완료 전 children mount 차단 → race condition 방지
  useEffect(() => {
    void (async () => {
      const removed = await cleanupReservedAccounts();
      const migrated = await migrateEmptyAccountToHolding();
      // 고아 예수금 정리 — 삭제/이름변경된 그룹의 잔여 예수금이 '내주식' 총자산에 잡히던 문제
      const prunedDeposits = await pruneOrphanDeposits();
      // 묵은 파생필드(todayShares/todayCost) 1회 정리 — 과거 누수로 '오늘=전체손익' 굳던 값 제거
      const purgedDerived = await purgeDerivedHoldingFields();
      if (removed > 0 || migrated > 0 || prunedDeposits > 0 || purgedDerived > 0) {
        // eslint-disable-next-line no-console
        console.log(`[boot] cleaned=${removed}, migrated=${migrated}, deposits=${prunedDeposits}, purgedDerived=${purgedDerived}`);
        await queryClient.invalidateQueries({ queryKey: ["m-holdings"] });
      }
      setReady(true);
      // 깨진 종목명(인코딩 U+FFFD) 백그라운드 복구 — 정상 출처에서 이름 재취득 후 덮어씀. UI 비차단.
      void repairBrokenNames(fetchKrStockName).then(fixed => {
        if (fixed > 0) {
          // eslint-disable-next-line no-console
          console.log(`[boot] repaired ${fixed} broken name(s)`);
          void queryClient.invalidateQueries();
        }
      }).catch(() => { /* 복구 실패 — 무시 */ });
    })();
  }, []);

  if (!ready) return null;
  return <>{isMobile ? <MobileSimpleView /> : <Dashboard />}<HeatmapPopupHost /><FindBar /><BrokerLockPopup /></>;   // FindBar = 데스크톱 앱 Ctrl+F·⌘F 찾기   // 🗺️ 히트맵 팝업(카드 딥링크)
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppRoot />
    </QueryClientProvider>
  );
}

export default App;
