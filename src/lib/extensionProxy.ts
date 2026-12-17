// 크롬 확장('포트폴리오 시세 프록시') 전송 계층.
//   확장이 설치돼 있으면 시세 요청을 브라우저가 직접 보낸다 — 가정용 IP 라 토스가
//   클라우드 egress 를 막아도(400 + 빈 본문) 영향을 받지 않고, 호출 한도도 없다.
//
//   페이지 JS 는 chrome.* 에 접근할 수 없으므로 콘텐트 스크립트와 window.postMessage 로
//   주고받는다(extension/content.js). 확장이 없으면 응답이 없고, 앱은 기존 프록시를 쓴다.
//
//   ⚠️ Yahoo 는 여기로 보내면 안 된다 — 가정용 IP 를 429 로 막는다. 라우팅은 api.ts 가 판단.

import { useSyncExternalStore } from "react";

const TAG = "__pfx";
const TIMEOUT_MS = 20_000;

interface ExtResponse {
  status?: number;
  contentType?: string;
  b64?: string;
  error?: string;
}

// 확장 버전(manifest) — 감지 전에는 null. ready 여부는 이 값으로 판단한다.
let version: string | null = null;
let ready = false;
const pending = new Map<string, (r: ExtResponse) => void>();
let seq = 0;
// ready 는 핸드셰이크 후 비동기로 켜진다 → 구독으로 알린다(폴링 없이 UI 가 따라오게).
const readyListeners = new Set<() => void>();

if (typeof window !== "undefined" && typeof window.postMessage === "function" && typeof window.addEventListener === "function") {   // 시험 환경(가짜 window)에선 건너뜀
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window) return;
    const m = e.data as Record<string, unknown> | null;
    if (!m || typeof m !== "object") return;
    const kind = m[TAG];
    if (kind === "ready") {
      const v = typeof m.version === "string" ? m.version : "0.0.0";
      if (!ready || version !== v) {
        ready = true; version = v;
        readyListeners.forEach(l => l());
        syncWake();
      }
      return;
    }
    if (kind === "tick") {   // 확장의 배경 깨우기(1.3.2~) — 숨긴 탭에서도 바로 온다
      tickSubs.forEach(f => { try { f(); } catch { /* 한 구독자 실패가 나머지를 막지 않게 */ } });
      if (tickSubs.size) window.postMessage({ [TAG]: "wake", on: true }, "*");   // 다시 등록 = 서비스워커도 계속 깨어 있게
      return;
    }
    if (kind !== "res") return;
    const cb = pending.get(String(m.id));
    if (cb) { pending.delete(String(m.id)); cb(m as ExtResponse); }
  });
  // 콘텐트 스크립트는 document_start 에 붙지만, 순서를 보장받지 않으므로 이쪽에서도 물어본다.
  window.postMessage({ [TAG]: "ping" }, "*");
}

// ─── 배경 깨우기(확장 1.3.2~, 사용자 2026-12-14 "탭 켜져 있을 때 수집하는거 작업하자") ───
//   숨긴 탭은 크롬이 타이머를 1분에 한 번으로 늦춘다 → 확장이 5초마다 'tick' 메시지로 깨운다. 구독자가 있을 때만 등록
const tickSubs = new Set<() => void>();
export const EXTENSION_WAKE_MIN_VERSION = "1.3.2";
function syncWake() {
  if (!ready || !version || compareVersion(version, EXTENSION_WAKE_MIN_VERSION) < 0 || typeof window === "undefined" || typeof window.postMessage !== "function") return;
  window.postMessage({ [TAG]: "wake", on: tickSubs.size > 0 }, "*");
}
/** 확장 tick 구독 — 돌려준 함수로 해제. 확장이 없거나 옛 버전이면 아무 일도 없다 */
export function onExtensionTick(fn: () => void): () => void {
  const first = tickSubs.size === 0;
  tickSubs.add(fn);
  if (first) syncWake();
  return () => { tickSubs.delete(fn); if (!tickSubs.size) syncWake(); };
}
export function extensionHasWake(): boolean {
  return !!version && compareVersion(version, EXTENSION_WAKE_MIN_VERSION) >= 0;
}

export function isExtensionProxyReady(): boolean {
  return ready;
}

function subscribeReady(cb: () => void): () => void {
  readyListeners.add(cb);
  return () => { readyListeners.delete(cb); };
}

export function getExtensionVersion(): string | null {
  return version;
}

// 확장 버전을 구독하는 훅 — 감지되면 리렌더된다. null = 확장 없음.
//   (스냅샷은 문자열/ null 원시값이라 useSyncExternalStore 에 그대로 쓸 수 있다)
export function useExtensionProxyVersion(): string | null {
  return useSyncExternalStore(subscribeReady, getExtensionVersion, () => null);
}

export function useExtensionProxyReady(): boolean {
  return useExtensionProxyVersion() !== null;
}

// 앱이 기대하는 확장 버전 — 확장을 고칠 때 manifest.json 과 함께 올린다.
// 개발자 모드 설치는 자동 업데이트가 없어, 이 값보다 낮으면 설정에서 재설치를 안내한다.
export const EXPECTED_EXTENSION_VERSION = "1.3.3";

// ★ 확장 zip 받기 경로는 여기 하나뿐이다. GitHub `/releases/latest` 로 보내면 안 된다 —
//   이 저장소는 확장(zip)과 앱(apk) 릴리스를 함께 내므로 앱 릴리스가 최신이면 확장
//   사용자가 apk 만 있는 페이지로 간다. gh-pages 는 웹 앱과 같은 출처라 리다이렉트도
//   서명 토큰도 없다(APK 가 이 경로로 옮겨간 이유와 같다 — lib/appRelease.ts 주석).
//   파일 이름이 버전과 무관하게 고정이라 링크가 바뀌지 않는다(scripts/pack-extension.mjs).
export const EXTENSION_DOWNLOAD_URL =
  "https://hanjungwoo3.github.io/portfolio-web/extension/portfolio-proxy-extension.zip";

// "1.2.10" 같은 점 구분 버전 비교 — a < b 면 음수.
export function compareVersion(a: string, b: string): number {
  const pa = a.split(".").map(n => parseInt(n, 10) || 0);
  const pb = b.split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// base64 → 바이트. 네이버 자금동향은 EUC-KR 이라 텍스트로 옮기면 깨진다 →
// 확장이 바이트를 base64 로 넘기고 여기서 되돌려 Response 로 만든다(디코딩은 호출측).
function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
  return buf;   // ArrayBuffer 로 돌려야 Response 의 BodyInit 에 그대로 들어간다
}

// ─── 구글 토큰 ──────────────────────────────────────────────────
// 웹 페이지에서 GIS 로 조용히 갱신하는 길이 막혀 있다 — prompt:"none" 이어도 팝업을 띄우는데,
//   만료 타이머에서 부르면 사용자 제스처가 없어 브라우저가 즉시 닫는다(실측 popup_closed).
//   확장의 chrome.identity 는 팝업을 안 써서 조용히 재발급된다. 확장이 있을 때만 쓰는 길이다.
//
// 계정은 크롬 프로필에 로그인된 것을 쓴다. 프로필 로그인이 없으면 실패하고, 그때는
//   호출측이 기존 GIS 경로로 폴백한다.
async function extensionRequest<T extends ExtResponse>(payload: Record<string, unknown>): Promise<T> {
  const id = `${Date.now()}-${seq++}`;
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("extension timeout"));
    }, TIMEOUT_MS);
    pending.set(id, r => { clearTimeout(timer); resolve(r as T); });
    window.postMessage({ [TAG]: "req", id, ...payload }, "*");
  });
}

export async function getGoogleTokenViaExtension(
  interactive: boolean,
): Promise<{ token: string; expiresIn: number } | null> {
  const r = await getGoogleTokenViaExtensionDetailed(interactive);
  return "token" in r ? r : null;
}

/** 실패 사유까지 — 크롬이 준 원문(예: "The user is not signed in.")을 그대로 넘긴다.
 *  예전엔 이걸 버리고 '거절됐거나 구버전' 한 줄만 보여 줘서, 크롬 프로필 로그인이 없는
 *  사용자가 원인을 알 수 없었다(사용자 문의 2026-10-12). */
export async function getGoogleTokenViaExtensionDetailed(
  interactive: boolean,
): Promise<{ token: string; expiresIn: number } | { error: string }> {
  if (!ready) return { error: "no-extension" };
  try {
    const res = await extensionRequest<ExtResponse & { token?: string; expiresIn?: number }>(
      { kind: "googleToken", interactive },
    );
    if (res.error || !res.token) return { error: res.error || "no-token" };
    return { token: res.token, expiresIn: res.expiresIn ?? 3600 };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "timeout" };
  }
}

// 401 을 받았을 때 — 안 비우면 크롬이 같은 죽은 토큰을 계속 돌려준다.
export async function clearGoogleTokenViaExtension(token: string): Promise<void> {
  if (!ready || !token) return;
  try { await extensionRequest({ kind: "googleTokenClear", token }); } catch { /* noop */ }
}

export async function fetchViaExtension(targetUrl: string, init?: RequestInit): Promise<Response> {
  const id = `${Date.now()}-${seq++}`;
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const res = await new Promise<ExtResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("extension timeout"));
    }, TIMEOUT_MS);
    pending.set(id, r => { clearTimeout(timer); resolve(r); });
    window.postMessage({
      [TAG]: "req", id,
      url: targetUrl,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      contentType: headers["Content-Type"] ?? headers["content-type"],
    }, "*");
  });
  if (res.error) {
    // 확장이 새로고침·제거되면 콘텐트 스크립트가 끊긴다. 계속 살아있다고 믿으면
    // 요청마다 실패를 반복하므로 즉시 '없음' 으로 되돌린다 — 전용 프록시 판정도 같이 풀려
    // 폴링 주기·헤더 배지가 공개 기준으로 돌아간다. 페이지를 새로고침하면 다시 붙는다.
    if (res.error === "extension-context-invalidated") {
      ready = false; version = null;
      readyListeners.forEach(l => l());
    }
    throw new Error(`extension: ${res.error}`);
  }
  return new Response(fromBase64(res.b64 ?? ""), {
    status: res.status ?? 502,
    headers: { "Content-Type": res.contentType ?? "application/octet-stream" },
  });
}

// ─── 한국투자(KIS) — 앱 없이 확장으로(사용자 2026-12-12 "앱은 사용 안 할거야") ─────────────────
//   확장 1.3.0+ 가 데스크톱 앱과 같은 명령 이름(broker_status·broker_fetch·kis_ws_poll)을 받는다.
//   키는 확장 안(설정 화면에서 넣고 비밀번호로 암호화)에만 있고, 여기로는 결과만 온다.
export const EXTENSION_KIS_MIN_VERSION = "1.3.0";
export function extensionHasKis(): boolean {
  return ready && version != null && compareVersion(version, EXTENSION_KIS_MIN_VERSION) >= 0;
}
// 토스증권 Open API — 1.3.1+(사용자 2026-12-12 "토스 연결 어떻게 해?" → "진행해"). 허용 IP = 이 브라우저의 공인 IP
export const EXTENSION_TOSS_MIN_VERSION = "1.3.1";
export function extensionHasToss(): boolean {
  return ready && version != null && compareVersion(version, EXTENSION_TOSS_MIN_VERSION) >= 0;
}
/** 그 증권사를 확장이 다룰 수 있나 */
export function extensionHasBroker(broker: "toss" | "kis"): boolean {
  return broker === "kis" ? extensionHasKis() : extensionHasToss();
}
/** 앱의 invoke 와 같은 모양 — 실패는 throw */
export async function extensionBrokerInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const r = await extensionRequest<ExtResponse & Record<string, unknown>>({ kind: "broker", cmd, args });
  // 키 잠김을 만나면 바로 알린다 — 잠김 팝업이 1분 주기를 기다리지 않게(사용자 2026-12-17 "팝업은 ?"). 실시간은 오류가 status 로 온다
  if (/잠겨 있습니다/.test(String(r.error ?? "")) || /잠겨 있습니다/.test(String((r as { status?: unknown }).status ?? ""))) {
    try { window.dispatchEvent(new CustomEvent("broker-locked", { detail: args.broker === "toss" ? "toss" : "kis" })); } catch { /* 창 없음 */ }
  }
  if (r.error) {
    if (r.error === "extension-context-invalidated") { ready = false; version = null; readyListeners.forEach(l => l()); }
    throw new Error(String(r.error));
  }
  return r;
}
/** 확장 설정 화면(한국투자 키 넣기·잠금 풀기) 열기 */
export function openExtensionOptions(): void {
  void extensionBrokerInvoke("open_options").catch(() => {});
}
