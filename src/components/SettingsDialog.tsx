import { getCloseToTray, setCloseToTray } from "../lib/desktopClose";
import { DriveRestorePanel } from "./DriveRestorePanel";
import { DesktopVersionBadge } from "./DesktopVersionBadge";
import { ProxyFallbackNote, ProxyDownNote } from "./ProxyListNotes";
import { BrokerLinkSection } from "./BrokerLinkSection";
import { KisLinkSection } from "./KisLinkSection";
import { useCallback, useEffect, useRef, useState } from "react";
import { Settings, Cpu } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  exportAll, replaceAllHoldings, replaceAllPeaks, applyImportedSettings, replaceAllMemos, replaceAllTrades,
} from "../lib/db";
import {
  getPersonalProxies, setPersonalProxies, type PersonalProxy,
  fetchProxyUsage, type ProxyUsage,
  getPersonalPollMs, setPersonalPollMs, POLL_OPTIONS, PUBLIC_MIN_POLL_MS, pollLabel,
  getDimSleepingEnabled, setDimSleepingEnabled,
  checkPersonalProxyPostSupport,
  invalidatePersonalProxyStatusCache,
  isLocalProxyUrl,
  type PersonalProxyStatus,
} from "../lib/proxyConfig";
import { getTodayProxyCalls, getRecentProxyCalls } from "../lib/usageCounter";
import { resetProxyStats } from "../lib/proxyStatus";
import { useExtensionProxyVersion, EXPECTED_EXTENSION_VERSION, compareVersion, EXTENSION_DOWNLOAD_URL } from "../lib/extensionProxy";
import { isDesktopApp } from "../lib/nativeProxy";
import { appConfirm } from "../lib/appDialog";
import { setNightBg, useNightBg } from "../lib/nightBg";

// 맥·윈도우·안드로이드 앱 모음 — 고정 릴리스(파일 이름 고정, .github/workflows/desktop.yml)
const APPS_RELEASE = "https://github.com/hanjungwoo3/portfolio-web/releases/download/apps";

const UPDATE_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/UPDATE-POST-SUPPORT.md";
const LOCAL_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/local-proxy/README.md";
const EXT_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/extension/README.md";
// 전용 프록시 배포 가이드 — Deno 가 가장 빠르다(브라우저만, GitHub 1클릭 가입).
// Cloudflare 는 기능은 같지만 가입 절차가 길어 두 번째로 둔다.
const DENO_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/deno-proxy/README.md";
const CF_GUIDE_URL = "https://github.com/hanjungwoo3/portfolio-web/blob/main/workers/proxy/DEPLOY-USER.md";
import { getIndependentGroupsMode, setIndependentGroupsMode } from "../lib/groupMode";
import { getTabVisibility, setTabVisibility, getMarketSplit, setMarketSplit, TAB_VIS_ITEMS, type TabVisibility } from "../lib/tabVisibility";
import { getGroupFolders, setGroupFolders, type GroupFolder } from "../lib/groupFolders";
import { FolderMembersEditor } from "./FolderMembersEditor";
import { SettingsTabBar } from "./SettingsTabBar";
import { ChartRangeToggle } from "./ChartRangeToggle";
import { ReviewSection } from "./ReviewSection";
import { getLastSettingsTab, setLastSettingsTab, type SettingsTabKey } from "../lib/settingsTabs";
import { findTickerConflicts, type TickerConflict } from "../lib/db";
import { GroupConflictDialog } from "./GroupConflictDialog";
import { detectPortfolioJson } from "../lib/portfolioImport";
import { getAuthDiag, grantExtensionAuth, explainExtAuthFailure, canUseExtensionAuth, hasExtensionAuth } from "../lib/googleAuth";
import {
  getSyncState, getLastSyncedAt, disableSync, pauseSync, resumeSync, reconcileOnEnable,
  uploadToDrive, downloadFromDrive, tryRestoreSession,
  setPendingSyncAction, peekPendingSyncAction, clearPendingSyncAction,
  type PendingSyncAction,
} from "../lib/syncManager";
import { isSignedIn, getAccessToken, wasSignedIn, signIn } from "../lib/googleAuth";
import { useEscClose } from "../lib/useEscClose";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onChanged: () => void;          // 적용 후 부모 reload 트리거
  groups?: string[];              // 사용자 그룹 이름 (폴더 관리용)
}

export function SettingsDialog({ isOpen, onClose, onChanged, groups = [] }: Props) {
  useEscClose(isOpen, onClose);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const downOnBackdropRef = useRef(false);
  const [proxies, setProxies] = useState<PersonalProxy[]>([]);
  // 확장 감지 — 핸드셰이크가 끝나면 구독으로 알아서 리렌더된다. null = 확장 없음.
  const extVersion = useExtensionProxyVersion();
  const extReady = extVersion !== null;
  // 개발자 모드 확장은 자동 업데이트가 없다 → 낡은 버전이면 재설치를 안내한다.
  const extOutdated = extReady && compareVersion(extVersion, EXPECTED_EXTENSION_VERSION) < 0;
  // 프록시별 사용량 (워커 /usage) — url → 결과/상태
  const [usage, setUsage] = useState<Record<string, ProxyUsage | "unsupported" | "loading">>({});
  const [pollMs, setPollMs] = useState(10_000);
  // syncState 값은 더 이상 직접 안 읽음(저장/불러오기 항상 노출) — setter 로 만료 시 상태만 갱신
  const [syncStateNow, setSyncState] = useState(getSyncState());
  const [autoBusy, setAutoBusy] = useState(false);
  const [extBusy, setExtBusy] = useState(false);
  const [extMsg, setExtMsg] = useState("");
  // 확장 동의 여부 — null=확인 중. 동의가 끝났으면 버튼을 아예 안 그린다.
  const [extGranted, setExtGranted] = useState<boolean | null>(null);
  const [proxyStatus, setProxyStatus] = useState<PersonalProxyStatus | "checking">("checking");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncBusyMsg, setSyncBusyMsg] = useState("");   // 진행 중 오버레이 메시지
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(getLastSyncedAt());
  const [signedIn, setSignedIn] = useState(isSignedIn());
  const nightBg = useNightBg();   // 헤더 🌙 와 같은 값  // 구글 로그인 여부 (UI 반응형)
  // 자동 갱신 실패 기록 — 설정을 열 때 한 번 읽는다(성공하면 googleAuth 가 지운다).
  const authDiag = getAuthDiag();
  const [independentMode, setIndependent] = useState(getIndependentGroupsMode());
  const [conflicts, setConflicts] = useState<TickerConflict[] | null>(null);
  const [tabVis, setTabVis] = useState(getTabVisibility());
  const [folders, setFolders] = useState<GroupFolder[]>([]);
  const [newFolderName, setNewFolderName] = useState("");
  const [tab, setTab] = useState<SettingsTabKey>(getLastSettingsTab());
  const pickTab = (t: SettingsTabKey) => { setTab(t); setLastSettingsTab(t); };

  const persistFolders = (next: GroupFolder[]) => {
    setFolders(next);
    setGroupFolders(next);
    onChanged();
  };
  const addFolder = () => {
    const n = newFolderName.trim();
    if (!n || folders.some(f => f.name === n)) return;
    persistFolders([...folders, { name: n, groups: [] }]);
    setNewFolderName("");
  };
  const toggleTab = (key: keyof TabVisibility, v: boolean) => {
    const next = { ...tabVis, [key]: v };
    setTabVis(next);
    setTabVisibility({ [key]: v });
    // 라벨도 공용 목록에서 — 손으로 적은 지도는 키가 늘 때마다 조용히 빠진다(undefined 표시).
    const label = TAB_VIS_ITEMS.find(x => x.key === key)?.label ?? String(key);
    setStatusMsg(`✅ ${label} 탭: ${v ? "표시" : "숨김"}`);
    onChanged();
  };

  const handleIndependentToggle = async (next: boolean) => {
    if (next) {
      // ON 으로 토글 — 즉시 적용 (확인창)
      if (!(await appConfirm(
        "그룹별 독립 보유(다중 계좌) 모드를 켤까요?\n\n"
        + "같은 종목을 그룹마다 다른 수량·평단으로 따로 관리합니다.\n"
        + "※ 즉시 적용됩니다 (하단 '적용' 버튼과 무관)."
      ))) return;   // 취소 시 체크박스 원복
      setIndependentGroupsMode(true);
      setIndependent(true);
      window.alert("✅ 그룹별 독립 보유 모드 ON (적용됨)");
      onChanged();
    } else {
      // OFF 로 토글 — 충돌 검사 후 모달 (있으면)
      const list = await findTickerConflicts();
      if (list.length === 0) {
        if (!(await appConfirm(
          "그룹별 동기화 모드로 바꿀까요?\n\n"
          + "같은 종목은 모든 그룹에서 동일한 수량·평단을 갖습니다.\n"
          + "※ 즉시 적용됩니다."
        ))) return;
        setIndependentGroupsMode(false);
        setIndependent(false);
        window.alert("✅ 그룹별 동기화 모드 (적용됨)");
        onChanged();
      } else {
        // 모달 띄워 사용자에게 해결 방법 묻기 — 모달 닫힌 후 모드 전환
        setConflicts(list);
      }
    }
  };

  // 다이얼로그 열릴 때마다 현재 데이터 로드
  useEffect(() => {
    if (!isOpen) return;
    const px = getPersonalProxies();
    setProxies(px);
    refreshUsage(px);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    setPollMs(getPersonalPollMs());
    setSyncState(getSyncState());
    setLastSyncedAt(getLastSyncedAt());
    setIndependent(getIndependentGroupsMode());
    // 개인 프록시 POST 호환성 검증 — 캐시된 결과 우선, 없으면 비동기 호출
    setProxyStatus("checking");
    void checkPersonalProxyPostSupport().then(setProxyStatus);
    setFolders(getGroupFolders());
    // 다이얼로그 열 때 — 토큰 silent refresh 시도, 실패하면 자동 logout (설정 안에서만 표시)
    // 평소 다른 곳에선 로그인 UI 가 안 보임 (업로드/다운로드 시점에만 필요)
    setSignedIn(isSignedIn());
    void (async () => {
      if (isSignedIn()) {
        void tryRestoreSession();   // 백그라운드 silent refresh
        return;
      }
      if (!wasSignedIn()) return;
      const token = await getAccessToken();
      setSignedIn(!!token);
      if (!token && getSyncState() !== "unconfigured") {
        await disableSync();
        setSyncState("unconfigured");
        setLastSyncedAt(null);
        setStatusMsg("ℹ️ 로그인이 만료되어 자동 로그아웃 — 다시 로그인해 주세요");
      }
    })();
    void (async () => {
      const data = await exportAll();
      setStatusMsg(`현재: 종목 ${data.holdings.length}건`);
    })();
  }, [isOpen]);

  // ─── Drive 저장/불러오기 — 로그인 안 돼 있으면 로그인 후 자동 재개 ───
  // 토큰 만료/미로그인 에러 공통 처리 → 로그아웃 상태로 전환
  const handleSyncAuthError = useCallback(async (msg: string): Promise<boolean> => {
    if (/Not signed in|401|invalid.?token/i.test(msg)) {
      await disableSync();
      setSyncState("unconfigured");
      setSignedIn(false);
      setLastSyncedAt(null);
      setStatusMsg("ℹ️ 로그인이 만료되어 자동 로그아웃 — 다시 로그인해 주세요");
      return true;
    }
    return false;
  }, []);

  // 설정을 열 때 확장 동의 여부를 조용히 확인한다(팝업 없는 경로).
  useEffect(() => {
    if (!isOpen) return;
    if (!canUseExtensionAuth()) { setExtGranted(null); return; }
    let alive = true;
    void hasExtensionAuth().then(ok => { if (alive) setExtGranted(ok); });
    return () => { alive = false; };
  }, [isOpen]);

  const doUpload = useCallback(async () => {
    setSyncBusy(true);
    setSyncBusyMsg("Drive 에 저장 중...");
    try {
      await uploadToDrive();
      // 자동 동기화가 켜져 있으면 끄지 않는다 — 예전엔 수동 저장 한 번에 자동이 꺼졌다.
      if (getSyncState() !== "on") { pauseSync(); setSyncState("off"); }
      setSignedIn(true);
      setLastSyncedAt(getLastSyncedAt());
      setStatusMsg("✅ Drive 에 저장됨");
    } catch (e) {
      const msg = (e as Error).message;
      if (await handleSyncAuthError(msg)) return;
      alert(`❌ Drive 저장 실패\n\n${msg}\n\n네트워크 문제일 수 있습니다.`);
      setStatusMsg(`⚠️ ${msg}`);
    } finally { setSyncBusy(false); setSyncBusyMsg(""); }
  }, [handleSyncAuthError]);

  const doDownload = useCallback(async () => {
    if (!(await appConfirm("Drive 의 데이터로 이 기기를 덮어씁니다. 계속할까요?"))) return;
    setSyncBusy(true);
    setSyncBusyMsg("Drive 에서 불러오는 중...");
    try {
      const ok = await downloadFromDrive();
      if (ok) {
        onChanged();
        if (getSyncState() !== "on") { pauseSync(); setSyncState("off"); }
        setSignedIn(true);
        setLastSyncedAt(getLastSyncedAt());
        window.alert("✅ Drive 에서 불러왔습니다.");
        onClose();   // 닫아서 메인 UI(그룹 폴더 등) 즉시 반영
      } else {
        alert("⚠️ Drive 에 저장된 데이터가 없습니다.\n\n먼저 [↑ 저장하기] 로 현재 기기 데이터를 Drive 에 저장하세요.");
        setStatusMsg("⚠️ Drive 에 데이터 없음");
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (await handleSyncAuthError(msg)) return;
      alert(`❌ Drive 가져오기 실패\n\n${msg}\n\n네트워크 문제일 수 있습니다.`);
      setStatusMsg(`⚠️ ${msg}`);
    } finally { setSyncBusy(false); setSyncBusyMsg(""); }
  }, [handleSyncAuthError, onChanged, onClose]);

  // 데스크톱 앱 로그인이 끝나면 바로 잇는 동작 — startLoginThen 은 deps 가 비어 최신 함수를 ref 로 본다
  const doUploadRef = useRef(doUpload); doUploadRef.current = doUpload;
  const doDownloadRef = useRef(doDownload); doDownloadRef.current = doDownload;

  // 미로그인 시 — 동작 저장 후 로그인 redirect. 돌아오면 resume 효과가 자동 실행.
  const startLoginThen = useCallback((action: PendingSyncAction) => {
    setPendingSyncAction(action);
    setStatusMsg("Google 로그인 중...");
    setSyncBusy(true);
    setSyncBusyMsg("Google 로그인 중...");
    // 웹은 전체 페이지 redirect — 이후 코드는 실행 안 됨.
    //   데스크톱 앱은 브라우저 로그인 뒤 제자리에서 끝난다 → 스피너를 걷고 맡겨 둔 동작을 바로 잇는다
    void signIn().then(ok => {
      setSyncBusy(false); setSyncBusyMsg("");
      if (!ok) { clearPendingSyncAction(); setStatusMsg("⚠️ Google 로그인 실패·취소"); return; }
      clearPendingSyncAction();
      setSignedIn(true);   // 화면을 '로그인됨'으로 — 안 하면 창을 닫았다 열어야 바뀌었다(사용자 지적)
      setStatusMsg("✅ Google 로그인됨");
      if (action === "upload") void doUploadRef.current();
      else void doDownloadRef.current();
    });
  }, []);

  const onUploadClick = useCallback(() => {
    if (isSignedIn()) void doUpload();
    else startLoginThen("upload");
  }, [doUpload, startLoginThen]);

  const onDownloadClick = useCallback(() => {
    if (isSignedIn()) void doDownload();
    else startLoginThen("download");
  }, [doDownload, startLoginThen]);

  // 로그인 redirect 복귀 후 설정이 다시 열리면 — 저장해둔 동작 자동 재개
  useEffect(() => {
    if (!isOpen) return;
    const pending = peekPendingSyncAction();
    if (!pending) return;
    clearPendingSyncAction();
    if (!isSignedIn()) return;   // 로그인 취소/실패 — 조용히 폐기
    // effect 본문에서 직접 setState 회피 — 다음 tick 에 실행
    const t = setTimeout(() => {
      if (pending === "upload") void doUpload();
      else void doDownload();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // 행 편집 헬퍼
  const updateProxy = (i: number, patch: Partial<PersonalProxy>) =>
    setProxies(ps => ps.map((p, idx) => idx === i ? { ...p, ...patch } : p));
  const removeProxy = (i: number) => setProxies(ps => ps.filter((_, idx) => idx !== i));
  const addProxy = () => setProxies(ps => [...ps, { url: "", enabled: true }]);

  const hasEnabledProxy = proxies.some(p => p.enabled && p.url.trim() !== "");
  // 5·10초 빠른 폴링 허용 조건 — 공개 인프라를 안 쓰는 경우.
  const fastPollAllowed = hasEnabledProxy || extReady;

  // 켜진 프록시들 사용량 조회 (워커 /usage)
  const refreshUsage = (list: PersonalProxy[]) => {
    for (const p of list) {
      const url = p.url.trim().replace(/\/+$/, "");
      if (!p.enabled || !url) continue;
      setUsage(u => ({ ...u, [url]: "loading" }));
      void fetchProxyUsage(url).then(r => setUsage(u => ({ ...u, [url]: r ?? "unsupported" })));
    }
  };

  // 한 프록시 실제 호출 검증 (Naver 검색 health check)
  const verifyOne = async (v: string): Promise<boolean> => {
    try {
      const testTarget = "https://m.stock.naver.com/api/json/search/searchListJson.nhn?keyword=samsung";
      const resp = await fetch(`${v}/?url=${encodeURIComponent(testTarget)}`, {
        method: "GET", signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return false;
      const text = await resp.text();
      return text.trimStart().startsWith("{") || text.trimStart().startsWith("[");
    } catch { return false; }
  };

  const saveProxies = async () => {
    // 형식 검증 (비어있지 않은 url 만)
    for (const p of proxies) {
      const v = p.url.trim();
      if (!v) continue;
      try {
        const u = new URL(v);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("proto");
      } catch {
        alert(`❌ 잘못된 URL 형식\n입력: ${v}\n\n예: https://your-proxy.workers.dev`);
        return;
      }
    }
    const cleaned = proxies
      .map(p => ({ url: p.url.trim().replace(/\/+$/, ""), enabled: !!p.enabled }))
      .filter(p => p.url);

    // 켜진 프록시들 실제 호출 검증 (하나라도 실패하면 경고만, 저장은 진행)
    const enabled = cleaned.filter(p => p.enabled);
    if (enabled.length > 0) {
      setStatusMsg("⏳ 프록시 검증 중...");
      const results = await Promise.all(enabled.map(p => verifyOne(p.url)));
      const failed = enabled.filter((_, i) => !results[i]).map(p => p.url);
      if (failed.length > 0) {
        const ok = await appConfirm(`⚠️ 응답 확인 실패한 프록시:\n${failed.join("\n")}\n\n그래도 저장할까요? (오타·미배포 가능)`);
        if (!ok) { setStatusMsg(""); return; }
      }
    }

    setPersonalProxies(cleaned);
    const saved = getPersonalProxies();
    setProxies(saved);
    refreshUsage(saved);
    resetProxyStats();              // 옛 down 상태 제거 → 적응형 polling 즉시 정상화
    queryClient.invalidateQueries();
    invalidatePersonalProxyStatusCache();
    setProxyStatus("checking");
    void checkPersonalProxyPostSupport().then(setProxyStatus);
    setFolders(getGroupFolders());
    onChanged();
    const n = cleaned.filter(p => p.enabled).length;
    setStatusMsg(n === 0
      ? "✅ 전용 프록시 없음 — 공개 4-way 사용"
      : `✅ 전용 프록시 ${n}개 적용${n > 1 ? " (요청마다 랜덤 분산)" : ""}`);
  };

  const handlePollChange = (ms: number) => {
    setPollMs(ms);
    setPersonalPollMs(ms);
    setStatusMsg(ms === 0
      ? "✅ 수동 모드 — 자동 갱신 끔 (갱신 버튼/탭 진입 시에만)"
      : `✅ 폴링 주기 ${ms / 1000}초 적용`);
    onChanged();
  };

  if (!isOpen) return null;

  // 파일로 저장 — 현재 전체 데이터/설정을 .json 파일로 다운로드
  const handleDownloadFile = async () => {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `portfolio_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("💾 파일로 저장됨");
  };

  // 파싱된 데이터 적용 (덮어쓰기)
  const applyResult = async (result: ReturnType<typeof detectPortfolioJson>) => {
    if (!result || result.kind === "error") {
      alert(`❌ 불러올 수 없는 파일입니다\n\n${result?.kind === "error" ? result.error : ""}`);
      return;
    }
    if (!(await appConfirm(
      "이 파일로 덮어쓸까요?\n\n"
      + "⚠️ 현재 보유·예수금·그룹·폴더·탭 등 모든 데이터/설정이 교체됩니다.\n"
      + "되돌릴 수 없습니다."
    ))) return;
    setBusy(true);
    try {
      if (result.kind === "holdings" || result.kind === "combined") await replaceAllHoldings(result.stocks);
      if (result.kind === "peaks" || result.kind === "combined") await replaceAllPeaks(result.peaks);
      if (result.kind === "holdings" || result.kind === "combined") {
        applyImportedSettings(result.settings);
        if (result.memos) await replaceAllMemos(result.memos);
        if (result.trades) await replaceAllTrades(result.trades);
      }
      setStatusMsg("💾 가져오기 완료");
      onChanged();
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      alert(`❌ 적용 실패\n\n${msg}`);
    } finally {
      setBusy(false);
    }
  };

  // 파일에서 불러오기 — .json 선택 → 파싱 → 적용
  const handleLoadFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        await applyResult(detectPortfolioJson(await f.text()));
      } catch {
        alert("❌ 파일 읽기 실패");
      }
    };
    input.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center
                     bg-black/40 p-4"
         onMouseDown={e => { downOnBackdropRef.current = e.target === e.currentTarget; }}
         onClick={e => {
           if (e.target === e.currentTarget && downOnBackdropRef.current) onClose();
         }}>
      <div className="relative bg-white rounded-lg shadow-xl max-w-2xl w-full
                       max-h-[90vh] flex flex-col">
        {/* ─── 진행 중 오버레이 — 업로드/다운로드/로그인 시 ─── */}
        {syncBusy && syncBusyMsg && (
          <div className="absolute inset-0 z-10 bg-white/80 backdrop-blur-sm
                          rounded-lg flex items-center justify-center">
            <div className="bg-white border border-gray-200 rounded-lg shadow-lg
                            px-6 py-4 flex items-center gap-3">
              <span className="inline-block w-5 h-5 border-2 border-blue-500
                               border-t-transparent rounded-full animate-spin" />
              <span className="text-sm font-medium text-gray-800">
                {syncBusyMsg}
              </span>
            </div>
          </div>
        )}
        <header className="px-5 py-3 border-b bg-gray-50 flex items-center gap-3">
          <h2 className="text-lg font-bold shrink-0 inline-flex items-center gap-1.5">
            <Settings size={18} strokeWidth={2.2} className="text-slate-700" /> 설정
          </h2>
          <span className="text-xs text-gray-500 truncate">{statusMsg}</span>
          {/* 개발이력 — GitHub commit 로그 (외부 링크: 새 탭).
              헤더 우측에 border 박스 + ↗ 으로 외부 링크임을 명시 */}
          <a href="https://github.com/hanjungwoo3/portfolio-web/commits/main/"
             target="_blank" rel="noopener noreferrer"
             className="ml-auto inline-flex items-center gap-1 px-2 py-1
                        border border-blue-200 rounded
                        text-[11px] text-blue-700 bg-blue-50/50
                        hover:bg-blue-100/70 hover:border-blue-300
                        whitespace-nowrap">
            GitHub 의 최근 변경/수정 commit 목록 <span className="text-[9px]">↗</span>
          </a>
          <button onClick={onClose}
                  className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </header>
        <SettingsTabBar tab={tab} onChange={pickTab} />

        <div className="px-5 py-3 space-y-3 flex-1 flex flex-col min-h-0 overflow-y-auto">
          {tab === "sync" && (<>
          {/* Google Drive 동기화 */}
          <div className="border border-gray-200 rounded p-2.5 bg-emerald-50/40 space-y-1.5">
            <div className="text-xs font-bold text-gray-700">
              💾 Google Drive 동기화
            </div>
            <div className="text-[11px] text-gray-500 leading-relaxed">
              내 드라이브에 저장하고 다른 기기에서 불러와 공유합니다.
            </div>
            {/* 로그인 안 돼 있어도 저장/불러오기 항상 노출 — 누르면 로그인 후 자동 실행 */}
            {/* ── 자동 동기화 스위치 ──────────────────────────────
                켜면 이 기기의 변경은 알아서 올라가고, 다른 기기에서 바꾼 건 창을 다시 볼 때
                자동으로 내려온다. 양쪽이 다 바뀐 경우에만 배너로 물어본다(조용히 덮지 않는다). */}
            <label className={`flex items-start gap-2 rounded border px-2 py-1.5 cursor-pointer
                               ${syncStateNow === "on" ? "border-emerald-300 bg-emerald-50"
                                                       : "border-gray-200 bg-white"}
                               ${autoBusy ? "opacity-50 pointer-events-none" : ""}`}>
              <input type="checkbox" className="mt-0.5" checked={syncStateNow === "on"} disabled={autoBusy}
                     onChange={async e => {
                       if (!e.target.checked) { pauseSync(); setSyncState("off"); return; }
                       setAutoBusy(true);
                       try {
                         // 켜기 전에 양쪽을 맞춰 기준을 세운다 — 이게 없으면 첫 검사에서
                         //   "이 기기가 바뀐 건지" 를 판별할 수 없어 매번 충돌로 뜬다.
                         resumeSync();
                         const r = await reconcileOnEnable();
                         setSyncState("on");
                         setLastSyncedAt(getLastSyncedAt());
                         if (r === "skip") setStatusMsg("🔐 로그인이 필요합니다 — ↑ 저장하기로 로그인하세요");
                         else if (r === "conflict") setStatusMsg("⚠️ 이 기기와 Drive 가 다릅니다 — 배너에서 골라주세요");
                         else setStatusMsg("✅ 자동 동기화 켜짐");
                       } catch (err) {
                         pauseSync(); setSyncState("off");
                         alert(`❌ 자동 동기화를 켜지 못했습니다\n\n${(err as Error).message}`);
                       } finally { setAutoBusy(false); }
                     }} />
              <span className="text-[11px] leading-snug">
                <b className="text-gray-700">자동 동기화</b>
                <span className="text-gray-500">
                  {" "}— 변경하면 알아서 올리고, 다른 기기에서 바꾼 건 창을 다시 볼 때 받아옵니다.
                  양쪽이 모두 바뀐 경우에만 물어봅니다.
                </span>
              </span>
            </label>
            <div className="space-y-1.5">
              {signedIn && lastSyncedAt && (
                <div className="text-[11px] text-gray-500">
                  마지막 동기화: {new Date(lastSyncedAt).toLocaleString("ko-KR")}
                </div>
              )}
              {!signedIn && (
                <div className="text-[11px] text-amber-700">
                  🔐 로그인 안 됨 — 저장/가져오기를 누르면 Google 로그인 후 그대로 실행됩니다.
                </div>
              )}
              {/* 확장 인증 — 확장은 웹과 **다른 client_id** 라 동의를 따로 받아야 한다.
                  받아 두면 토큰 갱신이 chrome.identity 로 가 **로그인 팝업이 안 뜬다**
                  (웹 GIS 는 prompt:"none" 이어도 팝업을 띄우고, 타이머에서 부르면 브라우저가
                   즉시 닫아 깜빡임만 남는다). 이미 웹으로 로그인해 둔 사용자는 signIn() 을
                  다시 안 거치므로 여기서 한 번 눌러 받는다. */}
              {canUseExtensionAuth() && extGranted === false && (
                <div className="flex items-center gap-2 flex-wrap">
                  <button disabled={extBusy}
                          onClick={async () => {
                            setExtBusy(true); setExtMsg("");
                            try {
                              const { result, reason } = await grantExtensionAuth();
                              // ★ 결과는 **버튼 옆**에 띄운다. statusMsg 는 다이얼로그 맨 위라
                              //   동기화 섹션까지 스크롤해 누르면 안 보여 '반응 없음' 으로 보였다.
                              // 실패는 크롬이 준 사유를 할 일로 바꿔 보여 준다 — 예전 '거절됐거나 구버전'
                              //   한 줄로는 크롬 프로필 로그인이 없는 사용자가 원인을 몰랐다(사용자 문의 2026-10-12).
                              const msg = result === "ok"
                                ? "✅ 완료 — 이제 갱신에 팝업이 안 뜹니다"
                                : result === "no-extension" ? "확장이 감지되지 않았습니다"
                                : `⚠️ ${explainExtAuthFailure(reason)}`;
                              setExtMsg(msg);
                              setStatusMsg(msg);
                              if (result === "ok") setExtGranted(true);   // 버튼은 사라진다
                            } finally { setExtBusy(false); }
                          }}
                          className="px-2 py-1 rounded border border-indigo-300 bg-indigo-50
                                     text-[11px] font-bold text-indigo-700 hover:bg-indigo-100
                                     disabled:opacity-50">
                    {extBusy ? "인증 중…" : "🧩 확장으로 인증 (팝업 없애기)"}
                  </button>
                  <span className={`text-[10px] ${extMsg ? "text-gray-700 font-bold" : "text-gray-500"}`}>
                    {extMsg || "선택 기능 — 1시간마다 뜨는 로그인 팝업을 없애 줍니다(크롬·크롬 프로필 로그인 필요). 안 해도 동기화는 됩니다."}
                  </span>
                </div>
              )}
              {/* 자동 갱신 실패 진단 — 1시간마다 로그아웃되는 원인을 찾기 위한 것.
                  성공하면 지워지므로, 값이 보인다는 것 자체가 마지막 갱신이 실패했다는 뜻이다. */}
              {authDiag && (
                <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-1 leading-relaxed">
                  ⚠️ 자동 로그인 갱신 실패 ·{" "}
                  {new Date(authDiag.at).toLocaleString("ko-KR")}
                  <br />
                  <span className="font-mono text-[10px] text-rose-600">
                    {authDiag.stage}
                    {authDiag.error ? ` · ${authDiag.error}` : ""}
                    {authDiag.detail ? ` · ${authDiag.detail}` : ""}
                  </span>
                </div>
              )}
              <div className="flex gap-2 flex-wrap">
                <button disabled={syncBusy}
                  onClick={onUploadClick}
                  className="px-2 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs rounded">
                  ↑ 저장하기
                </button>
                <button disabled={syncBusy}
                  onClick={onDownloadClick}
                  className="px-2 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs rounded">
                  ↓ 가져오기
                </button>
                {signedIn && (
                  <button disabled={syncBusy}
                    onClick={async () => {
                      if (!(await appConfirm("로그아웃 + 동기화 설정 해제?"))) return;
                      setSyncBusy(true);
                      try {
                        await disableSync();
                        setSyncState("unconfigured");
                        setSignedIn(false);
                        setLastSyncedAt(null);
                      } finally { setSyncBusy(false); }
                    }}
                    className="px-2 py-1 bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs rounded ml-auto">
                    🚪 로그아웃
                  </button>
                )}
              </div>
              {/* 점검용 정보는 접어 둔다(사용자 2026-12-19 "설정이 너무 산만") — 평소 누를 건 위 스위치·버튼뿐.
                  문제(자동 로그인 갱신 실패)는 접지 않고 위에 그대로 보인다. */}
              <details className="rounded border border-gray-200 bg-white/60 px-2 py-1">
                <summary className="cursor-pointer select-none text-[11px] text-gray-500 hover:text-gray-700">
                  자세히 · 문제 해결 <span className="text-gray-400">(충돌 기록 · 올림 기록 · 저장 위치 · 이전 버전 복구)</span>
                </summary>
                <div className="space-y-1.5 pt-1.5">
              {/* 최근 충돌 — 알림을 넘겨도 무엇이 바뀌었었는지 */}
              {(() => {
                try {
                  const c = JSON.parse(localStorage.getItem("gdrive_last_conflict") ?? "null") as { at: string; local: string[]; remote: string[] | null } | null;
                  return c && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-1 leading-snug">
                      최근 충돌 {new Date(c.at).toLocaleString("ko-KR")}<br />
                      이 기기: {c.local.length ? c.local.join(" · ") : "바뀐 내용 없음"}<br />
                      Drive: {c.remote == null ? "확인 못 함" : c.remote.length ? c.remote.join(" · ") : "바뀐 내용 없음"}
                    </div>
                  );
                } catch { return null; }
              })()}
              {/* 최근 자동 올림 이유 — 아무것도 안 했는데 갱신 알림이 뜰 때 원인 확인용(사용자 2026-11-07 "log 있어?") */}
              {(() => {
                try {
                  const r = JSON.parse(localStorage.getItem("gdrive_last_push_reason") ?? "null") as { at: string; why: string[] } | null;
                  return r && (
                    <div className="text-[11px] text-gray-500 leading-snug">
                      최근 자동 올림 {new Date(r.at).toLocaleString("ko-KR")} — {r.why.length ? r.why.join(" · ") : "바뀐 항목 없음(기준이 비어 있었음)"}
                    </div>
                  );
                } catch { return null; }
              })()}
              {/* 앱 전용 숨김 폴더(drive.appdata)라 드라이브 파일 목록엔 안 나온다 — "저장했는데 파일이 없다" 문의(2026-10-12) */}
              <div className="text-[10px] text-gray-400 leading-snug">
                ℹ️ 드라이브의 <b className="text-gray-500">숨겨진 앱 전용 공간</b>에 저장돼 드라이브 파일 목록엔 보이지 않습니다.
                확인: 구글 드라이브 → ⚙️ 설정 → <b className="text-gray-500">앱 관리</b> → 이 앱의 &lsquo;숨겨진 앱 데이터&rsquo;.
              </div>
                  {/* 덮어쓰기 사고 복구 — Drive 가 보관한 이전 버전(로그인돼 있을 때만) */}
                  {signedIn && <DriveRestorePanel onRestored={() => window.location.reload()} />}
                </div>
              </details>
            </div>
          </div>

          {/* 파일 백업 — 저장 / 불러오기 */}
          <div className="border border-gray-200 rounded p-2.5 bg-gray-50/60 space-y-1.5">
            <div className="text-xs font-bold text-gray-700">📁 파일 백업 (전체 데이터·설정)</div>
            <div className="flex items-center gap-1.5">
              <button onClick={() => void handleDownloadFile()}
                      className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-xs font-medium">
                💾 파일로 저장하기
              </button>
              <button onClick={handleLoadFile}
                      disabled={busy}
                      className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 disabled:opacity-40
                                 text-gray-700 rounded text-xs font-medium">
                📂 파일에서 가져오기
              </button>
            </div>
            <div className="text-[10px] text-gray-500">
              보유·예수금·그룹·폴더·탭·거래기록 등 모든 데이터를 .json 파일로 백업/복원합니다. (가져오기 = 전체 덮어쓰기)
            </div>
          </div>

          </>)}


          {/* 전용 프록시 URL */}
          {/* 폴링 주기·호출 수는 연결 탭 맨 위(사용자 2026-11-19 "값은 프록시/앱 쪽으로") — 빠른 주기가 프록시·확장·앱에 달려 있다 */}
          {tab === "connect" && (
          <div className="border border-gray-200 rounded p-2.5 bg-blue-50/30 space-y-1">
            {/* 폴링 주기 — 공개는 5분·수동만. 그보다 빠른 건 전용 전송(확장·앱·개인 워커)일 때만.
                확장·앱은 브라우저/폰이 직접 요청하므로 워커 호출 한도가 아예 없다. */}
            {/* 폭이 좁으면 버튼이 눌려 글자가 세로로 쪼개졌다("수\n동", "5\n초") →
                버튼은 줄바꿈 금지·축소 금지로 두고, 대신 줄 자체가 넘어가게 한다. */}
            <div className="flex items-center gap-1 mt-1 flex-wrap">
              <span className={`shrink-0 text-[11px] ${fastPollAllowed ? "text-gray-700" : "text-gray-400"}`}>
                폴링 주기:
              </span>
              {POLL_OPTIONS.map(ms => {
                const active = pollMs === ms;
                // 수동(0)·공개 허용 주기(30초 이상=30/60초)는 프록시 무관 선택 가능.
                // 더 빠른 5/10초는 전용 프록시 또는 확장일 때만.
                const enabled = ms === 0 || ms >= PUBLIC_MIN_POLL_MS ? true : fastPollAllowed;
                return (
                  <button key={ms}
                          onClick={() => handlePollChange(ms)}
                          disabled={!enabled}
                          className={`shrink-0 whitespace-nowrap px-2 py-0.5 text-[11px] rounded border transition
                                      ${active
                                        ? "bg-blue-600 text-white border-blue-700 font-bold"
                                        : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}
                                      ${!enabled ? "opacity-40 cursor-not-allowed" : ""}`}>
                    {pollLabel(ms)}
                  </button>
                );
              })}
              {!fastPollAllowed && (
                // 긴 안내문은 버튼을 밀어내지 않도록 제 줄을 차지한다
                <span className="basis-full text-[10px] text-gray-400 leading-snug">
                  공개는 5분 고정 — 무료 워커 한도 보호. 더 빠르게는 확장·앱·개인 프록시.
                </span>
              )}
            </div>

            {/* 이 브라우저 호출량 — 일자별 카운터 (cache 히트 제외, 실제 네트워크 호출만) */}
            <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-600">
              <span className="text-gray-500">이 브라우저 호출</span>
              <span className="tabular-nums">
                오늘 <b className="text-gray-800">{getTodayProxyCalls().toLocaleString()}</b>회
              </span>
              <span className="tabular-nums">
                최근 7일 <b className="text-gray-800">{getRecentProxyCalls(7).toLocaleString()}</b>회
              </span>
              <span className="text-[10px] text-gray-400">
                {extReady ? "(대부분 확장이 처리 — 프록시는 Yahoo 등만)"
                  : hasEnabledProxy ? "(전용 프록시 호출수)" : "(공개 프록시 합계)"}
              </span>
            </div>

          </div>)}
          {/* 크롬 확장·데스크톱 앱 — 시세를 직접 받는 길(증권사 연결도 확장이 맡는다) */}
          {tab === "connect" && (
          <div className="space-y-1">
            <div className={`text-[11px] rounded p-2 border ${extReady
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-gray-50 border-gray-200 text-gray-600"}`}>
              {extReady ? (
                <>
                  <b>🧩 크롬 확장 사용 중</b>
                  <span className="ml-1 tabular-nums opacity-70">v{extVersion}</span>
                  {" — "}시세를 <b>이 브라우저가 직접</b> 가져오고 있습니다.
                  가정용 IP 라 토스 과호출 차단(400)에 걸리지 않고 호출 한도도 없습니다.
                  아래 프록시는 <b>Yahoo(차트·과거시세·미국지수)</b> 와 확장 실패 시에만 쓰입니다.
                </>
              ) : (
                <>
                  <b>🧩 크롬 확장</b> — 설치하면 시세를 <b>브라우저가 직접</b> 가져옵니다.
                  프록시 배포도 서버 실행도 필요 없고 호출 한도가 없어, 토스 과호출 차단(400)으로
                  종목이 빈 칸이 되는 문제를 근본적으로 피합니다. 크롬·엣지 전용(모바일 불가).
                </>
              )}
              &nbsp;
              <a href={EXT_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                 className="text-blue-600 underline">확장 가이드 ↗</a>
              {extOutdated && (
                <div className="mt-1 pt-1 border-t border-amber-300 text-amber-800">
                  ⚠️ <b>새 확장 버전 v{EXPECTED_EXTENSION_VERSION}</b> 이 나왔습니다
                  (현재 v{extVersion}). 개발자 모드 확장은 자동 업데이트가 없어
                  <b> 새 zip 을 받아 다시 등록</b>해야 합니다 — 기존 폴더에 덮어쓰고 ⟳ 가 쉽습니다(삭제 후 다시 깔면 증권사 키는 구글 드라이브 백업에서 되살림).&nbsp;
                  <a href={EXTENSION_DOWNLOAD_URL} download="portfolio-proxy-extension.zip"
                     className="text-blue-600 underline">↓ 내려받기</a>
                </div>
              )}
              {/* 데스크톱 앱 창 ✕ 동작 — 바로 종료 | 트레이에 남기기(사용자 2026-11-18) */}
              {isDesktopApp() && <CloseToTrayOption />}
              {/* 데스크톱 앱 — 확장도 프록시도 없이(앱이 직접 받는다). 파일은 고정 릴리스 'apps'(이름 고정) */}
              {!isDesktopApp() && (
                <div className="mt-1 pt-1 border-t border-emerald-200">
                  <b>🖥️ 데스크톱 앱</b> <DesktopVersionBadge /> — 확장 설치 없이 앱이 시세를 직접 받습니다.&nbsp;
                  <a href={`${APPS_RELEASE}/portfolio-mac.zip`} className="text-blue-600 underline">맥</a>{" · "}
                  <a href={`${APPS_RELEASE}/portfolio-setup.exe`} className="text-blue-600 underline">윈도우 설치판</a>{" · "}
                  <a href={`${APPS_RELEASE}/portfolio.exe`} className="text-blue-600 underline">윈도우 실행형</a>
                  <span className="opacity-70"> (처음 한 번: 맥은 우클릭 → 열기, 윈도우는 추가 정보 → 실행)</span>
                </div>
              )}
            </div>
          </div>)}
          {tab === "connect" && (<>
          {/* 증권사 연결(토스 Open API) — 데스크톱 앱만 실제 연결, 웹은 안내 */}
          <BrokerLinkSection />
          <KisLinkSection />
          </>)}
          {tab === "connect" && (
          <div className="border border-gray-200 rounded p-2.5 bg-blue-50/30 space-y-1">
            {/* 전용 프록시는 대부분 손댈 일이 없어 접어 둔다(사용자 2026-12-19 설정 정리) — 등록해 둔 게 있으면 펼친다 */}
            <details open={proxies.length > 0 || proxyStatus === "outdated"}>
            <summary className="cursor-pointer select-none text-xs font-bold text-gray-700">
              🔧 내 전용 프록시 <span className="font-normal text-gray-500">(고급 · 여러 개 가능{proxies.length > 0 ? ` · ${proxies.length}개 등록` : ""})</span>
            </summary>
            <div className="text-[11px] text-gray-500">
              없으면 공개 4-way (Cloudflare/Vercel/Deno/Render). 본인 worker URL 등록 시
              본인만 사용 — 공개 부담 0, 본인 100k/일 무료. <b>여러 개 등록 후 각각 켜고 끌 수 있고,
              켜진 게 여러 개면 요청마다 랜덤 분산</b>됩니다.
              <br />
              켜진 게 <b>한 공급자뿐이면</b>(예: Cloudflare 워커만) 공개 프록시가 <b>비상용으로만</b>
              뒤에 붙습니다 — 토스는 나가는 IP 풀 단위로 막아서, 같은 공급자 워커를 늘려도 한꺼번에
              막히거든요. 평소엔 안 쓰이고 전용 프록시가 막혔을 때만 넘어갑니다.
              공급자를 둘 이상 켜두면 이 폴백은 붙지 않습니다.
              <br />
              가이드 —&nbsp;
              <a href={DENO_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                 className="text-blue-600 underline font-bold">
                Deno Deploy (가장 빠름 · 브라우저만 1~2분) ↗
              </a>
              &nbsp;·&nbsp;
              <a href={CF_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                 className="text-blue-600 underline">
                Cloudflare Worker (10분) ↗
              </a>
            </div>
            <div className="space-y-1.5">
              {extReady && proxies.length > 0 && <ProxyFallbackNote via="확장" anyEnabled={proxies.some(p => p.enabled)} />}
              {proxies.length === 0 && (
                <div className="text-[11px] text-gray-400 py-1">
                  등록된 전용 프록시 없음 — 공개 4-way 사용 중
                </div>
              )}
              {proxies.map((p, i) => {
                const url = p.url.trim().replace(/\/+$/, "");
                const u = p.enabled && url ? usage[url] : undefined;
                return (
                  <div key={i} className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <input type="checkbox" checked={p.enabled}
                             onChange={e => updateProxy(i, { enabled: e.target.checked })}
                             title={p.enabled ? "사용 중 — 끄려면 클릭" : "꺼짐 — 켜려면 클릭"}
                             className="shrink-0 w-4 h-4 accent-blue-600" />
                      <input type="text" value={p.url}
                             onChange={e => updateProxy(i, { url: e.target.value })}
                             placeholder="예: https://your-proxy.workers.dev"
                             className={`flex-1 border rounded px-2 py-1 text-xs font-mono
                                         focus:outline-none focus:border-blue-500
                                         ${p.enabled ? "" : "opacity-50 line-through"}`} />
                      <button onClick={() => removeProxy(i)} title="삭제"
                              className="shrink-0 px-1.5 py-1 text-gray-400 hover:text-rose-600 text-xs">
                        ✕
                      </button>
                    </div>
                    <ProxyDownNote url={url} enabled={p.enabled} />
                    {/* 로컬 프록시 — 한도 개념이 없어 별도 안내. 사용량 조회 전(방금 추가해
                        아직 저장 안 함)에도 반드시 무언가 그린다: u 로 감싸면 행이 통째로 비어
                        가이드 링크에 닿을 방법이 없어진다. */}
                    {isLocalProxyUrl(url) ? (
                      <div className="pl-6 text-[10px]">
                        {u && u !== "loading" && u !== "unsupported" ? (
                          <span className="text-emerald-700 tabular-nums">
                            💻 내 PC · 이번 실행 {u.requests.toLocaleString()}건 · <b>호출 한도 없음</b>
                          </span>
                        ) : u === "unsupported" ? (
                          <span className="text-amber-600">
                            ⚠️ 응답 없음 — <code className="bg-gray-100 px-1 rounded">node server.mjs</code> 실행 필요
                          </span>
                        ) : (
                          <span className="text-gray-500">
                            💻 내 PC — <code className="bg-gray-100 px-1 rounded">node server.mjs</code> 실행 중에만 동작
                          </span>
                        )}
                        &nbsp;
                        <a href={LOCAL_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                           className="text-blue-600 underline">가이드 ↗</a>
                      </div>
                    ) : u && u !== "loading" && u !== "unsupported" && (
                      // /usage 를 실제로 주는 프록시만 표시한다.
                      //   · Cloudflare(workers/proxy/src/worker.js)는 CF_API_TOKEN +
                      //     CF_ACCOUNT_ID 를 설정하면 /usage 를 준다.
                      //   · deno/render/netlify/vercel/supabase 는 구현 자체가 없어
                      //     '워커 업데이트 필요' 안내가 영구히 떴다 — 사용자가 고칠 방법이
                      //     없는 안내라 노이즈였다. 미제공이면 그냥 비운다.
                      u.limit === 0 ? (
                        <div className="pl-6 text-[10px] text-emerald-700 tabular-nums">
                          이번 실행 {u.requests.toLocaleString()}건 · <b>호출 한도 없음</b>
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
                            <span className="text-[9px] text-gray-400 shrink-0" title="Cloudflare 무료 한도는 00:00 UTC(=09:00 KST)에 리셋">매일 09시 리셋</span>
                          </div>
                        );
                      })()
                    )}
                  </div>
                );
              })}
              <div className="flex gap-2 pt-0.5">
                <button onClick={addProxy}
                        className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs
                                   rounded border border-gray-200">
                  ➕ 프록시 추가
                </button>
                <button onClick={saveProxies}
                        className="ml-auto px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs rounded">
                  저장
                </button>
              </div>
            </div>
            </details>
            {/* POST 미지원 (구버전) 워커 경고 */}
            {proxyStatus === "outdated" && (
              <div className="p-2 bg-amber-50 border border-amber-300 rounded text-[11px]">
                <p className="font-bold text-amber-800">
                  ⚠️ 등록하신 워커가 구버전 (POST 미지원) 입니다
                </p>
                <p className="text-amber-700 mt-0.5 leading-relaxed">
                  기존 기능은 정상 작동합니다. 컨센서스 예상치 차트만 비어 보입니다.
                </p>
                <a href={UPDATE_GUIDE_URL} target="_blank" rel="noopener noreferrer"
                   className="inline-block mt-1.5 text-amber-700 underline font-bold">
                  📘 5분 업데이트 가이드 ↗
                </a>
              </div>
            )}
          </div>)}

          {tab === "review" && <ReviewSection />}

          {tab === "general" && (
          <div className="border border-gray-200 rounded p-2.5 bg-blue-50/30 space-y-1">
            <div className="text-xs font-bold text-gray-700">🖥️ 화면</div>
            {/* 장 마감 종목 흐리게 표시 */}
            <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
              <input type="checkbox" defaultChecked={getDimSleepingEnabled()}
                     onChange={e => {
                       setDimSleepingEnabled(e.target.checked);
                       setStatusMsg(`✅ 장 마감 흐리게: ${e.target.checked ? "ON" : "OFF"}`);
                       onChanged();
                     }}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  💤 장 마감 시 종목 흐리게 표시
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
                       setStatusMsg(`✅ 야간 배경: ${e.target.checked ? "ON" : "OFF"}`);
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

            {/* 카드 배경 그래프 기간 — 머리줄·페이지마다 있던 단추를 설정 한 곳으로(사용자 2026-12-19) */}
            <div className="flex items-start gap-2 mt-2">
              <span className="w-4 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium flex items-center gap-1.5">
                  📈 카드 배경 그래프 기간 <ChartRangeToggle />
                </span>
                <span className="text-[10px] text-gray-500">
                  종목·지수 카드 뒤에 깔리는 그래프의 기간입니다. 모든 화면에 함께 적용됩니다.
                </span>
              </span>
            </div>

            {/* 코스피/코스닥 분리 보기 */}
            <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
              <input type="checkbox" defaultChecked={getMarketSplit()}
                     onChange={e => {
                       setMarketSplit(e.target.checked);
                       setStatusMsg(`✅ 시장 분리 보기: ${e.target.checked ? "ON" : "OFF"}`);
                       onChanged();
                     }}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  코스피 / 코스닥 분리 보기
                </span>
                <span className="text-[10px] text-gray-500">
                  ON: 그룹 종목을 코스피·코스닥·ETF·기타(미국상장 등)로 나눠 표시하고
                  상단 점프바로 각 섹션으로 이동합니다. 끄면 한 목록으로 봅니다.
                </span>
              </span>
            </label>

            {/* 시스템 탭 표시/숨김 — 지수 / 반도체 / 내주식 */}
            <div className="mt-3 pt-2 border-t border-gray-200">
              <div className="text-[11px] text-gray-700 font-medium mb-1.5">
                상단 탭 표시
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {/* 목록은 lib/tabVisibility 의 TAB_VIS_ITEMS 하나 — 모바일 설정과 같은 배열이다 */}
                {TAB_VIS_ITEMS.map(({ key, label, sep }) => (
                  <label key={key}
                         className={`flex items-center gap-1.5 cursor-pointer select-none
                                     ${sep ? "pl-3 ml-1 border-l border-gray-200" : ""}`}>
                    <input type="checkbox" checked={tabVis[key]}
                           onChange={e => toggleTab(key, e.target.checked)}
                           className="w-4 h-4 accent-blue-600" />
                    <span className="text-[11px] text-gray-700 inline-flex items-center gap-1">
                      {key === "semiCheck" && <Cpu size={12} strokeWidth={2.2} className="text-slate-600" />}
                      {label}
                    </span>
                  </label>
                ))}
              </div>
              <div className="text-[10px] text-gray-500 mt-1">
                꺼두면 해당 탭이 상단 메뉴에서 사라집니다. 데이터는 보존됩니다.
                <br/>표시된 탭들은 상단에서 <b>📊 선택박스 하나</b>로 묶여 나옵니다.
              </div>
            </div>

          </div>)}

          {/* 그룹 폴더 — 그룹을 폴더로 묶어 탭 단순화 */}
          {tab === "general" && (
          <div className="border border-gray-200 rounded p-2.5 space-y-1">
            {groups.length === 0 && (
              <div className="text-xs text-gray-400">그룹이 아직 없습니다 — 검색으로 종목을 그룹에 넣으면 여기서 폴더로 묶을 수 있습니다.</div>
            )}
            {groups.length > 0 && (
              <div>
                <div className="text-xs font-bold text-gray-700 mb-1.5">📁 그룹 폴더</div>
                <FolderMembersEditor folders={folders} groups={groups} onChange={persistFolders} />
                <div className="flex items-center gap-1.5 mt-1">
                  <input value={newFolderName} onChange={e => setNewFolderName(e.target.value)}
                         onKeyDown={e => { if (e.key === "Enter") addFolder(); }}
                         placeholder="새 폴더 이름 (예: 보따리)"
                         className="flex-1 border border-gray-300 rounded px-2 py-1 text-xs
                                    focus:outline-none focus:border-blue-400" />
                  <button onClick={addFolder}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-medium">
                    추가
                  </button>
                </div>
                <div className="text-[10px] text-gray-500 mt-1">
                  그룹을 폴더에 담으면 상단 탭에서 "📁 폴더 ▾" 드롭다운으로 합쳐 보입니다. 그룹은 한 폴더에만 — 다른 폴더의 그룹을 고르면 옮겨집니다.
                </div>
              </div>
            )}
            {/* 그룹별 독립 보유 모드 — 다중 계좌 시나리오 */}
            <label className="flex items-start gap-2 mt-2 pt-2 border-t border-gray-200 cursor-pointer select-none">
              <input type="checkbox" checked={independentMode}
                     onChange={e => handleIndependentToggle(e.target.checked)}
                     className="mt-0.5 w-4 h-4 accent-blue-600 shrink-0" />
              <span className="flex-1">
                <span className="text-[11px] text-gray-700 font-medium block">
                  그룹별 독립 보유 (다중 계좌)
                </span>
                <span className="text-[10px] text-gray-500">
                  ON: 같은 종목을 그룹별 다른 평단/수량으로 관리 (예: A 증권사 vs B 증권사 계좌).<br/>
                  OFF (기본): 같은 종목은 모든 그룹에서 동일 값 (한 종목을 보유·관심 동시 노출).
                </span>
              </span>
            </label>

          </div>)}

        </div>

      </div>
      {conflicts && (
        <GroupConflictDialog
          conflicts={conflicts}
          onResolved={() => {
            // 충돌 해결 후 — 독립 모드 OFF 적용
            setIndependentGroupsMode(false);
            setIndependent(false);
            setStatusMsg("✅ 그룹 동기화 모드로 전환됨");
            onChanged();
          }}
          onClose={() => setConflicts(null)} />
      )}
    </div>
  );
}

// 창 ✕ 를 누르면 — 바로 종료(기본) | 트레이(맥 메뉴 막대·윈도우 알림 영역)에 남기기. 이 기기에만 저장
function CloseToTrayOption() {
  const [on, setOn] = useState(getCloseToTray);
  const [old, setOld] = useState(false);   // 앱이 이 설정을 모르는 옛 버전(0.1.16 이하)
  const pick = async (v: boolean) => { setOn(v); setOld(!(await setCloseToTray(v))); };
  return (
    <div className="mt-1 pt-1 border-t border-emerald-200">
      <b>🖥️ 창 ✕ 를 누르면</b>{" "}
      <span className="inline-flex rounded border border-gray-300 overflow-hidden align-middle">
        {([[false, "바로 종료"], [true, "트레이에 남기기"]] as const).map(([v, l]) => (
          <button key={l} type="button" onClick={() => void pick(v)}
                  className={`px-2 py-0.5 text-[11px] font-bold ${on === v ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{l}</button>
        ))}
      </span>
      <span className="opacity-70"> {on ? "— 창만 숨고 맥 메뉴 막대·윈도우 알림 영역 아이콘으로 남습니다(아이콘 메뉴 '종료'로 끄기)" : "— 앱이 완전히 꺼집니다"}</span>
      {old && <div className="text-amber-700">⚠️ 이 앱 버전은 아직 이 설정을 모릅니다 — 앱을 업데이트하면 적용됩니다.</div>}
    </div>
  );
}
