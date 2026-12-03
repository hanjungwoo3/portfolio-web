// 새 버전 감지 — dist/version.json 폴링 → 자기 hash 와 비교
//   웹은 스스로 새로고침해 적용한다(사용자 2026-12-03 "웹은 그냥 적용해도 되잖아?") — 단 보는 도중엔 끼어들지 않게:
//     ① 켠 직후(15초 안) ② 다른 앱·탭에 갔다 돌아올 때 ③ 켜 둔 채면 1분간 손 안 대고·입력 중 아니고·창(대화상자) 안 열렸을 때
//   같은 버전은 한 번만 시도(캐시가 늦게 풀려 옛 버전이 또 뜨면 무한 새로고침) — 실패하면 예전처럼 토스트 단추.
//   로컬 개발 서버는 자동 안 함(public/version.json 이 기동 시점 해시와 달라 계속 새로고침된다).

import { useEffect, useState } from "react";

const POLL_MS = 5 * 60_000;     // 5분 주기 폴링
const STORAGE_DISMISS_KEY = "portfolio-version-dismissed-commit";
const AUTO_TRIED_KEY = "portfolio-version-auto-tried";   // sessionStorage — 이 탭에서 자동 적용 시도한 버전

async function fetchLatestCommit(): Promise<string | null> {
  try {
    // 캐시 버스터 — SW/HTTP 캐시 우회
    const url = `${import.meta.env.BASE_URL}version.json?cb=${Date.now()}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json() as { commit?: string };
    return typeof json.commit === "string" ? json.commit : null;
  } catch {
    return null;
  }
}

async function applyNewVersion() {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (e) {
    console.warn("[new-version] cleanup error", e);
  }
  const url = new URL(window.location.href);
  url.searchParams.set("__cb", Date.now().toString());
  window.location.replace(url.toString());
}

export function NewVersionToast() {
  const [latestCommit, setLatestCommit] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    const bootAt = Date.now();
    let lastInput = Date.now();
    let pending: string | null = null;   // 새 버전이 있는데 아직 손대는 중이라 미룬 것
    const onInput = () => { lastInput = Date.now(); };
    const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    for (const e of INPUT_EVENTS) window.addEventListener(e, onInput, { passive: true, capture: true });

    // 자동 적용 — 같은 버전은 탭마다 한 번만
    const tryAuto = (latest: string): boolean => {
      if (import.meta.env.DEV) return false;
      try {
        if (sessionStorage.getItem(AUTO_TRIED_KEY) === latest) return false;
        sessionStorage.setItem(AUTO_TRIED_KEY, latest);
      } catch { return false; }   // 기록 못 하면 무한 새로고침 위험 — 토스트로
      void applyNewVersion();
      return true;
    };
    const busy = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
      return !!document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]');
    };
    const found = (latest: string, returning: boolean) => {
      if (returning || Date.now() - bootAt < 15_000) { if (tryAuto(latest)) return; }
      else pending = latest;   // 보는 중 — 손 뗄 때까지 미룬다(아래 idle 검사)
      setLatestCommit(latest);
    };
    const check = async (returning = false) => {
      const latest = await fetchLatestCommit();
      if (stop) return;
      if (latest && latest !== __COMMIT_HASH__) found(latest, returning);
    };
    void check();
    const id = setInterval(() => void check(), POLL_MS);
    const idleId = setInterval(() => {
      if (!pending || document.visibilityState === "hidden") return;
      if (Date.now() - lastInput < 60_000 || busy()) return;
      const p = pending; pending = null;
      tryAuto(p);
    }, 10_000);
    // 모바일 재진입 커버 — setInterval 은 백그라운드에서 throttle/정지되므로
    // 다양한 "다시 보임" 이벤트마다 즉시 재검사 — 돌아온 순간이라 바로 적용해도 된다
    let wasHidden = false;
    const recheck = () => {
      if (document.visibilityState === "hidden") { wasHidden = true; return; }
      const returning = wasHidden; wasHidden = false;
      void check(returning);
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    // BFCache(뒤로/앞으로·앱 복귀)로 복원될 때는 focus/visibilitychange 가
    // 안 뜨고 pageshow 만 뜸 — 모바일에서 토스트가 안 나오던 핵심 누락 경로
    window.addEventListener("pageshow", recheck);
    // 새 SW 가 페이지를 장악한 순간 = 새 버전 확정 — 폴링 안 기다리고 즉시 확인
    const onControllerChange = () => void check();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    }
    return () => {
      stop = true;
      clearInterval(id);
      clearInterval(idleId);
      for (const e of INPUT_EVENTS) window.removeEventListener(e, onInput, { capture: true });
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("pageshow", recheck);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
  }, []);

  if (!latestCommit) return null;
  // 사용자가 같은 commit 에 대해 X 로 닫았으면 다시 띄우지 않음
  if (typeof localStorage !== "undefined"
      && localStorage.getItem(STORAGE_DISMISS_KEY) === latestCommit) {
    return null;
  }

  const dismiss = () => {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_DISMISS_KEY, latestCommit);
    }
    setLatestCommit(null);
  };

  const refresh = async () => {
    // 클릭 즉시 토스트 닫고 dismiss 저장 — reload 가 실패해도 같은 hash 다시 안 뜨게
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_DISMISS_KEY, latestCommit);
    }
    setLatestCommit(null);
    await applyNewVersion();
  };

  return (
    <div className="fixed top-2 inset-x-0 mx-auto w-fit max-w-[calc(100vw-1rem)] z-[60]
                    flex items-center gap-2 whitespace-nowrap
                    bg-blue-600 text-white text-xs
                    px-3 py-1.5 rounded-full shadow-lg
                    animate-[fadeIn_0.3s_ease-out]">
      <span className="shrink-0">🆕 새 버전이 있어요</span>
      <button onClick={() => void refresh()}
              className="shrink-0 bg-white/20 hover:bg-white/30
                         px-2 py-0.5 rounded font-medium transition">
        새로고침
      </button>
      <button onClick={dismiss}
              title="이번엔 넘기기"
              className="shrink-0 text-white/70 hover:text-white px-1">
        ✕
      </button>
    </div>
  );
}
