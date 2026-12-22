import type { Price, Investor, Consensus } from "../types";
import { fetchLive, preferServer } from "./liveServer";
import {
  reportProxySuccess, reportProxyFailure, isProxyDown,
  noteHostFailure, noteHostSuccess, isHostBlocked,
  markProxyOutdated, isProxyOutdated,
} from "./proxyStatus";
import {
  getEnabledPersonalProxies, isLocalProxyUrl, isExtensionProxyUrl, isNativeProxyUrl, isSyntheticProxyUrl,
} from "./proxyConfig";
import { cached, NOT_FOUND, isNotFound } from "./marketCache";
import { tossCandleSymbol, tossCandlesUsable, fetchTossDailyCandles, TOSS_RANGE_BARS } from "./tossCandles";
import { isExtensionProxyReady, fetchViaExtension } from "./extensionProxy";
import { isDirectApp, fetchViaNative } from "./nativeProxy";
import { incrementProxyCall, cleanupOldProxyCalls } from "./usageCounter";
import { isKrNightSession, krFuturesName, isKrFuturesTradingNow, isUsAfterMarketOpen, isUsExtendedTradingOpen, nowKstDateStr, isMarketOpen, isKrAfterRegularClose, isUsOvernightNow } from "./format";
import { rememberTossCode, getTossCode } from "./toss";

// 앱 로드 시 1회 — 30일 이상 된 일자 키 정리
cleanupOldProxyCalls();
import { setTossMaintenance, parseTossMaintenance, setNaverFallback, getTossMaintenance } from "./tossMaintenance";

// 공개 라운드 로빈 (Cloudflare + Vercel + Deno + Render + Netlify + Supabase)
const PUBLIC_PROXY_URLS: string[] = [
  import.meta.env.VITE_PROXY_URL,
  import.meta.env.VITE_PROXY_URL_2,
  import.meta.env.VITE_PROXY_URL_3,
  import.meta.env.VITE_PROXY_URL_4,
  import.meta.env.VITE_PROXY_URL_5,
  import.meta.env.VITE_PROXY_URL_6,
].filter(Boolean) as string[];
if (PUBLIC_PROXY_URLS.length === 0) PUBLIC_PROXY_URLS.push("http://localhost:8787");

// 런타임 — 켜진 전용 프록시가 있으면 그것들만 사용(여러 개면 랜덤 분산), 없으면 공개 4-way
export function getProxyUrls(): string[] {
  const personal = getEnabledPersonalProxies();
  return personal.length > 0 ? personal : PUBLIC_PROXY_URLS;
}

// 호환용 — UI/통계 표시 (현재 활성 list)
export const PROXY_URLS = new Proxy([] as string[], {
  get(_t, prop) {
    const arr = getProxyUrls();
    if (prop === "length") return arr.length;
    if (typeof prop === "string" && /^\d+$/.test(prop)) return arr[Number(prop)];
    const v = arr[prop as keyof typeof arr];
    return typeof v === "function" ? v.bind(arr) : v;
  },
});

// ─── 업스트림별 프록시 선택 ──────────────────────────────────
// Yahoo 는 '가정용 IP' 가 아니라 '브라우저가 아닌 클라이언트' 를 막는다.
//   실측: 같은 회선에서 curl 은 429("Edge: Too Many Requests") — 헤더를 브라우저와
//   똑같이 맞추고 HTTP/2 를 써도 동일. 반면 크롬 확장의 서비스워커 fetch 는 200.
//   즉 TLS/HTTP2 지문으로 걸러내는 것이고, 브라우저 네트워크 스택이면 통과한다.
//   → 확장은 Yahoo 를 처리할 수 있다. 로컬 Node 프록시(undici)는 curl 과 같은 처지라 못 한다.
//
// 토스는 정반대다: 클라우드 egress IP 풀을 400 으로 막고 가정용은 통과시킨다.
// 그래서 확장이 양쪽을 다 만족하는 유일한 경로다.
const NON_BROWSER_BLOCKED_HOSTS = ["yahoo.com"];

// 이 호스트로는 '브라우저가 아닌' 전송 수단(로컬 Node 프록시)을 쓸 수 없다.
function blocksNonBrowserClient(targetUrl: string): boolean {
  try {
    const h = new URL(targetUrl).hostname;
    return NON_BROWSER_BLOCKED_HOSTS.some(d => h === d || h.endsWith(`.${d}`));
  } catch { return false; }
}

// 이 요청에 쓸 프록시 계획 — primary 를 다 써 본 뒤에야 fallback 으로 넘어간다.
//
//  왜 fallback 이 필요한가 — 토스는 egress IP 풀 단위로 막는다. 같은 공급자 워커를 아무리
//  늘려도 한꺼번에 막힌다. 실측: 개인 Cloudflare 워커 2개가 동시에 400 + 빈 본문(0바이트),
//  같은 시각 같은 요청이 Netlify 로는 200. 게다가 엔드포인트 선택적이라 c-chart(지수)는
//  통과하고 stock-prices(종목 시세)만 막혀, 지수는 멀쩡한데 보유 그룹만 통째로 비었다.
//  전용 프록시가 한 공급자뿐이면 넘어갈 데가 없어 그대로 실패한다.
//  → 그 경우에만 공개 프록시 중 '다른 공급자' 를 뒤에 붙여 탈출구를 만든다.
//
//  공개 부담은 사실상 0 으로 유지된다 — 목록 맨 뒤라 전용 프록시가 성공하면 도달하지 않고,
//  전용 프록시가 이미 2개 이상 공급자를 쓰면 자체 폴백으로 충분해 아예 붙이지 않는다.
//
//  주의 — PUBLIC_PROXY_URLS 는 env 가 비면 localhost 로 채워진다(위 참조). Yahoo 요청에서
//  로컬을 거를 때 공개 목록도 한 번 더 걸러야 하고, 그러고도 남는 게 없으면 원래 목록을 쓴다.
//  빈 배열을 돌려주면 루프가 한 번도 안 돌아 "All proxies failed" 로 즉시 죽는다.
function proxyPlanFor(targetUrl: string): { primary: string[]; fallback: string[] } {
  // Yahoo 로는 로컬 Node 프록시를 못 쓴다(비브라우저 지문 → 429). 확장은 브라우저라 괜찮다.
  const dropNonBrowser = blocksNonBrowserClient(targetUrl);
  const keep = (list: string[]) =>
    dropNonBrowser ? list.filter(u => !isLocalProxyUrl(u)) : list;
  const publicPool = keep(PUBLIC_PROXY_URLS);

  const personal = keep(getEnabledPersonalProxies());
  if (personal.length === 0) {
    // 전용 프록시가 없거나(공개만 사용) Yahoo 라 전부 걸러진 경우 → 공개가 주력
    return { primary: publicPool.length > 0 ? publicPool : PUBLIC_PROXY_URLS, fallback: [] };
  }
  // 개인 프록시가 실패하면 공용으로 — 같은 공급자(Cloudflare)라도. 예전엔 같은 공급자면 어차피 막힌다고 보고 뺐는데,
  //   토스를 wts-cert-api 로 돌린 뒤엔 CF 공용도 통과하고, 개인 워커가 옛 버전이라 그 호스트를 허용 목록에 안 가졌으면(403)
  //   갈 곳이 없어 내 종목이 안 떴다(사용자 2026-11-19 "확장 안 쓰는 웹은 안 나오는데")
  return { primary: personal, fallback: publicPool.filter(u => !personal.includes(u)) };
}

// 실측으로 "그 공급자로는 절대 안 되는" (호스트, 공급자) 조합.
//   아래 호스트-공급자 기억(noteHostFailure)은 연속 2회 실패해야 막고 10분 뒤 풀린다.
//   회복 가능성이 있는 일시적 차단에는 그게 맞지만, 아래처럼 몇 달째 확정적인 조합은
//   그 2회가 매 세션·매 10분 되풀이되는 순수한 낭비다. 공용 워커 한도를 그렇게 갉아먹었다.
//   ★ 상대가 풀어주면 여기서 지워야 회복된다 — 자동 회복이 없는 게 대가다.
const HOST_PROVIDER_DENY: Array<{ host: RegExp; provider: string; why: string }> = [
  // 2026-09-09 실측: 계정이 다른 CF 워커 여러 개가 모두 400(빈 본문). 같은 워커로
  //   wts-cert-api·네이버·야후는 200 이라 egress 전체 차단이 아니라 이 호스트 한정이다.
  { host: /^wts-info-api\.tossinvest\.com$/, provider: "cloudflare", why: "토스가 CF egress 거부" },
  // 2026-09-14 실측: 같은 야후 URL 을 Render 로는 3/3 회 429, Cloudflare 로는 3/3 회 200.
  //   Render 공용 IP 가 야후에 이미 스로틀링된 상태로 보인다(우리 호출량과 무관).
  //   429 는 원래 '다른 프록시로 재시도' 대상이라 결국은 성공하지만, 논리적 호출 하나가
  //   매번 두 번 나가고 그 사이 빈 배열이 캐시돼 **선물 배경차트가 간헐적으로 사라졌다**
  //   (코스피·코스닥은 토스를 써서 멀쩡하고 선물만 야후라 선물에서만 드러났다).
  { host: /^query[12]\.finance\.yahoo\.com$/, provider: "render", why: "야후가 Render egress 를 429 로 제한" },
];

function isDeniedCombo(host: string, provider: string): boolean {
  return HOST_PROVIDER_DENY.some(d => d.provider === provider && d.host.test(host));
}

function buildProxyUrl(base: string, targetUrl: string): string {
  return `${base}/?url=${encodeURIComponent(targetUrl)}`;
}

// 다른 프록시로 재시도할 가치가 있는 status.
//   ⚠️ 토스는 과호출 시 "400 + 빈 본문"을 돌려준다 (실측: 같은 size 가 한 번은 400, 잠시 뒤 200).
//      즉 400 은 파라미터 오류가 아니라 사실상 레이트리밋 신호다. 여기서 다른 프록시로 즉시
//      재시도하면 논리적 호출 1건이 실제 요청 N건이 되어 스스로 상황을 악화시킨다.
//      → 물러나서 react-query 의 백오프 재시도에 맡긴다.
//   403(워커 origin/host 차단)·429·5xx·408 만 "이 프록시 문제일 수 있다"로 보고 넘긴다.
// 프록시 URL → egress 공급자. 같은 공급자면 나가는 IP 풀이 같아 스로틀 결과도 같다.
function proxyProvider(base: string): string {
  if (isExtensionProxyUrl(base)) return "extension";   // 브라우저 직접 = 자체 egress
  if (isNativeProxyUrl(base)) return "native";         // 앱이 직접 = 자체 egress (폰의 통신망 IP)
  try {
    const h = new URL(base).hostname;
    if (h.endsWith("workers.dev")) return "cloudflare";
    if (h.endsWith("netlify.app")) return "netlify";
    if (h.endsWith("supabase.co")) return "supabase";
    if (h.endsWith("vercel.app")) return "vercel";
    if (h.endsWith("deno.net")) return "deno";
    if (h.endsWith("onrender.com")) return "render";
    return h;
  } catch { return base; }
}

function isProxyRetryable(status: number): boolean {
  return status === 403 || status === 408 || status === 429 || status >= 500;
}

// 동시 요청 상한은 두지 않는다.
//  한때 전역 FIFO 큐(상한 12)를 뒀지만, 우선순위가 없어서 5초마다 도는 시세 쿼리가
//  차트·섹터 같은 배경 요청 뒤에 줄을 서다 갱신이 멈추는 문제가 있었다.
//  부하는 '요청 수·용량을 줄이는 것'(뷰포트 게이팅·폴링 완화)으로 잡고,
//  동시성은 브라우저가 origin 당 거는 기본 제한(~6)에 맡긴다.
const PROXY_TIMEOUT_MS = 25_000;

// 자동 fallback — 건강한 proxy 우선 + 실패 시 다른 proxy로 재시도
// init 옵션 — POST + body 등 RequestInit 일부 전달 가능 (워커가 POST 지원)
export async function fetchProxied(
  targetUrl: string, init?: RequestInit,
): Promise<Response> {
  // 호출 카운트 — 이 브라우저 일자별 (논리적 fetch 1회로 집계, 재시도 무관)
  incrementProxyCall();

  // 네이티브 앱이면 그 무엇보다 먼저 — 네이티브 HTTP 에는 CORS 가 없어 프록시가 아예 필요 없다.
  //   실패하면 삼키고 아래 경로로 계속한다(앱이 단일 실패점이 되지 않게).
  //   Yahoo 는 여기서 429 가 날 수 있다 — OkHttp 는 브라우저가 아니라서. 그때도 폴백이 받는다.
  if (isDirectApp()) {   // 안드로이드 앱 또는 데스크톱 앱(맥·윈도우)
    try {
      const r = await fetchViaNative(targetUrl, init);
      if (r.ok || r.status === 490) return r;   // 490 = 토스 점검, 다른 경로로 물어도 답이 같다
    } catch { /* 네이티브 실패 → 아래 확장·프록시로 폴백 */ }
  }

  // 확장이 있으면 그다음 — 브라우저가 직접 보내므로 호출 한도가 없고,
  //   토스(클라우드 IP 차단)와 Yahoo(비브라우저 차단)를 동시에 만족하는 유일한 경로다.
  //   Yahoo 의 crumb 은 확장이 직접 처리한다(background.js).
  //   확장이 실패하면 삼키고 기존 프록시 경로로 계속한다(확장이 단일 실패점이 되지 않게).
  if (isExtensionProxyReady()) {
    try {
      const r = await fetchViaExtension(targetUrl, init);
      if (r.ok || r.status === 490) return r;   // 490 = 토스 점검, 다른 경로로 물어도 답이 같다
    } catch { /* 확장 실패 → 아래 프록시로 폴백 */ }
  }

  // ★ 프록시(클라우드)로 갈 때 토스 wts-info-api → wts-cert-api — 같은 API·같은 응답인데 cert 쪽은 클라우드 IP 를 막지 않는다
  //   (실측 2026-11-19: Cloudflare 워커로 info 는 400, cert 는 stock-prices·c-chart·stock-infos 모두 200).
  //   웹(확장·앱 없음)에서 내 종목 시세가 안 나오던 원인(사용자 문의). 앱·확장(집 IP 직결)은 위에서 이미 끝나 원래 주소 그대로.
  if (/^https:\/\/wts-info-api\.tossinvest\.com\//.test(targetUrl)) targetUrl = targetUrl.replace("://wts-info-api.", "://wts-cert-api.");

  const plan = proxyPlanFor(targetUrl);
  // 건강(=down 아님) 우선, down은 후순위. 그 안에서는 랜덤 (부하 분산)
  const rank = (list: string[]) => [
    ...list.filter(u => !isProxyDown(u)).sort(() => Math.random() - 0.5),
    ...list.filter(u => isProxyDown(u)).sort(() => Math.random() - 0.5),
  ];
  // fallback(공개)은 항상 전용 프록시 뒤 — 앞에서 성공하면 도달하지 않는다.
  //  확장 표식은 빼고 돈다. 실제 호출은 위 블록에서 이미 시도했고(우선순위 보장),
  //  표식은 "전용 프록시가 있다" 는 판정을 위해 목록에 들어가 있을 뿐이다.
  // (호스트, 공급자) 로 막힌 조합은 뒤로 미룬다 — 지우지는 않는다.
  //   예: 토스 wts-info-api 는 Cloudflare 를 400 으로 거부하지만 wts-cert-api·네이버는 멀쩡하다.
  //   매번 400 을 한 번 맞고 폴백으로 넘어가면 응답이 늦고 호출만 두 배로 나간다.
  //   맨 뒤에 남겨 두는 이유는 상대가 풀어줬을 때 스스로 회복하기 위해서다(시간창 만료 후 재시도).
  const targetHost = (() => { try { return new URL(targetUrl).hostname; } catch { return ""; } })();
  const ranked = [...rank(plan.primary), ...rank(plan.fallback)]
    .filter(u => !isSyntheticProxyUrl(u));
  // 확정 불가 조합은 아예 뺀다(뒤로 미루는 게 아니라). 단, 그래서 후보가 하나도 안 남으면
  //   원래 목록을 쓴다 — 아무 요청도 안 보내고 조용히 실패하는 것보다 400 을 받는 게 낫다.
  //   (개인 워커로 Cloudflare 만 쓰는 사용자가 그 경우다. 온보딩이 따로 안내한다)
  const usable = ranked.filter(u => !isDeniedCombo(targetHost, proxyProvider(u)));
  const pool = usable.length > 0 ? usable : ranked;
  const order = [
    ...pool.filter(u => !isHostBlocked(targetHost, proxyProvider(u))),
    ...pool.filter(u => isHostBlocked(targetHost, proxyProvider(u))),
  ];
  let lastErr: unknown;
  let lastResp: Response | undefined;
  // 400 류(=토스 스로틀링)는 IP 풀 단위라 같은 공급자로 다시 쏘면 결과가 같다 (실측: CF 워커 3개 동시 400).
  //  그래서 폴백은 '다른 공급자가 남아 있을 때만' 딱 한 번. 없으면 그냥 물러나 백오프에 맡긴다.
  //  (예전엔 전 프록시를 순회해, 스로틀 걸린 순간에 호출만 N배로 늘렸다)
  let hardFailed = false;
  const triedProviders = new Set<string>();
  {
    for (const base of order) {
      const provider = proxyProvider(base);
      if (hardFailed && triedProviders.has(provider)) continue;   // 같은 egress → 결과 동일, 건너뜀
      // 토스 쿠키가 없는 옛 개인 워커로 확인된 곳은 토스 요청에서 건너뛴다(매번 400 한 번 맞고 넘어가지 않게)
      if (/tossinvest\.com$/.test(targetHost) && isProxyOutdated(base)) continue;
      triedProviders.add(provider);
      try {
        // 응답이 안 오는 요청이 슬롯을 붙잡고 큐 전체를 막지 않게 타임아웃 (호출측 signal 우선)
        const signal = init?.signal ?? AbortSignal.timeout(PROXY_TIMEOUT_MS);
        const resp = await fetch(buildProxyUrl(base, targetUrl), { ...init, signal });
        // 응답을 돌려받았다 = 프록시(워커)는 살아있음. 타깃 소스의 4xx/5xx 는
        // 프록시 다운으로 치지 않음 (특정 소스 에러로 "모두 다운" 오판 방지).
        reportProxySuccess(base);
        if (resp.ok) { noteHostSuccess(targetHost, provider); return resp; }
        lastResp = resp;   // 비-ok 응답 보관 — 호출측이 status 보고 판단 (예: 토스 490 점검)
        lastErr = new Error(`HTTP ${resp.status} from ${base}`);
        // 토스 점검(490)은 앱 차원의 확정 신호 — 다른 프록시로 물어봐야 답이 같다.
        if (resp.status === 490) return resp;
        // 403 = 그 **워커**가 호스트를 허용 목록에 안 가졌다(옛 개인 워커 등) — 토스 쪽 거절이 아니라 워커 설정이라
        //   같은 공급자(Cloudflare)의 다른 워커(공용)는 통과할 수 있다. 공급자 단위로 막지 말고 다음 프록시로(사용자 2026-11-19)
        if (resp.status === 403) { triedProviders.delete(provider); continue; }
        // 토스 400 invalid-client-state = 그 워커가 토스 필수 쿠키(BTK 등)를 안 넣는 **옛 버전** — 워커 문제라 다른 워커(공용)는 된다.
        //   공급자 단위로 막지 말고 넘어가고, 개인 워커면 '다시 배포' 안내를 띄운다(실측 2026-11-19 hanjungwoo-07a 워커)
        if (resp.status === 400 && /tossinvest\.com$/.test(targetHost)) {
          const body = await resp.clone().text().catch(() => "");
          if (body.includes("invalid-client-state")) {
            if (!PUBLIC_PROXY_URLS.includes(base)) markProxyOutdated(base);
            triedProviders.delete(provider);
            continue;
          }
        }
        if (!isProxyRetryable(resp.status)) {
          // 이 공급자로는 이 호스트가 안 된다고 기억 — 다음부터 뒤로 미룬다(자가 복구됨).
          noteHostFailure(targetHost, provider);
          if (hardFailed) return resp;   // 다른 공급자까지 시도했는데 또 실패 → 그대로 반환
          hardFailed = true;             // 다음 루프에서 '아직 안 써본 공급자'만 찾는다
        }
      } catch (e) {
        // 네트워크 에러(연결 자체 실패) 만 프록시 다운으로 집계
        reportProxyFailure(base);
        lastErr = e;
      }
    }
  }
  if (lastResp) return lastResp;   // 모두 비-ok 면 마지막 응답 반환 (호출측에서 처리)
  throw lastErr instanceof Error ? lastErr : new Error("All proxies failed");
}

function toKstDateString(iso: string): string {
  const dtUtc = new Date(iso);
  const kstMs = dtUtc.getTime() + 9 * 60 * 60 * 1000;
  const kst = new Date(kstMs);
  return kst.toISOString().slice(0, 10);
}
// 토스 ISO 체결시각 → unix sec (갱신 정체 판정용). new Date(iso) 는 UTC epoch 으로
// 해석되므로 Date.now() 와 직접 비교 가능 (toKstDateString 이 +9h 하는 것과 동일 전제).
function isoToUnixSec(iso?: string): number | undefined {
  if (!iso) return undefined;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}

interface TossPriceItem {
  code: string;
  close: number;
  base: number;
  open: number;
  high?: number;
  low?: number;
  volume: number;
  tradeDateTime: string;
  krxSinglePrice?: boolean;
  nxtSinglePrice?: boolean;
  krxTradingSuspended?: boolean;
  nxtTradingSuspended?: boolean;
  krxAfterSingleClose?: number; // 시간외 단일가 예상체결가(16:00~18:00) — krxSinglePrice 시 제공
  high52w?: number;
  low52w?: number;
}
interface TossPriceResponse { result: TossPriceItem[]; }

// 토스 미국 종목 가격 — 24시간 ECN Overnight 포함 (Yahoo postMarketPrice 보다 최신).
// 입력: US19890516001 같은 토스 코드. 응답: close(현재가) / base(직전 정규장 종가)
export interface TossUsPrice {
  code: string;
  close: number;       // USD 네이티브 현재가
  base: number;        // 직전 정규장 종가 (USD)
  closeKrw: number;    // 토스 환산 원화 정규장 종가 (토스 앱 표시값)
  baseKrw: number;     // 토스 환산 원화 직전(어제) 종가
  afterCloseKrw: number; // 애프터장 원화 현재가 (16:00~20:00 ET, 없으면 0)
  afterClose: number;    // 애프터장 달러 현재가 (16:00~20:00 ET, 없으면 0)
  pct: number;         // (close - base) / base × 100
  tradeDateTime: string;
}
export async function fetchTossUsPrices(codes: string[]): Promise<Map<string, TossUsPrice>> {
  const out = new Map<string, TossUsPrice>();
  if (codes.length === 0) return out;
  const target = `https://wts-info-api.tossinvest.com/api/v3/stock-prices/details?productCodes=${codes.join(",")}`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return out;
    const data = await resp.json() as {
      result?: Array<{
        code: string; close: number; base: number; tradeDateTime: string;
        closeKrw?: number; baseKrw?: number; afterMarketCloseKrw?: number; afterMarketClose?: number;
      }>;
    };
    for (const item of (data.result ?? [])) {
      if (!item.code || !item.close || !item.base) continue;
      const pct = item.base > 0 ? ((item.close - item.base) / item.base) * 100 : 0;
      // 원화 환산값은 토스가 같이 내려줌(토스 앱 표시값). 누락 시 close/base 로 폴백(달러).
      const closeKrw = item.closeKrw && item.closeKrw > 0 ? item.closeKrw : item.close;
      const baseKrw  = item.baseKrw  && item.baseKrw  > 0 ? item.baseKrw  : item.base;
      out.set(item.code, {
        code: item.code, close: item.close, base: item.base,
        closeKrw, baseKrw,
        afterCloseKrw: item.afterMarketCloseKrw && item.afterMarketCloseKrw > 0 ? item.afterMarketCloseKrw : 0,
        afterClose: item.afterMarketClose && item.afterMarketClose > 0 ? item.afterMarketClose : 0,   // 애프터 현재가(달러)
        pct, tradeDateTime: item.tradeDateTime,
      });
    }
  } catch { /* network failure — return empty */ }
  return out;
}

// 토스 US 종목 일봉 캔들 — Yahoo 가 히스토리를 안 주는 신규 상장/ADR(예: SK하이닉스 ADR)용.
//   c-chart/us-s/{code}/day:1 엔드포인트가 종목 자체 일봉(OHLC·USD)을 줌 → 배경 sparkline.
//   응답 candles 는 최신→과거 순 → close 만 뽑아 과거→최신(오름차순)으로 반환.
//   (sparkline 은 형태만 필요 → USD 원값 그대로. 환율 곱은 상수라 정규화 형태 불변)
/** 날짜 붙은 일봉(과거→최신) — 업종 칸 1주·1달 기준가(lib/periodPct). 코드 모르면 [] */
export async function fetchTossUsStockRows(symbol: string, count = 30): Promise<Array<{ date: string; close: number }>> {
  const code = TOSS_US_STOCK_CODE[symbol] ?? getTossCode(symbol);
  return code ? fetchTossUsCandleRows(code, count) : [];
}
export async function fetchTossUsStockCandles(symbol: string, count = 120): Promise<number[]> {
  const code = TOSS_US_STOCK_CODE[symbol] ?? getTossCode(symbol);
  if (!code) return [];
  return fetchTossUsCandlesByCode(code, count);
}

// 종목 당일 10분봉 종가 — 카드 배경 '24시간' 차트용. 국내 kr-s(NXT 포함 통합 08~20시), 미국 us-s(오버나이트 포함).
//   응답은 최신→과거, 여러 날이 섞여 오므로 **가장 최근 날짜(현지 날짜)** 봉만 남긴다.
//   빈 결과는 던진다 — 일시적 0건이 staleTime 동안 굳지 않게(빈 캐시 금지).
// 토스 분봉을 '그날 처음'까지 이어받기 — 한 번에 450개가 상한이라 모자라면
//   응답의 nextDateTime 을 from 으로 넘겨 더 받는다(최대 maxPages). 반환은 최신 → 과거 순(토스 응답과 같다).
type TossBar = { dt: string; close: number; base?: number; volume?: number };
//   5분봉 — 토스·야후 **둘 다 있는 간격**으로 통일(사용자 결정 2026-10-21). 어제+오늘 이틀:
//   한국 288개 = 1콜, 미국 576개 = 2콜(450개 상한 → 이어받기).
const TOSS_DAY_MIN = 5;
async function fetchTossMinuteBars(path: string, maxPages: number): Promise<TossBar[]> {
  const out: TossBar[] = [];
  let from: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const url = `https://wts-info-api.tossinvest.com/api/v1/c-chart/${path}/min:${TOSS_DAY_MIN}?count=450${from ? `&from=${encodeURIComponent(from)}` : ""}`;
    const r = await fetchProxied(url);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: TossBar[]; nextDateTime?: string } }).result;
    const cs = (res?.candles ?? []).filter(c => c.dt && c.close > 0);
    out.push(...cs);
    // 날짜가 3개째 보이면(= 어제까지 다 받았다) 그만
    if (!cs.length || !res?.nextDateTime || new Set(out.map(c => c.dt.slice(0, 10))).size >= 3) break;
    from = res.nextDateTime;
  }
  return out;
}

// 분봉(최신→과거) → **어제 + 오늘** 두 날을 이어 붙인 시계열(사용자 요청 2026-10-21).
//   가로축 왼쪽 절반 = 직전 거래일, 오른쪽 절반 = 최신 날(오늘) — 각 날은 한국 08:00~20:00 / 미국 00:00~24:00 시간 축.
//   장 초반에 오늘 봉이 적어 그래프 대부분이 비던 문제. 기준선(base)·정규장 시작(openIdx)은 **오늘** 것.
//   두 날 사이엔 빈칸(TWO_DAY_GAP)을 둔다 — 한국 주식은 어제 20:00 과 오늘 08:00 이 맞닿아, 선을 끊어도
//   세로선처럼 보였다(ETF 는 NXT 가 없어 원래 비어 보임 → 카드마다 달라 보이던 문제).
export const TWO_DAY_GAP = 0.04;
export const TWO_DAY_HALF = (1 - TWO_DAY_GAP) / 2;   // 하루가 차지하는 폭
/** 오늘 하루 안 위치(0~1) → 어제+오늘 축의 x(오른쪽 칸) */
export const twoDayTodayX = (f: number) => 1 - TWO_DAY_HALF + f * TWO_DAY_HALF;

// ── 최근 하루치 '밀어 보기'(사용자 결정 2026-10-21, C안) ──
//   어제 50%·오늘 50% 고정 대신, 오른쪽 끝 = 지금, 왼쪽 끝 = 거래 시간으로 하루 전. 시간이 갈수록 어제는 왼쪽으로 밀려 줄고
//   오늘이 늘어난다(장 초반에도 비지 않는다). 벽시계 24시간이 아니라 **거래 시간** 하루치 — 한국 밤 12시간이 통째로 비지 않게.
//   g = 하루 안 위치(0~1, 어제) 또는 1+GAP+위치(오늘), 창 = [fNow, 1+GAP+fNow]. fNow = 오늘 거래 시간 중 지금 위치(오늘이 끝났거나
//   최신 날이 오늘이 아니면 1 → 최신 하루가 꽉 찬다).
const ROLL_GAP = TWO_DAY_GAP / (1 - TWO_DAY_GAP);   // 두 날 사이 빈칸(창 폭의 약 4%)
export interface RollIdx { volumes?: number[]; breakIdx?: number; openIdx?: number; closeIdx?: number; prevOpenIdx?: number; prevCloseIdx?: number; todayTimes?: string[] }
// 정규장 시작·종가 세로선 — **봉 번호가 아니라 시장 시간표로** 위치를 정한다(사용자 결정 2026-10-27: "같은 분류는 다 동일하지 않아?").
//   예전엔 카드마다 '09:30 이후 첫 봉'을 찾아 그 점에 그어, 봉이 늦게 오거나 빠지거나 출처가 바뀌면 카드마다 시가만·종가만
//   보였다(앱에서만 들쭉날쭉). 시각은 시장마다 같으니(미국 09:30·16:00 ET, 한국 09:00·15:30 KST …) 같은 시장 카드는 같은 x 에 선다.
//   open·close = 하루 안 위치(0~1, 그 빌더의 축 기준). today*/prev* = 그 선을 그릴지(시각이 지났는지·그날 장이 열렸는지).
export interface SessionMarks { open: number; close?: number; todayOpen: boolean; todayClose: boolean; prevOpen: boolean; prevClose: boolean }
export interface MarkX { x: number; close?: boolean }   // x = 카드 가로 위치(0~1)
export function rollDay<T extends { closes: number[] } & RollIdx>(s: T, fr: number[], bi: number, fNow: number, sess?: SessionMarks): T & { xs: number[]; rolling: true; markXs?: MarkX[] } {
  const g = fr.map((f, i) => (bi > 0 && i < bi ? f : 1 + ROLL_GAP + f));
  const full = fNow >= 1;
  const start = full ? 1 + ROLL_GAP : fNow, W = full ? 1 : 1 + ROLL_GAP;
  let k = g.findIndex(v => v >= start - 1e-9); if (k < 0) k = g.length;
  const sh = (i?: number) => (i == null || i - k <= 0 ? undefined : i - k);
  let markXs: MarkX[] | undefined;
  if (sess) {
    const at = (g: number, close?: boolean) => { const x = (g - start) / W; return x > 0.002 && x <= 1 + 1e-9 ? [{ x: Math.min(1, x), close }] : []; };
    const today = (f: number) => 1 + ROLL_GAP + f;
    markXs = [
      ...(sess.prevOpen ? at(sess.open) : []),
      ...(sess.prevClose && sess.close != null ? at(sess.close, true) : []),
      ...(sess.todayOpen ? at(today(sess.open)) : []),
      ...(sess.todayClose && sess.close != null ? at(today(sess.close), true) : []),
    ];
  }
  return {
    ...s,
    closes: s.closes.slice(k), volumes: s.volumes?.slice(k), xs: g.slice(k).map(v => Math.min(1, Math.max(0, (v - start) / W))),
    breakIdx: bi > 0 && bi > k ? bi - k : undefined,
    openIdx: sh(s.openIdx), closeIdx: sh(s.closeIdx), prevOpenIdx: sh(s.prevOpenIdx), prevCloseIdx: sh(s.prevCloseIdx),
    rolling: true, markXs,
  };
}
export function buildTwoDaySeries(rows: TossBar[], isKr: boolean, axis?: [number, number]): DaySeries | null {
  // axis = [시작 분, 폭 분] — 지수·ETF 처럼 정규장만 거래되는 것은 좁혀 준다(08:00~20:00 이면 가운데가 거의 비었다, 사용자 2026-11-02)
  const [startMin, spanMin, openHHMM, closeHHMM] = isKr ? [axis?.[0] ?? 8 * 60, axis?.[1] ?? 12 * 60, "09:00", "15:30"] : [0, 24 * 60, "09:30", "16:00"];
  const frac = (dt: string) => Math.min(1, Math.max(0, (Number(dt.slice(11, 13)) * 60 + Number(dt.slice(14, 16)) - startMin) / spanMin));
  const days = [...new Set(rows.map(c => c.dt.slice(0, 10)))];         // 최신 날짜 먼저
  const barsOf = (d?: string) => d ? rows.filter(c => c.dt.slice(0, 10) === d && c.close > 0).reverse() : [];
  const li = days.findIndex(d => barsOf(d).length > 0);
  if (li < 0) return null;
  // '어제' = 정규장이 있던 가장 가까운 전날. 미국 5분봉엔 **일요일 밤 오버나이트**(20:00~24:00 ET) 봉이 일요일 날짜로 섞여 와서
  //   월요일 아침엔 어제가 일요일이 되고(정규장 없음) 어제 시작·종가 세로선이 사라졌다(2026-10-26 "앱에서만 세로선이 안 보여" —
  //   앱은 야후 spark 가 429 라 이 토스 폴백을 탄다). 정규장 봉이 하나라도 있는 날을 어제로 삼는다.
  // 거래량 0 봉 = 체결 없음 — 거래정지 종목도 토스는 같은 값(어제 종가)으로 빈 봉을 채워 보낸다(유니슨 2026-10-21~27, 5거래일 전부 1,044·거래량 0).
  //   그대로면 선이 기준선과 겹쳐 사라지고, 시간표 세로선만 섰다(사용자 2026-10-27). 거래량이 없는 응답(undefined)은 체결로 본다.
  const traded = (c: TossBar) => (c.volume ?? 1) > 0;
  if (!rows.some(traded)) return null;   // 체결이 하나도 없다(거래정지 등) → 24시간 대신 3개월 그래프로
  const inRegular = (c: TossBar) => { const hm = c.dt.slice(11, 16); return traded(c) && hm >= openHHMM && hm <= closeHHMM; };
  const prevDay = days.slice(li + 1).find(d => barsOf(d).some(inRegular)) ?? days[li + 1];
  const latest = barsOf(days[li]), prev = barsOf(prevDay);
  const oi = latest.findIndex(c => c.dt.slice(11, 16) >= openHHMM);
  // 정규장 종가 봉 — 토스 봉 시각은 '끝나는 시각'이라 15:30(미국 16:00) 이하인 마지막 봉. 정규장이 끝난 뒤에만.
  const ended = latest.some(c => c.dt.slice(11, 16) >= closeHHMM);
  const ci = ended ? latest.map(c => c.dt.slice(11, 16) <= closeHHMM).lastIndexOf(true) : -1;
  // 오늘 칸 색 기준 = 오늘 정규장 봉의 base(어제 종가). 마지막 봉으로 잡으면 20:00 ET 오버나이트부터 토스가 base 를
  //   '오늘 종가' 로 바꿔서 오늘 정규장 전체가 오늘 종가 기준으로 칠해졌다(사용자 2026-10-29 "그제·어제 종가 점선이 이상해").
  const latestReg = latest.filter(inRegular);
  const base = (latestReg.length ? latestReg[latestReg.length - 1] : latest[latest.length - 1]).base;
  // 어제의 기준(그저께 종가) — 왼쪽 기준선. **어제 정규장 봉의 base** 로 잡는다: 토스 미국 5분봉은 20:00 ET 오버나이트부터
  //   base 를 다음 거래일 기준(= 어제 종가)으로 바꿔서, 마지막 봉으로 잡으면 오늘 기준선과 같은 값이 되어 두 점선이 한 높이로
  //   겹쳤다(사용자 2026-10-27 "엇그제 종가와 어제 종가가 같아?" — NVDA 월 23:55 봉 base 216 = 월 종가, 정규장 봉은 210.96).
  const prevReg = prev.filter(inRegular);
  const pb = prev.length ? (prevReg.length ? prevReg[prevReg.length - 1] : prev[prev.length - 1]).base : undefined;
  // 지금 위치(그 시장 현지 날짜·시각) — 최신 날이 오늘이 아니면 1
  const tz = isKr ? "Asia/Seoul" : "America/New_York";
  const pp = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date()).reduce<Record<string, string>>((a, p) => { a[p.type] = p.value; return a; }, {});
  const latestIsToday = `${pp.year}-${pp.month}-${pp.day}` === days[li];
  const nowMin = (Number(pp.hour) % 24) * 60 + Number(pp.minute);
  const fNow = latestIsToday ? Math.min(1, Math.max(0, (nowMin - startMin) / spanMin)) : 1;
  // 세로선 — 위치는 시간표, 그릴지는: 오늘이면 시각이 지났는지 + 그날 장이 열렸는지(개장 뒤 봉이 하나라도), 지난 날이면 정규장 봉이 있었는지(휴장 제외)
  const hm2min = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const fHM = (hm: string) => Math.min(1, Math.max(0, (hm2min(hm) - startMin) / spanMin));
  const opened = latest.some(c => traded(c) && c.dt.slice(11, 16) >= openHHMM);
  const sess: SessionMarks = {
    open: fHM(openHHMM), close: fHM(closeHHMM),
    todayOpen: latestIsToday ? opened && nowMin >= hm2min(openHHMM) : latest.some(inRegular),
    todayClose: latestIsToday ? opened && nowMin >= hm2min(closeHHMM) : latest.some(inRegular) && latest.some(c => c.dt.slice(11, 16) >= closeHHMM),
    prevOpen: prev.some(inRegular), prevClose: prev.some(inRegular),
  };
  // 미국 — 오늘 정규장이 끝나면 카드 % 는 오늘 종가 기준(애프터·오버나이트, 토스식)이라 그 값을 점선으로 오늘 종가 세로선부터 더 긋는다.
  //   20:00 ET 뒤엔 토스가 마지막 봉 base 로 공식 종가를 주고, 그 전엔 16:00 봉 종가.
  const lastBase = latest[latest.length - 1].base ?? 0;
  const nextBase = !isKr && sess.todayClose
    ? (lastBase > 0 && lastBase !== base ? lastBase : ci > 0 ? latest[ci].close : undefined) : undefined;
  return rollDay({
    nextBase,
    closes: [...prev.map(c => c.close), ...latest.map(c => c.close)],
    volumes: [...prev.map(c => c.volume ?? 0), ...latest.map(c => c.volume ?? 0)],   // 카드 아래 거래량 막대
    xs: [...prev.map(c => frac(c.dt) * TWO_DAY_HALF), ...latest.map(c => twoDayTodayX(frac(c.dt)))],
    base: base && base > 0 ? base : undefined,
    prevBase: pb && pb > 0 ? pb : undefined,
    openIdx: oi >= 0 ? prev.length + oi : undefined,
    closeIdx: ci > 0 ? prev.length + ci : undefined,
    // 어제 구간의 정규장 시작·종가 세로선(사용자 요청)
    prevOpenIdx: (() => { const i = prev.findIndex(c => c.dt.slice(11, 16) >= openHHMM); return i > 0 ? i : undefined; })(),
    prevCloseIdx: (() => { const i = prev.map(c => c.dt.slice(11, 16) <= closeHHMM).lastIndexOf(true); return i > 0 && i < prev.length - 1 ? i : undefined; })(),
    date: days[li], twoDay: true, breakIdx: prev.length > 0 ? prev.length : undefined,
  }, [...prev.map(c => frac(c.dt)), ...latest.map(c => frac(c.dt))], prev.length, fNow, sess);
}

// 종목 카드 배경 '24시간' 그래프용 당일 시계열 — 시간 축(xs)·어제 종가(base)·정규장 시작(openIdx) 포함.
//   지수 카드(KrDaySparkline·야후 spark)와 같은 모양(어제 종가선 위 빨강·아래 파랑, 정규장 시작 세로선)으로 그리려고
//   종가만 주던 걸 넓혔다(2026-10-21). 한국 = 08:00~20:00 KST(정규 09:00), 미국 = 00:00~24:00 ET(정규 09:30).
//   오늘 봉이 1개라도 있으면 오늘(실시간 끝점과 이어 선이 된다), 없을 때만 직전 날. 값 단위는 한국 원·미국 **달러**(카드 원화와 다름 — 실시간 끝점은 priceUsd).
export interface DaySeries { nextBase?: number; halted?: boolean; markXs?: MarkX[]; rolling?: boolean; closes: number[]; volumes?: number[]; xs?: number[]; base?: number; openIdx?: number; closeIdx?: number; prevOpenIdx?: number; prevCloseIdx?: number; date?: string; twoDay?: boolean; breakIdx?: number; prevBase?: number; todayTimes?: string[] }   // prevBase = 어제(왼쪽) 기준선   // breakIdx = 오늘 첫 봉(어제와 선을 잇지 않는다)   // twoDay = 어제(왼쪽 절반)+오늘(오른쪽 절반)
export async function fetchTossIntraday(ticker: string): Promise<DaySeries | null> {
  const isKr = /^[\dA-Za-z]{6}$/.test(ticker) && /\d/.test(ticker);
  const code = isKr ? `A${ticker}` : (TOSS_US_STOCK_CODE[ticker] ?? getTossCode(ticker));
  if (!code) return null;   // 코드 모름 — 3개월로 그린다
  // 5분봉 이틀(어제+오늘) — 한국 288개 = 1콜, 미국 576개 = 2콜(이어받기)
  const rows = await fetchTossMinuteBars(`${isKr ? "kr-s" : "us-s"}/${code}`, isKr ? 1 : 2);
  if (rows.length === 0) throw new Error(`toss intraday ${ticker}: empty`);
  return buildTwoDaySeries(rows, isKr);
}

// 24시간 카드의 자료 출처 계획 — **앱(안드로이드·데스크톱)은 토스 5분봉을 1순위**(사용자 결정 2026-10-27), 웹은 야후 spark 1순위.
//   앱은 네이티브 요청이라 야후가 429 를 자주 내고(쿠키 없음), 그때그때 묶음이 빠져 세로선이 들쭉날쭉했다. 토스 c-chart 5분봉은
//   종목당 2콜이지만 115종목을 한꺼번에 던져도 전부 정상(실측)이라 앱에선 처음부터 토스로 간다. 토스 분봉이 없는 심볼
//   (지수·환율·금리·선물·코인)만 야후. 웹은 야후가 20종목 1콜이라 그대로(토스는 실패 폴백).
export function hasTossIntraday(symbol: string): boolean {
  const isKr = /^[\dA-Za-z]{6}$/.test(symbol) && /\d/.test(symbol);
  return isKr || !!(TOSS_US_STOCK_CODE[symbol] ?? getTossCode(symbol));
}
export function daySparkPlan(symbols: string[]): { yahoo: string[]; toss: string[] } {
  if (!isDirectApp()) return { yahoo: symbols, toss: [] };
  const toss = symbols.filter(hasTossIntraday);
  return { yahoo: symbols.filter(s => !toss.includes(s)), toss };
}

// 토스 내부코드를 이미 아는 경우(TICS 구성종목 등) — 심볼→코드 변환을 건너뛴다.
//   getTossCode 는 '이미 본 종목' 만 아는 캐시라, 처음 보는 미국 종목은 그 경로로 못 찾는다.
export async function fetchTossUsCandlesByCode(code: string, count = 120): Promise<number[]> {
  return (await fetchTossUsCandleRows(code, count)).map(r => r.close);
}

// 날짜까지 필요한 화면용(종목별 기준일 판정). 같은 엔드포인트라 캐시만 다르다.
//   ⚠️ 토스 구성종목 API 는 시각 필드를 안 준다 — 어느 날짜의 가격인지는 이 일봉으로만 알 수 있다.
export async function fetchTossUsCandleRows(
  code: string, count = 120,
): Promise<Array<{ date: string; close: number }>> {
  if (!code) return [];
  const target = `https://wts-info-api.tossinvest.com/api/v1/c-chart/us-s/${code}/day:1?count=${count}&useAdjustedRate=true`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as {
      result?: { candles?: Array<{ dt?: string; close?: number }> };
    };
    const rows = (data.result?.candles ?? []).flatMap(c => {
      const date = c.dt?.slice(0, 10);
      return date && typeof c.close === "number" && c.close > 0 ? [{ date, close: c.close }] : [];
    });
    return rows.reverse();   // 최신→과거 → 과거→최신
  } catch { return []; }
}

// 토스 c-chart 국내 종목/ETF 캔들 — 일/주/월봉. (위 US 일봉과 같은 계열 엔드포인트, 무인증)
//   야후 v8 은 국내 종목의 주/월봉을 range 조합에 따라 들쭉날쭉 주는데(SparkPoint 는 거래량도 없음),
//   이쪽은 한 번에 OHLC+거래량+실거래대금(amount)을 준다. 국내 코드는 앞에 A 를 붙인 게 토스코드.
//   count 상한은 실측 450 (480 부터 400 에러). 월봉 300 이면 25년치라 월봉 MA120(=10년)도 채워진다.
//   응답 candles 는 최신→과거 순 → 과거→최신(오름차순)으로 뒤집어 PricePoint[] 로 맞춘다.
export type TossCandleInterval = "day" | "week" | "month";
export const TOSS_CANDLE_MAX = 450;

export async function fetchTossKrCandles(
  ticker: string, interval: TossCandleInterval = "day", count = TOSS_CANDLE_MAX,
): Promise<PricePoint[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  const n = Math.min(Math.max(count, 1), TOSS_CANDLE_MAX);
  const target = `https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/A${ticker}/${interval}:1`
               + `?count=${n}&useAdjustedRate=true`;
  // 실패는 삼키지 않고 던진다 — 빈 배열로 돌려주면 react-query 가 '성공'으로 보고
  // staleTime(월봉 12시간) 내내 캐시해, 일시적 실패 한 번이 반나절 '데이터 없음'이 된다.
  // 던져야 재시도되고, 캐시에도 안 남는다. (상장 전 등 진짜 빈 응답만 [] 로 반환)
  const resp = await fetchProxied(target);
  if (!resp.ok) throw new Error(`toss candles ${interval} ${ticker}: HTTP ${resp.status}`);
  const data = await resp.json() as {
    result?: { candles?: Array<{
      dt?: string; base?: number;
      open?: number; high?: number; low?: number; close?: number; volume?: number;
    }> };
  };
  const out: PricePoint[] = [];
  for (const c of data.result?.candles ?? []) {
    // dt 는 "2026-08-14T00:00:00+09:00" — 이미 KST 기준이라 앞 10자만 잘라 쓴다.
    const date = c.dt?.slice(0, 10);
    if (!date || !(c.close && c.close > 0)) continue;
    out.push({
      date, close: c.close, volume: c.volume ?? 0,
      open: c.open, high: c.high, low: c.low, base: c.base,
    });
  }
  return out.reverse();   // 최신→과거 → 과거→최신
}

// 사용자 보유 US 종목 가격 — 토스 우선(원화·24h, 내부코드 필요) + Yahoo 폴백.
//  보유 priceMap 에 병합할 수 있게 Price[] 로 반환 (KR 종목과 동일 형식).
//  토스코드는 검색/인기 랭킹에서 받아 localStorage 에 기억(rememberTossCode)해 둔 것 사용.
// 토스 내부코드를 아직 모르는 미국 티커 — **검색으로 한 번 찾아 기억한다.**
//   검색/랭킹을 거쳐 들어온 종목은 rememberTossCode 로 코드가 남지만, 예전에 추가했거나
//   파일로 불러온 보유 종목은 코드가 없다. 그러면 야후 폴백으로 빠져 **값이 달러로 오고
//   토스 링크도 안 열린다**(BWET 실측 — 토스에 AMX0240222002 로 멀쩡히 있는 종목이었다).
//   한 번 찾으면 localStorage 에 남아 다음부터는 콜이 없다. 못 찾은 것도 기억해 매번
//   검색이 나가지 않게 한다(상장폐지·비취급 종목).
const UNRESOLVED_KEY = "toss_code_unresolved";
function loadUnresolved(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(UNRESOLVED_KEY) || "{}") as Record<string, number>; }
  catch { return {}; }
}
const UNRESOLVED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function resolveTossCodes(tickers: string[]): Promise<void> {
  const miss = loadUnresolved();
  const now = Date.now();
  for (const t of tickers) {
    if (getTossCode(t)) continue;
    if (miss[t] && now - miss[t] < UNRESOLVED_TTL_MS) continue;
    // searchTossAutoComplete 가 결과를 훑으며 rememberTossCode 를 호출한다 — 부수효과가 목적.
    try { await searchTossAutoComplete(t, 10); } catch { /* 실패는 다음에 다시 */ }
    if (!getTossCode(t)) {
      miss[t] = now;
      try { localStorage.setItem(UNRESOLVED_KEY, JSON.stringify(miss)); } catch { /* noop */ }
    }
  }
}

const usRegPctCache = new Map<string, { v: number; at: number }>();
export async function fetchUsHoldingPrices(tickers: string[]): Promise<Price[]> {
  if (tickers.length === 0) return [];
  await resolveTossCodes(tickers);
  const coded: { ticker: string; code: string }[] = [];
  const uncoded: string[] = [];
  for (const t of tickers) {
    const code = getTossCode(t);
    // 토스 US 시세 경로(원화 환산) — 레거시 US 접두뿐 아니라 신형·ADR 상장의 NAS/NYS/AMX 도 포함.
    //   (US 만 보면 ADR(NAS…)이 Yahoo USD 로 빠져 달러값에 원이 붙는 버그) 코드 없으면 Yahoo 폴백.
    if (code && /^(US|NAS|NYS|AMX)/.test(code)) coded.push({ ticker: t, code });
    else uncoded.push(t);
  }
  const out: Price[] = [];
  // ── 토스 우선 (원화·애프터장 포함, fetchTossUsIndexMap 과 동일 변환)
  if (coded.length) {
    try {
      const m = await fetchTossUsPrices(coded.map(c => c.code));
      const afterOpen = isUsAfterMarketOpen();
      for (const { ticker, code } of coded) {
        const tp = m.get(code);
        if (!tp) { uncoded.push(ticker); continue; }
        const hasKrw = tp.closeKrw > tp.close;                  // 원화는 달러×~1500
        const liveKrw = hasKrw ? tp.closeKrw : tp.close;        // 토스 close = 현재가 (정규·프리·오버나잇 live, 애프터·휴장 땐 정규 종가)
        const baseKrw = hasKrw ? tp.baseKrw  : tp.base;         // 토스 base = 기준가
        // 오버나잇·프리마켓(close 가 라이브)엔 정규 종가가 base 에, 애프터·휴장엔 close 가 정규 종가 (지수창과 동일 판정).
        const closeIsLive = isUsExtendedTradingOpen() && !afterOpen;
        const regClose = closeIsLive ? baseKrw : liveKrw;       // 정규장 마감가(usRegClose 책갈피용)
        const useAfter = hasKrw && afterOpen && tp.afterCloseKrw > 0;
        const price = useAfter ? tp.afterCloseKrw : liveKrw;
        const base  = useAfter ? regClose : baseKrw;            // 애프터/오버나잇: 정규종가 대비 / 정규·휴장: 어제 대비
        // 마감 등락률 = 정규 종가의 전일대비. 오버나잇/프리엔 전전일 종가가 없어 계산 불가 → undefined.
        const regPct = closeIsLive
          ? undefined
          : (baseKrw > 0 ? ((regClose - baseKrw) / baseKrw) * 100 : undefined);
        out.push({
          ticker, price, base, prevClose: base, open: 0, volume: 0,
          usRegClose: regClose, usRegPct: regPct,   // 정규장 마감가·전일대비 등락률(지수창과 동일)
          // 달러 보조표기·흐림 판정용 — 지수창(fetchTossUsIndexMap)과 동일 계산.
          priceUsd: (hasKrw && tp.closeKrw > 0) ? price * (tp.close / tp.closeKrw) : tp.close,
          currency: hasKrw ? "KRW" : "USD",
          freshTime: isoToUnixSec(tp.tradeDateTime),
          trade_date: tp.tradeDateTime ? toKstDateString(tp.tradeDateTime) : "",
          trade_dt: tp.tradeDateTime,
        });
      }
    } catch {
      for (const c of coded) uncoded.push(c.ticker);
    }
    // 주간거래·오버나잇·프리엔 토스에 그저께 종가가 없어 정규장 등락(usRegPct)이 빈다 → 야후 묶음 1콜로 채운다(10분 기억).
    //   보유 카드 노란 마감 꼬리표 '+6.03%' 와 큰 숫자 '어제 종가 대비 %'(업종 카드와 같게, 사용자 2026-12-02 "B로")에 쓴다.
    const need = out.filter(p => p.usRegPct == null && (p.usRegClose ?? 0) > 0).map(p => p.ticker);
    if (need.length) {
      const now = Date.now();
      const miss = need.filter(t => !(usRegPctCache.get(t) && now - usRegPctCache.get(t)!.at < 10 * 60_000));
      if (miss.length) {
        try {
          const ym = await fetchYahooBatch(miss.map(t => ({ symbol: t, name: t })));
          for (const t of miss) { const v = ym.get(t)?.regularPct; if (v != null && Number.isFinite(v)) usRegPctCache.set(t, { v, at: now }); }
        } catch { /* 다음 번에 */ }
      }
      for (const p of out) if (p.usRegPct == null) { const c = usRegPctCache.get(p.ticker); if (c) p.usRegPct = c.v; }
    }
  }
  // ── Yahoo 폴백 (토스코드 없거나 토스 실패분) — USD 그대로(환율 변환 없음)
  if (uncoded.length) {
    try {
      const ym = await fetchYahooBatch([...new Set(uncoded)].map(t => ({ symbol: t, name: t })));
      for (const t of new Set(uncoded)) {
        const ui = ym.get(t);
        if (!ui) continue;
        out.push({
          ticker: t, price: ui.price, base: ui.prev, prevClose: ui.prevClose,
          usRegClose: ui.price,
          usRegPct: ui.prevClose > 0 ? ((ui.price - ui.prevClose) / ui.prevClose) * 100 : undefined,
          currency: "USD",   // Yahoo 폴백 = 달러 그대로 → priceUsd 미설정($ 보조표기 스킵), 흐림은 시간창 폴백
          open: 0, volume: 0, trade_date: ui.tradeDate,
        });
      }
    } catch { /* noop */ }
  }
  return out;
}

// ETF 구성 종목 (PCF, Portfolio Composition File) — 토스 v2 endpoint.
// 응답: { result: { items: [{ name, ratio, stockCode, ... }] } }
export interface EtfComposition {
  stockCode: string;   // A005930 형태
  name: string;
  ratio: number;       // 비중 (%)
}
// ETF 핵심 지표 — 네이버 integration 의 etfKeyIndicator (총보수·분배율·괴리율·NAV·운용사 등)
export interface EtfKeyIndicator {
  totalFee?: number;        // 총보수(%)
  dividendYield?: number;   // 분배율(TTM, %) — 구 필드명
  dividendYieldTtm?: number; // 분배율(TTM, %) — 네이버 실제 응답 필드
  deviationRate?: number;   // 괴리율(%)
  deviationSign?: string;   // + / -
  chaseErrorRate?: number;  // 추적오차(%) — 기초지수 대비 이탈. 패시브 낮음(<1), 액티브 큼(10~). etfAnalysis 에서 보강
  issuerName?: string;      // 운용사
  nav?: string;             // 1좌 NAV
  totalNav?: string;        // 순자산총액(문자, 예 "32조 4,463억")
  marketValue?: string;     // 시가총액(문자)
  returnRate1m?: number;
  returnRate3m?: number;
  returnRate1y?: number;
  description?: string;     // 투자설명(integration) — 최상위 필드라 추가 호출 없음
  // ── 아래는 etfAnalysis 에서. 이미 추적오차 때문에 부르고 있어 **추가 호출이 없다**.
  baseIndex?: string;       // 추종(비교) 지수 — 정규식으로 문장에서 캐낼 필요 없이 필드로 온다
  summary?: string;         // 상품 설명 — integration.description 보다 자세하다(커버드콜 구조 등)
  listedDate?: string;      // 상장일 "20260728"
  dividendPerShareTtm?: number;   // 주당 분배금(최근 1년 합)
  dividendCountThisYear?: number; // 올해 분배 횟수
  dividendMonthThisYear?: string; // 올해 분배한 달 "1,2,3,…" — 주기 추정용
}
export async function fetchEtfKeyIndicator(ticker: string): Promise<EtfKeyIndicator | null> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return null;
  try {
    // integration = 핵심지표(보수·괴리율·NAV…), etfAnalysis = 추적오차(integration 엔 없음). 병렬.
    const [rInt, rAna] = await Promise.all([
      fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/integration`),
      fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/etfAnalysis`).catch(() => null),
    ]);
    if (!rInt.ok) return null;
    const d = await rInt.json() as { etfKeyIndicator?: EtfKeyIndicator; description?: string };
    const ki = d.etfKeyIndicator ?? null;
    if (!ki) return null;
    if (d.description) ki.description = d.description;
    if (rAna?.ok) {
      try {
        const a = await rAna.json() as {
          chaseErrorRate?: number; etfBaseIndex?: string; etfSummary?: string; listedDate?: string;
          dividend?: {
            dividendPerShareTtm?: number;
            dividendCountThisYear?: number;
            dividendMonthThisYear?: string;
          };
        };
        if (a.chaseErrorRate != null) ki.chaseErrorRate = a.chaseErrorRate;
        if (a.etfBaseIndex) ki.baseIndex = a.etfBaseIndex;
        if (a.etfSummary) ki.summary = a.etfSummary;
        if (a.listedDate) ki.listedDate = a.listedDate;
        ki.dividendPerShareTtm = a.dividend?.dividendPerShareTtm;
        ki.dividendCountThisYear = a.dividend?.dividendCountThisYear;
        ki.dividendMonthThisYear = a.dividend?.dividendMonthThisYear;
      } catch { /* etfAnalysis 파싱 실패 — 이 블록 전부 생략 */ }
    }
    return ki;
  } catch {
    return null;
  }
}

export interface EtfCompositionResult {
  items: EtfComposition[];
  endDate: string | null;   // 구성(PDF) 기준일 (예: "2026-06-18") — 한국거래소 발표 최신 영업일
}
export async function fetchEtfCompositions(ticker: string): Promise<EtfCompositionResult> {
  const target = `https://wts-info-api.tossinvest.com/api/v2/stock-infos/A${ticker}/compositions`;
  // 실패는 삼키지 않고 던진다 (fetchTossKrCandles 와 같은 규칙).
  //  빈 결과를 돌려주면 react-query 가 '성공'으로 보고 staleTime(10분) 내내 캐시해,
  //  토스가 워커 IP 를 잠깐 스로틀링한 400 한 번이 "구성 종목 데이터 없음" 으로 굳는다.
  //  던지면 백오프 재시도가 돌고 캐시에도 안 남는다.
  //  (진짜 구성이 없는 ETF 는 200 + 빈 items 로 오므로 아래 정상 경로에서 [] 가 나간다)
  {
    const resp = await fetchProxied(target);
    if (!resp.ok) throw new Error(`etf compositions ${ticker}: HTTP ${resp.status}`);
    const data = await resp.json() as {
      result?: {
        endDate?: string;
        items?: Array<{
          stockCode?: string;
          name?: string;
          ratio?: number;
        }>;
      };
    };
    const items = (data.result?.items ?? [])
      .map(it => ({
        stockCode: it.stockCode ?? "",   // 선물·"그 외" 는 null → 빈 문자열
        name: it.name ?? "",
        ratio: typeof it.ratio === "number" ? it.ratio : 0,
      }))
      .filter(it => it.name)             // name 만 있으면 표시 (stockCode 없어도 OK)
      .sort((a, b) => b.ratio - a.ratio);
    return { items, endDate: data.result?.endDate ?? null };
  }
}

// 한국 섹터 ranking — KODEX/TIGER 섹터 ETF 기반 자체 계산.
// 우리 사이트와 일관성(매크로 탭 한국 ETF 줄과 동일) + 4기간(오늘/5/10/20일) 모두 활성화.
// Yahoo chart 일별 종가 → 마지막 vs N거래일 전 종가 비교로 등락률 계산.
export interface KrSectorEtf {
  ticker: string;   // 6자리 (Yahoo 호출 시 .KS 자동 추가)
  name: string;     // 섹터 표시명 (예: "반도체")
  fullName?: string; // ETF 정식명 (호버용)
  isMarket?: boolean; // 시장 전체 proxy(KOSPI/KOSDAQ) — 시각 구분용
}
export const KR_SECTOR_ETFS: KrSectorEtf[] = [
  // 시장 전체 ETF (proxy) — KOSPI 200 / KOSDAQ 150 추종
  { ticker: "069500", name: "KODEX 200",      fullName: "KODEX 200 (KOSPI 200 추종)",          isMarket: true },
  { ticker: "229200", name: "KODEX 코스닥150", fullName: "KODEX KOSDAQ 150 (KOSDAQ 150 추종)",  isMarket: true },
  // 섹터 ETF
  { ticker: "091160", name: "반도체",   fullName: "KODEX 반도체" },
  { ticker: "117700", name: "건설",     fullName: "KODEX 건설" },
  { ticker: "305720", name: "2차전지",  fullName: "KODEX 2차전지" },
  { ticker: "244580", name: "바이오",   fullName: "KODEX 바이오" },
  { ticker: "091170", name: "은행",     fullName: "KODEX 은행" },
  { ticker: "449450", name: "방산",     fullName: "K-방산" },
  { ticker: "266420", name: "헬스케어", fullName: "KODEX 헬스케어" },
  { ticker: "0190C0", name: "피지컬AI", fullName: "RISE 피지컬AI" },
  { ticker: "487240", name: "AI전력설비", fullName: "KODEX AI전력핵심설비" },
  { ticker: "445290", name: "로봇",     fullName: "KODEX 로봇" },
  { ticker: "091180", name: "자동차",   fullName: "KODEX 자동차" },
  { ticker: "102970", name: "증권",     fullName: "KODEX 증권" },
  { ticker: "117680", name: "철강",     fullName: "KODEX 철강" },
  { ticker: "117460", name: "에너지화학", fullName: "KODEX 에너지화학" },
  { ticker: "266410", name: "필수소비재", fullName: "KODEX 필수소비재" },
  { ticker: "228790", name: "화장품",   fullName: "TIGER 화장품" },
  { ticker: "466920", name: "조선",     fullName: "SOL 조선TOP3플러스" },
  { ticker: "433500", name: "원자력",   fullName: "ACE 원자력TOP10" },
  { ticker: "266360", name: "K콘텐츠",  fullName: "KODEX K콘텐츠" },
  { ticker: "300950", name: "게임",     fullName: "KODEX 게임산업" },
  { ticker: "140700", name: "보험",     fullName: "KODEX 보험" },
  { ticker: "329200", name: "리츠",     fullName: "TIGER 리츠부동산인프라" },
];

export interface KrSectorEtfRank {
  ticker: string;
  name: string;
  fullName?: string;
  isMarket?: boolean;
  today: number | null;   // 오늘 등락률 (%) — 어제 종가 대비
  d5: number | null;      // 5거래일 (1주)
  d10: number | null;     // 10거래일 (2주)
  d20: number | null;     // 20거래일 (1달)
  // 각 기간 거래대금 합계 (원)
  amountToday: number | null;
  amountD5: number | null;
  amountD10: number | null;
  amountD20: number | null;
  // OBV-like 누적 (상승일 +close×volume / 하락일 −close×volume) — 정밀 자금 유출입 추정
  obvToday: number | null;
  obvD5: number | null;
  obvD10: number | null;
  obvD20: number | null;
  lastClose: number | null;
}

function pctBetween(closes: number[], lookback: number): number | null {
  if (closes.length < lookback + 1) return null;
  const last = closes[closes.length - 1];
  const prev = closes[closes.length - 1 - lookback];
  if (!Number.isFinite(last) || !Number.isFinite(prev) || prev <= 0) return null;
  return ((last - prev) / prev) * 100;
}

// 마지막 N 거래일 거래대금 합계 = Σ(close × volume) 마지막 N 개
function amountSum(closes: number[], volumes: number[], lookback: number): number | null {
  const len = Math.min(closes.length, volumes.length);
  if (len < lookback) return null;
  let s = 0;
  for (let i = len - lookback; i < len; i++) {
    const c = closes[i], v = volumes[i];
    if (Number.isFinite(c) && Number.isFinite(v)) s += c * v;
  }
  return s;
}

// OBV-like 누적: 각 일별 sign(이전 종가 대비) × close × volume 의 합.
// lookback N 이면 그 N 거래일 안에서만 누적 (직전 일과 비교 필요해서 N+1 개 필요).
function obvSum(closes: number[], volumes: number[], lookback: number): number | null {
  const len = Math.min(closes.length, volumes.length);
  if (len < lookback + 1) return null;
  let s = 0;
  for (let i = len - lookback; i < len; i++) {
    const cPrev = closes[i - 1], c = closes[i], v = volumes[i];
    if (!Number.isFinite(cPrev) || !Number.isFinite(c) || !Number.isFinite(v)) continue;
    const sign = c > cPrev ? 1 : c < cPrev ? -1 : 0;
    s += sign * c * v;
  }
  return s;
}

// chart endpoint — close + volume 둘 다 추출 (시간순 정렬)
// 일봉(종가·거래량) — 기기에 6시간 저장(섹터 ETF 순위 22종 × 매번 받던 것)
async function fetchYahooChartCV(symbol: string, range = "2mo"): Promise<{ closes: number[]; volumes: number[] }> {
  return cached(`yhcv:${symbol}:${range}`, 6 * 3600_000, () => fetchYahooChartCVRaw(symbol, range), v => v.closes.length === 0);
}
async function fetchYahooChartCVRaw(symbol: string, range = "2mo"): Promise<{ closes: number[]; volumes: number[] }> {
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/`
              + `${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
  try {
    if (yahooCoolingDown()) throw new Error(`yahoo chart ${symbol}: cooling down`);
    const resp = await fetchProxied(target);
    noteYahooStatus(resp.status);
    if (!resp.ok) { if (resp.status === 404) return { closes: [], volumes: [] }; throw new Error(`yahoo chart ${symbol}: ${resp.status}`); }   // 일시적 실패는 빈 값으로 굳히지 않는다
    const data = await resp.json() as {
      chart?: { result?: Array<{ indicators?: { quote?: Array<{
        close?: (number | null)[]; volume?: (number | null)[];
      }> } }> }
    };
    const q = data.chart?.result?.[0]?.indicators?.quote?.[0];
    const rawC = q?.close ?? [];
    const rawV = q?.volume ?? [];
    // null 제거 시 close/volume 인덱스 일치 보장 — 같은 위치에서 함께 필터
    const closes: number[] = [];
    const volumes: number[] = [];
    for (let i = 0; i < Math.max(rawC.length, rawV.length); i++) {
      const c = rawC[i], v = rawV[i];
      if (typeof c === "number" && Number.isFinite(c)
          && typeof v === "number" && Number.isFinite(v)) {
        closes.push(c);
        volumes.push(v);
      }
    }
    return { closes, volumes };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("yahoo chart")) throw e;   // 일시적 실패 — 부른 쪽이 판단
    return { closes: [], volumes: [] };
  }
}

export async function fetchKrSectorEtfRanking(): Promise<KrSectorEtfRank[]> {
  let failed = 0;
  const results = await Promise.all(
    KR_SECTOR_ETFS.map(async etf => {
      const { closes, volumes } = await fetchYahooChartCV(`${etf.ticker}.KS`, "2mo").catch(() => { failed++; return { closes: [] as number[], volumes: [] as number[] }; });
      if (closes.length < 2) {
        return {
          ticker: etf.ticker, name: etf.name, fullName: etf.fullName, isMarket: etf.isMarket,
          today: null, d5: null, d10: null, d20: null,
          amountToday: null, amountD5: null, amountD10: null, amountD20: null,
          obvToday: null, obvD5: null, obvD10: null, obvD20: null,
          lastClose: null,
        } as KrSectorEtfRank;
      }
      return {
        ticker: etf.ticker, name: etf.name, fullName: etf.fullName, isMarket: etf.isMarket,
        today: pctBetween(closes, 1),
        d5: pctBetween(closes, 5),
        d10: pctBetween(closes, 10),
        d20: pctBetween(closes, 20),
        amountToday: amountSum(closes, volumes, 1),
        amountD5: amountSum(closes, volumes, 5),
        amountD10: amountSum(closes, volumes, 10),
        amountD20: amountSum(closes, volumes, 20),
        obvToday: obvSum(closes, volumes, 1),
        obvD5: obvSum(closes, volumes, 5),
        obvD10: obvSum(closes, volumes, 10),
        obvD20: obvSum(closes, volumes, 20),
        lastClose: closes[closes.length - 1],
      } as KrSectorEtfRank;
    })
  );
  // 절반 넘게 일시적 실패면 던진다 — 빈 순위표를 캐시하지 않고 다시 묻게(그래프·표가 통째로 비던 것, 사용자 제보 2026-10-23)
  if (failed > KR_SECTOR_ETFS.length / 2) throw new Error(`sector etf ranking: ${failed}/${KR_SECTOR_ETFS.length} failed`);
  return results;
}

// ─── 증시 자금동향 — 네이버 (고객예탁금·신용잔고·주식형/혼합형/채권형 펀드, 단위 억원, 일자별) ───
//   ★ stock.naver.com 은 워커·확장 화이트리스트에 추가가 필요하다(2026-09-11 이전 버전은 403).
export type FundFlowKey = "deposit" | "credit" | "stock" | "mixed" | "bond";
export interface FundFlowMetric {
  key: FundFlowKey;
  value: number;     // 최신값 (억원)
  diff: number;      // 전일대비 (억원, 부호)
  series: number[];  // 최근 시계열 (과거→최신, 억원)
}
export interface MarketDepositData {
  date: string;             // 최신 일자 (YY.MM.DD)
  dates: string[];          // series 와 정렬된 일자 (과거→최신, YY.MM.DD)
  metrics: FundFlowMetric[];
}
// 네이버 JSON 응답 필드 → 우리 키.
//   2026-09-11: 네이버가 이 페이지를 finance.naver.com/sise/sise_deposit.naver 에서
//   stock.naver.com 으로 옮겼다(302). 새 페이지는 Next.js 라 HTML 에 표가 없고
//   데이터가 /api/domestic/market/trendDeposit 로 온다 → HTML 파싱을 JSON 으로 바꿨다.
//   (그전까지는 302 를 따라가 Next.js 껍데기를 파싱하려다 실패해 카드가 통째로 사라졌다)
const FUND_FLOW_FIELDS: { key: FundFlowKey; field: string }[] = [
  { key: "deposit", field: "customerDeposit" },
  { key: "credit",  field: "creditLoan" },
  { key: "stock",   field: "beneficiaryCertificateStock" },
  { key: "mixed",   field: "beneficiaryCertificateMixing" },
  { key: "bond",    field: "beneficiaryCertificateBond" },
];

// "20260909" → "26.09.09" (기존 표기 유지 — 화면·툴팁이 이 형식을 쓴다)
function bizdateToLabel(d: string): string {
  return /^\d{8}$/.test(d) ? `${d.slice(2, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}` : d;
}

/** pages = 200일 묶음 수 — 1이면 최근 200일, 2면 400일(1년 보기용). 기간 자르기는 화면에서(사용자 2026-12-22 "기간 1달·3달·1년")
 *  ⚠️ page/size 는 무시되고 startIdx(페이지 번호)/pageSize 가 먹는다, pageSize 상한 200(260 이상은 0건) — 실측 */
export async function fetchMarketDeposit(pages = 1): Promise<MarketDepositData | null> {
  const resps = await Promise.all(Array.from({ length: pages }, (_, i) => fetchProxied(
    `https://stock.naver.com/api/domestic/market/trendDeposit?startIdx=${i}&pageSize=200`)));
  if (!resps[0].ok) return null;
  const parts = await Promise.all(resps.map(r => (r.ok ? r.json() as Promise<{ content?: Array<Record<string, string>> }> : Promise.resolve({ content: [] }))));
  const seen = new Set<string>();
  const content = parts.flatMap(j => j.content ?? []).filter(c => { const k = c.bizdate ?? ""; if (seen.has(k)) return false; seen.add(k); return true; });
  if (content.length === 0) return null;
  const num = (s?: string) => Number(String(s ?? "").replace(/,/g, ""));
  const rows: Record<FundFlowKey, number>[] = [];
  const rowDates: string[] = [];
  for (const c of content) {
    const row = {} as Record<FundFlowKey, number>;
    let ok = true;
    for (const { key, field } of FUND_FLOW_FIELDS) {
      const v = num(c[field]);
      if (!Number.isFinite(v) || v <= 0) { ok = false; break; }   // 0 = 빠진 날(실측 2025-07-08 혼합형 0) — 그날은 건너뛴다
      row[key] = v;
    }
    if (ok) { rowDates.push(bizdateToLabel(c.bizdate ?? "")); rows.push(row); }
  }
  if (!rows.length) return null;
  // 응답은 최신→과거 순. 기존 코드와 같은 형태로 맞춘다.
  const latest = rows[0], prev = rows[1];
  const idx = rows.map((_, i) => i).reverse();   // 과거→최신 인덱스(받은 만큼 전부, 자르기는 화면에서)
  return {
    date: rowDates[0],
    dates: idx.map(i => rowDates[i]),
    metrics: FUND_FLOW_FIELDS.map(({ key }) => ({
      key,
      value: latest[key],
      diff: prev ? latest[key] - prev[key] : 0,
      series: idx.map(i => rows[i][key]),
    })),
  };
}

// ─── 시장 투자자 순매수 — 네이버 금융 sise 메인 (코스피/코스닥/코스피200 개인·외국인·기관, 단위 억원) ───
export interface InvestorNet { indiv: number; foreign: number; inst: number; }
export type MarketInvestor = Partial<Record<"KOSPI" | "KOSDAQ" | "KPI200", InvestorNet>>;
const INVESTOR_MARKETS: Record<string, keyof MarketInvestor> = {
  "코스피200": "KPI200",   // 코스피보다 먼저 매칭돼야 함(정규식 대안 순서)
  "코스피": "KOSPI",
  "코스닥": "KOSDAQ",
};
export async function fetchMarketInvestor(): Promise<MarketInvestor | null> {
  const resp = await fetchProxied("https://finance.naver.com/sise/");
  if (!resp.ok) return null;
  const html = decodeHtmlBuf(await resp.arrayBuffer(), resp.headers.get("Content-Type") || "");
  const txt = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const re = /(코스피200|코스피|코스닥)\s*개인\s*([+\-]?[\d,]+)\s*억\s*외국인\s*([+\-]?[\d,]+)\s*억\s*기관\s*([+\-]?[\d,]+)\s*억/g;
  const num = (s: string) => Number(s.replace(/,/g, ""));
  const out: MarketInvestor = {};
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) {
    const key = INVESTOR_MARKETS[m[1]];
    if (key && !out[key]) out[key] = { indiv: num(m[2]), foreign: num(m[3]), inst: num(m[4]) };
  }
  return Object.keys(out).length ? out : null;
}

// ─── 증시 뉴스 — 토스증권 뉴스 (POST /dashboard/wts/news, 익명 가능). tossinvest.com/feed/news 와 동일 소스 ───
//   카테고리 4종 모두 익명 접근 가능(로그인 시 인기뉴스만 개인화, 익명은 '많이 보는 뉴스' 일반본).
export interface TossNewsStock { stockCode: string; stockName: string; fluctuation?: number; market?: string; }
export interface TossNewsItem {
  newsId: string;
  title: string;
  summary: string;
  agency: string;      // 언론사 (이데일리 등)
  nation: string;      // "KR" | "US" 등
  createdAt: string;   // ISO
  imageUrl?: string;
  stocks: TossNewsStock[];
}
interface TossNewsRaw {
  newsId: string; title: string; summary?: string; contentText?: string;
  source?: string; agencyName?: string; nation?: string; createdAt: string;
  imageUrl?: string | null;
  relatedStocks?: { stockCode: string; stockName: string; fluctuation?: number; market?: string }[];
}
// 뉴스 원문 링크(언론사 기사 URL) — 상세 엔드포인트의 linkUrl. 클릭 시 토스가 아니라 원문으로 이동.
export async function fetchTossNewsLink(newsId: string): Promise<string | null> {
  try {
    const resp = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/news/${encodeURIComponent(newsId)}`);
    if (!resp.ok) return null;
    const data = await resp.json() as { result?: { availableLanguages?: string[]; [lang: string]: { linkUrl?: string } | string[] | undefined } };
    const r = data.result;
    if (!r) return null;
    const lang = (Array.isArray(r.availableLanguages) && r.availableLanguages[0]) || "kr";
    const pick = (r[lang] ?? r.kr) as { linkUrl?: string } | undefined;
    return pick?.linkUrl ?? null;
  } catch { return null; }
}
// 카테고리 4종 — 인기(PERSONALIZED)/주요(ALL_HIGHLIGHT)/최신(HOT)/급상승(SOARING_STOCK). 전부 익명 가능.
export type TossNewsCategory = "PERSONALIZED" | "ALL_HIGHLIGHT" | "HOT" | "SOARING_STOCK";
export async function fetchTossNews(category: TossNewsCategory = "ALL_HIGHLIGHT"): Promise<TossNewsItem[]> {
  const resp = await fetchProxied("https://wts-info-api.tossinvest.com/api/v1/dashboard/wts/news", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: category }),
  });
  if (!resp.ok) return [];
  const data = await resp.json() as { result?: { news?: TossNewsRaw[] } };
  return (data.result?.news ?? []).map(n => ({
    newsId: n.newsId,
    title: n.title,
    summary: n.summary ?? n.contentText ?? "",
    agency: n.agencyName || n.source || "",
    nation: n.nation || "",
    createdAt: n.createdAt,
    imageUrl: n.imageUrl || undefined,
    stocks: (n.relatedStocks ?? []).map(s => ({
      stockCode: s.stockCode, stockName: s.stockName, fluctuation: s.fluctuation, market: s.market,
    })),
  }));
}

// ─── 종목 커뮤니티 — 토스증권 커뮤니티 댓글 (wts-cert-api /api/v4/comments, 익명 가능) ───
//   subjectId = ISIN 코드(예: KR7005930003). 티커(6자리)→ISIN 은 stock-infos 로 해석(캐시).
const isinCache = new Map<string, string>();  // ticker(6) → ISIN
async function resolveKrIsin(ticker: string): Promise<string | null> {
  const cached = isinCache.get(ticker);
  if (cached) return cached;
  try {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-infos/code-or-symbol/A${ticker}`);
    if (!r.ok) return null;
    const j = await r.json() as { result?: { isinCode?: string; guid?: string } };
    const isin = j.result?.isinCode || j.result?.guid;
    if (isin) { isinCache.set(ticker, isin); return isin; }
  } catch { /* noop */ }
  return null;
}

export interface TossCommunityComment {
  id: string;
  nickname: string;
  profileUrl: string;
  badge: string;          // 작성자 뱃지 ("10억대 자산가" 등), 없으면 ""
  message: string;
  likeCount: number;
  replyCount: number;
  holding: boolean;       // 작성자가 이 종목 보유중인지
  createdAt: string;      // ISO
}
interface TossCommentRaw {
  type?: string;
  commentId?: number | string;
  author?: { nickname?: string; profilePictureUrl?: string; badge?: { title?: string } | null };
  message?: { message?: string };
  statistic?: { likeCount?: number; replyCount?: number };
  holding?: { shareHoldingStatus?: string };
  createdAt?: string;
}
// 종목 커뮤니티 댓글 최신순. RECENT 정렬. 익명 접근 가능. 티커=6자리 KR 코드.
export async function fetchTossCommunity(ticker: string): Promise<TossCommunityComment[]> {
  // 미국 종목 = 토스 코드(US…·NAS…)가 곧 subjectId(ISIN 으론 0건, 2026-11-27 실측)
  const foreign = /^(US|NAS|NYS|AMX)\w{6,}$/.test(ticker);
  if (!foreign && !/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  const isin = foreign ? ticker : await resolveKrIsin(ticker);
  if (!isin) return [];
  const url = `https://wts-cert-api.tossinvest.com/api/v4/comments`
            + `?subjectType=STOCK&subjectId=${encodeURIComponent(isin)}&commentSortType=RECENT`;
  try {
    const resp = await fetchProxied(url);
    if (!resp.ok) return [];
    const j = await resp.json() as { result?: { results?: TossCommentRaw[] } };
    const rows = j.result?.results ?? [];
    return rows
      .filter(c => c.type === "USER_COMMENT" && c.message?.message)
      .map(c => ({
        id: String(c.commentId ?? ""),
        nickname: c.author?.nickname ?? "익명",
        profileUrl: c.author?.profilePictureUrl ?? "",
        badge: c.author?.badge?.title ?? "",
        message: c.message?.message ?? "",
        likeCount: c.statistic?.likeCount ?? 0,
        replyCount: c.statistic?.replyCount ?? 0,
        holding: c.holding?.shareHoldingStatus === "HOLDING",
        createdAt: c.createdAt ?? "",
      }));
  } catch { return []; }
}

// ─── 네이버 종목토론실 ───
//   ★ 2026-09-12: finance.naver.com/item/board.naver 가 SPA 로 바뀌어 글 목록 HTML 이 사라졌다.
//   새 증권의 토론 탭이 쓰는 JSON 으로 갈아탔다(SPA 청크에서 찾은 경로).
//     /api/community/discussion/posts?itemCode=&discussionType=DOMESTIC_STOCK&...
//   discussionType 은 "DOMESTIC_STOCK" 만 통한다 — 다른 값은 400 INVALID_PARAM_TYPE.
//   조회수는 새 API 에 없다. 대신 댓글수를 준다(화면 라벨도 "댓글" 로 바꿨다).
export interface NaverBoardPost {
  id: string;
  title: string;
  author: string;
  date: string;     // "2026.07.27 08:49"
  comments: number; // 댓글수 (구 API 의 조회수 자리)
  up: number;       // 공감
  down: number;     // 비공감
  url: string;      // 원문 절대 URL
}
interface NaverDiscussPostRaw {
  id?: string;
  title?: string;
  contentSwReplaced?: string;
  writer?: { nickname?: string };
  writtenAt?: string;          // "2026-09-12T10:54:20"
  commentCount?: number;
  recommendCount?: number;
  notRecommendCount?: number;
}
export async function fetchNaverBoard(ticker: string): Promise<NaverBoardPost[]> {
  // 해외 = 로이터 코드(NVDA.O·IBM.N·8035.T) + FOREIGN_STOCK(2026-11-27 실측, 다른 값은 400)
  const foreign = /^[A-Z\d][A-Z\d.]*\.(O|N|A|K|T)$/.test(ticker);
  if (!foreign && !/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  try {
    const resp = await fetchProxied(
      "https://stock.naver.com/api/community/discussion/posts"
      + `?itemCode=${encodeURIComponent(ticker)}&discussionType=${foreign ? "FOREIGN_STOCK" : "DOMESTIC_STOCK"}`
      + "&isHolderOnly=false&excludesItemNews=false&isItemNewsOnly=false&pageSize=30");
    if (!resp.ok) return [];
    const d = await resp.json() as { posts?: NaverDiscussPostRaw[] };
    const out: NaverBoardPost[] = [];
    for (const p of d.posts ?? []) {
      // 제목 없이 본문만 쓰는 글이 흔하다 — 그땐 본문 첫 줄을 제목으로 쓴다.
      const title = (p.title ?? "").trim() || (p.contentSwReplaced ?? "").trim().split("\n")[0];
      if (!title) continue;
      const at = (p.writtenAt ?? "").trim();   // ISO(로컬시각, TZ 없음) → 기존 표기로
      const date = at.length >= 16 ? `${at.slice(0, 10).replace(/-/g, ".")} ${at.slice(11, 16)}` : at;
      out.push({
        id: p.id ?? "",
        title,
        author: p.writer?.nickname ?? "",
        date,
        comments: p.commentCount ?? 0,
        up: p.recommendCount ?? 0,
        down: p.notRecommendCount ?? 0,
        // 글 하나로 — 목록으로 가던 것(사용자 지적 2026-10-23). id 없으면 목록
        url: `https://stock.naver.com/${foreign ? "worldstock" : "domestic"}/stock/${ticker}/discussion${p.id ? `/${p.id}` : ""}`,
      });
    }
    return out;
  } catch { return []; }
}

// 한국 업종(섹터) ranking — 토스 TICS (Toss Industry Classification System) depth1 = 대분류.
// 응답: 섹터별 오늘 등락률 + 순위 + 상승/하락 종목 수 + 아이콘.
// 기간(5/10/20일) 별 endpoint 는 미확인 → 우선 오늘만.
export interface KrSectorRankItem {
  ticsId: string;        // 섹터 식별자 (예: "425" = 윤활유)
  title: string;         // 섹터명 한국어
  pct: number;           // 등락률 (+9.6 = +9.6%)
  ranking: number;       // 순위 (1부터)
  priceLabel?: string;   // "3개 중 2개 종목 상승" 같은 보조 라벨
  imageUrl?: string;     // 섹터 아이콘 (토스 CDN)
  imageBgLight?: string; // 아이콘 배경 (라이트 모드)
  imageBgDark?: string;
}
export async function fetchKrSectorRanking(): Promise<KrSectorRankItem[]> {
  const target = "https://wts-info-api.tossinvest.com/api/v1/rankings/contents/tics_margin_depth1/tags/kr";
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as {
      result?: {
        data?: Array<{
          ticsId?: string;
          title?: string;
          value?: string;       // "+9.6%"
          ranking?: number;
          priceValue?: string;
          imageUrl?: string;
          imageBackground?: { light?: string; dark?: string };
        }>;
      };
    };
    const items = data.result?.data ?? [];
    return items
      .map(r => {
        const pctNum = parseFloat((r.value ?? "0").replace(/[+%,\s]/g, ""));
        const ticsId = r.ticsId ?? "";
        const title = r.title ?? "";
        if (!ticsId || !title) return null;
        return {
          ticsId, title,
          pct: Number.isFinite(pctNum) ? pctNum : 0,
          ranking: r.ranking ?? 0,
          priceLabel: r.priceValue ?? undefined,
          imageUrl: r.imageUrl ?? undefined,
          imageBgLight: r.imageBackground?.light,
          imageBgDark: r.imageBackground?.dark,
        } as KrSectorRankItem;
      })
      .filter((x): x is KrSectorRankItem => x !== null)
      .sort((a, b) => a.ranking - b.ranking);
  } catch {
    return [];
  }
}

// 토스 실시간 인기(관심) 종목 랭킹 — 한국(코스피/코스닥) + 미국 + ETF 혼합.
//  symbol = 앱 ticker (KR 6자리 / US 티커). 첫 사용자 기본 목록 시드용.
export async function fetchTossRealtimeRanking(size = 10): Promise<SearchResult[]> {
  const target = `https://wts-info-api.tossinvest.com/api/v1/rankings/realtime/stock?size=${size}`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as {
      result?: { data?: Array<{
        symbol?: string; name?: string; code?: string;
        market?: { displayName?: string };
      }> };
    };
    const out: SearchResult[] = [];
    for (const r of data.result?.data ?? []) {
      const ticker = (r.symbol ?? "").trim();
      if (!ticker) continue;
      if (r.code) rememberTossCode(ticker, r.code);   // US 내부코드 기억(링크용)
      out.push({ ticker, name: r.name ?? ticker, market: r.market?.displayName ?? "" });
    }
    return out;
  } catch {
    return [];
  }
}

// 토스 시가총액 Top — live (오늘 기준). KR 6자리 전용. stockCode 의 'A' 접두어 제거.
export async function fetchTossMarketCap(size = 10): Promise<SearchResult[]> {
  const target = "https://wts-info-api.tossinvest.com/api/v1/rankings/contents/market_cap/tags/kr";
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as { result?: { data?: Array<{ stockCode?: string; title?: string }> } };
    const out: SearchResult[] = [];
    for (const r of data.result?.data ?? []) {
      const raw = (r.stockCode ?? "").trim();
      const ticker = raw.startsWith("A") ? raw.slice(1) : raw;   // 토스 A005930 → 005930
      if (!/^[\dA-Za-z]{6}$/.test(ticker)) continue;
      out.push({ ticker, name: r.title ?? ticker, market: "KOSPI" });
      if (out.length >= size) break;
    }
    return out;
  } catch {
    return [];
  }
}

// 한국 주식 정규장 종가/변동률 — Yahoo v7 batch (15분 지연이지만 마감가는 정확)
// 토스 close 는 시간외 단일가 포함이라 정규장 종가와 다를 수 있음 — 분리 필요.
export interface KrRegularPrice {
  ticker: string;
  regularPrice: number;
  regularPct: number;       // (regularPrice - prevClose) / prevClose × 100
  base?: number;            // 토스 base(전일 종가) — 야후 정규장 종가로 덮을 때 등락률 기준
  fromYahoo?: boolean;      // regularPrice 가 야후 15:30 정규장 종가로 확인됐나(아니면 토스 meta = NXT 섞인 값)
  marketState: string;
  tradingEnd?: string;      // 이번/직전 세션 종료 시각 (ISO) — 종목별(정규장 15:30 or NXT 20:00)
  nextTradingStart?: string; // 다음 세션 시작 시각 (ISO)
  exchange?: string;        // "integrated"(NXT+KRX 통합 → 시간외 20:00) | "krx"(KRX 전용 → 시간외 단일가 18:00)
}
// 토스 stock-infos API 의 market.code (KSP=KOSPI, KSQ=KOSDAQ) 로 정확한 거래소 판별.
// Stock.market 이 잘못 저장된 경우(6자리 코드 검색 시 무조건 "KOSPI" 였음)를 자동 교정.
export async function verifyKrMarkets(
  tickers: string[],
): Promise<Map<string, "KOSPI" | "KOSDAQ">> {
  const out = new Map<string, "KOSPI" | "KOSDAQ">();
  if (tickers.length === 0) return out;
  await Promise.all(tickers.map(async t => {
    try {
      const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-infos/code-or-symbol/A${t}`);
      if (!r.ok) return;
      const j = await r.json() as { result?: { market?: { code?: string } } };
      const code = j.result?.market?.code;
      if (code === "KSP") out.set(t, "KOSPI");
      else if (code === "KSQ") out.set(t, "KOSDAQ");
    } catch { /* skip */ }
  }));
  return out;
}

// ETF 구성의 해외(미국) 종목 토스 내부코드(US19890516001 / NAS0250224006 등) → 티커·시장 해석.
//   compositions 응답의 해외 stockCode 는 티커가 아니라 토스 내부코드라 가격/추가에 쓰려면 변환 필요.
export async function fetchTossCodeInfo(code: string): Promise<{ symbol: string; isUs: boolean } | null> {
  try {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-infos/code-or-symbol/${code}`);
    if (!r.ok) return null;
    const j = await r.json() as { result?: { symbol?: string; market?: { code?: string } } };
    const symbol = j.result?.symbol;
    if (!symbol) return null;
    // ★ 코드↔심볼을 기억시킨다. 이게 없으면 다음 단계에서 getTossCode(심볼) 가 실패해
    //   fetchUsHoldingPrices 가 야후 폴백으로 빠지고 **달러 값에 '원' 이 붙는다**.
    //   실측 2026-09-21 ETF 구성종목(TIGER 미국우주테크): 보이저 테크놀로지스가 35.87원 으로
    //   찍혔다(실제 49,678원). 토스는 closeKrw 를 정상으로 주는데 우리가 그 경로를 놓친 것이다.
    rememberTossCode(symbol, code);
    const mk = j.result?.market?.code ?? "";   // NSQ=NASDAQ, NYS=NYSE, AMS=AMEX
    return { symbol, isUs: mk === "NSQ" || mk === "NYS" || mk === "AMS" || mk === "NYSE" };
  } catch {
    return null;
  }
}

// 미국 히트맵 토스 시세(사용자 2026-10-30 "미국장은? 프리장에서? 여기도 토스로") — 티커 → 토스 내부코드(기억된 것 먼저,
//   없으면 code-or-symbol 1콜씩 찾아 기억) → 시세 200종목/콜. 처음 한 번만 코드를 찾고 그다음부터는 시세만(500종목 ≈ 3콜).
//   토스에 없는 티커는 이번 실행 동안 다시 찾지 않는다. 돌려주는 Price 는 ticker = 티커, base·prevClose = 직전 정규장 종가.
const tossUsMiss = new Set<string>();
export async function resolveTossUsCode(symbol: string): Promise<string | null> {
  const known = getTossCode(symbol);
  if (known) return known;
  if (tossUsMiss.has(symbol)) return null;
  try {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-infos/code-or-symbol/${encodeURIComponent(symbol)}`);
    const j = r.ok ? await r.json() as { result?: { code?: string } } : null;
    const code = j?.result?.code;
    if (code && /^(US|NAS|NYS|AMX)/.test(code)) { rememberTossCode(symbol, code); return code; }
  } catch { /* 아래에서 기억 */ }
  tossUsMiss.add(symbol);
  return null;
}
export async function fetchTossUsPricesBySymbol(symbols: string[]): Promise<Price[]> {
  const codeOf = new Map<string, string>();
  const todo = [...new Set(symbols)];
  for (let i = 0; i < todo.length; i += 8) {   // 코드 찾기는 8개씩(처음 한 번만 많다)
    const batch = todo.slice(i, i + 8);
    const codes = await Promise.all(batch.map(resolveTossUsCode));
    batch.forEach((s, k) => { if (codes[k]) codeOf.set(s, codes[k]!); });
  }
  const bySymbol = new Map([...codeOf].map(([s, c]) => [c, s]));
  const codes = [...codeOf.values()];
  const out: Price[] = [];
  for (let i = 0; i < codes.length; i += 200) {
    const m = await fetchTossUsPrices(codes.slice(i, i + 200));
    for (const [code, p] of m) {
      const ticker = bySymbol.get(code);
      if (!ticker) continue;
      out.push({ ticker, price: p.close, base: p.base, prevClose: p.base, open: 0, volume: 0,
        trade_date: p.tradeDateTime ? toKstDateString(p.tradeDateTime) : "" });
    }
  }
  return out;
}

// 종목명 재취득 — 토스 JSON(UTF-8, 인코딩 안전·시세와 같은 출처라 확실히 닿음) 우선, 실패 시 네이버 HTML.
// 깨진 종목명 복구(repairBrokenNames)용 — 토스 stock-infos 의 name 필드 사용.
export async function fetchKrStockName(ticker: string): Promise<string | null> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return null;
  try {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-infos/code-or-symbol/A${ticker}`);
    if (r.ok) {
      const j = await r.json() as { result?: Record<string, unknown> };
      const res = j.result ?? {};
      const name = (res.name ?? res.korName ?? res.companyName ?? res.fullName) as string | undefined;
      if (name && name.trim()) return name.trim();
    }
  } catch { /* 토스 실패 — 네이버 폴백 */ }
  return await fetchStockName(ticker);
}

// 한국 정규장(공식) 종가 — 토스 stock-prices?meta=true 의 close (거래현황 "오늘 종가"와 동일).
// details.close 는 시간외/NXT 실시간 최신가라 변하지만, meta.close 는 공식 종가로 안정적 →
// 시간외에 메인(실시간)과 다를 때 "마감 책갈피" 로 정규장 종가를 보여줌.
// Yahoo .KS/.KQ 는 15~20분 지연·간헐적 stale(과거값) 이라 토스로 교체.
// markets 매개변수는 호환용으로 유지 (토스는 A 코드만 사용).
export async function fetchKrRegularPrices(
  tickers: string[],
  markets?: Map<string, string>,
): Promise<Map<string, KrRegularPrice>> {
  const out = await fetchKrRegularPricesToss(tickers);
  await overlayYahooKrClose(out, markets);
  return out;
}

// ★ 토스 meta close 는 **정규장 종가가 아니다** — 15:30 뒤 NXT 애프터(~20:00)·밤에도 NXT 최신가를 따라 움직인다
//   (2026-10-19 18:5x 실측: 하이닉스 meta 1,295,000~1,297,000 / 실제 KRX 종가 1,277,000). 마감 책갈피가 큰 숫자와
//   같은 값으로 계속 바뀌던 원인. 정규장 종가는 야후 .KS/.KQ regularMarketPrice 가 정확하다 — 토스 1분봉의
//   15:30 종가 단일가 체결(15:31 봉)·다음 금융(현재가 − afterMarketChangePrice)과 세 종목 모두 일치했다.
//   야후 v7 은 40종목 1콜이라 싸다. 정규장 중(09:00~15:30)엔 부르지 않는다 — 그땐 종가가 없고 책갈피도 안 뜬다.
//   야후가 가끔 옛 값을 주므로(코스닥을 .KS 로 물으면 옛 상장 기록) **체결 시각이 15:20 KST 이후이고 4일 이내**인 값만 쓴다.
async function overlayYahooKrClose(out: Map<string, KrRegularPrice>, markets?: Map<string, string>): Promise<void> {
  if (out.size === 0 || (isMarketOpen("KR") && !isKrAfterRegularClose())) return;
  // 시장을 모르면(지수 카드처럼 코스닥도 '.KS' 로 들고 있는 목록) **.KS·.KQ 둘 다** 묻는다 — 엉뚱한 쪽은 야후가
  //   옛 상장 기록·빈 값을 줘 아래 신선도 검사에서 걸러진다. 둘 다 신선하면 체결 시각이 늦은 쪽.
  const syms = [...out.keys()].flatMap(t => {
    const mk = markets?.get(t) ?? "";
    return /KOSDAQ|코스닥/i.test(mk) ? [`${t}.KQ`] : /KOSPI|코스피/i.test(mk) ? [`${t}.KS`] : [`${t}.KS`, `${t}.KQ`];
  });
  const quotes: V7Quote[] = [];
  for (let i = 0; i < syms.length; i += YAHOO_V7_CHUNK) {
    const chunk = syms.slice(i, i + YAHOO_V7_CHUNK).join(",");
    // 야후는 가끔 한 번씩 실패한다(빈 응답·오류) — 한 번 더 묻는다. 그래도 안 되면 그 묶음은 fromYahoo=false 로 남는다.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetchProxied(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(chunk)}`);
        const res = r.ok ? ((await r.json()) as V7Response).quoteResponse?.result : null;
        if (res?.length) { quotes.push(...res); break; }
      } catch { /* 재시도 */ }
      await new Promise(res => setTimeout(res, 800));
    }
  }
  const usedTs = new Map<string, number>();
  for (const q of quotes) {
    const t = (q.symbol ?? "").replace(/\.K[SQ]$/, "");
    const reg = out.get(t);
    const px = _vnum(q.regularMarketPrice), ts = q.regularMarketTime;
    if (!reg || px == null || px <= 0 || typeof ts !== "number") continue;
    const kst = new Date((ts + 9 * 3600) * 1000);
    const fresh = Date.now() / 1000 - ts < 4 * 86400 && kst.getUTCHours() * 60 + kst.getUTCMinutes() >= 15 * 60 + 20;
    if (!fresh || (usedTs.get(t) ?? 0) > ts) continue;
    usedTs.set(t, ts);
    // 등락률 기준 = 토스 base(전일 종가) — 카드 큰 숫자와 같은 기준이라야 둘을 나란히 읽을 수 있다
    const base = reg.base ?? 0;
    out.set(t, { ...reg, regularPrice: px, regularPct: base > 0 ? (px / base - 1) * 100 : reg.regularPct, fromYahoo: true });
  }
}

async function fetchKrRegularPricesToss(tickers: string[]): Promise<Map<string, KrRegularPrice>> {
  const out = new Map<string, KrRegularPrice>();
  if (tickers.length === 0) return out;
  // 200종목 폴더처럼 코드가 많으면 URL 이 길어져 토스가 거절한다 → 시세와 같은 50개 단위로 분할.
  //  한 청크가 실패해도 나머지는 살린다 (allSettled).
  // 200 = 토스 상한(실측 2026-09-09: 200 → 200 OK, 201 → 400).
  //   URL 길이 제한이 아니라 항목 수 제한이다. 50 으로 쪼개던 것을 200 으로 올려
  //   ETF 전수 랭킹(1,168종)이 24콜 → 6콜이 됐다. 이 앱은 호출수가 병목이라 이게 크다.
  const CHUNK = 200;
  if (tickers.length > CHUNK) {
    const chunks: string[][] = [];
    for (let i = 0; i < tickers.length; i += CHUNK) chunks.push(tickers.slice(i, i + CHUNK));
    const settled = await Promise.allSettled(chunks.map(c => fetchKrRegularPricesToss(c)));
    for (const r of settled) {
      if (r.status === "fulfilled") for (const [k, v] of r.value) out.set(k, v);
    }
    return out;
  }
  const codes = tickers
    .filter(t => /^[\dA-Za-z]{6}$/.test(t))
    .map(t => `A${t}`)
    .join(",");
  if (!codes) return out;
  const target = `https://wts-info-api.tossinvest.com/api/v3/stock-prices?meta=true&productCodes=${codes}`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return out;
    const data = await resp.json() as {
      result?: Array<{ productCode?: string; close?: number; base?: number; tradingEnd?: string; nextTradingStart?: string; exchange?: string }>;
    };
    for (const r of (data.result ?? [])) {
      const ticker = (r.productCode ?? "").replace(/^A/, "");
      if (!/^[\dA-Za-z]{6}$/.test(ticker)) continue;
      if (typeof r.close !== "number" || !Number.isFinite(r.close)) continue;
      const base = typeof r.base === "number" ? r.base : 0;
      const regPct = base > 0 ? ((r.close - base) / base) * 100 : 0;
      out.set(ticker, {
        ticker,
        regularPrice: r.close,
        regularPct: regPct,
        base: base > 0 ? base : undefined,
        marketState: "",
        tradingEnd: r.tradingEnd,
        nextTradingStart: r.nextTradingStart,
        exchange: r.exchange,
      });
    }
  } catch { /* network — return empty */ }
  return out;
}

// 토스 가격 — 큰 배치는 URL 길이/개수 제한으로 400(Bad Request) → 청크 분할 후 병합.
// (컨센서스/전체 탭 등 200+ 종목을 한 URL 에 다 넣어 전체 400 나던 문제 수정)
export async function fetchTossPrices(tickers: string[]): Promise<Price[]> {
  if (tickers.length === 0) return [];
  // 200 = 토스 상한(실측 2026-09-09: 200 → 200 OK, 201 → 400).
  //   URL 길이 제한이 아니라 항목 수 제한이다. 50 으로 쪼개던 것을 200 으로 올려
  //   ETF 전수 랭킹(1,168종)이 24콜 → 6콜이 됐다. 이 앱은 호출수가 병목이라 이게 크다.
  const CHUNK = 200;
  if (tickers.length > CHUNK) {
    const chunks: string[][] = [];
    for (let i = 0; i < tickers.length; i += CHUNK) chunks.push(tickers.slice(i, i + CHUNK));
    const settled = await Promise.allSettled(chunks.map(c => fetchTossPricesBatch(c)));
    const out: Price[] = [];
    for (const s of settled) {
      if (s.status === "fulfilled") out.push(...s.value);
      // 점검(490)은 전체 상태로 전파 — 일부 청크라도 점검이면 점검 처리
      else if (s.reason instanceof Error && s.reason.message === "toss-maintenance") throw s.reason;
    }
    return out;
  }
  return fetchTossPricesBatch(tickers);
}

async function fetchTossPricesBatch(tickers: string[]): Promise<Price[]> {
  if (tickers.length === 0) return [];
  const codes = tickers.map(t => `A${t}`).join(",");
  const target = `https://wts-info-api.tossinvest.com/api/v3/stock-prices/details?productCodes=${codes}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) {
    // 토스 점검(490 unavailable.agency) 감지 → 점검 상태로 표시
    if (resp.status === 490) {
      try {
        const m = parseTossMaintenance(await resp.clone().json());
        if (m) {
          // 기존 네이버 fallback 플래그 보존 (매 갱신마다 "불러오는 중" 깜빡임 방지)
          const cur = getTossMaintenance();
          setTossMaintenance({ ...m, naverWorking: cur.naverWorking, needsWorkerUpdate: cur.needsWorkerUpdate });
          throw new Error("toss-maintenance");
        }
      } catch (e) { if (e instanceof Error && e.message === "toss-maintenance") throw e; }
    }
    throw new Error(`Toss price fetch failed: ${resp.status}`);
  }
  const data = await resp.json() as TossPriceResponse;
  setTossMaintenance(null);   // 정상 응답 → 점검 해제
  // 비거래일·정규장 시작 전 처리 — base = close → 어제대비 0
  // 판정: 마지막 체결의 KST 날짜가 "오늘 KST 날짜" 와 다르면 오늘 거래가 없음
  // (주말·공휴일·노동절·정규장 시작 전 모두 이 조건에 자동 부합).
  // 휴장 캘린더 불필요 — tradeDateTime 만으로 판정.
  const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  return (data.result || []).map(item => {
    let base = item.base;
    let high: number | undefined = item.high;
    let low: number | undefined = item.low;
    let volume = item.volume;
    // 시간외 단일가 예상체결가 — 단일가 매매중일 때만. 비거래일이면 직전 세션값이 남아있을 수 있어 아래서 무효화.
    let afterSingle: number | undefined = item.krxSinglePrice ? item.krxAfterSingleClose : undefined;
    if (item.tradeDateTime) {
      const tradeKst = new Date(
        new Date(item.tradeDateTime).getTime() + 9 * 3600_000
      ).toISOString().slice(0, 10);
      if (tradeKst !== todayKst) {
        // 오늘 거래 없음 → 어제대비 0 + 고/저/거래량 숨김
        // (마지막 거래일의 고/저/거래량을 "오늘 값" 처럼 잘못 보이는 문제 수정)
        base = item.close;
        high = undefined;
        low = undefined;
        volume = 0;
        afterSingle = undefined;
      }
    }
    return {
      ticker: item.code.replace(/^A/, ""),
      price: item.close,
      base,
      prevClose: item.base,  // 직전 거래일 종가 — 비거래일 보정 영향 없음 (색상용)
      open: item.open,
      volume,
      trade_date: item.tradeDateTime ? toKstDateString(item.tradeDateTime) : "",
      trade_dt: item.tradeDateTime,
      high,
      low,
      lastHigh: item.high, lastLow: item.low, lastVolume: item.volume,   // 비우기 전 원값 — 관심종목 표의 1일봉·거래량은 장 전에도 지난 거래일로(등락률과 같은 날)
      singlePrice: !!(item.krxSinglePrice || item.nxtSinglePrice),
      afterSinglePrice: afterSingle && afterSingle > 0 ? afterSingle : undefined,
      krxSuspended: item.krxTradingSuspended,
      nxtSuspended: item.nxtTradingSuspended,
      high52w: item.high52w,
      low52w: item.low52w,
    };
  });
}

// 네이버 실시간 시세 (배치 1콜) — 토스 점검 시 fallback.
// polling.finance.naver.com 이 워커 화이트리스트에 없으면(구 워커) 403 → 안내 플래그.
interface NaverPollingItem {
  itemCode: string;
  closePrice: string;
  compareToPreviousClosePrice: string;
  openPrice?: string;
  highPrice?: string;
  lowPrice?: string;
  accumulatedTradingVolume?: string;
  localTradedAt?: string;
}
const naverNum = (s?: string): number => Number(String(s ?? "").replace(/[,\s]/g, "")) || 0;
export async function fetchNaverPrices(tickers: string[]): Promise<Price[]> {
  if (tickers.length === 0) return [];
  const target = `https://polling.finance.naver.com/api/realtime/domestic/stock/${tickers.join(",")}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) {
    if (resp.status === 403) {
      // 워커가 polling.finance.naver.com 미허용 (구버전) → 안내
      setNaverFallback(false, true);
      throw new Error("naver-needs-worker-update");
    }
    setNaverFallback(false);
    throw new Error(`Naver price fetch failed: ${resp.status}`);
  }
  const data = await resp.json() as { datas?: NaverPollingItem[] };
  const list = data.datas ?? [];
  setNaverFallback(list.length > 0);
  return list.map(it => {
    const price = naverNum(it.closePrice);
    const diff = naverNum(it.compareToPreviousClosePrice);
    const prevClose = price - diff;   // 전일 종가 역산
    return {
      ticker: it.itemCode,
      price,
      base: prevClose,
      prevClose,
      open: naverNum(it.openPrice),
      volume: naverNum(it.accumulatedTradingVolume),
      trade_date: it.localTradedAt ?? "",
      trade_dt: it.localTradedAt,
      high: it.highPrice ? naverNum(it.highPrice) : undefined,
      low: it.lowPrice ? naverNum(it.lowPrice) : undefined,
    } as Price;
  });
}

interface TossInvestorItem {
  baseDate: string;
  netIndividualsBuyVolume: number;
  netForeignerBuyVolume: number;
  individualsBuyVolume?: number; individualsSellVolume?: number;
  foreignerBuyVolume?: number; foreignerSellVolume?: number;
  institutionBuyVolume?: number; institutionSellVolume?: number;
  netInstitutionBuyVolume: number;
  netPensionFundBuyVolume: number;
  netFinancialInvestmentBuyVolume: number;
  netTrustBuyVolume: number;
  netPrivateEquityFundBuyVolume: number;
  netInsuranceBuyVolume: number;
  netBankBuyVolume: number;
  netOtherFinancialInstitutionsBuyVolume: number;
  netOtherCorporationBuyVolume: number;
  foreignerRatio?: number;
  close?: number;
}
interface TossInvestorResponse { result: { body: TossInvestorItem[] }; }

function nowKstHour(): number {
  const n = new Date();
  return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60_000).getHours();
}


function mapInvestorItem(item: TossInvestorItem): Investor {
  return {
    date: item.baseDate,
    개인: Number(item.netIndividualsBuyVolume || 0),
    외국인: Number(item.netForeignerBuyVolume || 0),
    기관: Number(item.netInstitutionBuyVolume || 0),
    연기금: Number(item.netPensionFundBuyVolume || 0),
    금융투자: Number(item.netFinancialInvestmentBuyVolume || 0),
    투신: Number(item.netTrustBuyVolume || 0),
    사모: Number(item.netPrivateEquityFundBuyVolume || 0),
    보험: Number(item.netInsuranceBuyVolume || 0),
    은행: Number(item.netBankBuyVolume || 0),
    기타금융: Number(item.netOtherFinancialInstitutionsBuyVolume || 0),
    기타법인: Number(item.netOtherCorporationBuyVolume || 0),
    외국인비율: Number(item.foreignerRatio || 0),
    갱신: (item as { updatedAt?: string }).updatedAt,
    개인있음: (item as { hasIndividual?: boolean }).hasIndividual,
    종가: Number(item.close || 0) || undefined,
    매수매도: {
      개인: [Number(item.individualsBuyVolume || 0), Number(item.individualsSellVolume || 0)],
      외국인: [Number(item.foreignerBuyVolume || 0), Number(item.foreignerSellVolume || 0)],
      기관: [Number(item.institutionBuyVolume || 0), Number(item.institutionSellVolume || 0)],
    },
  };
}

// 일별 투자자 순매수 history (최신 → 과거 순)
export async function fetchInvestorHistory(
  ticker: string, size = 60,
): Promise<Investor[]> {
  const target =
    `https://wts-info-api.tossinvest.com/api/v1/stock-infos/trade/trend/trading-trend` +
    `?productCode=A${ticker}&size=${size}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) return [];
  const data = await resp.json() as TossInvestorResponse;
  const body = data.result?.body || [];
  return body.map(mapInvestorItem);
}

// 큰 size 부터 시도 → 빈 응답이면 단계적으로 작은 size 폴백.
// Toss API hard cap = 200 (실측). 그 위는 빈 응답이니 [200, 120, 60] 사용 권장.
export async function fetchInvestorHistorySafe(
  ticker: string, sizes: number[],
): Promise<Investor[]> {
  for (const s of sizes) {
    const data = await fetchInvestorHistory(ticker, s);
    if (data.length > 0) return data;
  }
  return [];
}

// 일별 가격 history (Yahoo Finance) — 한국 6자리 → KOSPI(.KS) 우선, 실패 시 KOSDAQ(.KQ)
export interface PricePoint {
  date: string;       // YYYY-MM-DD (KST)
  close: number;
  volume: number;
  open?: number;
  high?: number;
  low?: number;
  // 그 봉의 '기준가' — 등락률 계산의 분모. 토스 일봉만 준다(야후 폴백엔 없다).
  //   ★ 전일 봉의 close 와 다를 수 있다. 토스는 KRX+NXT 통합이라 전일 시간외 체결이
  //     다음날 기준가에 반영된다(실측 2026-09-17 기가비스: 전일 종가 104,000 vs 기준가 105,800).
  //     그래서 "전일 close 대비" 로 계산하면 카드(-4.54%)와 다른 값(-2.88%)이 나온다.
  base?: number;
}

interface YahooChartResp {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number; regularMarketTime?: number };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }>;
      };
      events?: {
        dividends?: Record<string, { date: number; amount: number }>;
        splits?: Record<string, {
          date: number;
          numerator: number;
          denominator: number;
          splitRatio?: string;
        }>;
      };
    }>;
  };
}

// 배당 이벤트 (배당락일 = ex-dividend date)
export interface DividendEvent {
  date: string;       // YYYY-MM-DD (KST)
  amount: number;     // 주당 배당금 (원 또는 USD)
}

// 액면분할/병합 이벤트
export interface SplitEvent {
  date: string;        // YYYY-MM-DD (KST)
  numerator: number;   // 분할 후 (예: 50:1 → 50)
  denominator: number; // 분할 전 (예: 50:1 → 1)
  ratio: string;       // "50:1" 형태 표시용
}

// DART 공시 (OpenDART API list.json 기반)
export interface DartDisclosure {
  date: string;        // YYYY-MM-DD (rcept_dt → KST)
  title: string;       // 보고서명 (report_nm)
  url: string;         // DART 상세 URL
  reportNm: string;    // 원본 보고서명 (filter 용)
}

// 일별 공매도 (토스 short-selling-trend API)
export interface ShortSellingPoint {
  date: string;          // YYYY-MM-DD
  avgPrice: number;      // 공매도 평균가
  shortVolume: number;   // 공매도 수량 (주)
  ratio: number;         // 거래량 대비 공매도 비율 (%)
  amountRatio: number;   // 거래대금 대비 공매도 비율 (%)
  volume?: number;       // 그날 전체 거래량(주) — 대차잔고 ÷ 평균 거래량(커버 일수)용
  close?: number;        // 종가
}

// 시장 매매동향 (토스 index/net-buying API) — KOSPI/KOSDAQ 일별 투자자별 순매수
//   금액 단위: 원 (1억 = 100,000,000) → UI 에서 억원으로 변환 필요
export interface MarketFlowPoint {
  date: string;
  individuals: number;        // 개인
  foreigners: number;         // 외국인
  institutions: number;       // 기관계
  // 기관 상세 (큰 단위 → 작은 단위 순)
  financialInvestment: number; // 금융투자
  pensionFund: number;         // 연기금등
  trust: number;               // 투신
  privateEquity: number;       // 사모펀드
  insurance: number;           // 보험
  bank: number;                // 은행
  otherFinancial: number;      // 기타금융
}
export const MARKET_INDEX_CODES = {
  KOSPI:  "KGG01P",
  KOSDAQ: "QGG01P",
} as const;
export type MarketIndexKey = keyof typeof MARKET_INDEX_CODES;

async function fetchPriceHistoryFor(
  symbol: string, range: string,
): Promise<PricePoint[]> {
  const r = await fetchPriceHistoryWithEventsFor(symbol, range);
  return r.prices;
}

// 가격 + 배당 + 액면분할 이벤트 통합 fetch — 일봉이라 기기에 6시간 저장(marketCache). 앱을 다시 켜도 다시 받지 않는다.
//   404(그 거래소에 없음)도 '없음'으로 저장 — .KS/.KQ 양쪽을 묻는 절반이 404 라 그걸 매번 다시 묻던 것
const DAILY_CACHE_MS = 6 * 3600_000;
// 야후가 '너무 많다(429)'로 거절하면 2분 동안 야후 일봉 요청을 보내지 않는다 — 막혔는데 화면마다 다시 묻고(React Query
//   재시도 3번) 또 거절당해 막힌 시간이 길어졌다(2026-10-23 실측: 화면 하나에 632건). 쉬는 동안은 저장된 값으로.
let yahooCooldownUntil = 0;
function yahooCoolingDown(): boolean { return Date.now() < yahooCooldownUntil; }
function noteYahooStatus(status: number) { if (status === 429) yahooCooldownUntil = Date.now() + 120_000; }
// wantEvents — 배당·분할 이벤트가 꼭 필요하면 true(야후만 준다). 아니면 데스크톱 앱+토스 연동일 때 토스 공식 일봉을 먼저 쓴다
//   (야후 429 회피, tossCandles.ts). 토스가 못 주는 심볼·실패는 그대로 야후로.
async function fetchPriceHistoryWithEventsFor(
  symbol: string, range: string, wantEvents = false,
): Promise<{ prices: PricePoint[]; dividends: DividendEvent[]; splits: SplitEvent[] }> {
  const empty = { prices: [] as PricePoint[], dividends: [] as DividendEvent[], splits: [] as SplitEvent[] };
  if (!wantEvents && TOSS_RANGE_BARS[range]) {
    const ts = tossCandleSymbol(symbol);
    if (ts && tossCandlesUsable()) {
      try {
        // .KS/.KQ 를 따로 물어도 키가 같아(코드만) 한 번만 받는다(cached 가 동시 호출도 합친다)
        const tv = await cached(`tc:${ts}:${range}`, DAILY_CACHE_MS,
          async () => (await fetchTossDailyCandles(ts, range)) ?? NOT_FOUND,
          x => !isNotFound(x) && x.length === 0);
        if (!isNotFound(tv)) return { prices: tv, dividends: [], splits: [] };
      } catch { /* 토스 실패(한도·토큰) → 야후 */ }
    }
  }
  const v = await cached(`yh:${symbol}:${range}`, DAILY_CACHE_MS,
    async () => (await fetchPriceHistoryWithEventsRaw(symbol, range)) ?? NOT_FOUND,
    x => !isNotFound(x) && x.prices.length === 0);
  return isNotFound(v) ? empty : v;
}
async function fetchPriceHistoryWithEventsRaw(
  symbol: string, range: string,
): Promise<{ prices: PricePoint[]; dividends: DividendEvent[]; splits: SplitEvent[] } | null> {
  const target =
    `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}` +
    `?range=${range}&interval=1d&events=div%2Csplit`;
  const empty = { prices: [] as PricePoint[], dividends: [] as DividendEvent[], splits: [] as SplitEvent[] };
  if (yahooCoolingDown()) throw new Error(`yahoo chart ${symbol}: cooling down`);
  const resp = await fetchProxied(target);
  noteYahooStatus(resp.status);
  // 404(그 거래소에 없는 종목) 만 '없음'. 429·5xx 같은 일시적 실패는 던진다 — 빈 값으로 돌려주면 React Query 가
  //   1시간(staleTime) 동안 빈 그래프로 들고 있었다(ETF 구성·검색 그래프 안 나옴, 사용자 제보 2026-10-23)
  if (!resp.ok) { if (resp.status === 404) return null; throw new Error(`yahoo chart ${symbol}: ${resp.status}`); }   // null = '없음' 확정
  const data = await resp.json() as YahooChartResp;
  const res = data.chart?.result?.[0];
  if (!res) return empty;
  const ts = res.timestamp ?? [];
  const q = res.indicators?.quote?.[0] ?? {};
  const closes = q.close ?? [];
  const volumes = q.volume ?? [];
  const opens = q.open ?? [];
  const highs = q.high ?? [];
  const lows = q.low ?? [];
  const points: PricePoint[] = [];
  // ★ 장 마감 직후 몇 시간은 **마지막 봉의 OHLC 가 전부 null** 로 온다(MU 10/15 실측 — 다음 날 아침에도 비어 있었다).
  //   그냥 버리면 직전 봉이 '마지막 정규장' 으로 둔갑해 마감 책갈피가 하루 전 날짜·등락률을 단다.
  //   그 세션의 종가는 meta.regularMarketPrice 에 이미 있다(regularMarketTime 이 그 봉 이후면 같은 세션).
  const meta = res.meta;
  const lastFill = (i: number): number | null =>
    i === ts.length - 1 && (meta?.regularMarketPrice ?? 0) > 0 && (meta?.regularMarketTime ?? 0) >= ts[i]
      ? meta!.regularMarketPrice! : null;
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i] ?? lastFill(i);
    if (c == null) continue;
    const d = new Date(ts[i] * 1000);
    const kst = new Date(d.getTime() + (d.getTimezoneOffset() + 540) * 60_000);
    const date = kst.toISOString().slice(0, 10);
    points.push({
      date, close: c,
      volume: volumes[i] ?? 0,
      open: opens[i] ?? undefined,
      high: highs[i] ?? undefined,
      low: lows[i] ?? undefined,
    });
  }
  // 배당 이벤트 — KST 기준 날짜로 변환
  const dividends: DividendEvent[] = [];
  const divMap = res.events?.dividends ?? {};
  for (const v of Object.values(divMap)) {
    const d = new Date(v.date * 1000);
    const kst = new Date(d.getTime() + (d.getTimezoneOffset() + 540) * 60_000);
    dividends.push({
      date: kst.toISOString().slice(0, 10),
      amount: v.amount,
    });
  }
  dividends.sort((a, b) => a.date.localeCompare(b.date));
  // 액면분할 이벤트
  const splits: SplitEvent[] = [];
  const splitMap = res.events?.splits ?? {};
  for (const v of Object.values(splitMap)) {
    const d = new Date(v.date * 1000);
    const kst = new Date(d.getTime() + (d.getTimezoneOffset() + 540) * 60_000);
    splits.push({
      date: kst.toISOString().slice(0, 10),
      numerator: v.numerator,
      denominator: v.denominator,
      ratio: v.splitRatio || `${v.numerator}:${v.denominator}`,
    });
  }
  splits.sort((a, b) => a.date.localeCompare(b.date));
  return { prices: points, dividends, splits };
}

// 한국 6자리 → KOSPI 시도 → 실패 시 KOSDAQ
// 검증된 거래소 캐시(App 의 kr_markets_verified, 24시간) 에서 야후 접미사 확정.
// 모르면 null → 예전처럼 .KS/.KQ 양쪽을 받는다.
function knownKrSuffix(ticker: string): ".KS" | ".KQ" | null {
  try {
    const ts = Number(localStorage.getItem("kr_markets_verified_ts") ?? "0");
    if (!(Date.now() - ts < 24 * 3600 * 1000)) return null;
    const map = JSON.parse(localStorage.getItem("kr_markets_verified") ?? "{}") as Record<string, string>;
    const v = map[ticker];
    return v === "KOSPI" ? ".KS" : v === "KOSDAQ" ? ".KQ" : null;
  } catch { return null; }
}

// 한국 종목 야후 조회 — 거래소를 이미 알면 1콜, 모르면 양쪽 받아 "봉 많은 쪽" (기존 규칙 유지).
// KOSDAQ 을 .KS 로 받으면 노이즈 5~20봉이 나오므로 개수 비교 폴백은 그대로 둔다.
// 종목당 요청이 2 → 1 로 줄어 초기 로드(특히 폴더 전체보기)의 절반을 덜어낸다.
async function fetchKrEitherExchange<T>(
  ticker: string,
  fetchOne: (symbol: string) => Promise<T>,
  countOf: (v: T) => number,
): Promise<T> {
  const suffix = knownKrSuffix(ticker);
  if (suffix) {
    const one = await fetchOne(`${ticker}${suffix}`);
    if (countOf(one) > 0) return one;   // 빈 응답이면 아래 양쪽 조회로 폴백
  }
  // 한쪽이 일시적 실패(던짐)여도 다른 쪽이 받았으면 그걸로. 둘 다 실패면 던진다(빈 값을 캐시하지 않게)
  const [ks, kq] = await Promise.allSettled([
    fetchOne(`${ticker}.KS`),
    fetchOne(`${ticker}.KQ`),
  ]);
  if (ks.status === "rejected" && kq.status === "rejected") throw ks.reason;
  if (ks.status === "rejected") return (kq as PromiseFulfilledResult<T>).value;
  if (kq.status === "rejected") return ks.value;
  return countOf(ks.value) >= countOf(kq.value) ? ks.value : kq.value;
}

export async function fetchKrPriceHistory(
  ticker: string, range = "1y",
): Promise<PricePoint[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  // KOSDAQ 종목을 .KS 로 받으면 노이즈 5~20봉이 나와(>0·2봉 폴백으론 부족) 3일치만 그려지는 버그 →
  //   fetchKrIntraday 와 동일하게 둘 다 받아 봉 많은 쪽 선택. (1시간 캐시라 호출수 영향 미미)
  return fetchKrEitherExchange(ticker, sym => fetchPriceHistoryFor(sym, range), v => v.length);
}

// KOSPI200 '실선물' 시세 — 네이버 연결선물(FUT).
//  야후 ^KS200 은 현물(스팟) 지수라 실선물과 베이시스(선물-현물)만큼 차이나
//  차트 오른쪽 가격이 HTS 선물가와 어긋남. m.stock 은 이미 프록시 허용 호스트라
//  워커 변경 없이 실선물 일별 OHLC + 현재가 + 전일종가를 한 콜로 받음.
//  · series: 오름차순 {date, close} (일봉 배경/일별 모드)
//  · price:  최신 선물가 (일중 모드에서 야후 스팟 형태를 이 레벨로 베이시스-시프트)
//  · prevClose: 전일 종가 (기준선=빨강·파랑 판정)
export interface KrFuturesData {
  series: { date: string; close: number }[];
  price: number;
  prevClose: number;
}
// count 은 60 이하만 — m.stock 이 pageSize>60 에 400 반환.
export async function fetchKrFuturesDaily(count = 60): Promise<KrFuturesData | null> {
  const num = (s: string) => Number(String(s).replace(/,/g, ""));
  try {
    const resp = await fetchProxied(
      `https://m.stock.naver.com/api/index/FUT/price?pageSize=${count}&page=1`,
    );
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{
      localTradedAt: string; closePrice: string; compareToPreviousClosePrice: string;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const parsed = rows
      .map(r => ({ date: String(r.localTradedAt), close: num(r.closePrice) }))
      .filter(r => r.date && Number.isFinite(r.close) && r.close > 0);
    if (parsed.length === 0) return null;
    const series = [...parsed].reverse();   // newest-first → 오름차순
    const price = num(rows[0].closePrice);
    const prevClose = price - num(rows[0].compareToPreviousClosePrice);
    return { series, price, prevClose };
  } catch {
    return null;
  }
}

// KOSPI200 선물 미결제약정 — 다음 금융. 네이버(FUT integration·basic·price·polling)엔 필드가 없다.
//   masters = 상장 월물 목록(근월물이 맨 앞) → days = 그 월물의 일별 종가·미결제수량.
//   ⚠️ Referer 가 finance.daum.net 이 아니면 403 — 프록시 8곳·확장 HEADER_GROUPS·nativeProxy 가 붙인다.
//   월물 단위 값이라 만기 전후(롤오버)엔 근월물 미결제가 크게 줄어든다 — 방향 신호가 아니다.
export interface KrFuturesOpenInterest {
  contract: string;       // "F 202612"
  date: string;           // "YYYY-MM-DD"
  oi: number;             // 미결제약정(계약)
  prevOi: number | null;  // 직전 거래일
  price: number | null;   // 같은 날 선물 종가(장중엔 현재가)
  chg: number | null;     // 같은 날 선물 가격 전일 대비(pt) — 미결제 증감과 짝지어 해석(같은 행이라 날짜가 어긋나지 않는다)
}
// 코스피200 선물 근월물 일별 — 종가·미결제·외국인/기관/개인 순매수(계약)(다음 금융, 시황 분석 '하방 압력 계기판' 용, 2026-11-20)
export interface KrFuturesDay { date: string; price: number; oi: number; foreign: number; institution: number; individual: number }
export async function fetchKrFuturesDays(n = 60): Promise<KrFuturesDay[]> {
  const mr = await fetchProxied("https://finance.daum.net/api/futures/masters");
  if (!mr.ok) throw new Error(`daum masters ${mr.status}`);
  const near = ((await mr.json()) as { data?: Array<{ symbolCode?: string }> }).data?.[0]?.symbolCode;
  if (!near) throw new Error("daum masters empty");
  const dr = await fetchProxied(`https://finance.daum.net/api/future/${near}/days?page=1&perPage=${n}`);
  if (!dr.ok) throw new Error(`daum days ${dr.status}`);
  const rows = ((await dr.json()) as { data?: Array<{ date?: string; tradePrice?: number; unsettledVolume?: number; foreignSettlement?: number; institutionSettlement?: number; privateSettlement?: number }> }).data ?? [];
  return rows.filter(r => r.date && (r.unsettledVolume ?? 0) > 0).map(r => ({
    date: String(r.date).slice(0, 10), price: r.tradePrice ?? 0, oi: r.unsettledVolume ?? 0,
    foreign: r.foreignSettlement ?? 0, institution: r.institutionSettlement ?? 0, individual: r.privateSettlement ?? 0,
  })).reverse();   // 오래된 날 → 최근
}
export async function fetchKrFuturesOpenInterest(): Promise<KrFuturesOpenInterest | null> {
  try {
    const mr = await fetchProxied("https://finance.daum.net/api/futures/masters");
    if (!mr.ok) return null;
    const masters = (await mr.json()) as { data?: Array<{ symbolCode?: string; name?: string }> };
    const near = masters.data?.[0];
    if (!near?.symbolCode) return null;
    const dr = await fetchProxied(`https://finance.daum.net/api/future/${near.symbolCode}/days?page=1&perPage=2`);
    if (!dr.ok) return null;
    const days = (await dr.json()) as { data?: Array<{ date?: string; unsettledVolume?: number; changePrice?: number; tradePrice?: number }> };
    const rows = (days.data ?? []).filter(r => r.date && Number.isFinite(r.unsettledVolume) && (r.unsettledVolume ?? 0) > 0);
    if (!rows.length) return null;
    return {
      contract: near.name ?? near.symbolCode,
      date: String(rows[0].date).slice(0, 10),
      oi: rows[0].unsettledVolume!,
      prevOi: rows[1]?.unsettledVolume ?? null,
      price: Number.isFinite(rows[0].tradePrice) ? rows[0].tradePrice! : null,
      chg: Number.isFinite(rows[0].changePrice) ? rows[0].changePrice! : null,
    };
  } catch {
    return null;
  }
}

// Yahoo 임의 심볼 가격 history (^KS11, ^KQ11 등 인덱스 포함)
export async function fetchYahooPriceHistory(
  symbol: string, range = "1y",
): Promise<PricePoint[]> {
  return await fetchPriceHistoryFor(symbol, range);
}

// Sparkline / 미니 캔들 전용 — OHLC. interval 가변 (1d/1wk/1mo).
// 한국 6자리 → .KS 우선, 실패 시 .KQ.
export interface SparkPoint {
  date: string;
  open: number; high: number; low: number; close: number;
}
async function fetchSparkSeriesFor(
  symbol: string, range: string, interval: string,
): Promise<SparkPoint[]> {
  const target =
    `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}` +
    `?range=${range}&interval=${interval}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) return [];
  const data = await resp.json() as YahooChartResp;
  const res = data.chart?.result?.[0];
  if (!res) return [];
  const ts = res.timestamp ?? [];
  const q = res.indicators?.quote?.[0] ?? {};
  const opens = q.open ?? [];
  const highs = q.high ?? [];
  const lows = q.low ?? [];
  const closes = q.close ?? [];
  const out: SparkPoint[] = [];
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i];
    if (c == null) continue;
    const d = new Date(ts[i] * 1000);
    const kst = new Date(d.getTime() + (d.getTimezoneOffset() + 540) * 60_000);
    out.push({
      date: kst.toISOString().slice(0, 10),
      open:  opens[i] ?? c,
      high:  highs[i] ?? c,
      low:   lows[i]  ?? c,
      close: c,
    });
  }
  return out;
}
/** 해외(미국·일본) 년·월·주봉 — 야후 심볼 그대로(MU·8035.T). 해외 종목정보 창 기간별 추이(사용자 2026-11-28 "년봉 월봉 주봉도 없고") */
export async function fetchYahooSparkSeries(symbol: string, range: string, interval: string): Promise<SparkPoint[]> {
  return fetchSparkSeriesFor(symbol, range, interval);
}
export async function fetchKrSparkSeries(
  ticker: string, range: string, interval: string,
): Promise<SparkPoint[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  // 노이즈 봉 문제(fetchKrPriceHistory 참조) — 둘 다 받아 봉 많은 쪽 선택.
  return fetchKrEitherExchange(ticker, sym => fetchSparkSeriesFor(sym, range, interval), v => v.length);
}

// 한국 종목 가격 + 배당 + 액면분할 이벤트 통합 fetch
export async function fetchKrPriceHistoryWithEvents(
  ticker: string, range = "1y",
): Promise<{ prices: PricePoint[]; dividends: DividendEvent[]; splits: SplitEvent[] }> {
  const empty = { prices: [] as PricePoint[], dividends: [] as DividendEvent[], splits: [] as SplitEvent[] };
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return empty;
  // 노이즈 봉 문제(fetchKrPriceHistory 참조) — 둘 다 받아 봉 많은 쪽 선택.
  return fetchKrEitherExchange(ticker, sym => fetchPriceHistoryWithEventsFor(sym, range, true), v => v.prices.length);
}

// 공시 fetch — Naver 모바일 API (인증 불필요, m.stock.naver.com 이미 워커 화이트리스트)
//   페이지당 20건 고정 (size 파라미터 무시) → 1년치 보통 3-5페이지 병렬 fetch.
//   노이즈 필터 — 시세 모니터링·5% 보고·신탁의결권·정정 등 차트에 의미 없는 공시 제거.
const DISCLOSURE_NOISE_PATTERNS = [
  "가격제한폭",            // 자동 시세 모니터링
  "주식선물",              // 선물·옵션 거래 모니터링
  "주식옵션",
  "신탁업자",              // 신탁 의결권 행사
  "임원ㆍ주요주주",        // 5% 보고서 (대부분 미세 변동)
  "임원·주요주주",
  "임원 · 주요주주",
  "주식등의대량보유",      // 대량보유상황보고서 (마찬가지)
  "주식 등의 대량보유",
  "특정증권등소유상황",    // 특정증권 소유 보고
  "(정정)",                // 정정공시 — 원본만 표시
  "(첨부정정)",
  "(기재정정)",
];

// 공매도 fetch — 토스 wts-info-api (인증 불필요, 워커 화이트리스트 이미 등록)
//   max size 100 / 페이지당 → 1년치 위해 4페이지 순차 fetch
export async function fetchKrShortSelling(
  ticker: string, months = 12,
): Promise<ShortSellingPoint[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];

  const since = new Date();
  since.setMonth(since.getMonth() - months);

  const out: ShortSellingPoint[] = [];
  let key: string | null = null;

  for (let i = 0; i < 4; i++) {
    let url = `https://wts-info-api.tossinvest.com/api/v1/mds/info/short-selling-trend?stockCode=A${ticker}&size=100`;
    if (key) url += `&key=${encodeURIComponent(key)}`;
    let resp: Response;
    try { resp = await fetchProxied(url); }
    catch { break; }
    if (!resp.ok) break;
    const data = await resp.json() as {
      result?: {
        body?: Array<{
          baseDate?: string;
          shortSellingAveragePrice?: number;
          shortSellingAveragePriceLong?: number;
          shortTradingVolume?: number;
          shortSellingRatio?: number;
          shortSellingTradingAmountRatio?: number;
          volume?: number; close?: number;
        }>;
        pagingParam?: { key?: string | null };
      };
    };
    const body = data.result?.body;
    if (!Array.isArray(body) || body.length === 0) break;

    let stop = false;
    for (const r of body) {
      if (!r.baseDate) continue;
      if (new Date(r.baseDate) < since) { stop = true; continue; }
      out.push({
        date: r.baseDate,
        avgPrice: r.shortSellingAveragePriceLong ?? Math.round(r.shortSellingAveragePrice ?? 0),
        shortVolume: r.shortTradingVolume ?? 0,
        ratio: r.shortSellingRatio ?? 0,
        amountRatio: r.shortSellingTradingAmountRatio ?? 0,
        volume: r.volume, close: r.close,
      });
    }
    if (stop) break;
    key = data.result?.pagingParam?.key ?? null;
    if (!key) break;
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// 일별 대차거래(securities lending) — 토스 lending-trading API
//   대차잔고 = 빌려간 주식 잔고 = 잠재적 공매도 물량. 잔고 증가=숏 빌드업 / 감소=숏커버(상환).
export interface LendingTradingPoint {
  date: string;            // YYYY-MM-DD
  balanceVolume: number;   // 대차 잔고수량 (주)
  balanceAmount: number;   // 대차 잔고금액 (원)
  newVolume: number;       // 신규 대차 (주)
  repayVolume: number;     // 상환 (주)
  fluctuation: number;     // 증감수량 (신규-상환, 주)
  close: number;           // 종가
}

// 공매도와 동일 호스트(wts-info-api) — 워커 화이트리스트 추가 불필요. 페이지네이션 순차 fetch.
export async function fetchKrLendingTrading(
  ticker: string, months = 12,
): Promise<LendingTradingPoint[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];

  const since = new Date();
  since.setMonth(since.getMonth() - months);

  const out: LendingTradingPoint[] = [];
  let key: string | null = null;

  for (let i = 0; i < 5; i++) {
    let url = `https://wts-info-api.tossinvest.com/api/v1/mds/info/lending-trading?stockCode=A${ticker}&size=100`;
    if (key) url += `&key=${encodeURIComponent(key)}`;
    let resp: Response;
    try { resp = await fetchProxied(url); }
    catch { break; }
    if (!resp.ok) break;
    const data = await resp.json() as {
      result?: {
        body?: Array<{
          baseDate?: string;
          executionQuantity?: number;
          repaymentQuantity?: number;
          lendingTradingFluctuation?: number;
          lendingTradingBalanceVolume?: number;
          lendingTradingBalanceAmount?: number;
          close?: number;
        }>;
        pagingParam?: { key?: string | null };
      };
    };
    const body = data.result?.body;
    if (!Array.isArray(body) || body.length === 0) break;

    let stop = false;
    for (const r of body) {
      if (!r.baseDate) continue;
      if (new Date(r.baseDate) < since) { stop = true; continue; }
      out.push({
        date: r.baseDate,
        balanceVolume: r.lendingTradingBalanceVolume ?? 0,
        balanceAmount: r.lendingTradingBalanceAmount ?? 0,
        newVolume: r.executionQuantity ?? 0,
        repayVolume: r.repaymentQuantity ?? 0,
        fluctuation: r.lendingTradingFluctuation ?? 0,
        close: r.close ?? 0,
      });
    }
    if (stop) break;
    key = data.result?.pagingParam?.key ?? null;
    if (!key) break;
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// 토스 mds/info 일별 트렌드 공용 fetch — 공매도/대차/프로그램/신용/CFD 동일 페이지네이션 구조.
async function fetchTossMdsTrend<T extends { date: string }>(
  endpoint: string, ticker: string, months: number,
  map: (r: Record<string, unknown>) => T | null,
): Promise<T[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  const since = new Date();
  since.setMonth(since.getMonth() - months);
  const out: T[] = [];
  let key: string | null = null;
  for (let i = 0; i < 5; i++) {
    // endpoint 가 http 로 시작하면 완성된 주소(프로그램 매매처럼 mds/info 밖으로 옮겨간 것). 페이지네이션(pagingParam.key)은 같다
    let url = endpoint.startsWith("http") ? endpoint : `https://wts-info-api.tossinvest.com/api/v1/mds/info/${endpoint}?stockCode=A${ticker}&size=100`;
    if (key) url += `&key=${encodeURIComponent(key)}`;
    let resp: Response;
    try { resp = await fetchProxied(url); }
    catch { break; }
    if (!resp.ok) break;
    const data = await resp.json() as {
      result?: { body?: Array<Record<string, unknown>>; pagingParam?: { key?: string | null } };
    };
    const body = data.result?.body;
    if (!Array.isArray(body) || body.length === 0) break;
    let stop = false;
    for (const r of body) {
      const bd = r.baseDate as string | undefined;
      if (!bd) continue;
      if (new Date(bd) < since) { stop = true; continue; }
      const m = map(r);
      if (m) out.push(m);
    }
    if (stop) break;
    key = data.result?.pagingParam?.key ?? null;
    if (!key) break;
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// 프로그램매매 — 차익(arbitrage)/비차익(nonArbitrage)/합계 순매수. 기관·외인 대량 수급 + 선물 연계 차익.
export interface ProgramTradingPoint {
  date: string;
  arbitrageNet: number;     // 차익 순매수 (주)
  nonArbitrageNet: number;  // 비차익 순매수 (주)
  totalNet: number;         // 합계 순매수 (주)
}
// ★ 2026-10-23: mds/info/program-trading 이 404 — 토스 웹이 쓰는 새 주소 stock-infos/trade/trend/program-trading(productCode) 로.
//   필드 이름은 그대로(arbitrage/nonArbitrage/total NetBuyQuantity). 기업가치 프로그램 차트가 이걸로 되살아난다.
export function fetchKrProgramTrading(ticker: string, months = 12): Promise<ProgramTradingPoint[]> {
  return fetchTossMdsTrend(`https://wts-info-api.tossinvest.com/api/v1/stock-infos/trade/trend/program-trading?productCode=A${ticker}&size=100`, ticker, months, r => ({
    date: r.baseDate as string,
    arbitrageNet: (r.arbitrageNetBuyQuantity as number) ?? 0,
    nonArbitrageNet: (r.nonArbitrageNetBuyQuantity as number) ?? 0,
    totalNet: (r.totalNetBuyQuantity as number) ?? 0,
  }));
}

// 신용거래(신용융자) 잔고 — 개인 빚투. 잔고 증가=과열·반대매매 리스크 / 급감=반대매매 투매.
export interface CreditLoanPoint {
  date: string;
  balanceVolume: number;   // 신용융자 잔고수량 (주)
  rate: number;            // 신용잔고 비율 (%)
  fluctuation: number;     // 증감 (주)
}
export function fetchKrCreditLoan(ticker: string, months = 12): Promise<CreditLoanPoint[]> {
  return fetchTossMdsTrend("credit", ticker, months, r => {
    const v = (r.marginLoanBalanceQuantity as number) ?? 0;
    if (!(v > 0)) return null;
    return {
      date: r.baseDate as string,
      balanceVolume: v,
      rate: (r.marginLoanBalanceRate as number) ?? 0,
      fluctuation: (r.marginLoanIncreaseDecreaseQuantity as number) ?? 0,
    };
  });
}

// CFD(차액결제거래) — 개인 레버리지. 매수잔고(롱)/매도잔고(숏). 종목 따라 데이터 없을 수 있음.
export interface CfdPoint {
  date: string;
  buyBalance: number;  buyRate: number;
  sellBalance: number; sellRate: number;
}
export function fetchKrCfd(ticker: string, months = 12): Promise<CfdPoint[]> {
  return fetchTossMdsTrend("cfd", ticker, months, r => {
    const buy = (r.buyBalanceQuantity as number) ?? 0;
    const sell = (r.sellBalanceQuantity as number) ?? 0;
    if (!(buy > 0) && !(sell > 0)) return null;
    return {
      date: r.baseDate as string,
      buyBalance: buy, buyRate: (r.buyBalanceRate as number) ?? 0,
      sellBalance: sell, sellRate: (r.sellBalanceRate as number) ?? 0,
    };
  });
}

// ─── 컨센서스 예상치 시계열 (토스 v2 financial/estimate) ─────────────
// 분기별 발표치 vs 애널리스트 예상치 + 서프라이즈율. POST {} 호출 — 워커 POST 통과 필요.
export type EstimateMetric = "revenue" | "operating-income" | "eps";

export interface EstimatePoint {
  period: string;            // "2025-12" 형식
  actual: number | null;     // 발표치 (미래 분기는 null)
  estimate: number | null;   // 애널리스트 예상치
  surprise: number | null;   // 서프라이즈율 (%)
}

export interface EstimateSeries {
  metric: EstimateMetric;
  points: EstimatePoint[];
  /** 다음 분기 예상치의 직전 분기 발표치 대비 변동률 (%) */
  fluctuationRate: number | null;
  /** 다음 분기 예상치 위치 — "HIGH" | "MID" | "LOW" 등 토스 분류 */
  position: string | null;
}

// metric → 응답 key 매핑
const ESTIMATE_KEY: Record<EstimateMetric, { actual: string; est: string }> = {
  "revenue":          { actual: "revenue",         est: "revenueEst" },
  "operating-income": { actual: "operatingIncome", est: "operatingIncomeEst" },
  "eps":              { actual: "eps",             est: "epsEst" },
};

export async function fetchTossEstimate(
  ticker: string, metric: EstimateMetric,
): Promise<EstimateSeries | null> {
  // 미국 종목(토스 코드 US…·NAS…)도 같은 주소 — 값은 원화 환산(…Krw)을 쓴다(그래프가 원 단위, 사용자 2026-11-27 "미국 종목도 종목정보 창")
  const foreign = /^(US|NAS|NYS|AMX)\w{6,}$/.test(ticker);
  if (!foreign && !/^[\dA-Za-z]{6}$/.test(ticker)) return null;
  const target = `https://wts-info-api.tossinvest.com/api/v2/companies/${foreign ? ticker : `A${ticker}`}/financial/estimate/${metric}`;
  let resp: Response;
  try {
    resp = await fetchProxied(target, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch { return null; }
  if (!resp.ok) return null;
  const data = await resp.json() as {
    result?: {
      fluctuationRate?: number;
      position?: string;
      graphs?: Array<Record<string, unknown>>;
    };
  };
  const r = data.result;
  if (!r || !Array.isArray(r.graphs)) return null;
  const k0 = ESTIMATE_KEY[metric], sfx = foreign ? "Krw" : "";
  const actual = k0.actual + sfx, est = k0.est + sfx;
  const points: EstimatePoint[] = r.graphs.map(g => ({
    period: String(g.period ?? ""),
    actual: typeof g[actual] === "number" ? (g[actual] as number) : null,
    estimate: typeof g[est] === "number" ? (g[est] as number) : null,
    surprise: typeof g.surprise === "number" ? (g.surprise as number) : null,
  })).filter(p => p.period);
  return {
    metric,
    points,
    fluctuationRate: typeof r.fluctuationRate === "number" ? r.fluctuationRate : null,
    position: typeof r.position === "string" ? r.position : null,
  };
}

// 시장 매매동향 fetch — 토스 indices net-buying daily API (인증 X)
//   KOSPI: KGG01P  / KOSDAQ: QGG01P
//   API 동작: from 은 "응답의 최신 날짜" (해당 일자부터 과거로 count 일치 반환)
//   count max 100 → desiredDays > 100 면 nextDate 로 페이지네이션
//   응답 단위: 원 (UI 에서 /1억 변환)
export async function fetchKrMarketFlow(
  indexKey: MarketIndexKey,
  desiredDays = 250,
): Promise<MarketFlowPoint[]> {
  const code = MARKET_INDEX_CODES[indexKey];
  const out: MarketFlowPoint[] = [];
  // 시작 from = 오늘 (KST) — 응답이 오늘부터 과거 100일치
  let nextFrom: string | null = new Date(Date.now() + 9 * 3600_000)
    .toISOString().slice(0, 10);
  const seen = new Set<string>();
  // 100일 페이지 × 최대 4회 → 400거래일 (~1.5년) 안전 상한
  for (let i = 0; i < 4 && out.length < desiredDays && nextFrom; i++) {
    const url = `https://wts-info-api.tossinvest.com/api/v1/stock-infos/index/net-buying/daily`
              + `?code=${code}&count=100&from=${nextFrom}`;
    let resp: Response;
    try { resp = await fetchProxied(url); }
    catch { break; }
    if (!resp.ok) break;
    const data = await resp.json() as {
      result?: {
        nextDate?: string | null;
        investorActivityAmounts?: Array<{
          dt: string;
          individualsNetBuying?: number;
          foreignersNetBuying?: number;
          institutionsNetBuying?: number;
          financialInvestmentNetBuying?: number;
          pensionFundNetBuying?: number;
          trustNetBuying?: number;
          privateEquityFundNetBuying?: number;
          insuranceNetBuying?: number;
          bankNetBuying?: number;
          otherFinancialNetBuying?: number;
        }>;
      };
    };
    const items = data.result?.investorActivityAmounts ?? [];
    if (items.length === 0) break;
    for (const r of items) {
      if (seen.has(r.dt)) continue;
      seen.add(r.dt);
      out.push({
        date: r.dt,
        individuals:         r.individualsNetBuying ?? 0,
        foreigners:          r.foreignersNetBuying ?? 0,
        institutions:        r.institutionsNetBuying ?? 0,
        financialInvestment: r.financialInvestmentNetBuying ?? 0,
        pensionFund:         r.pensionFundNetBuying ?? 0,
        trust:               r.trustNetBuying ?? 0,
        privateEquity:       r.privateEquityFundNetBuying ?? 0,
        insurance:           r.insuranceNetBuying ?? 0,
        bank:                r.bankNetBuying ?? 0,
        otherFinancial:      r.otherFinancialNetBuying ?? 0,
      });
    }
    nextFrom = data.result?.nextDate ?? null;
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ─── 시장 일별 거래대금 (토스 c-chart 지수 캔들) ─────────────────────────────
//   종목 일봉과 같은 kr-s 엔드포인트가 지수코드(KGG01P/QGG01P)도 받는다 — 종목과 달리
//   'A' 프리픽스는 붙이지 않는다(A 붙이면 400).
//   amount = KRX 집계 실거래대금(원). 종목 쪽 거래대금(valueBurst·섹터순위)은 종가×거래량
//   근사인데, 지수는 이 값이 그대로 와서 근사가 필요 없다.
//   count 상한은 종목 일봉과 동일한 450봉.
export interface MarketTurnoverPoint {
  date: string;
  close: number;    // 지수 종가
  amount: number;   // 거래대금 (원)
  volume: number;   // 거래량 (주)
}
// 지수 10분봉 — 장중 진행률 계산용(거래량만).
//   ★ 이 엔드포인트는 amount 가 항상 0 이다(실측). 금액은 일봉에만 있다.
//     그래서 '어제 같은 시각 대비 거래대금' 은 만들 수 없고, 대신 거래량으로 장중 진행률을
//     구해 일봉 금액을 보정한다(MarketTurnoverCard 주석 참조).
//   count=200 이면 약 5거래일치 — 진행률을 며칠 평균으로 낼 수 있다.
export interface IntradayVolumePoint { dt: string; volume: number }

export async function fetchKrIndexIntradayVolume(
  indexKey: MarketIndexKey, count = 200,
): Promise<IntradayVolumePoint[]> {
  const code = MARKET_INDEX_CODES[indexKey];
  // 인터벌 표기는 "min:10" 이다 — "minute:10" 은 빈 배열이 온다(실측).
  const target = `https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/${code}/min:10?count=${count}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) throw new Error(`intraday volume ${indexKey}: HTTP ${resp.status}`);
  const data = await resp.json() as {
    result?: { candles?: Array<{ dt?: string; volume?: number }> };
  };
  const out: IntradayVolumePoint[] = [];
  for (const c of data.result?.candles ?? []) {
    if (!c.dt || !(c.volume && c.volume > 0)) continue;
    out.push({ dt: c.dt, volume: c.volume });
  }
  return out.reverse();   // 최신→과거 → 과거→최신
}

// 한국 국고채 금리 일봉 — 카드 배경 스파크라인용.
//   ★ 토스 overview 는 국고채(KR1BENCH*)에 **miniChart.candles 를 빈 배열로** 준다(실측) —
//     미 국채·원자재·코인은 주는데 여기만 없다. 그래서 다른 경로가 필요하다.
//   ★ 종목 일봉과 같은 `c-chart/kr-s` 엔드포인트가 국고채 코드도 받는다(실측 60봉 OK).
//     지수 코드(KGG01P)와 마찬가지로 'A' 프리픽스는 붙이지 않는다. 미 국채 코드는 400.
export async function fetchKrBondYieldSeries(code: string, count = 60): Promise<number[]> {
  const n = Math.min(Math.max(count, 1), TOSS_CANDLE_MAX);
  const target = `https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/${code}/day:1?count=${n}`;
  const resp = await fetchProxied(target);
  if (!resp.ok) throw new Error(`kr bond series ${code}: HTTP ${resp.status}`);
  const data = await resp.json() as { result?: { candles?: Array<{ close?: number }> } };
  const out = (data.result?.candles ?? [])
    .map(c => c.close ?? 0)
    .filter(v => v > 0);
  return out.reverse();   // 최신→과거 → 과거→최신
}

export async function fetchKrMarketTurnover(
  indexKey: MarketIndexKey, count = 250,
): Promise<MarketTurnoverPoint[]> {
  const code = MARKET_INDEX_CODES[indexKey];
  const n = Math.min(Math.max(count, 1), TOSS_CANDLE_MAX);
  const target = `https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/${code}/day:1?count=${n}`;
  // 실패를 [] 로 삼키면 react-query 가 '성공'으로 보고 staleTime 내내 빈 차트를 캐시한다 → 던져서 재시도.
  const resp = await fetchProxied(target);
  if (!resp.ok) throw new Error(`market turnover ${indexKey}: HTTP ${resp.status}`);
  const data = await resp.json() as {
    result?: { candles?: Array<{ dt?: string; close?: number; volume?: number; amount?: number }> };
  };
  const out: MarketTurnoverPoint[] = [];
  for (const c of data.result?.candles ?? []) {
    // dt 는 "2026-09-03T00:00:00+09:00" — 이미 KST 라 앞 10자만.
    const date = c.dt?.slice(0, 10);
    if (!date || !(c.close && c.close > 0) || !(c.amount && c.amount > 0)) continue;
    out.push({ date, close: c.close, amount: c.amount, volume: c.volume ?? 0 });
  }
  return out.reverse();   // 최신→과거 → 과거→최신
}

// ─── 당일 시간별 투자자 순매수 (네이버 stock.naver 시장 매매동향) ────────────
//   ★ 2026-09-17 소스 교체: finance.naver/sise/investorDealTrendTime.naver 가 **410 Gone** 이다
//     (일별 investorDealTrendDay 도 같이 410). PC 금융 페이지가 걷힌 것이라 파서를 고쳐도 소용없다.
//     살아 있는 건 SPA 용 JSON — stock.naver.com/api/domestic/market/trend/{time,daily} 다.
//     같은 계열을 이미 매매동향 랭킹(trendForeignOrg)에서 쓰고 있다.
//   응답: content[] = { bizdate, time:"HHMMSS", netAmounts[{investorGubun, diffValue, ...}] }
//     · diffValue = 순매수 **금액(원)**. 선물(FUT)만 **계약 수**다.
//     · 값은 '그 시각까지의 당일 누적' 이다(구 화면과 같다) → 그대로 라인차트.
//   페이징: startIdx = 0 부터의 **페이지 번호**(오프셋이 아니다), pageSize ≤ 200.
//     하루 435행(09:01~19:52, ~1.5분 간격) → 200×3 페이지면 전부 커버된다.
export type IntradayMarket = "kospi" | "kosdaq" | "futures";
const TREND_MARKET: Record<IntradayMarket, string> = {
  kospi: "KOSPI", kosdaq: "KOSDAQ", futures: "FUT",
};
// 투자자 구분 코드(KRX 표준). 화면 컬럼은 구 네이버 화면과 같은 정의를 유지한다 —
//   투신 = 투신+사모(구 화면이 '투신(사모포함)'), 외국인 = 외국인+기타외국인(외국인계).
const GUBUN = {
  financialInvestment: "1000", insurance: "2000", trust: "3000", privateEquity: "3100",
  bank: "4000", otherFinancial: "5000", pensionFund: "6000", stateLocal: "7000",
  otherCorp: "7100", individuals: "8000", foreigners: "9000", otherForeigners: "9001",
} as const;
export interface IntradayFlowPoint {
  time: string;   // "HH:MM"
  individuals: number; foreigners: number; institutions: number;
  financialInvestment: number; insurance: number; trust: number;
  bank: number; otherFinancial: number; pensionFund: number; otherCorp: number;
  // 그 시각까지의 **총 매수·총 매도**(선물=계약, 현물=억원) — 순매수만으론 안 보이는 '당일 회전'(사고판 양) 계산용
  gross?: { fBuy: number; fSell: number; iBuy: number; iSell: number };
  // 투자자별 [누적 매수, 누적 매도] — 키는 위 숫자 필드와 같다(foreigners·individuals·…). 매수/매도 막대 차트용
  gs?: Partial<Record<string, [number, number]>>;
}
export interface IntradayFlow {
  unit: "억원" | "계약"; points: IntradayFlowPoint[];
  date?: string;    // 이 행들의 실제 날짜 "YYYY-MM-DD" — 장 시작 전엔 KRX 가 **어제** 행을 준다
  pre?: boolean;    // 넥스트레이드 프리장(08:00~) 수급
}

interface TrendRow { bizdate?: string; time?: string; netAmounts?: Array<{ investorGubun?: string; diffValue?: string; buyQuant?: string; sellQuant?: string; buyPrice?: string; sellPrice?: string }> }
interface TrendResp { content?: TrendRow[]; last?: boolean }

// 한 행의 투자자별 값 → 우리 컬럼. 금액은 원 → 억원, 선물은 계약 그대로.
function mapTrendRow(row: TrendRow, futures: boolean) {
  const raw = new Map<string, number>();
  for (const n of row.netAmounts ?? []) {
    if (n.investorGubun) raw.set(n.investorGubun, Number(n.diffValue ?? 0) || 0);
  }
  const v = (code: string) => raw.get(code) ?? 0;
  const scale = (won: number) => (futures ? won : Math.round(won / 1e8));   // 원 → 억원
  const trust = v(GUBUN.trust) + v(GUBUN.privateEquity);
  const institutions = v(GUBUN.financialInvestment) + v(GUBUN.insurance) + trust
    + v(GUBUN.bank) + v(GUBUN.otherFinancial) + v(GUBUN.pensionFund) + v(GUBUN.stateLocal);
  // 총 매수·매도 — 선물은 수량(계약), 현물은 금액(원 → 억원)
  const side = (code: string, k: "buy" | "sell") => {
    const n = (row.netAmounts ?? []).find(x => x.investorGubun === code);
    return Number((futures ? (k === "buy" ? n?.buyQuant : n?.sellQuant) : (k === "buy" ? n?.buyPrice : n?.sellPrice)) ?? 0) || 0;
  };
  const g = (code: string[], k: "buy" | "sell") => scale(code.reduce((a, c) => a + side(c, k), 0));
  const gross = {
    fBuy: g([GUBUN.foreigners, GUBUN.otherForeigners], "buy"), fSell: g([GUBUN.foreigners, GUBUN.otherForeigners], "sell"),
    iBuy: g([GUBUN.individuals], "buy"), iSell: g([GUBUN.individuals], "sell"),
  };
  const GS: Record<string, string[]> = {
    individuals: [GUBUN.individuals], foreigners: [GUBUN.foreigners, GUBUN.otherForeigners],
    institutions: [GUBUN.financialInvestment, GUBUN.insurance, GUBUN.trust, GUBUN.privateEquity, GUBUN.bank, GUBUN.otherFinancial, GUBUN.pensionFund, GUBUN.stateLocal],
    financialInvestment: [GUBUN.financialInvestment], insurance: [GUBUN.insurance], trust: [GUBUN.trust, GUBUN.privateEquity],
    bank: [GUBUN.bank], otherFinancial: [GUBUN.otherFinancial], pensionFund: [GUBUN.pensionFund], otherCorp: [GUBUN.otherCorp],
  };
  const gs: Record<string, [number, number]> = {};
  for (const [k, codes] of Object.entries(GS)) gs[k] = [g(codes, "buy"), g(codes, "sell")];
  return {
    gross, gs,
    individuals: scale(v(GUBUN.individuals)),
    foreigners: scale(v(GUBUN.foreigners) + v(GUBUN.otherForeigners)),
    institutions: scale(institutions),
    financialInvestment: scale(v(GUBUN.financialInvestment)),
    insurance: scale(v(GUBUN.insurance)),
    trust: scale(trust),
    bank: scale(v(GUBUN.bank)),
    otherFinancial: scale(v(GUBUN.otherFinancial)),
    pensionFund: scale(v(GUBUN.pensionFund)),
    otherCorp: scale(v(GUBUN.otherCorp)),
  };
}

// ⚠️ **당일치만 나온다.** 네이버 trend/time 은 bizdate 를 받기는 하지만 **무시**하고 늘 오늘 값을
//   돌려준다(실측: 20260921·20260925·20260929 모두 20260929 행). 과거 날짜를 넣으면 조용히
//   오늘 수급이 그 날짜인 척 그려진다 → 그래서 날짜 인자를 아예 받지 않는다.
//   시간별 과거 수급은 무료 소스가 없다(옛 investorDealTrendTime 은 410, KRX 는 로그인 필수).
//   과거를 보려면 fetchKrDailyInvestorFlow(일별)를 쓴다.
export async function fetchKrIntradayInvestorFlow(market: IntradayMarket, nxtOnly = false): Promise<IntradayFlow> {
  const mkt = TREND_MARKET[market];
  const futures = market === "futures";
  const bd = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const unit = futures ? "계약" as const : "억원" as const;
  const load = async (tradeType: "KRX" | "NXT") => {
    const MAX_PAGES = 4;   // 200×4 = 800행 — 하루(443행)보다 넉넉하다
    const byTime = new Map<string, IntradayFlowPoint>();
    let rowDate = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      let data: TrendResp;
      try {
        const resp = await fetchProxied(
          `https://stock.naver.com/api/domestic/market/trend/time`
          + `?tradeType=${tradeType}&marketType=${mkt}&bizdate=${bd}&startIdx=${page}&pageSize=200`);
        if (!resp.ok) break;
        data = await resp.json() as TrendResp;
      } catch { break; }
      const rows = data.content ?? [];
      if (rows.length === 0) break;
      for (const r of rows) {
        const t = String(r.time ?? "");
        if (t.length < 4) continue;
        if (!rowDate && r.bizdate) rowDate = String(r.bizdate);
        const time = `${t.slice(0, 2)}:${t.slice(2, 4)}`;
        if (!byTime.has(time)) byTime.set(time, { time, ...mapTrendRow(r, futures) });
      }
      if (data.last) break;
    }
    return { rowDate, points: [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time)) };
  };
  const iso = (d: string) => d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : undefined;
  // nxtOnly — 넥스트레이드만(프리장 08:00~09:00 결과를 정규장 뒤에도 따로 보려고, 사용자 요청 2026-10-22)
  if (nxtOnly) {
    const n = await load("NXT");
    return { unit, points: n.points, date: iso(n.rowDate), pre: true };
  }
  const krx = await load("KRX");
  // ★ 프리장(08:00~09:00) — KRX 는 09:01 첫 행이 나올 때까지 **어제 행(~20:04)** 을 그대로 준다.
  //   그 사이 넥스트레이드(tradeType=NXT)는 오늘 08:00 부터 프리장 수급을 준다(실측 2026-10-14 08:45:
  //   KRX=20261013 443행 / NXT=20261014 08:00~). 선물은 넥스트레이드에 없다. 추가 1콜은 이때만 든다.
  if (!futures && krx.rowDate !== bd) {
    const nxt = await load("NXT");
    if (nxt.rowDate === bd && nxt.points.length >= 2) return { unit, points: nxt.points, date: iso(bd), pre: true };
  }
  return { unit, points: krx.points, date: iso(krx.rowDate) };
}

// ─── 일별 투자자 순매수 (네이버 stock.naver 시장 매매동향, 기간별) ───────────
//   시간별과 같은 소스·같은 응답 형태다(위 주석 참고). time 이 빈 문자열이고 bizdate 가 날짜다.
//   값 = 그 날의 순매수(비누적) — 화면에서 기간 합계·누적을 계산한다.
export interface DailyFlowPoint {
  date: string;   // "YYYY-MM-DD"
  individuals: number; foreigners: number; institutions: number;
  financialInvestment: number; insurance: number; trust: number;
  bank: number; otherFinancial: number; pensionFund: number; otherCorp: number;
  gross?: { fBuy: number; fSell: number; iBuy: number; iSell: number };   // 그날 총 매수·매도(선물=계약)
}
export interface DailyFlow { unit: "억원" | "계약"; points: DailyFlowPoint[]; }

export async function fetchKrDailyInvestorFlow(market: IntradayMarket, days = 22): Promise<DailyFlow> {
  const mkt = TREND_MARKET[market];
  const futures = market === "futures";
  const bizdate = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const byDate = new Map<string, DailyFlowPoint>();
  const MAX_PAGES = 4;                              // 200×4 = 800거래일 상한
  const pageSize = Math.min(200, Math.max(days, 10));
  for (let page = 0; page < MAX_PAGES && byDate.size < days; page++) {
    let data: TrendResp;
    try {
      const resp = await fetchProxied(
        `https://stock.naver.com/api/domestic/market/trend/daily`
        + `?tradeType=KRX&marketType=${mkt}&bizdate=${bizdate}&startIdx=${page}&pageSize=${pageSize}`);
      if (!resp.ok) break;
      data = await resp.json() as TrendResp;
    } catch { break; }
    const rows = data.content ?? [];
    if (rows.length === 0) break;
    for (const r of rows) {
      const bd = String(r.bizdate ?? "");
      if (bd.length !== 8) continue;
      const date = `${bd.slice(0, 4)}-${bd.slice(4, 6)}-${bd.slice(6, 8)}`;
      if (!byDate.has(date)) byDate.set(date, { date, ...mapTrendRow(r, futures) });
    }
    if (data.last) break;
  }
  const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-days);
  return { unit: futures ? "계약" : "억원", points };
}

// ─── 단일종목 레버리지 수급 (증권사별 레버리지 ETF/ETN 바스켓 합산) ────────────
//   단일종목 레버리지는 운용사·증권사별로 여러 티커(KODEX/TIGER/ACE/RISE/PLUS/SOL/1Q/KIWOOM/미래에셋…)로
//   쪼개져 있어, 한 기초자산의 총수급을 보려면 전 종목을 합산해야 함.
//   · 개별종목 투자자 데이터는 '일별'만 무료(m.stock trend) — 시간별 없음.
//   · trend 값은 '순매수 수량(주)' → 종목별 종가로 금액 환산(주×종가) 후 합산 → 억원.
//   · 분류는 개인/외국인/기관 3개만(개별종목 한계). 나머지 세부는 0.
export interface LeverageBasket {
  key: string; name: string; underlyingTicker: string; codes: string[];
}
//  순서: 종목별로 레버리지·인버스를 붙여 한 줄에 4개(삼성레버·삼성인버스·SK레버·SK인버스).
//  인버스2X 매수 = 하락 베팅(레버리지와 방향 반대). 인버스는 각 1종씩만 상장(PLUS/SOL).
export const LEVERAGE_BASKETS: LeverageBasket[] = [
  { key: "lev-hynix", name: "SK하이닉스 레버리지", underlyingTicker: "000660",
    codes: ["0193T0", "0195S0", "0194T0", "0197W0", "520101", "0192L0", "0198D0", "0194R0"] },
  { key: "lev-samsung", name: "삼성전자 레버리지", underlyingTicker: "005930",
    codes: ["0193W0", "0195R0", "0194M0", "520100", "0192M0", "0198B0", "0193K0", "0194N0"] },
  { key: "inv-hynix", name: "SK하이닉스 인버스2X", underlyingTicker: "000660", codes: ["0197X0"] },
  { key: "inv-samsung", name: "삼성전자 인버스2X", underlyingTicker: "005930", codes: ["0193L0"] },
];

interface StockTrendRow {
  bizdate: string; closePrice: string;
  individualPureBuyQuant: string; foreignerPureBuyQuant: string; organPureBuyQuant: string;
}
// KRX 전용 일별 투자자 순매수 수량 (네이버 m.stock) — 개인/외국인/기관 3분류만 준다.
//  ★ 토스 trading-trend 는 **KRX+NXT 합산**이고 이건 **KRX 만**이다(2026-09-16 실측, 8종목
//    모두 `m.stock(KRX) + 네이버 NXT 랭킹 ≈ 토스`, 오차 0.1% 미만). 둘을 빼서 NXT 를 얻는다.
//  ⚠️ 장중엔 이 값이 **전 거래일까지만** 온다 — 오늘치는 랭킹의 수량으로 메운다.
//  ⚠️ tradeType·marketType 파라미터는 무시된다(넣어도 같은 KRX 값 — 실측).
export interface KrxInvestorDay {
  date: string; 개인: number; 외국인: number; 기관: number;
  종가?: number;
}
export async function fetchKrxInvestorDaily(ticker: string, size = 60): Promise<KrxInvestorDay[]> {
  const num = (s: string) => Number(String(s).replace(/[+,]/g, "")) || 0;
  const pageSize = Math.min(60, Math.max(size, 1));   // 60 초과는 400
  const resp = await fetchProxied(
    `https://m.stock.naver.com/api/stock/${ticker}/trend?pageSize=${pageSize}&page=1`);
  if (!resp.ok) return [];
  const j = await resp.json();
  if (!Array.isArray(j)) return [];
  return (j as StockTrendRow[]).flatMap(r => {
    const bd = String(r.bizdate ?? "");
    if (bd.length !== 8) return [];
    return [{
      date: `${bd.slice(0, 4)}-${bd.slice(4, 6)}-${bd.slice(6, 8)}`,
      개인:   num(r.individualPureBuyQuant),
      외국인: num(r.foreignerPureBuyQuant),
      기관:   num(r.organPureBuyQuant),
      종가:   num(r.closePrice) || undefined,
    }];
  });
}

export async function fetchLeverageDailyFlow(codes: string[], days = 22): Promise<DailyFlow> {
  const num = (s: string) => Number(String(s).replace(/[+,]/g, "")) || 0;   // "+9,173,980" → 9173980
  const pageSize = Math.min(60, Math.max(days + 5, 15));
  // 날짜별 개인/외국인/기관 억원 누산.
  const byDate = new Map<string, { indiv: number; foreign: number; inst: number }>();
  const results = await Promise.all(codes.map(async code => {
    try {
      const resp = await fetchProxied(
        `https://m.stock.naver.com/api/stock/${code}/trend?pageSize=${pageSize}&page=1`);
      if (!resp.ok) return [] as StockTrendRow[];
      const j = await resp.json();
      return Array.isArray(j) ? (j as StockTrendRow[]) : [];
    } catch { return [] as StockTrendRow[]; }
  }));
  for (const rows of results) {
    for (const r of rows) {
      const bd = String(r.bizdate);
      if (bd.length !== 8) continue;
      const date = `${bd.slice(0, 4)}-${bd.slice(4, 6)}-${bd.slice(6, 8)}`;
      const price = num(r.closePrice);
      if (!price) continue;
      const eok = (q: number) => (q * price) / 1e8;   // 주 × 종가 → 억원
      const cur = byDate.get(date) ?? { indiv: 0, foreign: 0, inst: 0 };
      cur.indiv += eok(num(r.individualPureBuyQuant));
      cur.foreign += eok(num(r.foreignerPureBuyQuant));
      cur.inst += eok(num(r.organPureBuyQuant));
      byDate.set(date, cur);
    }
  }
  const points: DailyFlowPoint[] = [...byDate.keys()].sort().map(date => {
    const v = byDate.get(date)!;
    return {
      date,
      individuals: Math.round(v.indiv), foreigners: Math.round(v.foreign), institutions: Math.round(v.inst),
      financialInvestment: 0, insurance: 0, trust: 0, bank: 0, otherFinancial: 0, pensionFund: 0, otherCorp: 0,
    };
  });
  return { unit: "억원", points: points.slice(-days) };
}

export async function fetchKrDisclosures(
  ticker: string, months = 12,
): Promise<DartDisclosure[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];

  const since = new Date();
  since.setMonth(since.getMonth() - months);

  const requests = [1, 2, 3, 4, 5].map(page =>
    fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/disclosure?page=${page}&size=100`)
      .then(r => r.ok ? r.json() : [])
      .catch(() => [])
  );
  const pages = await Promise.all(requests);

  const seen = new Set<number>();
  const out: DartDisclosure[] = [];
  for (const items of pages) {
    if (!Array.isArray(items)) continue;
    for (const it of items as Array<{ disclosureId: number; title: string; datetime: string }>) {
      if (!it || seen.has(it.disclosureId)) continue;
      seen.add(it.disclosureId);
      const dateOnly = (it.datetime || "").slice(0, 10);
      if (!dateOnly) continue;
      if (new Date(dateOnly) < since) continue;
      const title = it.title || "";
      if (DISCLOSURE_NOISE_PATTERNS.some(p => title.includes(p))) continue;
      // 회사명 접두 제거 — 두 패턴 다 처리:
      //   "삼성전자(주) 현금배당 결정"        → "현금배당 결정"
      //   "(주)에이치제이중공업 유상증자 결정" → "유상증자 결정"
      const cleaned = title
        .replace(/^[^()\s]+\(주\)\s*/, "")
        .replace(/^\(주\)[^\s]+\s*/, "")
        .trim() || title;
      out.push({
        date: dateOnly,
        title: cleaned,
        url: `https://m.stock.naver.com/domestic/stock/${ticker}/notice/${it.disclosureId}`,
        reportNm: title,
      });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

// 8시 KST 이전 + body[0] 전부 0 → body[1] 폴백 (데스크톱 v2 동일)
// 비거래일(주말/공휴일)엔 마지막 거래일 수급을 그대로 유지 — 가격 "어제% 유지"와 일관 (0 으로 비우지 않음).
export function pickTodayInvestor(history: Investor[]): Investor | null {
  if (history.length === 0) return null;
  let item = history[0];
  if (nowKstHour() < 8 && history.length >= 2) {
    const isAllZero =
      item.개인 === 0 && item.외국인 === 0 && item.기관 === 0;
    if (isAllZero) item = history[1];
  }
  return item;
}

export async function fetchInvestor(ticker: string): Promise<Investor | null> {
  const history = await fetchInvestorHistory(ticker, 60);
  return pickTodayInvestor(history);
}

// 토스 wts-badges — 풀네임 표시 (토스 화면과 일치)
// 우선순위: 투자위험 > 관리종목 > 거래정지 > 투자경고 > 공매도과열 > 단기과열 > 투자주의환기 > 투자주의
interface TossBadgeItem { title: string; }
interface TossBadgeResponse { result: TossBadgeItem[]; }

const WARNING_MAP: [string, string][] = [
  ["투자위험", "투자위험"],
  ["관리종목", "관리종목"],
  ["거래정지", "거래정지"],
  ["투자경고", "투자경고"],
  ["공매도", "공매도과열"],
  ["단기과열", "단기과열"],
  ["투자주의환기", "투자주의환기"],
  ["투자주의", "투자주의"],
];

export async function fetchWarning(ticker: string): Promise<string> {
  const target = `https://wts-info-api.tossinvest.com/api/v1/stock-infos/A${ticker}/wts-badges`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return "";
    const data = await resp.json() as TossBadgeResponse;
    const titles = (data.result || []).map(it => it.title || "").join(" ");
    for (const [full, short] of WARNING_MAP) {
      if (titles.includes(full)) return short;
    }
  } catch {
    // ignore
  }
  return "";
}

// ─── 시장조치(시장경보) 공시 — 경고 뱃지 클릭 시 표시 ───────────────
// 네이버 공시 피드에서 거래소 시장조치(투자경고/위험/주의·매매거래정지·단기과열 등)만 추출.
export interface MarketAlertNotice {
  date: string;          // YYYY-MM-DD
  title: string;         // 회사명 접두 제거
  url: string;           // 네이버 공시 상세
  disclosureId: number;
}

const MARKET_ALERT_RE =
  /투자경고|투자위험|투자주의|관리종목|매매거래정지|거래정지|단기과열|공매도|과열종목|시장경보|소수계좌|종가급변|투자유의|지정예고|지정해제|불성실공시|상장폐지/;

export async function fetchMarketAlerts(ticker: string): Promise<MarketAlertNotice[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  try {
    const resp = await fetchProxied(
      `https://m.stock.naver.com/api/stock/${ticker}/disclosure?page=1&size=100`);
    if (!resp.ok) return [];
    const items = await resp.json() as Array<{ disclosureId: number; title: string; datetime: string }>;
    if (!Array.isArray(items)) return [];
    const seen = new Set<number>();
    const out: MarketAlertNotice[] = [];
    for (const it of items) {
      if (!it || seen.has(it.disclosureId)) continue;
      const title = it.title || "";
      if (!MARKET_ALERT_RE.test(title)) continue;
      seen.add(it.disclosureId);
      const cleaned = title
        .replace(/^[^()\s]+\(주\)\s*/, "")
        .replace(/^\(주\)[^\s]+\s*/, "")
        .trim() || title;
      out.push({
        date: (it.datetime || "").slice(0, 10),
        title: cleaned,
        url: `https://m.stock.naver.com/domestic/stock/${ticker}/notice/${it.disclosureId}`,
        disclosureId: it.disclosureId,
      });
    }
    out.sort((a, b) => b.date.localeCompare(a.date));
    return out.slice(0, 15);
  } catch {
    return [];
  }
}

// 공시 본문 → 원본 ASCII 표 구조 보존 (monospace 로 표시).
//   <br>·블록끝 → 줄바꿈, &nbsp; → 공백(정렬 유지 위해 개수 보존, 공백 뭉개기 금지)
export async function fetchDisclosureBody(ticker: string, disclosureId: number): Promise<string> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return "";
  try {
    const resp = await fetchProxied(
      `https://m.stock.naver.com/api/stock/${ticker}/disclosure/${disclosureId}`);
    if (!resp.ok) return "";
    const data = await resp.json() as { disclosure?: { contents?: string } };
    const raw = data.disclosure?.contents ?? "";
    if (!raw) return "";
    const txt = raw
      .replace(/<!--[\s\S]*?-->/g, "")              // XML 처리 주석(<!--?javax...?-->) 제거
      .replace(/<br\s*\/?>/gi, "\n")                // <br> → 줄바꿈
      .replace(/<\/(tr|td|div|p|table|h\d)>/gi, "\n") // 블록 끝 → 줄바꿈
      .replace(/<[^>]+>/g, "")                      // 나머지 태그 제거
      .replace(/&nbsp;/g, " ")                      // 정렬용 공백 — 개수 유지
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#3[49];/g, "'");
    return txt
      .split("\n")
      .map(l => l.replace(/[ \t]+$/, ""))           // 줄 끝 공백만 정리(좌측 정렬 보존)
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")                   // 과도한 빈 줄 축소
      .trim();
  } catch {
    return "";
  }
}

// Yahoo Finance — 지수/심볼 가격 + 등락률
export interface UsIndex {
  symbol: string;
  name: string;
  price: number;
  prev: number;            // "어제대비" 표시용 (비거래일엔 price 와 동일 = 0)
  prevClose: number;       // 직전 거래일 종가 — 색상용 (비거래일 보정 영향 없음)
  singlePrice?: boolean;   // 한국(.KS) — 토스 시간외 단일가 진행 중(보유 종목 카드 흐림 규칙과 같은 신호)
  diff: number;
  pct: number;
  currency?: string;
  priceUsd?: number;       // 미국 종목 달러 현재가(원화 표시와 함께 보조 표기용)
  regularPriceUsd?: number; // 정규장 종가 달러(마감 책갈피용 — 현재가 달러와 구분)
  tradeDate: string;       // KST 날짜 (YYYY-MM-DD) — 마지막 거래 시각 기준
  regularMarketTime?: number;  // 마지막 "정규장" 거래 시각 (unix sec) — 마감가 책갈피("갱신") 표시용 (시간외엔 정규 종가에 고정)
  freshTime?: number;          // 실제 마지막 데이터 갱신 시각 (unix sec) — 정규/시간외/오버나잇 통틀어 가장 최신. 흐림(정체) 판정 전용
  marketState: string;     // REGULAR / PRE / POST / CLOSED / PREPRE / POSTPOST
  // 시간외 (after-hours) — POST 마켓 상태가 아닌 때도 직전 시간외 가격 보존
  postPrice?: number;
  postPct?: number;        // 정규 종가 대비 시간외 변동률 (%)
  // 정규장 종가 + 변동률 — marketState 무관하게 항상 유지
  regularPrice?: number;
  regularPct?: number;     // (regularPrice - prevClose) / prevClose × 100
  // 토스 overview mini-chart 캔들 close 시계열 — Yahoo 가 historical 안 주는 심볼(^US2Y 등)의 sparkline 폴백
  sparkline?: number[];
}

// ─── 코스피200/코스닥150 야간선물 — yasun.gg 1분봉 캔들 ─────────
// virtual symbol(^KS200N, ^KQ150N) → yasun 실제 심볼(^KS200, ^KQ150) 매핑.
// 첫 캔들 open = 야간 시작가(=정규장 종가) 기준으로 변동률 계산.
interface YasunCandle { time: number; open: number; high: number; low: number; close: number; volume: number }

export const YASUN_NIGHT_SYMBOLS = new Set<string>(["^KS200N", "^KQ150N"]);
const YASUN_SYMBOL_MAP: Record<string, string> = {
  "^KS200N": "^KS200",
  "^KQ150N": "^KQ150",
};
export interface YasunNightData {
  index: UsIndex;
  closes: number[];       // 스파크라인 — 캔들 close 시계열
}

async function fetchYasunCandles(real: string, session: string): Promise<YasunCandle[]> {
  const url = `https://yasun.gg/api/candles?symbol=${encodeURIComponent(real)}&interval=1m&limit=700&session=${session}`;
  const resp = await fetchProxied(url);
  if (!resp.ok) return [];
  const data = await resp.json();
  return Array.isArray(data) ? (data as YasunCandle[]) : [];
}

// yasun.gg 페이지가 실제로 쓰는 실시간 시세 피드 — 전 종목 1회 응답.
// 기준점(전일 정산가)을 yasun 과 동일하게 맞추기 위해 changePercent/change/price 를 그대로 사용.
//   (캔들 first.open 기준은 야간 세션 시작가라 yasun 표시값과 어긋남)
interface YasunPrice { symbol: string; price: number; change: number; changePercent: number }
async function fetchYasunQuote(real: string): Promise<YasunPrice | null> {
  try {
    const resp = await fetchProxied("https://yasun.gg/api/prices");
    if (!resp.ok) return null;
    const arr = await resp.json();
    if (!Array.isArray(arr)) return null;
    const hit = (arr as YasunPrice[]).find(x => x.symbol === real);
    return hit && typeof hit.price === "number" ? hit : null;
  } catch {
    return null;
  }
}

export async function fetchYasunNightFutures(virtualSymbol: string): Promise<YasunNightData | null> {
  const real = YASUN_SYMBOL_MAP[virtualSymbol];
  if (!real) return null;
  // 현재 KST 시각 기준 세션 선택 — 야간(18:00~05:00)은 night, 그 외(주간)는 main.
  //   선택 세션이 비어 있으면(세션 간 공백) 다른 세션으로 폴백 → 마지막 값 유지.
  const night = isKrNightSession();
  const primary = night ? "night" : "main";
  const fallback = night ? "main" : "night";
  try {
    // 시세(quote)와 캔들(sparkline)을 병렬 fetch — quote 가 가격/변동률 출처, 캔들은 스파크라인 전용.
    const [quote, candlesPrimary] = await Promise.all([
      fetchYasunQuote(real),
      fetchYasunCandles(real, primary),
    ]);
    let allCandles = candlesPrimary;
    if (allCandles.length === 0) allCandles = await fetchYasunCandles(real, fallback);

    // 캔들에서 현재 세션만 추출 — 응답에 여러 세션이 섞일 수 있어 가장 큰 시간 갭(>30분) 뒤부터.
    let candles = allCandles;
    if (allCandles.length > 0) {
      let sessionStart = 0;
      for (let i = allCandles.length - 1; i > 0; i--) {
        if (allCandles[i].time - allCandles[i - 1].time > 30 * 60) {
          sessionStart = i;
          break;
        }
      }
      candles = allCandles.slice(sessionStart);
    }
    const last = candles.length > 0 ? candles[candles.length - 1] : undefined;

    // 가격/변동률: quote 우선(yasun 표시값과 동일), 없으면 캔들 first.open 기준으로 폴백.
    let price: number, diff: number, pct: number;
    if (quote) {
      price = quote.price;
      pct = quote.changePercent;
      diff = quote.change;
    } else {
      if (!last) return null;
      const base = candles[0].open;   // 폴백: 세션 시작가 = 정규장 종가 근사
      price = last.close;
      diff = price - base;
      pct = base > 0 ? (diff / base) * 100 : 0;
    }
    const base = price - diff;
    const lastTime = last ? last.time : Math.floor(Date.now() / 1000);
    // 실제 거래중이면 REGULAR(흐림 제외), 개장 대기·마감 구간이면 CLOSED(흐림 + '마감' 책갈피).
    const trading = isKrFuturesTradingNow();
    return {
      index: {
        symbol: virtualSymbol,
        name: krFuturesName(virtualSymbol),
        price,
        prev: base,
        prevClose: base,
        diff,
        pct,
        tradeDate: new Date(lastTime * 1000).toISOString().slice(0, 10),
        regularMarketTime: lastTime,
        freshTime: lastTime,   // yasun 마지막 캔들 시각 — 야간/주간 마감 후 멈추면 흐림
        marketState: trading ? "REGULAR" : "CLOSED",
        regularPrice: price,
        regularPct: pct,
      },
      closes: candles.map(c => c.close),
    };
  } catch {
    return null;
  }
}

// Yahoo quoteSummary v10 — yfinance Python 과 동일 데이터 소스
// Worker 가 crumb 자동 처리 (인증 우회). 데스크톱 v2 _fast_quote 와 같은 분기 적용.
interface QuoteSummaryRaw {
  raw?: number;
  fmt?: string;
}
interface QuoteSummaryPrice {
  regularMarketPrice?: QuoteSummaryRaw;
  regularMarketPreviousClose?: QuoteSummaryRaw;
  regularMarketChangePercent?: QuoteSummaryRaw;   // raw — Yahoo 페이지 표시값 (선물 등에선 prevClose 계산과 다를 수 있음)
  preMarketPrice?: QuoteSummaryRaw;
  postMarketPrice?: QuoteSummaryRaw;
  postMarketChangePercent?: QuoteSummaryRaw;
  regularMarketTime?: number;
  postMarketTime?: number;
  preMarketTime?: number;
  marketState?: string;
  currency?: string;
}
interface QuoteSummaryResponse {
  quoteSummary?: {
    result?: { price?: QuoteSummaryPrice }[] | null;
  };
}

function _val(x: QuoteSummaryRaw | undefined): number | undefined {
  if (!x || typeof x.raw !== "number") return undefined;
  return x.raw;
}
function _isValid(n: number | undefined): n is number {
  return typeof n === "number" && !Number.isNaN(n) && n !== 0;
}

export async function fetchYahooQuote(symbol: string, name: string): Promise<UsIndex | null> {
  const target = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=price`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return null;
    const data = await resp.json() as QuoteSummaryResponse;
    const p = data.quoteSummary?.result?.[0]?.price;
    if (!p) return null;

    const regP = _val(p.regularMarketPrice);
    const regPrev = _val(p.regularMarketPreviousClose);
    const preP = _val(p.preMarketPrice);
    const postP = _val(p.postMarketPrice);
    const state = (p.marketState ?? "").toUpperCase();

    // 데스크톱 v2 _fast_quote 동일 분기:
    // PRE  → price=preMarketPrice,  base=regularMarketPrice (직전 정규장 종가)
    // POST → price=postMarketPrice, base=regularMarketPrice (오늘 정규장 종가)
    // 그 외 (REGULAR / CLOSED) → price=regularMarketPrice, base=regularMarketPreviousClose
    let price: number;
    let prev: number;
    if (state === "PRE" && _isValid(preP) && _isValid(regP)) {
      price = preP; prev = regP;
    } else if (state === "POST" && _isValid(postP) && _isValid(regP)) {
      price = postP; prev = regP;
    } else if (_isValid(regP)) {
      price = regP;
      prev = _isValid(regPrev) ? regPrev : regP;
    } else {
      return null;
    }

    // tradeDate (KST)
    let tradeDate = "";
    if (typeof p.regularMarketTime === "number") {
      const kstMs = p.regularMarketTime * 1000 + 9 * 3600 * 1000;
      tradeDate = new Date(kstMs).toISOString().slice(0, 10);
    }

    // 색상용 prevClose 보존 — 비거래일 보정 전 원래 값
    const prevClose = prev;

    // 시간외 (after-hours) 가격 — 정규 종가(regP) 대비 변동률 계산
    let postPrice: number | undefined;
    let postPct: number | undefined;
    if (_isValid(postP) && _isValid(regP) && regP > 0 && postP !== regP) {
      postPrice = postP;
      postPct = ((postP - regP) / regP) * 100;
    }

    // 비거래일 보정 — KR(.KS/.KQ/^KS*/^KQ*) 만 적용.
    // 한국 종목/지수는 장 마감 후 새 가격이 안 들어오면 그냥 % 0 으로 가리는 게 자연스러움.
    // 미국/글로벌/선물/원자재/환율 등은 선행지수 의미가 있어 마지막 정규장 종가 기준 % 그대로 유지.
    // (저유동성 미국 ETF 의 경우 정규장 중에도 tradeDate 가 어제로 잡힐 수 있어 KR 만 보정)
    const isKr = /\.K[SQ]$|^\^K[SQ]/.test(symbol);
    if (isKr && state === "CLOSED" && tradeDate) {
      const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
      if (tradeDate !== todayKst) {
        prev = price;  // 비거래일 → 어제대비 0
      }
    }

    const diff = price - prev;
    const pct = prev > 0 ? (diff / prev) * 100 : 0;

    // 정규장 종가/변동률 — Yahoo regularMarketPrice + raw changePercent 우선 사용
    // (선물 등 일부 종목은 prevClose 계산과 changePercent 가 일치 안 함 → raw 사용)
    let regularPrice: number | undefined;
    let regularPct: number | undefined;
    if (_isValid(regP)) {
      regularPrice = regP;
      const rawPct = _val(p.regularMarketChangePercent);
      if (_isValid(rawPct)) {
        regularPct = rawPct * 100;  // Yahoo 는 fraction (0.005552 = 0.5552%)
      } else if (_isValid(regPrev) && regPrev > 0) {
        regularPct = ((regP - regPrev) / regPrev) * 100;
      }
    }

    // 실제 마지막 갱신 시각 — 정규/애프터/프리 중 가장 최신 (시간외 거래중이면 regularMarketTime 은 정규 종가에 고정되므로 post/preMarketTime 이 더 최신).
    const freshTime = [p.regularMarketTime, p.postMarketTime, p.preMarketTime]
      .filter((t): t is number => typeof t === "number" && t > 0)
      .reduce<number | undefined>((mx, t) => (mx == null || t > mx ? t : mx), undefined);

    return {
      symbol, name, price, prev, prevClose, diff, pct,
      currency: p.currency, tradeDate, regularMarketTime: p.regularMarketTime, freshTime, marketState: state,
      postPrice, postPct, regularPrice, regularPct,
    };
  } catch {
    return null;
  }
}

// Yahoo v7 quote — 다심볼 배치 (1요청에 ~40심볼). quoteSummary 심볼당 1콜 → 배치로 폴링당 요청수 급감.
// Worker 가 v7 crumb 자동 처리(needsYahooAuth). v10 과 차이:
//  · 값이 flat (regularMarketPrice: 123.4, {raw} 래핑 없음)
//  · regularMarketChangePercent 가 이미 퍼센트 단위 (v10 fraction 처럼 ×100 안 함)
interface V7Quote {
  symbol?: string;
  regularMarketPrice?: number;
  regularMarketPreviousClose?: number;
  regularMarketChangePercent?: number;   // 이미 % (예: 0.3545 = 0.3545%)
  preMarketPrice?: number;
  postMarketPrice?: number;
  regularMarketTime?: number;
  postMarketTime?: number;
  preMarketTime?: number;
  marketState?: string;
  currency?: string;
}
interface V7Response { quoteResponse?: { result?: V7Quote[] | null } }

const YAHOO_V7_CHUNK = 40;   // URL 길이 한도 — 40심볼/요청

function _vnum(x: number | undefined): number | undefined {
  return typeof x === "number" && Number.isFinite(x) ? x : undefined;
}

// v7 단일 quote → UsIndex. fetchYahooQuote(v10) 와 동일 분기 (flat 필드 + changePercent ×100 제거).
function v7QuoteToUsIndex(q: V7Quote, name: string): UsIndex | null {
  const symbol = q.symbol;
  if (!symbol) return null;
  const regP = _vnum(q.regularMarketPrice);
  const regPrev = _vnum(q.regularMarketPreviousClose);
  const preP = _vnum(q.preMarketPrice);
  const postP = _vnum(q.postMarketPrice);
  const state = (q.marketState ?? "").toUpperCase();

  let price: number;
  let prev: number;
  if (state === "PRE" && _isValid(preP) && _isValid(regP)) {
    price = preP; prev = regP;
  } else if (state === "POST" && _isValid(postP) && _isValid(regP)) {
    price = postP; prev = regP;
  } else if (_isValid(regP)) {
    price = regP;
    prev = _isValid(regPrev) ? regPrev : regP;
  } else {
    return null;
  }

  let tradeDate = "";
  if (typeof q.regularMarketTime === "number") {
    const kstMs = q.regularMarketTime * 1000 + 9 * 3600 * 1000;
    tradeDate = new Date(kstMs).toISOString().slice(0, 10);
  }
  const prevClose = prev;

  let postPrice: number | undefined;
  let postPct: number | undefined;
  if (_isValid(postP) && _isValid(regP) && regP > 0 && postP !== regP) {
    postPrice = postP;
    postPct = ((postP - regP) / regP) * 100;
  }

  // 비거래일 보정 — KR(.KS/.KQ/^KS*/^KQ*) 만 (fetchYahooQuote 와 동일)
  const isKr = /\.K[SQ]$|^\^K[SQ]/.test(symbol);
  if (isKr && state === "CLOSED" && tradeDate) {
    const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    if (tradeDate !== todayKst) prev = price;
  }

  const diff = price - prev;
  const pct = prev > 0 ? (diff / prev) * 100 : 0;

  let regularPrice: number | undefined;
  let regularPct: number | undefined;
  if (_isValid(regP)) {
    regularPrice = regP;
    const rawPct = _vnum(q.regularMarketChangePercent);
    if (rawPct !== undefined) {
      regularPct = rawPct;   // v7 은 이미 퍼센트 (v10 처럼 ×100 안 함)
    } else if (_isValid(regPrev) && regPrev > 0) {
      regularPct = ((regP - regPrev) / regPrev) * 100;
    }
  }

  const freshTime = [q.regularMarketTime, q.postMarketTime, q.preMarketTime]
    .filter((t): t is number => typeof t === "number" && t > 0)
    .reduce<number | undefined>((mx, t) => (mx == null || t > mx ? t : mx), undefined);

  return {
    symbol, name, price, prev, prevClose, diff, pct,
    currency: q.currency, tradeDate, regularMarketTime: q.regularMarketTime, freshTime, marketState: state,
    postPrice, postPct, regularPrice, regularPct,
  };
}

// 전 심볼 Yahoo 베이스 — 40개씩 청크 병렬 (요청 수: 심볼수/40 ≈ 2콜). 순서 무관(호출측이 symbol 으로 머지).
async function fetchYahooBatchQuote(
  pairs: { symbol: string; name: string }[]
): Promise<(UsIndex | null)[]> {
  if (pairs.length === 0) return [];
  const nameBySymbol = new Map(pairs.map(p => [p.symbol, p.name]));
  const chunks: { symbol: string; name: string }[][] = [];
  for (let i = 0; i < pairs.length; i += YAHOO_V7_CHUNK) {
    chunks.push(pairs.slice(i, i + YAHOO_V7_CHUNK));
  }
  const settled = await Promise.allSettled(chunks.map(async chunk => {
    const symbols = chunk.map(p => encodeURIComponent(p.symbol)).join(",");
    const target = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${symbols}`;
    const resp = await fetchProxied(target);
    if (!resp.ok) return [] as V7Quote[];
    const data = await resp.json() as V7Response;
    return data.quoteResponse?.result ?? [];
  }));

  const out: (UsIndex | null)[] = [];
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const q of s.value) {
      const idx = v7QuoteToUsIndex(q, (q.symbol && nameBySymbol.get(q.symbol)) || q.symbol || "");
      if (idx) out.push(idx);
    }
  }
  return out;
}

// Yahoo chart v8 — 일봉 종가 시계열 (스파크라인용)
// 예: fetchYahooChart("^GSPC", "3mo") → [7100, 7110, 7150, ...]
interface ChartResp {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: { quote?: Array<{
        close?: (number | null)[];
        high?: (number | null)[];
        low?: (number | null)[];
        volume?: (number | null)[];
      }> };
    }> | null;
  };
}
export async function fetchYahooChart(
  symbol: string,
  range = "3mo",
  interval = "1d",
): Promise<number[]> {
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/`
              + `${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as ChartResp;
    const closes = data.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
    // null 제거 (장 정지일·휴장 등)
    return closes.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  } catch {
    return [];
  }
}

// Yahoo 분봉 (intraday) — timestamp 포함. 시간대 겹침(intraday overlay) 차트용.
// 5분봉은 Yahoo 가 최대 ~60일 제공 → range="1mo"(약 20거래일) 권장.
// 반환: { t: epoch초(UTC), close, volume } 배열 (null 봉 제외, 시간순).
export interface IntradayBar { t: number; close: number; volume: number; high?: number; low?: number; }
export async function fetchYahooIntraday(
  symbol: string,
  range = "1mo",
  interval = "5m",
): Promise<IntradayBar[]> {
  // includePrePost=true — KR 은 프리마켓 미제공이지만 마감 동시호가(15:20~15:30)까지 더 완전하게 들어옴
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/`
              + `${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=true`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const data = await resp.json() as ChartResp;
    const r = data.chart?.result?.[0];
    const ts = r?.timestamp ?? [];
    const q = r?.indicators?.quote?.[0];
    const closes = q?.close ?? [];
    const vols = q?.volume ?? [];
    const highs = q?.high ?? [];
    const lows = q?.low ?? [];
    const out: IntradayBar[] = [];
    for (let i = 0; i < ts.length; i++) {
      const c = closes[i];
      if (typeof c === "number" && Number.isFinite(c)) {
        const v = vols[i];
        const h = highs[i], l = lows[i];
        out.push({
          t: ts[i], close: c,
          volume: typeof v === "number" && Number.isFinite(v) ? v : 0,
          high: typeof h === "number" && Number.isFinite(h) ? h : undefined,
          low: typeof l === "number" && Number.isFinite(l) ? l : undefined,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

// KR 6자리 → 분봉. KOSPI(.KS)/KOSDAQ(.KQ) 둘 다 받아 봉이 많은 쪽 선택.
// (KOSDAQ 을 .KS 로 받으면 빈값/노이즈 5~20봉만 나와 fetchKrPriceHistory 의 ">0" 폴백으론 부족 → 개수 비교)
export async function fetchKrIntraday(
  ticker: string, range = "1mo", interval = "5m",
): Promise<IntradayBar[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];   // 영숫자 신형 ETF 코드(0167A0 등) 포함
  return fetchKrEitherExchange(ticker, sym => fetchYahooIntraday(sym, range, interval), v => v.length);
}

// Yahoo ^지수 → 토스 indices 코드 매핑 (현재가만 토스, 없으면 Yahoo fallback)
// 차트(스파크라인)는 토스 API 가 인증벽이라 계속 Yahoo 사용.
const TOSS_INDEX_CODE: Record<string, string> = {
  "^KS11":  "KGG01P",    // KOSPI 종합
  "^KQ11":  "QGG01P",    // KOSDAQ 종합
  "^SOX":   "SOX.NAI",   // 필라델피아 반도체 지수
  "^IXIC":  "COMP.NAI",  // 나스닥 종합
  "^GSPC":  "SPX.CBI",   // S&P 500
  "^DJI":   "DJI.DJI",   // 다우존스
  "NQ=F":   "RFU.NQc1",  // 나스닥 선물
  "ES=F":   "RFU.ESc1",  // S&P 500 선물
  "RTY=F":  "RFU.RTYc1", // 러셀2000 선물
  "^VIX":   "RGI..VIX",  // VIX 변동성
  "DX-Y.NYB": "RGI..DXY", // 달러 인덱스
  // 미국 국채금리 — 2Y(정책 기대)·10Y(벤치마크). 2Y-10Y 역전 = 침체 신호.
  "^US2Y":  "ROB.US2YT-RR",  // 미국 2년 금리 (Yahoo 차트 티커 없음 — 토스 값만)
  "^TNX":   "ROB.US10YT-RR", // 미국 10년 금리 (차트 = Yahoo ^TNX)
  "^FVX":   "ROB.US5YT-RR",  // 미국 5년 (대시보드 미표시, 매핑만 보존)
  "^TYX":   "ROB.US30YT-RR", // 미국 30년 금리 (차트 = Yahoo ^TYX — 실측 200)
  // 원자재 선물 — 토스 overview 원자재 카테고리 (USD 값). 야후 대신 토스로 일원화.
  "GC=F":   "RFU.GCv1",   // 금
  "SI=F":   "RFU.SIv1",   // 은
  "CL=F":   "RFU.CLv1",   // WTI 원유
  "NG=F":   "RFU.NGv1",   // 천연가스
  "HG=F":   "RFU.HGv1",   // 구리
  "ZW=F":   "RFU.Wv1",    // 밀(소맥)
  // 암호화폐 — 토스는 **원화**(VWAP.KRW-*) 기준. *-USD 심볼이지만 값은 원화다.
  "BTC-USD": "VWAP.KRW-BTC",
  "ETH-USD": "VWAP.KRW-ETH",
  "XRP-USD": "VWAP.KRW-XRP",
  "SOL-USD": "VWAP.KRW-SOL",
  // 한국 국고채 금리 — 토스 채권 카테고리. 야후에 대응 심볼이 없어 우리가 ^KR*Y 로 이름 붙였다.
  "^KR2Y":  "KR1BENCH0002",
  "^KR10Y": "KR1BENCH0010",
  "^KR30Y": "KR1BENCH0030",
};

// Yahoo 심볼 → 토스 미국 종목 코드 (현재가만 토스, 없으면 Yahoo fallback).
// 토스 stock-prices/details (US 코드) — 24시간/시간외 거래값 포함.
const TOSS_US_STOCK_CODE: Record<string, string> = {
  // 빅테크 개별주
  "SPCX": "NAS2606012004",   // 스페이스X
  "AAPL": "US19801212001",
  "MSFT": "US19860313001",
  "GOOGL":"US20040819002",
  "AMZN": "US19970515001",
  "META": "US20120518001",
  "TSLA": "US20100629001",
  // 반도체 개별주
  "MU":   "US19890516001",
  "NVDA": "US19990122001",
  "STX":  "US20021211002",   // 씨게이트 (HDD·스토리지)
  "DRAM": "AMX2604002001",   // Roundhill Memory ETF (AMEX) — 메모리 반도체 바스켓
  "SNDK": "NAS0250224006",   // 샌디스크 (2025 상장 → NAS 프리픽스)
  "SKHY": "NAS2607010002",   // SK하이닉스 ADR (2026 상장, WI→정규 SKHY) — 원화 시세용
  "ANT":  "NAS2611011001",   // 앤트로픽 (2026-11 나스닥 상장)
  "AMAT": "US19721012001",
  "LRCX": "US19840504001",
  "ASML": "US19950315001",
  // AI 인프라 주도주 — 전력·광통신·AI 클라우드 (토스 검색으로 확인, 2026-09-30)
  "BE":   "US20180724003",   // 블룸 에너지 (NYSE) — 데이터센터 현장 발전(연료전지)
  "RTX":  "US20200403004",   // RTX(레이시온) (NYSE)
  "MRVL": "US20000627001",   // 마벨 (NASDAQ)
  "ARM":  "NAS0230914001",   // ARM 홀딩스 ADR (NASDAQ)
  "CDNS": "US19900326003",   // 케이던스 (NASDAQ)
  "DELL": "US20181228002",   // 델 테크놀로지스 (NYSE)
  "CRWV": "NAS0250328002",   // 코어위브 (NASDAQ)
  "CRM":  "US20040623001",   // 세일즈포스 (NYSE)
  "NOW":  "US20120629001",   // 서비스나우 (NYSE)
  "PLTR": "US20200930014",   // 팔란티어 (NASDAQ)
  "NFLX": "US20020523001",   // 넷플릭스 (NASDAQ)
  "WDC":  "US19910131001",   // 웨스턴 디지털 (NASDAQ)
  "COHR": "US19871002001",   // 코히런트 (NYSE) — 광통신
  "CIEN": "US20131223002",   // 시에나 (NYSE) — 광통신 장비
  "KLAC": "US19801008001",   // KLA (NASDAQ) — 검사·계측
  "TER":  "US20181127001",   // 테라다인 (NASDAQ) — 협동로봇(UR)·반도체 테스트
  "AMKR": "US19980501001",   // 앰코 (NASDAQ) — 후공정·첨단 패키징
  "MPWR": "US20041119001",   // MPS (NASDAQ) — AI 서버 전원 칩
  "GEV":  "NYS0240402001",   // GE 버노바 (NYSE)
  "OKLO": "US20210701009",   // 오클로 (NYSE) — SMR
  "FSLR": "US20061117001",   // 퍼스트 솔라 (NASDAQ)
  "LITE": "US20150805002",   // 루멘텀 홀딩스 (NASDAQ) — 광트랜시버·레이저
  "NBIS": "US20110524001",   // 네비우스 (NASDAQ) — GPU 클라우드(네오클라우드)
  // AI 순환매 대장주 — 한국 각 단계의 다음 날 수익률과 가장 붙는 미국 종목(2026-09-30 실측)
  "ONTO": "US20191028002",   // 온투 이노베이션 — 후공정 검사·계측 (한국 후공정 소부장 +0.32)
  "PWR":  "US19980212001",   // 콴타 서비스 — 송전망 공사 1위 (한국 전력기기 +0.35)
  "CCJ":  "US19960314001",   // 카메코 — 우라늄 (한국 원자력 +0.34)
  // 소부장 — 부품·소재 대표 (2026-09-30 실측, 한국 해당 바스켓 다음 날 상관)
  "UCTT": "US20040325001",   // 울트라 클린 — 장비 부품·서브시스템 (한국 부품 +0.31, 분야 매칭 1위)
  "ENTG": "US20000711002",   // 엔테그리스 — 웨이퍼 소모품·특수소재 (한국 소재 +0.26)
  "AMD":  "US20150102001",
  "AVGO": "US20090806002",
  "ORCL": "US19860312001",
  "INTC": "US19711013001",
  "MX": "US20110311001",   // 매그나칩 — 업종 탭 점검(2026-11-05)
  "TSEM": "US19941025001",   // 타워세미컨덕터 — 업종 탭 점검(2026-11-05)
  "AAOI": "US20130925001",   // AAOI — 업종 탭 점검(2026-11-05)
  "FN": "US20100625003",   // 패브리넷 — 업종 탭 점검(2026-11-05)
  "GLW": "US19450521001",   // 코닝 — 업종 탭 점검(2026-11-05)
  "ENPH": "US20120330001",   // 엔페이즈 — 업종 탭 점검(2026-11-05)
  "PLUG": "US19991029003",   // 플러그파워 — 업종 탭 점검(2026-11-05)
  "VST": "US20170510003",   // 비스트라 — 업종 탭 점검(2026-11-05)
  "LEU": "US20150316002",   // 센트러스 — 업종 탭 점검(2026-11-05)
  "LHX": "US20190701004",   // L3해리스 — 업종 탭 점검(2026-11-05)
  "GFS":  "US20211027013",   // 글로벌파운드리스 — 반도체 탭 파운드리(토스 검색 2026-11-05)
  "UMC":  "US20000919001",   // UMC(ADR) — 대만 2위 파운드리
  "SNPS": "US19920303005",   // 시놉시스 — 반도체 설계 도구
  "QCOM": "US19911213001",
  "TSM":  "US19971008002",   // TSMC (파운드리) — 원화 시세용
  // 미국 ETF
  "SPY":  "US19930122001",
  "QQQ":  "US19990310001",
  "DIA":  "US19980120001",
  "IWM":  "US20000526007",
  "VTI":  "US20010531001",
  // ⚠️ 토스 '링크'(toss.ts TOSS_SYMBOL_URL)만 넣고 여기 '시세 코드' 를 빠뜨리면 그 종목만
  //   야후 폴백으로 빠진다 → 원화 병기가 없고 24h 시세가 아니라 마감 상태로 와서 **혼자 흐려진다**
  //   (SCHD 실측: 옆의 VTI 는 멀쩡한데 이것만 흐렸다). 둘은 항상 같이 넣는다.
  "SCHD": "US20111020005",
  "TLT":  "US20020726001",
  "SOXX": "US20010713001",
  "TQQQ": "US20100211003",
  "SOXL": "US20100311002",
  "JEPQ": "US20220504002",
  "SMH":  "US20191211007",
  "PAVE": "US20170308001",
  "LIT":  "US20100723002",
  "XBI":  "US20060206001",
  "KBE":  "US20051115001",
  "ITA":  "US20060505010",
  "XLV":  "US19981222008",
  "KOID": "NAS0250605002",   // KraneShares 휴머노이드·피지컬AI
  "BOTZ": "US20160913001",
  "EWY":  "US20000512001",   // MSCI Korea — 외국인 투심 (Blue Ocean 24h 오버나잇)
  "KORU": "US20130410003",   // Direxion 3x 한국 불 — 원화 시세용
  // 지수(미국순환) 페이지 종목 — 토스 검색으로 확인(2026-10-12)
  "ALB": "US20100510001",   // 2차전지 줄
  "SQM": "US19930921001",   // 2차전지 줄
  "QS": "US20201127007",   // 2차전지 줄
  "FLNC": "US20211027012",   // 2차전지 줄
  "EOSE": "US20201117002",   // 2차전지 줄
  "VRT": "US20200210005",
  "ETN": "US19481201001",
  "CEG": "US20220202001",
  "ANET": "US20140606002",
  "CRDO": "US20220126002",
  "EQIX": "US20000811002",
  "DLR": "US20041029001",
  "SMR": "US20201208006",
  "BWXT": "US20150702003",
  "CRWD": "US20190611002",
  "PANW": "US20120720001",
  "ZS": "US20180315001",
  "FTNT": "US20091118001",
  "NET": "US20190912003",
  "SNOW": "US20200915015",
  "DDOG": "US20190918001",
  "MDB": "US20171018002",
  "SHOP": "US20150527004",
  "ISRG": "US20000613001",
  "SYM": "US20220608002",
  "RKLB": "US20210825002",
  "COIN": "US20210414003",   // 코인베이스 — 업종별 탭(2026-12-01, 토스 검색)
  "HOOD": "US20210727005",   // 로빈후드 — 업종별 탭(2026-12-01, 토스 검색)
  "MSTR": "US19980611001",   // 스트래티지 — 업종별 탭(2026-12-01, 토스 검색)
  "PL": "US20211208011",   // 플래닛랩스 — 업종별 탭(2026-12-01, 토스 검색)
  "QUBT": "US20210715012",   // 퀀텀컴퓨팅 — 업종별 탭(2026-12-01, 토스 검색)
  "JOBY": "US20210811006",   // 조비 — 업종별 탭(2026-12-01, 토스 검색)
  "ACHR": "US20210917001",   // 아처 — 업종별 탭(2026-12-01, 토스 검색)
  "KTOS": "US19991105001",   // 크라토스 — 업종별 탭(2026-12-01, 토스 검색)
  "UPRO": "US20090625003",   // UPRO — 업종별 탭(2026-12-01, 토스 검색)
  "TNA": "US20081105003",   // TNA — 업종별 탭(2026-12-01, 토스 검색)
  "FNGU": "AMX0250221002",   // FNGU — 업종별 탭(2026-12-01, 토스 검색)
  "TSLL": "US20220809012",   // TSLL — 업종별 탭(2026-12-01, 토스 검색)
  "NVDL": "NAS0221213008",   // NVDL — 업종별 탭(2026-12-01, 토스 검색)
  "AAPU": "US20220809002",   // AAPU — 업종별 탭(2026-12-01, 토스 검색)
  "MSFU": "US20220907007",   // MSFU — 업종별 탭(2026-12-01, 토스 검색)
  "AMZU": "US20220907002",   // AMZU — 업종별 탭(2026-12-01, 토스 검색)
  "GGLL": "US20220907003",   // GGLL — 업종별 탭(2026-12-01, 토스 검색)
  "METU": "NAS0240605005",   // METU — 업종별 탭(2026-12-01, 토스 검색)
  "PLTU": "NAS0241211006",   // PLTU — 업종별 탭(2026-12-01, 토스 검색)
  "CONL": "US20220809007",   // CONL — 업종별 탭(2026-12-01, 토스 검색)
  "MSTU": "AMX0240918002",   // MSTU — 업종별 탭(2026-12-01, 토스 검색)
  "IONX": "NAS0250312004",   // IONX — 업종별 탭(2026-12-01, 토스 검색)
  "SQQQ": "US20100211002",   // SQQQ — 업종별 탭(2026-12-01, 토스 검색)
  "SOXS": "US20100311003",   // SOXS — 업종별 탭(2026-12-01, 토스 검색)
  "QLD": "US20060621006",   // QLD — 업종별 탭(2026-12-01, 토스 검색)
  "SSO": "US20060621007",   // SSO — 업종별 탭(2026-12-01, 토스 검색)
  "UBER": "US20190509010",   // 우버 — 빅테크 탭(2026-12-01, 토스 검색)
  "ABNB": "US20201208001",   // 에어비앤비 — 빅테크 탭(2026-12-01, 토스 검색)
  "BKNG": "US20180227001",   // 부킹 — 빅테크 탭(2026-12-01, 토스 검색)
  "DASH": "US20201207007",   // 도어대시 — 빅테크 탭(2026-12-01, 토스 검색)
  "SPOT": "US20180402003",   // 스포티파이 — 빅테크 탭(2026-12-01, 토스 검색)
  "CPNG": "US20210310005",   // 쿠팡 — 빅테크 탭(2026-12-01, 토스 검색)
  "PYPL": "US20150721001",   // 페이팔 — 빅테크 탭(2026-12-01, 토스 검색)
  "XYZ": "US20151119003",   // 블록 — 빅테크 탭(2026-12-01, 토스 검색)
  "SOFI": "US20210601001",   // 소파이 — 빅테크 탭(2026-12-01, 토스 검색)
  "O": "US19941018001",   // 리얼티인컴 — 배당·채권 탭(2026-12-01, 토스 검색)
  "MO": "US19850702002",   // 알트리아 — 배당·채권 탭(2026-12-01, 토스 검색)
  "T": "US19461101001",   // AT&T — 배당·채권 탭(2026-12-01, 토스 검색)
  "VYM": "US20061116003",   // VYM — 배당·채권 탭(2026-12-01, 토스 검색)
  "JEPI": "US20200520002",   // JEPI — 배당·채권 탭(2026-12-01, 토스 검색)
  "QYLD": "US20131212001",   // QYLD — 배당·채권 탭(2026-12-01, 토스 검색)
  "IEF": "US20170802005",   // IEF — 배당·채권 탭(2026-12-01, 토스 검색)
  "SHY": "US20170802017",   // SHY — 배당·채권 탭(2026-12-01, 토스 검색)
  "HYG": "US20070411001",   // HYG — 배당·채권 탭(2026-12-01, 토스 검색)
  "F": "US19720601002",   // 포드 — 자동차 탭(2026-12-01, 토스 검색)
  "RIVN": "US20211109013",   // 리비안 — 자동차 탭(2026-12-01, 토스 검색)
  "MBLY": "US20221024001",   // 모빌아이 — 자동차 탭(2026-12-01, 토스 검색)
  "GT": "US19510911001",   // 굿이어 — 자동차 탭(2026-12-01, 토스 검색)
  "MDLZ": "US20010613001",   // 몬델리즈 — 소비·유통 탭(2026-12-01, 토스 검색)
  "PM": "US20080331002",   // 필립모리스 — 소비·유통 탭
  "FLR": "US20001201001",   // 플루어 — 건설 탭(2026-12-01, 토스 검색)
  "MLM": "US19940216001",   // 마틴마리에타 — 건설 탭
  "DE": "US19580804001",   // 디어 — 건설 탭
  "RDW": "US20210903005",   // 레드와이어 — 친환경 탭 우주태양광 칸(2026-11-30, 토스 검색으로 확인)
  "ASTS": "US20210407001",
  "LUNR": "NAS0230214003",
  "IONQ": "US20211001008",
  "RGTI": "US20210422015",
  "QBTS": "US20220808006",
  "KO": "US19240926001",
  "PEP": "US20171220003",
  "PG": "US19500322001",
  "VZ": "US19831121001",
  "LLY": "US19700709001",
  "UNH": "US19911010002",
  "JNJ": "US19440925001",
  "ABBV": "US20121210001",
  "JPM": "US19690401002",
  "BAC": "US19730102001",
  "GS": "US19990504001",
  "V": "US20080319001",
  "XOM": "US19200325001",
  "CVX": "US19210624001",
  "COP": "US19720630003",
  "LMT": "US19950316001",
  "NOC": "US19850619001",
  "GD": "US19520425001",
};

// 토스 US 종목 가격(기존 fetchTossUsPrices) → UsIndex 변환. 현재가 = close, 기준 = base.
// 지수 탭 미국 종목·ETF 카드(+티커바) — **달러로만**, 등락은 **어제 종가 대비 누적**(사용자 결정 2026-10-21).
//   예전엔 원화 환산 + 장 마감 뒤엔 '정규장 종가 대비'(토스식)라, 한국 카드(어제 종가 대비)와 기준이 달라
//   "정규장 −3.22% → 애프터 +3.31%" 를 더해 읽는 혼동이 생겼다. 이제 큰 숫자 = 어제 종가 대비, 마감 책갈피 = 정규장 종가.
//   토스 세션별 값(USD):
//     정규·휴장   close = 현재/정규 종가, base = 어제 종가
//     애프터      close = 오늘 정규 종가(고정), afterMarketClose = 애프터 현재가, base = 어제 종가
//     오버나잇    close = 현재가, base = **오늘 정규 종가** → 어제 종가는 머지 단계에서 야후 등락률로 되짚는다(fetchYahooBatch)
//     프리마켓    close = 현재가, base = 직전 정규 종가 = 새 거래일의 '어제 종가' 그대로
async function fetchTossUsIndexMap(
  items: { symbol: string; name: string; code: string }[],
): Promise<Map<string, UsIndex>> {
  const out = new Map<string, UsIndex>();
  if (items.length === 0) return out;
  const priceByCode = await fetchTossUsPrices(items.map(i => i.code));
  const afterOpen = isUsAfterMarketOpen();
  const closeIsLive = isUsExtendedTradingOpen() && !afterOpen;   // 오버나잇·프리마켓 — close 가 라이브
  const allClosed = !isUsExtendedTradingOpen() && !isMarketOpen("US_INDEX");   // 정규·애프터·오버나잇·프리 다 닫힘(주말·휴장)
  for (const it of items) {
    const tp = priceByCode.get(it.code);
    if (!tp) continue;
    const regClose = closeIsLive ? tp.base : tp.close;            // 정규장 종가(마감 책갈피)
    // 애프터가 끝난 뒤 장이 다 닫힌 동안(주말 등)도 애프터 마감가 — 정규장 종가로 돌아가 금요일 애프터 결과가 주말 내내 안 보였다
    //   (사용자 2026-11-07 "미국 종목 애프터 마감 가격"). 실측 토요일 낮 TSLA: close 358.22 · afterMarketClose 359.40
    const useAfter = (afterOpen || allClosed) && tp.afterClose > 0;
    const price = useAfter ? tp.afterClose : tp.close;
    const base = tp.base;                                         // 어제 종가(오버나잇은 머지에서 다시 맞춘다)
    const diff = price - base;
    const pct = base > 0 ? (diff / base) * 100 : 0;
    // 정규장 종가의 전일 대비 — 오버나잇·프리엔 토스에 전전일 값이 없어 undefined(야후 regularPct 폴백)
    const regPct = closeIsLive ? undefined : (base > 0 ? ((regClose - base) / base) * 100 : undefined);
    out.set(it.symbol, {
      symbol: it.symbol, name: it.name,
      price, prev: base, prevClose: base,
      diff, pct, currency: "USD",
      priceUsd: price, regularPriceUsd: regClose,
      tradeDate: tp.tradeDateTime ? toKstDateString(tp.tradeDateTime) : "",
      // 토스 tradeDateTime = 실측 마지막 체결시각 — 24h(Blue Ocean) 거래 중엔 계속 갱신(흐림 판정용)
      freshTime: isoToUnixSec(tp.tradeDateTime),
      marketState: "",
      regularPrice: regClose, regularPct: regPct,
    });
  }
  return out;
}

// 토스 대시보드 overview — 주가지수/환율/금리/원자재/가상자산을 1콜로 일괄 수신.
// (기존 fetchTossIndexPrice 심볼당 1콜 + fetchTossExchangeRate 를 대체 → 폴링당 요청수 급감)
const TOSS_OVERVIEW_URL =
  "https://wts-cert-api.tossinvest.com/api/v3/dashboard/wts/overview/indicator/mini-chart";

// 토스 코드 → 우리 야후 심볼 (TOSS_INDEX_CODE 역매핑 + 환율 특수 코드)
const TOSS_CODE_TO_SYMBOL: Record<string, string> = (() => {
  const m: Record<string, string> = { EXCHANGE_RATE: "KRW=X" };  // 달러 환율 → KRW=X
  for (const [sym, code] of Object.entries(TOSS_INDEX_CODE)) m[code] = sym;
  return m;
})();

interface TossOverviewItem {
  code?: string;
  price?: { latestPrice?: number; basePrice?: number };
  miniChart?: { candles?: { price?: number; startDate?: string }[] };
}
interface TossOverviewResp {
  result?: { indexMap?: Record<string, TossOverviewItem[]> };
}

// overview 응답 → Map<야후심볼, UsIndex>. 비면 호출측에서 Yahoo base 가 폴백.
function mapTossOverview(data: TossOverviewResp | null): Map<string, UsIndex> {
  const out = new Map<string, UsIndex>();
  {
    const indexMap = data?.result?.indexMap;
    if (!indexMap) return out;
    const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    for (const arr of Object.values(indexMap)) {
      if (!Array.isArray(arr)) continue;
      for (const it of arr) {
        const sym = it.code ? TOSS_CODE_TO_SYMBOL[it.code] : undefined;
        if (!sym || out.has(sym)) continue;   // SOX.NAI 등 중복 카테고리 — 먼저 본 것 유지
        const close = it.price?.latestPrice;
        const base = it.price?.basePrice;
        if (typeof close !== "number" || typeof base !== "number") continue;
        const diff = close - base;
        const pct = base > 0 ? (diff / base) * 100 : 0;
        // mini-chart 캔들 close 시계열 — Yahoo 가 차트 안 주는 심볼(^US2Y)의 sparkline 폴백용
        const candles = it.miniChart?.candles;
        const sparkline = Array.isArray(candles)
          ? candles.map(c => c.price).filter((v): v is number => typeof v === "number" && Number.isFinite(v))
          : [];
        // 마지막 캔들 끝 시각 = 토스 실측 갱신 시각 — 카드 흐림(90분 정체) 판정용. 없으면 야후 시각이 남아, 장이 막 열린 월요일 아침
        //   야후가 아직 금요일 시각이라 코스피·코스닥이 흐렸다(사용자 2026-11-02 "장 열렸는데 흐림?")
        const lastEnd = Array.isArray(candles) && candles.length ? Date.parse((candles[candles.length - 1] as { endDate?: string }).endDate ?? "") : NaN;
        out.set(sym, {
          ...(Number.isFinite(lastEnd) ? { freshTime: Math.floor(lastEnd / 1000) } : {}),
          symbol: sym, name: sym === "KRW=X" ? "USD/KRW" : sym,  // name 은 merge 시 pairs(야후) 쪽 우선
          price: close, prev: base, prevClose: base,
          diff, pct, currency: "KRW",
          // 마감 책갈피도 토스값으로 — 통화 일관(특히 BTC 원화). 미설정 시 Yahoo USD 책갈피가 남아 단위 혼선.
          regularPrice: close, regularPct: pct,
          tradeDate: todayKst, marketState: "",
          sparkline: sparkline.length > 1 ? sparkline : undefined,
        });
      }
    }
  }
  return out;
}

// overview 는 지수 탭(fetchYahooBatch)·하단 티커바·증시탭 배경지수가 같은 주기로 각각 부른다.
//  같은 1콜을 여러 번 태우지 않도록 응답 JSON 을 공유(진행 중 요청 공유 + 방금 받은 값 짧게 재사용).
const OVERVIEW_SHARE_MS = 3000;
let overviewInflight: Promise<TossOverviewResp | null> | null = null;
let overviewCache: { at: number; data: TossOverviewResp } | null = null;

function fetchTossOverviewJson(): Promise<TossOverviewResp | null> {
  if (overviewCache && Date.now() - overviewCache.at < OVERVIEW_SHARE_MS) {
    return Promise.resolve(overviewCache.data);
  }
  if (overviewInflight) return overviewInflight;
  overviewInflight = (async () => {
    try {
      const resp = await fetchProxied(TOSS_OVERVIEW_URL);
      if (!resp.ok) return null;
      const data = await resp.json() as TossOverviewResp;
      if (data.result?.indexMap) overviewCache = { at: Date.now(), data };   // 실패는 캐시하지 않음
      return data;
    } catch { return null; }   // Yahoo base 폴백
  })().finally(() => { overviewInflight = null; });
  return overviewInflight;
}

export async function fetchTossOverview(): Promise<Map<string, UsIndex>> {
  return mapTossOverview(await fetchTossOverviewJson());
}

// 당일 지수 10분봉(토스 mini-chart) — KST "HH:MM" + 종가. 증시탭 배경 지수용.
//   야후 ^KS11/^KQ11 은 20분 지연이라 실시간 시세·티커바와 어긋난다. 토스는 실시간이고
//   위 overview 응답을 공유하므로 추가 프록시 호출이 없다.
export interface TossIndexIntraday { base: number; points: { hm: string; close: number }[] }
export async function fetchTossIndexIntraday(): Promise<Map<string, TossIndexIntraday>> {
  const out = new Map<string, TossIndexIntraday>();
  const data = await fetchTossOverviewJson();
  const indexMap = data?.result?.indexMap;
  if (!indexMap) return out;
  for (const arr of Object.values(indexMap)) {
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      const sym = it.code ? TOSS_CODE_TO_SYMBOL[it.code] : undefined;
      if (!sym || out.has(sym)) continue;
      const base = it.price?.basePrice;
      const candles = it.miniChart?.candles;
      if (typeof base !== "number" || !Array.isArray(candles) || candles.length < 2) continue;
      const points: { hm: string; close: number }[] = [];
      for (const c of candles) {
        // startDate 는 UTC ISO ("2026-08-07T01:30:00Z") → KST 시:분
        if (typeof c.price !== "number" || !c.startDate) continue;
        const ms = Date.parse(c.startDate);
        if (!Number.isFinite(ms)) continue;
        points.push({ hm: new Date(ms + 9 * 3600_000).toISOString().slice(11, 16), close: c.price });
      }
      if (points.length > 1) out.set(sym, { base, points });
    }
  }
  return out;
}

// ─── 하단 지수 티커바 보조 시세 ───────────────────────────────────────────
// overview 1콜로 못 채우는 항목만 묶음별로 따로 받는다. 티커바에서 '고른 묶음'일 때만
// 호출되므로(다른 묶음은 enabled=false) 안 보는 묶음의 폴링 비용은 0.

// 티커바용 최소 UsIndex — 가격/기준가만 있으면 diff·pct 는 파생.
function tickerIndex(symbol: string, name: string, price: number, base: number): UsIndex {
  const diff = price - base;
  return {
    symbol, name, price, prev: base, prevClose: base,
    diff, pct: base > 0 ? (diff / base) * 100 : 0,
    currency: "", tradeDate: "", marketState: "",
  };
}

// yasun 실시간 피드는 전 종목 1응답 — 주간/야간선물 2종을 1콜로 받는다(캔들은 티커바에 불필요).
async function fetchYasunQuotesForTicker(): Promise<Map<string, UsIndex>> {
  const out = new Map<string, UsIndex>();
  try {
    const resp = await fetchProxied("https://yasun.gg/api/prices");
    if (!resp.ok) return out;
    const arr = await resp.json();
    if (!Array.isArray(arr)) return out;
    const byReal = new Map((arr as YasunPrice[]).map(x => [x.symbol, x]));
    for (const [virtual, real] of Object.entries(YASUN_SYMBOL_MAP)) {
      const q = byReal.get(real);
      if (!q || typeof q.price !== "number") continue;
      // yasun 은 change(전일 정산가 대비)를 그대로 주므로 base 를 역산해 공통 형식으로 변환.
      out.set(virtual, tickerIndex(virtual, virtual, q.price, q.price - (q.change ?? 0)));
    }
  } catch { /* 실패 시 해당 항목만 '—' */ }
  return out;
}

// 국내 묶음 보조: 야선 1콜 + V-KOSPI(CNBC 직접 = 프록시 0)
//   티커바 국내는 코스피·코스닥·선물 2종·V-KOSPI 만 — 지수는 overview 1콜로 이미 들어온다.
export async function fetchTickerKrExtras(): Promise<Map<string, UsIndex>> {
  const out = new Map<string, UsIndex>();
  const [yasun, vkospi] = await Promise.all([
    fetchYasunQuotesForTicker(),
    fetchCnbcIndexPrice("VKOSPI", "V-KOSPI"),
  ]);
  for (const [sym, v] of yasun) out.set(sym, v);
  if (vkospi) out.set("VKOSPI", vkospi);
  return out;
}

// 티커바 미국 종목 보조: EWY·KORU 등 (토스 US 시세 1콜, 원화 환산). 묶음별로 필요한 심볼만.
export async function fetchTickerUsStockExtras(symbols: string[]): Promise<Map<string, UsIndex>> {
  const items = symbols
    .filter(sym => TOSS_US_STOCK_CODE[sym])
    .map(sym => ({ symbol: sym, name: sym, code: TOSS_US_STOCK_CODE[sym] }));
  if (items.length === 0) return new Map<string, UsIndex>();
  try { return await fetchTossUsIndexMap(items); }
  catch { return new Map<string, UsIndex>(); }
}

// CNBC — Yahoo/토스에 없는 지수 (VKOSPI 등).
//
// 구 소스였던 api.investing.com 은 Cloudflare 봇 챌린지(cf-mitigated: challenge)가 엣지에 걸려
// 데이터센터 IP 에서 전면 403 이다. 브라우저 UA·Referer·domain-id·Bearer 토큰 다 붙여도, 프록시
// (Cloudflare/Netlify/Supabase) 를 태워도 뚫리지 않는다. → CNBC 로 교체.
//
// CNBC 는 두 엔드포인트 모두 ACAO: * 라 프록시 없이 브라우저가 직접 호출한다(프록시 호출수 절약).
const CNBC_SYMBOL: Record<string, string> = {
  "VKOSPI": ".KSVKOSPI",   // 코스피200 변동성지수 (한국 공포지수)
  // 미국 10년 실질금리(TIPS) — FRED DFII10 과 같은 지표의 시장 호가. FRED 는 하루 늦고 키 없는 경로가 불안정해 CNBC 실시간으로
  "^TIPS10": "US10YTIP",
};
export function isCnbcIndex(symbol: string): boolean {
  return symbol in CNBC_SYMBOL;
}

const CNBC_TIMEOUT_MS = 8000;
async function fetchCnbcJson<T>(url: string): Promise<T | null> {
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(CNBC_TIMEOUT_MS) });
    if (!resp.ok) return null;
    return await resp.json() as T;
  } catch {
    return null;
  }
}
// CNBC 응답은 수치도 전부 문자열("78.15", "-8.58%") → 숫자로 강제 변환
function cnbcNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const n = parseFloat(v.replace(/[%,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

interface CnbcQuote {
  last?: string; previous_day_closing?: string; change?: string; change_pct?: string;
  last_time?: string;
}
// 현재가 — 가볍다(~1KB). 폴링 주기마다 호출되는 경로라 차트(43KB) 대신 이쪽을 쓴다.
async function fetchCnbcIndexPrice(symbol: string, name: string, cnbcOverride?: string): Promise<UsIndex | null> {
  const cnbcSym = cnbcOverride ?? CNBC_SYMBOL[symbol];
  if (!cnbcSym) return null;
  const url = "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol"
    + `?symbols=${encodeURIComponent(cnbcSym)}`
    + "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1";
  const data = await fetchCnbcJson<{
    FormattedQuoteResult?: { FormattedQuote?: CnbcQuote[] };
  }>(url);
  const q = data?.FormattedQuoteResult?.FormattedQuote?.[0];
  if (!q) return null;

  const price = cnbcNum(q.last);
  const prevClose = cnbcNum(q.previous_day_closing);
  if (price === null || prevClose === null) return null;
  const diff = cnbcNum(q.change) ?? price - prevClose;
  const pct = cnbcNum(q.change_pct) ?? (prevClose > 0 ? (diff / prevClose) * 100 : 0);

  // last_time 은 KST 오프셋 포함 ISO ("2026-07-10T15:51:10.000+0900") — 실측 체결시각.
  const lastMs = q.last_time ? Date.parse(q.last_time) : NaN;
  const tradeDate = Number.isFinite(lastMs)
    ? new Date(lastMs + 9 * 3600_000).toISOString().slice(0, 10)   // KST 일자
    : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

  return {
    symbol, name, price, prev: prevClose, prevClose,
    diff, pct, currency: "", tradeDate, marketState: "",
    regularMarketTime: Number.isFinite(lastMs) ? Math.floor(lastMs / 1000) : undefined,
    // freshTime 미설정 — VKOSPI 는 장 마감 후 시각이 멈춘다. 정체로 오판하지 않도록
    //   KR 세션 로직(isMarketOpen)으로 흐림 판정 폴백. (구 investing 구현과 동일한 판단)
  };
}

// 일봉 — CNBC 의 timeRange 라벨은 실제 기간과 다르다. 실측(2026-07 기준):
//   "1M" → 일봉 244봉(약 1년) · "1Y" → 일봉 485봉(약 2년) · "5Y" → 주봉 522봉(약 10년)
// 1년치 일봉이 필요하므로 "1M" 이 맞다.
const CNBC_CHART_HASH = "9e1670c29a10707c417a1efd327d4b2b1d456b77f1426e7e84fb7d399416bb6b";
interface CnbcBar {
  open?: string; high?: string; low?: string; close?: string;
  tradeTime?: string;        // "20260710000000" — 당일 미완성 봉도 항상 채워짐
  tradeTimeinMills?: string | null;   // 당일 미완성 봉은 null → 날짜 산출에 쓰면 안 됨
}
async function fetchCnbcBars(symbol: string, timeRange = "1M", cnbcOverride?: string): Promise<CnbcBar[]> {
  const cnbcSym = cnbcOverride ?? CNBC_SYMBOL[symbol];
  if (!cnbcSym) return [];
  const variables = JSON.stringify({ symbol: cnbcSym, timeRange });
  const extensions = JSON.stringify({ persistedQuery: { version: 1, sha256Hash: CNBC_CHART_HASH } });
  const url = "https://webql-redesign.cnbcfm.com/graphql?operationName=getQuoteChartData"
    + `&variables=${encodeURIComponent(variables)}`
    + `&extensions=${encodeURIComponent(extensions)}`;
  const data = await fetchCnbcJson<{
    data?: { chartData?: { priceBars?: CnbcBar[] } };
  }>(url);
  const bars = data?.data?.chartData?.priceBars;
  return Array.isArray(bars) ? bars : [];
}

// 차트(스파크라인)용 종가 시계열
// 지수 카드 3개월 스파크라인 — PC·모바일 공용. 둘이 **같은 쿼리키**(["yahoo-chart", sym, "3mo"])를 쓰므로
//   받는 함수도 하나여야 캐시가 어긋나지 않는다(예전엔 PC 는 CNBC 지수를 CNBC 로, 모바일은 같은 키를
//   야후로 채워 먼저 부른 쪽이 이겼다).
//   한국 6자리(.KS)는 토스 일봉 — 야후는 코스닥이 .KQ 라 '240810.KS' 로는 빈 차트가 온다.
export async function fetchDashboardChart(sym: string, range: "3mo" | "6mo" | "1y" | "5y" = "3mo"): Promise<number[]> {
  const r = await fetchDashboardChartRaw(sym, range);
  // 빈 결과는 던진다 — 캐시(staleTime 1시간)에 '빈 차트'가 굳지 않고 바로 다시 받게(빈 캐시 금지).
  //   APK 에서 리튬·니켈 시세는 고쳐진 뒤 살아났는데 배경 그래프는 빈 값이 1시간 남아 안 나왔다(2026-10-22).
  if (!r.length) throw new Error(`빈 차트: ${sym}`);
  return r;
}
async function fetchDashboardChartRaw(sym: string, range: "3mo" | "6mo" | "1y" | "5y" = "3mo"): Promise<number[]> {
  const kr = /^([\dA-Za-z]{6})\.KS$/.exec(sym);
  const n = range === "5y" ? 1260 : range === "1y" ? 252 : range === "6mo" ? 126 : 63;   // 거래일 수 — 일봉을 직접 자르는 출처(CNBC·CNN·머니랜드)용
  if (kr) return (await fetchKrPriceHistory(kr[1], range)).map(p => p.close);
  // CNBC 는 '1M' 이 약 1년 일봉, 5년은 '5Y'(주봉 약 10년 → 뒤 260주)(2026-11-12 실측)
  if (isCnbcIndex(sym)) return range === "5y" ? (await fetchCnbcBars(sym, "5Y")).map(b => cnbcNum(b.close)).filter((v): v is number => v !== null).slice(-260)
    : (await fetchCnbcChart(sym, 252)).slice(-n);
  // 미국 2년물 — 야후에 일봉이 없어 토스 당일 10분봉(몇 개)이 3개월 칸에 그려져 이상했다(사용자 2026-11-02). CNBC 일봉 3개월로
  if (sym === "^US2Y") return (await fetchCnbcBars(sym, range === "5y" ? "5Y" : "1M", "US2Y")).map(b => cnbcNum(b.close)).filter((v): v is number => v !== null && v > 0).slice(range === "5y" ? -260 : -n);
  if (sym === CNN_FG_SYMBOL) return (await fetchCnnFgChart(252)).slice(-n);
  if (sym === HY_SPREAD_SYMBOL) return ((await loadHySpread()) ?? []).map(p => p[1]).slice(-n);
  if (isSinaMetal(sym)) return fetchSinaMetalChart(sym);
  if (isMemPrice(sym)) return (await fetchMemChart(sym, 252)).slice(-n);
  return fetchYahooChart(sym, range);
}

// 카드 3개월 그래프 — CNBC 1M 범위는 실제로 약 1년(244봉)이라 다른 카드(63거래일)·반도체 수급 칸과 기간이 달랐다(사용자 2026-11-02)
export async function fetchCnbcChart(symbol: string, n = 63): Promise<number[]> {
  const bars = await fetchCnbcBars(symbol);
  return bars.map(b => cnbcNum(b.close)).filter((v): v is number => v !== null).slice(-n);
}

// 일자 정렬용 종가 시계열 (PricePoint[]) — VKOSPI 등 오버레이용.
// lightweight-charts setData 는 시간 오름차순·중복 없는 데이터 필수 → 일자별 dedupe + 정렬.
export async function fetchCnbcPriceHistory(symbol: string): Promise<PricePoint[]> {
  const bars = await fetchCnbcBars(symbol);
  const byDate = new Map<string, PricePoint>();
  for (const b of bars) {
    const close = cnbcNum(b.close);
    // tradeTimeinMills 는 당일 봉에서 null 이라 tradeTime("YYYYMMDD...") 을 날짜 근거로 쓴다
    const t = b.tradeTime;
    if (close === null || typeof t !== "string" || !/^\d{8}/.test(t)) continue;
    const date = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
    byDate.set(date, {                                  // 같은 날짜는 최신값
      date, close, volume: 0,
      open: cnbcNum(b.open) ?? close,
      high: cnbcNum(b.high) ?? close,
      low: cnbcNum(b.low) ?? close,
    });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

// ─── CNN 공포·탐욕 지수 (Fear & Greed) ─────────────────────────
//   CNN 페이지가 쓰는 내부 JSON 하나에 점수·전일·1주·1개월·1년 전 값, 구성 지표 7개, 1년치 일별 시계열이 다 있다.
//   ⚠️ 브라우저 Referer/Origin(edition.cnn.com) 없으면 418 "You're a bot" — 프록시 8곳·확장·nativeProxy 가 붙인다.
//      Cloudflare 워커 IP 는 안 막힌다(2026-10-17 실측).
//   가상 심볼 CNNFG — 지수 카드(fetchYahooBatch)와 스파크라인(fetchDashboardChart)이 같은 응답을 나눠 쓰게
//   5분 메모를 둔다(카드 폴링마다 2콜이 나가지 않게). 값은 미국 장중 수 분 간격으로만 바뀐다.
export const CNN_FG_SYMBOL = "CNNFG";
const CNN_FG_URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata";
interface CnnFgPart { score?: number; rating?: string }
interface CnnFgResp {
  fear_and_greed?: CnnFgPart & {
    timestamp?: string; previous_close?: number; previous_1_week?: number;
    previous_1_month?: number; previous_1_year?: number;
  };
  fear_and_greed_historical?: { data?: { x: number; y: number }[] };
  [k: string]: unknown;
}
let cnnFgMemo: { at: number; p: Promise<CnnFgResp | null> } | null = null;
function loadCnnFg(): Promise<CnnFgResp | null> {
  if (cnnFgMemo && Date.now() - cnnFgMemo.at < 5 * 60_000) return cnnFgMemo.p;
  const p = fetchProxied(CNN_FG_URL)
    .then(r => (r.ok ? (r.json() as Promise<CnnFgResp>) : null))
    .catch(() => null);
  cnnFgMemo = { at: Date.now(), p };
  p.then(v => { if (!v) cnnFgMemo = null; });   // 실패는 메모하지 않는다 — 다음 폴링에 다시
  return p;
}
// 구성 지표 7개 — CNN 화면 순서·한국어 이름
const CNN_FG_PARTS: [string, string][] = [
  ["market_momentum_sp500", "시장 모멘텀(S&P500 vs 125일선)"],
  ["stock_price_strength", "주가 강도(52주 신고가 vs 신저가)"],
  ["stock_price_breadth", "시장 폭(상승·하락 거래량)"],
  ["put_call_options", "풋/콜 옵션 비율"],
  ["market_volatility_vix", "변동성(VIX vs 50일 평균)"],
  ["junk_bond_demand", "정크본드 수요(신용 스프레드)"],
  ["safe_haven_demand", "안전자산 수요(주식 vs 국채)"],
];
export interface CnnFearGreed {
  score: number; rating: string; timestamp: string;
  prevClose: number | null; week: number | null; month: number | null; year: number | null;
  parts: { label: string; score: number; rating: string }[];
}
export async function fetchCnnFearGreed(): Promise<CnnFearGreed | null> {
  const d = await loadCnnFg();
  const f = d?.fear_and_greed;
  if (!f || typeof f.score !== "number") return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    score: f.score, rating: f.rating ?? "", timestamp: f.timestamp ?? "",
    prevClose: num(f.previous_close), week: num(f.previous_1_week),
    month: num(f.previous_1_month), year: num(f.previous_1_year),
    parts: CNN_FG_PARTS.flatMap(([k, label]) => {
      const p = d?.[k] as CnnFgPart | undefined;
      return typeof p?.score === "number" ? [{ label, score: p.score, rating: p.rating ?? "" }] : [];
    }),
  };
}
async function fetchCnnFgIndex(name: string): Promise<UsIndex | null> {
  const fg = await fetchCnnFearGreed();
  if (!fg) return null;
  const prev = fg.prevClose ?? fg.score;
  const diff = fg.score - prev;
  const ms = Date.parse(fg.timestamp);
  return {
    symbol: CNN_FG_SYMBOL, name, price: fg.score, prev, prevClose: prev,
    diff, pct: prev > 0 ? (diff / prev) * 100 : 0, currency: "",
    tradeDate: Number.isFinite(ms) ? new Date(ms + 9 * 3600_000).toISOString().slice(0, 10) : "",
    regularMarketTime: Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined,
    marketState: "",
  };
}
// ─── 미국 하이일드 스프레드(ICE BofA US HY OAS, FRED BAMLH0A0HYM2) ───────────
//   크롤러(portfolio-etf-index/scripts/hy-spread.js)가 매일 받아 둔 파일 — 0콜, 프록시 허용 목록 변경 없음(사용자 2026-11-07 "하이일드 스프레드?").
//   값 = %(국채 대비 가산금리). 일별·하루 늦다. 카드 %는 스프레드 자체의 변화율이 아니라 **%p 변화**(diff)를 쓰게 pct 에도 diff 를 넣는다.
export const HY_SPREAD_SYMBOL = "HYSPREAD";
const HY_SPREAD_URL = "https://raw.githubusercontent.com/hanjungwoo3/portfolio-etf-index/main/data/hy-spread.json";
let hyMemo: { at: number; p: Promise<[string, number][] | null> } | null = null;
function loadHySpread(): Promise<[string, number][] | null> {
  if (hyMemo && Date.now() - hyMemo.at < 30 * 60_000) return hyMemo.p;
  const p = fetch(HY_SPREAD_URL, { cache: "no-cache" })
    .then(r => (r.ok ? r.json() as Promise<{ points?: [string, number][] }> : null))
    .then(j => (j?.points?.length ? j.points : null))
    .catch(() => null);
  hyMemo = { at: Date.now(), p };
  p.then(v => { if (!v) hyMemo = null; });   // 실패·빈 값은 메모하지 않는다
  return p;
}
async function fetchHySpreadIndex(name: string): Promise<UsIndex | null> {
  const pts = await loadHySpread();
  if (!pts || pts.length < 2) return null;
  const [d, v] = pts[pts.length - 1], prev = pts[pts.length - 2][1];
  const diff = v - prev;
  const ms = Date.parse(`${d}T21:00:00Z`);   // 미국 장 마감 무렵
  return {
    symbol: HY_SPREAD_SYMBOL, name, price: v, prev, prevClose: prev,
    diff, pct: diff,   // 카드 큰 % = %p 변화(스프레드 자체 변화율은 읽기 어렵다)
    currency: "", tradeDate: d, regularMarketTime: Math.floor(ms / 1000), marketState: "",
  };
}

// 스파크라인 — 다른 카드와 같은 3개월(약 63거래일). CNN 은 1년치 일별을 준다.
async function fetchCnnFgChart(n = 63): Promise<number[]> {
  const d = await loadCnnFg();
  const pts = d?.fear_and_greed_historical?.data ?? [];
  return pts.map(p => p.y).filter(v => Number.isFinite(v)).slice(-n);
}

// 24시간 카드 — CNBC 5일 분봉(timeRange 5D, ~1,500개). 미국 10년 실질금리(^TIPS10) 처럼 야후·토스에 분봉이 없는 심볼
//   (사용자 2026-11-02). tradeTime "YYYYMMDDHHMM…" 는 뉴욕 시각. 지난 24시간(마지막 봉이 24시간보다 오래면 그 봉에서 끝나는 24시간),
//   기준선 = 카드 %와 같은 전일 종가(CNBC previous_day_closing).
//   미국 2년물(^US2Y)도 — 값은 토스지만 토스는 당일 10분봉뿐이라 월요일 아침엔 그래프가 평평했다(2026-11-02). V-KOSPI 는 5D 가 빈 응답.
//   10·30년물(^TNX·^TYX)도 같은 세션 그래프로 — 야후는 정규장 시간만 줘서 2년물과 모양이 달랐다(사용자 2026-11-02)
const CNBC_DAY_SYM: Record<string, string> = { "^TIPS10": "US10YTIP", "^US2Y": "US2Y", "^TNX": "US10Y", "^TYX": "US30Y" };
export const CNBC_DAY_SYMBOLS = Object.keys(CNBC_DAY_SYM);
function nyLocalToEpoch(y: number, mo: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // 그 시각의 뉴욕 오프셋(서머타임 자동) — 같은 순간을 뉴욕 벽시계로 다시 읽어 차이를 뺀다
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const asNy = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
  return guess + (guess - asNy);
}
export async function fetchCnbcDay(symbol: string): Promise<DaySeries | null> {
  if (!CNBC_DAY_SYMBOLS.includes(symbol)) return null;
  const cs = CNBC_DAY_SYM[symbol];
  const [bars, quote] = await Promise.all([fetchCnbcBars(symbol, "5D", cs), fetchCnbcIndexPrice(symbol, symbol, cs)]);
  const pts: [number, number][] = [];
  for (const b of bars) {
    const t = b.tradeTime ?? "", c = cnbcNum(b.close);
    if (t.length < 12 || c == null || !(c > 0)) continue;
    pts.push([nyLocalToEpoch(+t.slice(0, 4), +t.slice(4, 6), +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)), c]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return null;
  // 세션 반반(사용자 2026-11-02 "세션이나 48시간 적용") — 미국 국채는 선물처럼 뉴욕 18:00 개장 ~ 다음 날 17:00 마감.
  //   왼쪽 = 직전 세션, 오른쪽 = 지금(최근) 세션. 각 칸 안 = 세션 시작(18:00)부터의 시각(23시간 폭).
  //   세로선: 직전 세션 마감(실선)·지금 세션 시작(점선). 기준선: 오른쪽 = 전일 종가(카드 % 기준), 왼쪽 = 그 전 세션 마감가.
  const nyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const sessOf = (t: number) => {   // 세션 날짜(18:00 뒤는 다음 날) + 세션 안 위치(0~1)
    const p = Object.fromEntries(nyFmt.formatToParts(new Date(t + 6 * 3600_000)).map(x => [x.type, x.value]));
    const min = (Number(p.hour) % 24) * 60 + Number(p.minute);   // 18:00 → 0
    return { key: `${p.year}-${p.month}-${p.day}`, f: Math.min(1, min / (23 * 60)) };
  };
  const tagged = pts.map(([t, c]) => ({ c, ...sessOf(t) }));
  const keys = [...new Set(tagged.map(x => x.key))];
  const curKey = keys[keys.length - 1], prevKey = keys[keys.length - 2], prev2Key = keys[keys.length - 3];
  const cur = tagged.filter(x => x.key === curKey), prev = prevKey ? tagged.filter(x => x.key === prevKey) : [];
  if (cur.length + prev.length < 2) return null;
  const prev2Last = prev2Key ? tagged.filter(x => x.key === prev2Key).pop()?.c : undefined;
  // 환율·달러 인덱스 카드와 같은 '밀어 보기'(rollDay) — 오른쪽 끝 = 지금, 직전 세션 마감선·지금 세션 시작선(사용자 2026-11-02
  //   "달러 환율이나 인덱스처럼"). 고정 반반이면 월요일 아침 오른쪽 칸이 거의 비었다.
  const nowSess = sessOf(Date.now());
  const fNow = nowSess.key === curKey ? nowSess.f : 1;
  const sess: SessionMarks = { open: 0, close: 1, todayOpen: true, todayClose: fNow >= 1, prevOpen: false, prevClose: prev.length > 0 };
  return rollDay({
    closes: [...prev.map(x => x.c), ...cur.map(x => x.c)],
    ...(prev.length ? { breakIdx: prev.length, prevBase: prev2Last ?? prev[0].c } : {}),
    ...(quote?.prevClose && quote.prevClose > 0 ? { base: quote.prevClose } : {}),
  }, [...prev.map(x => x.f), ...cur.map(x => x.f)], prev.length, fNow, sess);
}

// 코스피·코스닥 지수 24시간 — 토스 5분봉(kr-s/KGG01P·QGG01P, 종목과 같은 경로). 야후 ^KS11 은 장이 열려도 한동안 지난 거래일에
//   머물러 오늘 시가선이 안 나왔다(사용자 2026-11-02 "종가만 있고 시가가 안 나와"). 종목 카드와 같은 어제+오늘 빌더.
// 국내 정규장 축 08:30~16:00(09:00~15:30 앞뒤 30분) — 지수·ETF·NXT 미상장 종목
export const KR_REGULAR_AXIS: [number, number] = [8 * 60 + 30, 7.5 * 60];
const KR_INDEX_TOSS: Record<string, string> = { "^KS11": "KGG01P", "^KQ11": "QGG01P" };
// V-KOSPI — 토스·CNBC 엔 분봉이 없다. 앱 + 한투 연결이면 한투 업종 분봉(0503) 이틀치(사용자 2026-12-10 "지수창이나 다른 곳은 그대로") — 아니면 null(3개월 일봉 그대로)
export const KR_INDEX_DAY_SYMBOLS = [...Object.keys(KR_INDEX_TOSS), "VKOSPI"];
export async function fetchKrIndexDay(symbol: string): Promise<DaySeries | null> {
  if (symbol === "VKOSPI") {
    const { fetchKisIndexMinute } = await import("./kisFutures");
    const r = await fetchKisIndexMinute("0503");
    return r.rows.length ? buildTwoDaySeries(r.rows, true, KR_REGULAR_AXIS) : null;
  }
  const code = KR_INDEX_TOSS[symbol];
  if (!code) return null;
  const rows = await fetchTossMinuteBars(`kr-s/${code}`, 1);
  return rows.length ? buildTwoDaySeries(rows, true, KR_REGULAR_AXIS) : null;
}

// ─── 리튬·니켈 — 시나 금융 (가상 심볼 LITHIUM=F · NICKEL=F) ─────────────
//   리튬 = 광저우선물거래소 **탄산리튬 연결물**(CNY/톤), 니켈 = **LME 니켈**(USD/톤) — Trading Economics 가 보여주는 그 시장들.
//   야후엔 리튬 선물(LTH=F)·니켈 지수(^SPGSIK)가 일봉 1개뿐이라 차트를 못 그리고, 광산 ETF(LITP·NIKL)는 금속 가격이 아니다.
//   시세 1콜(hq.sinajs.cn, 두 종목 한 번에) + 일봉 종목당 1콜. ⚠️ Referer finance.sina.com.cn 없으면 403 — 프록시·확장·네이티브가 붙인다.
//   응답은 GBK 지만 숫자·날짜만 쓰므로 그냥 text() 로 읽는다(이름 글자만 깨진다).
const SINA_METALS: Record<string, { hq: string; kline: string; nf: boolean }> = {
  "LITHIUM=F": { hq: "nf_LC0", nf: true,
    kline: "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/x=/InnerFuturesNewService.getDailyKLine?symbol=LC0" },
  "NICKEL=F": { hq: "hf_NID", nf: false,
    kline: "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/x=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=NID" },
};
export function isSinaMetal(symbol: string): boolean { return symbol in SINA_METALS; }
async function fetchSinaMetals(pairs: { symbol: string; name: string }[]): Promise<UsIndex[]> {
  const items = pairs.filter(p => isSinaMetal(p.symbol));
  if (!items.length) return [];
  try {
    const r = await fetchProxied(`https://hq.sinajs.cn/list=${items.map(p => SINA_METALS[p.symbol].hq).join(",")}`);
    if (!r.ok) return [];
    const text = await r.text();
    const out: UsIndex[] = [];
    for (const p of items) {
      const m = new RegExp(`hq_str_${SINA_METALS[p.symbol].hq}="([^"]*)"`).exec(text);
      const f = m?.[1].split(",") ?? [];
      // 국내 선물(nf_): 8 현재가 · 10 전일 정산가 · 1 시각(HHMMSS) · 17 날짜 / 해외 선물(hf_): 0 현재가 · 7 전일 종가 · 6 시각 · 12 날짜
      const nf = SINA_METALS[p.symbol].nf;
      const price = Number(nf ? f[8] : f[0]), prev = Number(nf ? f[10] : f[7]);
      if (!(price > 0) || !(prev > 0)) continue;
      const date = (nf ? f[17] : f[12]) ?? "";
      const tm = nf ? (f[1] ?? "").replace(/^(\d{2})(\d{2})(\d{2})$/, "$1:$2:$3") : (f[6] ?? "");
      const ms = Date.parse(`${date}T${tm}+08:00`);   // 시나 시각은 베이징(UTC+8)
      out.push({
        symbol: p.symbol, name: p.name, price, prev, prevClose: prev,
        diff: price - prev, pct: (price / prev - 1) * 100, currency: nf ? "CNY" : "USD",
        tradeDate: date, marketState: "",
        ...(Number.isFinite(ms) ? { regularMarketTime: Math.floor(ms / 1000), freshTime: Math.floor(ms / 1000) } : {}),
      });
    }
    return out;
  } catch { return []; }
}
// 스파크라인 — 다른 카드와 같은 3개월(63거래일) 종가
async function fetchSinaMetalChart(symbol: string): Promise<number[]> {
  const def = SINA_METALS[symbol];
  if (!def) return [];
  try {
    const r = await fetchProxied(def.kline);
    if (!r.ok) return [];
    const s = await r.text();
    const rows = JSON.parse(s.slice(s.indexOf("["), s.lastIndexOf("]") + 1)) as { c?: string; close?: string }[];
    return rows.map(x => Number(x.c ?? x.close)).filter(v => v > 0).slice(-63);
  } catch { return []; }
}

// 24시간 카드 — 시나 분봉(리튬 = 광저우 5분봉, 니켈 = LME 당일 1분봉), 사용자 2026-10-30 "24시간 적용 안 되는 그래프?".
//   지난 24시간만(마지막 봉이 24시간보다 오래면 그 봉에서 끝나는 24시간) 가로 위치 = 시각. 기준선 = 전일 정산가·종가(시세 hq 1콜).
//   세로선(시가·종가)은 없다 — 거래소마다 세션이 여러 토막이라. 시나 시각은 베이징(UTC+8).
const SINA_METAL_MIN: Record<string, string> = {
  "LITHIUM=F": "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/x=/InnerFuturesNewService.getFewMinLine?symbol=LC0&type=5",
  "NICKEL=F": "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/x=/GlobalFuturesService.getGlobalFuturesMinLine?symbol=NID",
};
export const SINA_DAY_SYMBOLS = Object.keys(SINA_METAL_MIN);
/** 시나 분봉 응답 → [시각 ms, 가격]. 내보내는 건 테스트용. */
export function parseSinaMinLine(text: string): [number, number][] {
  const body = text.slice(text.indexOf("(") + 1, text.lastIndexOf(")"));
  const j = JSON.parse(body) as unknown;
  const out: [number, number][] = [];
  const bj = (dt: string) => Date.parse(`${dt.replace(" ", "T")}+08:00`);
  if (Array.isArray(j)) {   // 국내 선물 5분봉: [{ d:"YYYY-MM-DD HH:MM:SS", c }]
    for (const r of j as { d?: string; c?: string }[]) { const t = bj(r.d ?? ""), c = Number(r.c); if (Number.isFinite(t) && c > 0) out.push([t, c]); }
  } else {                  // 해외 선물 당일 1분봉: { minLine_1d: [[날짜·HH:MM…|HH:MM, 가격, …, "YYYY-MM-DD HH:MM:SS"]] }
    for (const r of ((j as { minLine_1d?: unknown[][] }).minLine_1d ?? [])) {
      const t = bj(String(r[r.length - 1] ?? "")), c = Number(r[1]);
      if (Number.isFinite(t) && c > 0) out.push([t, c]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
export async function fetchSinaMetalDay(symbol: string): Promise<DaySeries | null> {
  const url = SINA_METAL_MIN[symbol];
  if (!url) return null;
  try {
    const [rm, quote] = await Promise.all([fetchProxied(url), fetchSinaMetals([{ symbol, name: symbol }])]);
    if (!rm.ok) return null;
    // 니켈(LME 당일 1분봉)은 새 날 장이 열리기 전(월요일 아침·휴장)엔 빈 배열 — 마지막으로 받은 봉을 기억해 두고 그걸 그린다
    //   (여러 날 분봉 엔드포인트는 2024년 값만 준다, 2026-11-02 실측). 아래 창 계산이 마지막 봉에서 끝나는 24시간으로 맞춘다.
    const KEY = `sina_min_${symbol}`;
    let pts = parseSinaMinLine(await rm.text());
    if (pts.length >= 2) { try { localStorage.setItem(KEY, JSON.stringify(pts)); } catch { /* 이번만 */ } }
    else { try { const c = JSON.parse(localStorage.getItem(KEY) ?? "[]") as [number, number][]; if (Array.isArray(c)) pts = c; } catch { /* 없음 */ } }
    if (pts.length < 2) return null;
    // 지난 24시간 — 마지막 봉이 24시간보다 오래면(주말·휴장) 그 마지막 봉에서 끝나는 24시간. 예전엔 창을 '마지막 봉 뒤 24시간'으로
    //   잡아 점이 하나만 남고 3개월로 떨어졌다(사용자 2026-11-02 월요일 아침).
    const last = pts[pts.length - 1][0];
    const end = Date.now() - last > 24 * 3600_000 ? last : Date.now();
    const start = end - 24 * 3600_000;
    const win = pts.filter(([t]) => t >= start);
    if (win.length < 2) return null;
    const prev = quote[0]?.prev;
    return { closes: win.map(p => p[1]), xs: win.map(([t]) => (t - start) / (24 * 3600_000)), rolling: true,
      ...(prev && prev > 0 ? { base: prev } : {}) };
  } catch { return null; }
}

// ─── 메모리 현물가 — 머니랜드 DRAM 대시보드 JSON (가상 심볼 *=ML) ─────────────
//   https://moneyland.co.kr/moneyweb/api/dram_dashboard.json 한 콜에 DRAM 현물지수(2025-06-23=기준)·DDR5/DDR4 일별 이력(~300일)·
//   RDIMM·GDDR6·NAND 웨이퍼 주간 이력이 다 있다(원 출처 DRAMeXchange — 거기선 이력이 유료라 못 받는다).
//   CORS 헤더가 없어 프록시를 탄다(헤더는 필요 없음). 값은 하루 한 번(현지 18시경) 바뀌어 10분 메모.
//   카드 값 = 이력의 마지막 점, 등락 = 직전 점 대비(주간 품목은 지난주 대비).
const MONEYLAND_URL = "https://moneyland.co.kr/moneyweb/api/dram_dashboard.json";
// 심볼 → 이력 위치 (index = DRAM 현물지수, 숫자 = series 키 = DRAMeXchange 품목 번호)
const MEM_SERIES: Record<string, string> = {
  "DRAMIDX=ML": "index", "DDR5=ML": "475", "DDR4=ML": "471", "RDIMM=ML": "21", "GDDR6=ML": "3", "NAND=ML": "9603",
};
export function isMemPrice(symbol: string): boolean { return symbol in MEM_SERIES; }
type MemSeries = { d?: string[]; v?: number[] };
let memMemo: { at: number; p: Promise<Record<string, MemSeries> | null> } | null = null;
function loadMemSeries(): Promise<Record<string, MemSeries> | null> {
  if (memMemo && Date.now() - memMemo.at < 10 * 60_000) return memMemo.p;
  const p = fetchProxied(MONEYLAND_URL)
    .then(r => (r.ok ? (r.json() as Promise<{ index?: { series?: MemSeries }; series?: Record<string, MemSeries> }>) : null))
    .then(j => (j ? { index: j.index?.series ?? {}, ...(j.series ?? {}) } : null))
    .catch(() => null);
  memMemo = { at: Date.now(), p };
  p.then(v => { if (!v) memMemo = null; });   // 실패는 메모하지 않는다
  return p;
}
async function fetchMemPrices(pairs: { symbol: string; name: string }[]): Promise<UsIndex[]> {
  const items = pairs.filter(p => isMemPrice(p.symbol));
  if (!items.length) return [];
  const all = await loadMemSeries();
  if (!all) return [];
  const out: UsIndex[] = [];
  for (const p of items) {
    const s = all[MEM_SERIES[p.symbol]];
    const v = s?.v ?? [], d = s?.d ?? [];
    if (v.length < 2) continue;
    const price = v[v.length - 1], prev = v[v.length - 2];
    if (!(price > 0) || !(prev > 0)) continue;
    out.push({
      symbol: p.symbol, name: p.name, price, prev, prevClose: prev,
      diff: price - prev, pct: (price / prev - 1) * 100, currency: "USD",
      tradeDate: d[d.length - 1] ?? "", marketState: "",
    });
  }
  return out;
}
async function fetchMemChart(symbol: string, n = 63): Promise<number[]> {
  const s = (await loadMemSeries())?.[MEM_SERIES[symbol]];
  return (s?.v ?? []).filter(x => x > 0).slice(-n);   // 다른 카드와 같은 기간(3개월 = 일별 품목 기준 63점)
}

// 시간대의 그 시각 시차(초) — 서머타임 경계를 넘는 이틀치 봉을 한 시차로 계산하면 지난 날 봉이 1시간 어긋난다. 시간 단위로 메모.
const tzOffMemo = new Map<string, number>();
export function tzOffSec(tz: string, t: number): number {
  const key = `${tz}|${Math.floor(t / 3600)}`;
  const hit = tzOffMemo.get(key);
  if (hit != null) return hit;
  let v = 0;
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(new Date(t * 1000)).reduce<Record<string, string>>((a, x) => { a[x.type] = x.value; return a; }, {});
    v = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) / 1000 - t) / 60) * 60;
  } catch { /* 모르는 시간대 — 0 */ }
  if (tzOffMemo.size > 20000) tzOffMemo.clear();
  tzOffMemo.set(key, v);
  return v;
}

// 선물·환율 세션 경계 — 뉴욕 **18:00**(CME·ICE, 환율은 17:00)을 자정으로 미는 시차(초). 예전엔 UTC+2 고정이라 서머타임이 바뀐 주엔
//   지난 금요일 세션 끝과 이번 세션 시작 사이가 한 시간 더 벌어졌다(사용자 2026-11-02 "선물 현물도 섬머타임 이슈?")
function futSessOff(sym: string, t: number): number {
  return tzOffSec("America/New_York", t) + (/=X$/.test(sym) ? 7 : 6) * 3600;
}

// ─── 미국 종목 24시간(당일) 차트 — 야후 spark 배치 ─────────────
//   카드 배경 차트 '24시간' 용. 지수·원자재는 토스 overview 의 당일 봉(sparkline)이 있지만 미국 개별 종목·ETF 는
//   당일 시계열이 없어 3개월로 그려졌다(2026-10-20 지적). 야후 v7 spark 는 **20종목 1콜**로 5분봉(이틀)을 주고
//   includePrePost 면 프리(04:00 ET)~애프터(20:00 ET)까지 들어 있다. 오버나잇(20:00~04:00)은 없다.
const SPARK_CHUNK = 20;
//   openIdx = 오늘 정규장 시작(09:30 ET) 첫 봉의 인덱스 — 카드 차트에 '시작가' 표시선(meta.currentTradingPeriod.regular.start).
export interface DaySpark { nextBase?: number; markXs?: MarkX[]; rolling?: boolean; closes: number[]; xs?: number[]; openIdx?: number; closeIdx?: number; prevOpenIdx?: number; prevCloseIdx?: number; prevClose?: number; breakIdx?: number; prevBase?: number }   // prevBase = 어제 칸 기준선(그저께 종가 = 2d 범위의 chartPreviousClose)   // prevClose = 어제 정규장 종가(달러 — closes 와 같은 단위)
export async function fetchYahooSparkDay(symbols: string[]): Promise<Map<string, DaySpark>> {
  const out = new Map<string, DaySpark>();
  // 선물·환율·달러인덱스(세션이 일요일 저녁에 시작)는 **5일** 범위로 따로 — 2d 면 월요일엔 이번 세션 하나만 와서
  //   직전 세션(금요일)이 없어 왼쪽 칸 기준선이 오늘 기준선과 같은 높이로 그어졌다(사용자 2026-11-02 "여기도 가로 점선이 동일해").
  //   받은 뒤 아래에서 마지막 두 세션만 남긴다.
  const isFutLike = (sym: string) => /=F$/.test(sym) || sym === "DX-Y.NYB" || /=X$/.test(sym);
  // 지수(^…)도 5일 — 야후 chartPreviousClose 가 지수에선 엉뚱한 날 값이다(^VIX 2d 범위 = 금·월인데 cpc 가 금요일 종가 19.42 →
  //   왼쪽 기준선이 오늘 기준선과 같은 높이, 사용자 2026-11-02 "vix move 는 가로선이 일치해"). 5일로 받아 잘라낸 날의 마지막 값을 쓴다.
  const wide = (sym: string) => isFutLike(sym) || sym.startsWith("^");
  const chunks: string[][] = [];
  for (const grp of [symbols.filter(x => !wide(x)), symbols.filter(wide)])
    for (let i = 0; i < grp.length; i += SPARK_CHUNK) chunks.push(grp.slice(i, i + SPARK_CHUNK));
  await Promise.all(chunks.map(async c => {
    try {
      // 묶음 하나가 가끔 실패한다(야후 429 등) — 그러면 그 묶음 종목만 세로선 없는 다른 그래프로 그려져
      //   줄마다 시작 점선이 있다 없다 했다(사용자 지적 2026-10-23). 한 번 더 묻고, 그래도 안 되면 지난번 성공분으로
      const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${encodeURIComponent(c.join(","))}&range=${wide(c[0]) ? "5d" : "2d"}&interval=5m&includePrePost=true`;   // 어제+오늘, 토스 카드와 같은 5분봉
      let r = yahooCoolingDown() ? null : await fetchProxied(url).catch(() => null);
      if (r) noteYahooStatus(r.status);
      if (r && !r.ok && r.status !== 429) { await new Promise(res => setTimeout(res, 1500)); r = await fetchProxied(url).catch(() => null); }   // 429 면 다시 묻지 않는다
      if (!r?.ok) {
        for (const sym of c) { const g = sparkLastGood.get(sym); if (g) out.set(sym, g); }
        return;
      }
      const j = await r.json() as { spark?: { result?: { symbol?: string; response?: {
        timestamp?: number[]; meta?: { currentTradingPeriod?: { regular?: { start?: number; end?: number } }; gmtoffset?: number; exchangeTimezoneName?: string; previousClose?: number; chartPreviousClose?: number };
        indicators?: { quote?: { close?: (number | null)[] }[] } }[] }[] } };
      for (const x of j.spark?.result ?? []) {
        const resp = x.response?.[0];
        const ts = resp?.timestamp ?? [], raw = resp?.indicators?.quote?.[0]?.close ?? [];
        const closes: number[] = [], times: number[] = [];
        let noToday = false, dropLast: number | undefined, trimmedPrev: number | undefined;
        raw.forEach((v, i) => { if (v != null && v > 0) { closes.push(v); times.push(ts[i] ?? 0); } });   // 빈 봉은 시각과 같이 뺀다
        if (!x.symbol || closes.length < 2) continue;
        // 마지막 두 날만 — 24시간 거래(환율 등)는 2d 범위가 날짜 경계로는 사흘에 걸쳐(10/19 밤·10/20·10/21),
        //   셋째 날 점이 '오늘' 칸 앞쪽으로 되돌아가 긴 직선이 그어졌다(2026-10-22 USD/KRW 실측).
        {
          const off0 = /^\^(K[SQ]|N225|HSI|TWII)|\.(K[SQ]|SS|T|HK)$/.test(x.symbol) ? 9 : isFutLike(x.symbol) ? 2 : -4;
          const o0 = (t: number) => (off0 === -4 ? tzOffSec("America/New_York", t) : isFutLike(x.symbol ?? "") ? futSessOff(x.symbol ?? "", t) : off0 * 3600);   // 미국·선물은 그날 실제 시차(서머타임)
          const dk = (t: number) => Math.floor((t + o0(t)) / 86400);
          // 선물·환율 — 금요일 마감 봉(17:00 ET 정각)이 날짜 경계(UTC+2 자정)를 넘어 **토요일 봉 1개**로 떨어져, 월요일엔 그 1개가
          //   '직전 세션'이 됐다(달러환율 실측 2026-11-02). 토요일 봉은 버린다.
          if (isFutLike(x.symbol)) {
            for (let i = times.length - 1; i >= 0; i--) if (new Date((times[i] + o0(times[i])) * 1000).getUTCDay() === 6) { times.splice(i, 1); closes.splice(i, 1); }
          }
          const days = [...new Set(times.map(dk))];
          if (days.length > 2) {
            const keepFrom = times.findIndex(t => dk(t) === days[days.length - 2]);
            if (keepFrom > 0) trimmedPrev = closes[keepFrom - 1];   // 잘라낸 날의 마지막 값 = 남긴 '어제' 칸의 기준(chartPreviousClose 는 범위 맨 앞 기준이라 틀린다)
            closes.splice(0, keepFrom); times.splice(0, keepFrom);
          }
          // 오늘 봉이 아직 없다(평일) — 마지막 하루만 남겨 '어제'로 쓴다. 이틀을 남긴 채 어제로 보면 그저께 끝 → 어제 시작으로
          //   되돌아가는 사선이 카드를 가로질렀다(지수·금리, 2026-10-23)
          const nowS0 = Date.now() / 1000;
          const wd = new Date((nowS0 + o0(nowS0)) * 1000).getUTCDay();
          if (times.length && dk(nowS0) > dk(times[times.length - 1]) && wd >= 1 && wd <= 5) {
            noToday = true;
            const keepFrom = times.findIndex(t => dk(t) === dk(times[times.length - 1]));
            if (keepFrom > 0) dropLast = closes[keepFrom - 1];   // 잘라낸 날의 마지막 값 = 남긴 하루의 기준(그저께 종가)
            closes.splice(0, keepFrom); times.splice(0, keepFrom);
          }
        }
        // 정규장 시작·종가 봉 — currentTradingPeriod 는 '지금 기준 다음/현재' 세션이라, 장이 끝난 뒤엔
        //   차트의 마지막 날과 날짜가 어긋나 선이 사라졌다. 그래서 하루 중 시각(거래소 현지)만 뽑아 마지막 날에 적용한다.
        const reg = resp?.meta?.currentTradingPeriod?.regular, gmt0 = resp?.meta?.gmtoffset ?? 0, tzName = resp?.meta?.exchangeTimezoneName;
        // 거래소 시차는 **봉마다 그날 값** — gmtoffset 은 '지금' 시차라, 서머타임이 끝난 주엔 지난 금요일 봉이 1시간 어긋나
        //   어제 그래프가 종가 세로선 앞에서 끊겼다(VIX, 사용자 2026-11-02)
        const gmt = (t: number) => (tzName ? tzOffSec(tzName, t) : gmt0);
        const tod = (t: number) => (((t + gmt(t)) % 86400) + 86400) % 86400;   // 거래소 현지 하루 중 초
        const dayOf = (t: number) => Math.floor((t + gmt(t)) / 86400);
        const lastDay = times.length ? dayOf(times[times.length - 1]) : 0;
        // 한국은 야후가 마감을 아직 15:00 으로 준다(실제 15:30 — 2026-10-21 실측). 한국 지수·종목은 15:30 으로 고정하고,
        //   15:30 봉(종가 단일가 체결)까지가 정규장이라 그 봉을 종가로 친다(<= 로).
        const isKrSym = /^\^K[SQ]|\.K[SQ]$/.test(x.symbol);
        const sTod = reg?.start != null ? tod(reg.start) : undefined;
        const eTod = isKrSym ? 15 * 3600 + 30 * 60 + 1 : reg?.end != null ? tod(reg.end) : undefined;
        const inLast = (i: number) => dayOf(times[i]) === lastDay;
        const oi = sTod != null ? times.findIndex((t, i) => inLast(i) && tod(t) >= sTod) : -1;
        // 종가 = 마감 전 마지막 봉(야후 봉 시각은 시작 시각). 마지막 날 정규장이 끝난 뒤에만(마감 직전 봉이 있을 때)
        const lastTod = times.length ? tod(times[times.length - 1]) : 0;
        const ci = eTod != null && eTod > (sTod ?? 0) && lastTod >= eTod - 300
          ? times.map((t, i) => inLast(i) && tod(t) < eTod).lastIndexOf(true) : -1;
        // 기준선은 **차트 자료로** 정한다 — 야후 previousClose 는 미국 프리마켓 동안 그저께 종가로 남아 있다
        //   (2026-10-21 LRCX: previousClose = chartPreviousClose = 272.20(10/17), 실제 어제 10/20 종가 263.45).
        //   오늘 기준 = 어제 구간의 정규장 마지막 봉, 어제 기준 = chartPreviousClose(2d 범위 첫날 직전 종가).
        const metaPc = resp?.meta?.previousClose ?? resp?.meta?.chartPreviousClose;
        const cpc = resp?.meta?.chartPreviousClose;
        // 날짜(뉴욕)가 바뀌는 첫 봉 — 어제와 선을 잇지 않는다
        //   아시아 지수·종목은 한국 날짜로 — 뉴욕 날짜면 아시아 장중(한국 13:00)에 끊긴다
        //   선물(=F)은 거래일이 뉴욕 18:00 에 시작 — 그 시각을 날짜 경계로(UTC+2 로 보면 18:00 ET 가 자정)
        //   달러 인덱스(DX-Y.NYB)도 ICE 선물식 세션(뉴욕 18:00~17:00)이라 선물과 같이 — 자정으로 자르면 월요일 아침엔 일요일 밤
        //   몇 분짜리 칸만 남아 그래프가 비었다(사용자 2026-11-02)
        //   환율(=X)도 — 외환은 뉴욕 일 17:00 개장 ~ 금 17:00, 하루 경계 17:00(서머타임 끝난 지금 UTC+2 자정과 같다). 월요일 아침 달러환율·엔화 그래프가 비었다
        const futLike = /=F$/.test(x.symbol) || x.symbol === "DX-Y.NYB" || /=X$/.test(x.symbol);
        const off = /^\^(K[SQ]|N225|HSI|TWII)|\.(K[SQ]|SS|T|HK)$/.test(x.symbol) ? 9 : futLike ? 2 : -4;   // 아시아 장(한국·일본·홍콩·상해)은 한국 날짜로
        const offS = (t: number) => (off === -4 ? tzOffSec("America/New_York", t) : futLike ? futSessOff(x.symbol ?? "", t) : off * 3600);   // 미국·선물은 그날 실제 시차(EDT/EST)
        const etDay = (t: number) => new Date((t + offS(t)) * 1000).toISOString().slice(0, 10);
        let bi = times.findIndex((t, i) => i > 0 && etDay(t) !== etDay(times[i - 1]));
        // 오늘 봉이 아직 없다(프리장 거래가 드문 종목 — 디지털리얼티·에퀴닉스 등, 지수) — 그대로면 '어제 하루 전체' 축으로 그려져
        //   다른 카드(지금 기준 24시간)와 가로 위치·세로선 자리가 어긋났다(사용자 지적 2026-10-23).
        //   평일이면 남긴 하루(위에서 자름)를 '어제'로 보고 오늘 칸은 비운다 → 같은 24시간 축. (주말엔 그대로 — 금요일 하루 전체)
        if (noToday) bi = times.length;
        // 어제 칸 끝을 **종가 세로선까지** 잇는다 — 야후 분봉이 마감보다 일찍 끝나는 지수(VIX 는 16:00 봉이 끝인데 마감 16:15)는
        //   선이 세로선 앞에서 끊겼다(사용자 2026-11-02 "어제 그래프가 종가까지 이어지지 않아?"). 마지막 값으로 마감 시각에 점 하나.
        if (bi > 0 && sTod != null && eTod != null && eTod > sTod) {
          const lt = times[bi - 1], gap = eTod - tod(lt);
          if (gap >= 60 && gap <= 3600) { times.splice(bi, 0, lt + gap); closes.splice(bi, 0, closes[bi - 1]); bi++; }
        }
        // 어제 구간의 정규장 시작·종가 봉(세로선 — 사용자 요청) + 어제 정규장 종가 = 오늘 기준선
        const inPrev = (i: number) => bi > 0 && i < bi;
        const poi = sTod != null ? times.findIndex((t, i) => inPrev(i) && tod(t) >= sTod) : -1;
        const pci = eTod != null && eTod > (sTod ?? 0) ? times.map((t, i) => inPrev(i) && tod(t) < eTod).lastIndexOf(true) : -1;
        const pc = pci >= 0 ? closes[pci] : metaPc;
        // 가로축 — 어제 50%·오늘 50% 고정, 각 칸 안은 시간 축(사용자 요청: 봉 개수로 나누면 어제가 78% 를 차지했다).
        //   하루 안 시각은 날짜 경계(off)로 민 시각 — 미국 주식 04:00~20:00, 한국 09:00~15:30, 선물 18:00~17:00
        const todS = (t: number) => (((t + offS(t)) % 86400) + 86400) % 86400;
        const span = bi > 0 ? times.slice(0, bi) : times;   // 어제(완결된 하루)의 시각 폭을 기준으로
        // 미국 주식·ETF 는 04:00~20:00(뉴욕) 고정 — 자료로 정하면 프리·애프터 거래가 드문 종목(에퀴닉스는 09:30~19:45)만
        //   축이 좁아져 다른 카드와 세로선 자리가 어긋났다(사용자 지적 2026-10-23). 지수·선물·아시아는 자료대로.
        const usEq = off === -4 && /^[A-Z][A-Z.-]{0,5}$/.test(x.symbol);
        let lo = usEq ? 4 * 3600 : Math.min(...span.map(todS), ...times.slice(Math.max(0, bi)).map(todS));
        let hi = usEq ? 20 * 3600 : Math.max(...span.map(todS), ...times.slice(Math.max(0, bi)).map(todS));
        // 미국 지수·금리·VIX·MOVE 처럼 정규장 동안만 값이 있는 지수 — 자료 폭 = 장 시간이라 시가·종가 세로선이 칸 양 끝에 붙어
        //   안 보였다(사용자 2026-11-02 "미국채, vix, move 도"). 앞뒤로 30분씩 여유를 둬 선이 칸 안에 선다.
        if (off === -4 && !usEq && reg?.start != null && sTod != null && eTod != null && eTod > sTod) {
          lo = Math.min(lo, todS(reg.start) - 1800);
          hi = Math.max(hi, todS(reg.start - sTod + eTod) + 1800);
        }
        const fr = (t: number) => (hi > lo ? (todS(t) - lo) / (hi - lo) : 0);
        const nowS = Date.now() / 1000;
        const lastIsToday = times.length > 0 && etDay(nowS) === etDay(times[times.length - 1]);
        const fNow = times.length && (noToday || lastIsToday) ? Math.min(1, Math.max(0, fr(nowS))) : 1;
        // 세로선 — 위치는 거래소 시간표(regular 시작·마감의 하루 중 시각), 봉 번호와 무관. 그릴지: 오늘 = 개장 뒤 봉이 있고 시각이 지났는지,
        //   지난 날 = 그날 정규장 봉이 있었는지. 프리장 없는 지수도(개장 봉이 첫 봉) 이제 시작선이 선다.
        let sess: SessionMarks | undefined;
        if (reg?.start != null && sTod != null) {
          const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
          const hasClose = eTod != null && eTod > sTod;
          sess = {
            open: clamp01(fr(reg.start)), close: hasClose ? clamp01(fr(reg.start - sTod + eTod!)) : undefined,
            todayOpen: !noToday && oi >= 0 && (!lastIsToday || tod(nowS) >= sTod),
            todayClose: !noToday && hasClose && oi >= 0 && (lastIsToday ? tod(nowS) >= eTod! : lastTod >= eTod! - 300),
            prevOpen: poi >= 0, prevClose: hasClose && pci >= 0,
          };
        }
        // 지수·원자재 선물(=F) — CME 세션 = 뉴욕 18:00 시작 ~ 다음 날 17:00 마감. 날짜 경계(off=2)로 자른 하루가 곧 한 세션이라
        //   세로선은 세션 시작(칸 맨 앞)·직전 세션 마감(어제 칸 마지막 봉 끝), 기준선 = 직전 세션 마감가 = 카드 %(토스 basePrice) 기준.
        //   예전엔 야후 regular(주식 정규장 시각)로 그어 선도 기준선도 카드 %와 안 맞았다(사용자 2026-11-02).
        let prevCloseBase = pc;
        if (futLike && bi > 0 && !noToday) {
          prevCloseBase = closes[bi - 1];
          const step = hi > lo ? 300 / (hi - lo) : 0;
          sess = { open: 0, close: Math.min(1, fr(times[bi - 1]) + step),
            todayOpen: true, todayClose: !lastIsToday, prevOpen: false, prevClose: true };
        }
        out.set(x.symbol, rollDay({
          closes, openIdx: oi > 0 && !noToday ? oi : undefined, closeIdx: ci > 0 && !noToday ? ci : undefined, prevClose: prevCloseBase && prevCloseBase > 0 ? prevCloseBase : undefined,
          breakIdx: bi > 0 ? bi : undefined, prevBase: noToday ? dropLast : bi > 0 ? (trimmedPrev ?? (cpc && cpc > 0 ? cpc : undefined)) : undefined,
          // 미국 주식 — 오늘 정규장이 끝났으면 그 종가(카드 % 기준, 토스식)를 점선으로 오늘 종가 세로선부터(토스 빌더와 같은 규칙)
          nextBase: usEq && !noToday && ci > 0 && sess?.todayClose ? closes[ci] : undefined,
          prevOpenIdx: poi > 0 ? poi : undefined, prevCloseIdx: pci > 0 ? pci : undefined,
        }, times.map(fr), bi > 0 ? bi : 0, fNow, sess));
      }
    } catch { /* 이 묶음은 3개월 차트로 */ }
  }));
  for (const [k, v] of out) sparkLastGood.set(k, v);
  return out;
}
const sparkLastGood = new Map<string, DaySpark>();   // 묶음 실패 때 대신 쓸 지난번 성공분(종목별)

// ─── 한국 종목·ETF 24시간(당일) 차트 — 토스 10분봉 ─────────────
//   토스 c-chart 분봉은 NXT 프리(08:00)~애프터(20:00)까지 들어 있고 봉마다 base(= 어제 종가)가 붙는다.
//   종목당 1콜이라 화면에 보이는 카드만 부른다(KrDaySparkline). openIdx = 09:00 KRX 정규장 첫 봉.
export type KrDayCandles = DaySeries;   // 5분봉 어제+오늘   // xs = 08:00~20:00 시간 축 위치(0~1)
export async function fetchKrDayCandles(code: string): Promise<KrDayCandles | null> {
  try {
    // 5분봉 이틀(어제+오늘 = 288개) — 1콜. 어제 하루를 왼쪽 절반에 이어 붙인다(buildTwoDaySeries)
    const cs = await fetchTossMinuteBars(`kr-s/A${code}`, 1);
    // 이틀 내내 체결 0(거래정지 등) — 토스는 빈 봉을 채워 보낸다. 24시간 대신 3개월 그래프로(정지 책갈피는 시장경보 목록이 단다)
    if (cs.length && !cs.some(c => (c.volume ?? 1) > 0)) return { closes: [], halted: true };
    // NXT 거래가 없는 종목(ETF·NXT 미상장)은 정규장 축 — 체결 봉이 09:00~15:30 밖에 하나도 없으면
    const ext = cs.some(c => (c.volume ?? 1) > 0 && (c.dt.slice(11, 16) < "09:00" || c.dt.slice(11, 16) > "15:35"));
    return cs.length ? buildTwoDaySeries(cs, true, ext ? undefined : KR_REGULAR_AXIS) : null;
  } catch { return null; }
}

// 토스 원달러 환율 — base(당일 09:00 고시 기준가) + close(실시간 현재가).
//   Yahoo/yasun forex(KRW=X)는 기준점을 새벽 FX 롤오버(~02시 KST)로 리셋해 변동률이 ~0%로 어긋남.
//   토스는 '어제 종가' 기준이라 토스 환율 페이지 표시값(-1.x%)과 일치.
export async function fetchTossExchangeRate(): Promise<UsIndex | null> {
  const url = "https://wts-info-api.tossinvest.com/api/v1/product/exchange-rate?buyCurrency=USD&sellCurrency=KRW";
  try {
    const resp = await fetchProxied(url);
    if (!resp.ok) return null;
    const data = await resp.json() as { result?: { base?: number; close?: number } };
    const r = data.result;
    if (!r || typeof r.close !== "number" || typeof r.base !== "number" || r.base <= 0) return null;
    const price = r.close, base = r.base;
    const diff = price - base;
    return {
      symbol: "KRW=X", name: "USD/KRW",
      price, prev: base, prevClose: base,
      diff, pct: (diff / base) * 100, currency: "KRW",
      tradeDate: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10),
      marketState: "",
    };
  } catch {
    return null;
  }
}

// 다수 심볼 한꺼번에 — 병렬 fetch.
// 정책: 현재가 = 토스(가능하면), 차트·정규장 마감가(regularPrice/마감 책갈피) = Yahoo.
//   - Yahoo 를 모든 심볼에 대해 받아 베이스로 사용 (regularPrice/marketState/prevClose 확보)
//   - 토스로 값 받는 심볼은 price/pct 만 토스로 덮고 marketState="" (토스값이 메인),
//     regularPrice/regularPct 는 Yahoo 값 유지 → 장 마감 후 "마감가 책갈피" 표시 가능
//   - 토스 실패 시 Yahoo 전체 entry 가 그대로 남아 자동 fallback
// 라우팅: .KS 6자리(KODEX 등)·KOSPI/KOSDAQ/필반·미국지수/선물·미국ETF → 토스 현재가
// 일본 등 해외 종목 시세 — 네이버 해외주식 polling(여러 종목 1콜, 사용자 2026-11-04 "m.stock.naver.com worldstock").
//   도쿄 15분 지연 — 야후·TradingView(비로그인) 20분보다 빠르고, marketStatus(OPEN/CLOSE)·체결 시각(localTradedAt)을 직접 준다.
//   (토스는 일본 종목이 없고, 한국투자 해외 현재가도 장 초반 거래량 0 = 지연. 실측 2026-11-04 09:12~09:18)
//   polling.finance.naver.com 은 프록시 허용 목록에 이미 있다. 코드는 로이터 코드(285A.T·8035.T) 그대로.
export interface NaverWorldQuote { code: string; name: string; price: number; prev: number; pct: number; tradedAt: number; open: boolean; date: string }
export async function fetchNaverWorld(codes: string[], kind: "stock" | "index" = "stock"): Promise<Map<string, NaverWorldQuote>> {
  const out = new Map<string, NaverWorldQuote>();
  const num = (v: unknown) => Number(String(v ?? "").replace(/,/g, ""));
  for (let i = 0; i < codes.length; i += 20) {
    const chunk = codes.slice(i, i + 20);
    try {
      const r = await fetchProxied(`https://polling.finance.naver.com/api/realtime/worldstock/${kind}/${chunk.map(encodeURIComponent).join(",")}`);
      if (!r.ok) continue;
      const j = await r.json() as { datas?: { reutersCode?: string; stockName?: string; indexName?: string; closePrice?: string; compareToPreviousClosePrice?: string; fluctuationsRatio?: string; localTradedAt?: string; marketStatus?: string }[] };
      for (const d of j.datas ?? []) {
        const price = num(d.closePrice), chg = num(d.compareToPreviousClosePrice);
        if (!d.reutersCode || !(price > 0)) continue;
        const ms = d.localTradedAt ? Date.parse(d.localTradedAt) : NaN;
        out.set(d.reutersCode, {
          code: d.reutersCode, name: d.stockName ?? d.indexName ?? d.reutersCode, price, prev: price - chg, pct: num(d.fluctuationsRatio),
          tradedAt: Number.isFinite(ms) ? Math.floor(ms / 1000) : 0, open: d.marketStatus === "OPEN",
          date: (d.localTradedAt ?? "").slice(0, 10),   // 현지 날짜(+09:00 등 현지 오프셋이 붙어 온다)
        });
      }
    } catch { /* 한 묶음 실패는 야후 값으로 */ }
  }
  return out;
}
const isNaverWorldSym = (s: string) => /^[0-9A-Z]{4}\.T$/.test(s);   // 도쿄 상장(8035.T·285A.T) — 다른 거래소는 아직 야후
// 지수 — 야후 심볼 → 네이버 로이터 코드(사용자 2026-11-04 "닛케이도 네이버로", 15분 지연·장 상태 포함)
const NAVER_WORLD_INDEX: Record<string, string> = { "^N225": ".N225" };

export async function fetchYahooBatch(
  pairs: { symbol: string; name: string }[]
): Promise<Map<string, UsIndex>> {
  // 신형 ETF 는 영숫자 코드(예: 0190C0) — 숫자 6자리로 좁히면 Toss 경로에서 누락됨
  const ksRegex = /^([\dA-Za-z]{6})\.KS$/;
  const ksItems = pairs.filter(p => ksRegex.test(p.symbol));
  const tossUsItems = pairs
    .filter(p => TOSS_US_STOCK_CODE[p.symbol])
    .map(p => ({ ...p, code: TOSS_US_STOCK_CODE[p.symbol] }));
  const investItems = pairs.filter(p => isCnbcIndex(p.symbol));
  const cnnFg = pairs.find(p => p.symbol === CNN_FG_SYMBOL);
  const hySp = pairs.find(p => p.symbol === HY_SPREAD_SYMBOL);
  const jpItems = pairs.filter(p => isNaverWorldSym(p.symbol));
  const jpIdxItems = pairs.filter(p => NAVER_WORLD_INDEX[p.symbol]);

  const jpPromise = jpItems.length ? fetchNaverWorld(jpItems.map(p => p.symbol)).catch(() => new Map<string, NaverWorldQuote>()) : Promise.resolve(new Map<string, NaverWorldQuote>());
  const jpIdxPromise = jpIdxItems.length ? fetchNaverWorld(jpIdxItems.map(p => NAVER_WORLD_INDEX[p.symbol]), "index").catch(() => new Map<string, NaverWorldQuote>()) : Promise.resolve(new Map<string, NaverWorldQuote>());
  const [ksMap, overviewMap, usMap, investResults, yahooResults, cnnFgIdx, sinaMetals, memPrices, hySpIdx] = await Promise.all([
    ksItems.length > 0
      ? fetchTossPrices(ksItems.map(p => ksRegex.exec(p.symbol)![1]))
          .then(prices => {
            const out = new Map<string, UsIndex>();
            const metaByCode = new Map(
              ksItems.map(p => [ksRegex.exec(p.symbol)![1], p])
            );
            for (const tp of prices) {
              const m = metaByCode.get(tp.ticker);
              if (!m) continue;
              const diff = tp.price - tp.base;
              const pct = tp.base > 0 ? (diff / tp.base) * 100 : 0;
              out.set(m.symbol, {
                symbol: m.symbol, name: m.name,
                price: tp.price, prev: tp.base, prevClose: tp.prevClose,
                diff, pct, currency: "KRW",
                tradeDate: tp.trade_date, freshTime: isoToUnixSec(tp.trade_dt),
                regularMarketTime: isoToUnixSec(tp.trade_dt),
                singlePrice: tp.singlePrice,
                marketState: "",
              });
            }
            return out;
          })
          .catch(() => new Map<string, UsIndex>())
      : Promise.resolve(new Map<string, UsIndex>()),
    // 토스 overview 1콜 — 지수/환율/금리/원자재/BTC 일괄 (기존 인덱스 14콜 + FX 대체)
    fetchTossOverview(),
    fetchTossUsIndexMap(tossUsItems),
    Promise.all(investItems.map(p => fetchCnbcIndexPrice(p.symbol, p.name))),
    // 모든 심볼 Yahoo 베이스 — v7 배치(~2콜). marketState/prevClose + 토스 실패 시 fallback
    fetchYahooBatchQuote(pairs.filter(p => p.symbol !== CNN_FG_SYMBOL && p.symbol !== HY_SPREAD_SYMBOL && !isSinaMetal(p.symbol) && !isMemPrice(p.symbol))),   // 가상 심볼 — 야후엔 없다
    cnnFg ? fetchCnnFgIndex(cnnFg.name) : Promise.resolve(null),
    fetchSinaMetals(pairs),
    fetchMemPrices(pairs),
    hySp ? fetchHySpreadIndex(hySp.name) : Promise.resolve(null),
  ]);

  // 1) Yahoo 결과를 베이스로
  const merged = new Map<string, UsIndex>();
  for (const r of yahooResults) {
    if (r) merged.set(r.symbol, r);
  }

  // 2) 토스 현재가로 price/pct 덮어쓰되 Yahoo 의 regularPrice/regularPct 는 유지 (마감 책갈피용)
  const applyToss = (sym: string, t: UsIndex) => {
    const y = merged.get(sym);
    if (!y) { merged.set(sym, t); return; }   // Yahoo 없으면 토스 단독
    merged.set(sym, {
      ...y,                        // regularPrice/regularPct/postPrice 유지 (마감 책갈피용)
      price: t.price,              // 현재가 = 토스
      prev: t.prev,
      prevClose: t.prevClose,      // 기준 종가도 토스 base → 변동률이 토스와 동일 (현재가 vs 토스 base)
      diff: t.diff,
      pct: t.pct,
      // 토스가 마감 책갈피값을 주면(미국 종목=원화) Yahoo 달러값 대신 토스값 사용 → 통화 일관.
      //   안 주면(한국 종목 등) Yahoo 정규 종가 유지.
      regularPrice: t.regularPrice ?? y.regularPrice,
      regularPct: t.regularPct ?? y.regularPct,
      postPrice: t.postPrice ?? y.postPrice,
      currency: t.currency ?? y.currency,
      priceUsd: t.priceUsd ?? y.priceUsd,   // 달러 보조표기값 유지
      regularPriceUsd: t.regularPriceUsd ?? y.regularPriceUsd,
      tradeDate: t.tradeDate || y.tradeDate,
      freshTime: t.freshTime ?? y.freshTime,   // 토스가 메인값 → 토스 체결시각이 실제 갱신 기준
      singlePrice: t.singlePrice,
      marketState: "",             // 빈값 → 카드가 토스 현재가를 메인으로 표시
      sparkline: t.sparkline ?? y.sparkline,   // 토스 mini-chart 시계열 (^US2Y sparkline 폴백)
    });
  };
  // 한국(.KS) — 야후가 **옛날** 값을 주면(코스닥 종목을 .KS 로 물으면 옛 상장 기록이 온다 — 로보티즈 '807일 전 마감'·
  //   책갈피 22,400원 사고) 야후의 마감가·마감 시각을 버리고 토스만 쓴다. 같은 날이면 예전처럼 마감 책갈피용으로 유지.
  for (const [sym, t] of ksMap) {
    const y = merged.get(sym);
    // '다른 날' = **일주일 넘게** 차이(옛 상장 기록). 개장 전엔 야후가 하루 전 값인 게 정상이라 그걸 버리면
    //   마감 등락률이 사라진다(08:30 ETF·무체결 종목 % 공란 — 2026-10-06 실측).
    const daysApart = (a?: string, b?: string) => a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000 : 0;
    if (y && t.tradeDate && (!y.tradeDate || daysApart(y.tradeDate, t.tradeDate) > 7)) {
      merged.set(sym, { ...y, regularPrice: undefined, regularPct: undefined, postPrice: undefined, regularMarketTime: t.regularMarketTime });
    }
    applyToss(sym, t);
  }
  for (const [sym, t] of overviewMap) applyToss(sym, t);   // 지수/환율/금리/원자재/BTC (overview 1콜)
  for (const [sym, t] of usMap) applyToss(sym, t);
  // 미국 종목·ETF 오버나잇 — 토스 base 가 '오늘 정규 종가' 로 바뀐 구간이라, 야후의 오늘 정규장 등락률로 어제 종가를 되짚어
  //   큰 숫자를 계속 '어제 종가 대비 누적' 으로 둔다(애프터와 이어지게). 프리마켓(04:00 ET~)부터는 토스 base 그대로.
  if (isUsOvernightNow()) {
    for (const sym of usMap.keys()) {
      const m = merged.get(sym);
      if (!m || !(m.regularPrice && m.regularPrice > 0) || m.regularPct == null) continue;
      const yClose = m.regularPrice / (1 + m.regularPct / 100);
      if (!(yClose > 0)) continue;
      merged.set(sym, { ...m, prev: yClose, prevClose: yClose, diff: m.price - yClose, pct: (m.price / yClose - 1) * 100 });
    }
  }
  for (const r of investResults) { if (r) applyToss(r.symbol, r); }
  if (cnnFgIdx) applyToss(cnnFgIdx.symbol, cnnFgIdx);
  if (hySpIdx) applyToss(hySpIdx.symbol, hySpIdx);
  for (const m of sinaMetals) applyToss(m.symbol, m);
  for (const m of memPrices) applyToss(m.symbol, m);
  // 도쿄 상장 — 네이버(15분 지연, 장 상태 포함)로 현재가·등락률·체결 시각을 덮는다. 오늘 체결이 아직 없으면 체결 시각이 지난 거래일이라
  //   카드 흐림(정체 판정)이 그대로 걸린다(야후 20분 지연·휴장 다음 날 09시에 지난 값이 밝게 뜨던 문제, 2026-11-04)
  const jpMap = await jpPromise, jpIdxMap = await jpIdxPromise;
  for (const p of [...jpItems, ...jpIdxItems]) {
    const n = jpMap.get(p.symbol) ?? jpIdxMap.get(NAVER_WORLD_INDEX[p.symbol] ?? "");
    if (!n) continue;
    applyToss(p.symbol, {
      symbol: p.symbol, name: p.name, price: n.price, prev: n.prev, prevClose: n.prev, diff: n.price - n.prev, pct: n.pct,
      currency: NAVER_WORLD_INDEX[p.symbol] ? undefined : "JPY", tradeDate: n.date, freshTime: n.tradedAt || undefined, regularMarketTime: n.tradedAt || undefined, marketState: "",
    });
  }

  return merged;
}

// 헤더용 핵심 6종 (deprecated: UsMarketTab 으로 통합 가능하지만 헤더 바에서도 사용)
export async function fetchUsIndices(): Promise<UsIndex[]> {
  const list: { symbol: string; name: string }[] = [
    { symbol: "^GSPC", name: "S&P 500" },
    { symbol: "^IXIC", name: "NASDAQ" },
    { symbol: "^DJI",  name: "DOW" },
    { symbol: "^KS11", name: "KOSPI" },
    { symbol: "KRW=X", name: "USD/KRW" },
    { symbol: "^VIX",  name: "VIX" },
  ];
  const map = await fetchYahooBatch(list);
  return Array.from(map.values());
}

// 네이버 금융 HTML 파싱 — 섹터 + 컨센서스 + 기업개요
// 단일 페이지 fetch 후 모두 추출 (네트워크 1회)
export interface NaverInfo {
  sector: string;
  consensus: Consensus | null;
  description?: string[];   // #summary_info p 들 — 사업·제품·전략 짧은 문장 (출처: 에프앤가이드)
}

// ★ 2026-09-12: finance.naver.com/item/main.naver 가 Next.js SPA("Npay 증권")로 바뀌어
//   HTML 에 목표주가·업종·기업개요가 아예 없어졌다(자금동향이 옮겨간 것과 같은 개편).
//   그래서 스크래핑을 버리고 m.stock JSON 으로 갈아탔다.
//     · 컨센서스 → integration.consensusInfo (recommMean, priceTargetMean)
//     · 섹터     → integration.industryCode → 업종 API 의 groupInfo.name
//   기업개요(description)는 새 API 에 대응하는 필드가 없어 당분간 안 온다(옵셔널이라 화면은 그냥 숨는다).

// 업종코드 → 업종명. 코드가 수십 개뿐이고 사실상 안 변해서 영구 캐시한다
// (종목마다 부르면 200종목에 200콜이 되지만, 코드 단위로 모으면 수십 콜이 전부다).
const INDUSTRY_NAME_CACHE_KEY = "kr_industry_name_cache";
function loadIndustryNames(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(INDUSTRY_NAME_CACHE_KEY) ?? "{}") as Record<string, string>; }
  catch { return {}; }
}
const industryNameInflight = new Map<string, Promise<string>>();
async function fetchIndustryName(code: string): Promise<string> {
  if (!code) return "";
  const cached = loadIndustryNames()[code];
  if (cached != null) return cached;
  const running = industryNameInflight.get(code);
  if (running) return running;   // 같은 업종 종목이 한꺼번에 뜨면 콜이 겹친다
  const job = (async () => {
    try {
      // pageSize=1 — 필요한 건 groupInfo.name 뿐인데 기본값은 20종목을 통째로 준다(27KB → 2KB).
      const resp = await fetchProxied(`https://m.stock.naver.com/api/stocks/industry/${code}?pageSize=1`);
      if (!resp.ok) return "";
      const d = await resp.json() as { groupInfo?: { name?: string } };
      const name = d.groupInfo?.name ?? "";
      if (name) {
        try {
          const c = loadIndustryNames();
          c[code] = name;
          localStorage.setItem(INDUSTRY_NAME_CACHE_KEY, JSON.stringify(c));
        } catch { /* 용량 초과 등 — 캐시는 최적화일 뿐 */ }
      }
      return name;
    } catch { return ""; }
    finally { industryNameInflight.delete(code); }
  })();
  industryNameInflight.set(code, job);
  return job;
}

interface NaverIntegrationRaw {
  industryCode?: string | number;
  consensusInfo?: { recommMean?: string; priceTargetMean?: string };
}

export async function fetchNaverInfo(ticker: string): Promise<NaverInfo> {
  const empty: NaverInfo = { sector: "", consensus: null };
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return empty;
  try {
    const resp = await fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/integration`);
    if (!resp.ok) return empty;
    const d = await resp.json() as NaverIntegrationRaw;

    let consensus: Consensus | null = null;
    const ci = d.consensusInfo;
    if (ci) {
      const target = Number(String(ci.priceTargetMean ?? "").replace(/,/g, ""));
      const score = Number(ci.recommMean);
      consensus = {
        target: target > 0 ? target : undefined,
        score: Number.isFinite(score) && score > 0 ? score : undefined,
        opinion: opinionFromScore(score),
      };
    }
    const sector = await fetchIndustryName(String(d.industryCode ?? ""));
    if (sector) saveSector(ticker, sector);
    return { sector, consensus };
  } catch {
    return empty;
  }
}

// 카드용 경량 종목정보 — 섹터 + 컨센서스만.
//  HTML 스크래핑을 쓰던 시절엔 종목당 ~199KB 라 별도 경량 경로가 필요했다. 지금은 본체도
//  같은 JSON(~9KB)을 타므로 그대로 위임한다. 호출처가 많아 이름만 남겨 둔다.
const SECTOR_CACHE_KEY = "kr_sector_cache";
function loadSectorCache(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(SECTOR_CACHE_KEY) ?? "{}") as Record<string, string>; }
  catch { return {}; }
}
function saveSector(ticker: string, sector: string): void {
  if (!sector) return;
  try {
    const c = loadSectorCache();
    if (c[ticker] === sector) return;
    c[ticker] = sector;
    localStorage.setItem(SECTOR_CACHE_KEY, JSON.stringify(c));
  } catch { /* 용량 초과 등 — 캐시는 최적화일 뿐이라 무시 */ }
}

// recommMean(1~5) → 네이버 표기와 같은 투자의견 라벨.
// integration JSON 은 점수만 주고 원문 라벨을 안 줘서 점수대로 환산한다.
function opinionFromScore(score: number): string | undefined {
  if (!Number.isFinite(score) || score <= 0) return undefined;
  if (score >= 4.5) return "적극매수";
  if (score >= 3.5) return "매수";
  if (score >= 2.5) return "중립";
  if (score >= 1.5) return "매도";
  return "적극매도";
}

export const fetchNaverInfoLight = fetchNaverInfo;

// ─── 종목 뉴스 — 네이버 모바일 증권 (m.stock.naver) ───
export interface NaverNews {
  id: string;
  title: string;
  press: string;        // 언론사
  datetime: string;     // YYYYMMDDHHmm (KST)
  url: string;          // 기사 링크
  image?: string;       // 썸네일
}

// HTML 엔티티(&quot; 등) 디코딩
function decodeHtmlEntities(s: string): string {
  if (!s || !/&/.test(s)) return s;
  try {
    return new DOMParser().parseFromString(s, "text/html").body.textContent || s;
  } catch {
    return s;
  }
}

export async function fetchNaverNews(ticker: string, size = 10): Promise<NaverNews[]> {
  const target = `https://m.stock.naver.com/api/news/stock/${ticker}?pageSize=${size}&page=1`;
  try {
    const resp = await fetchProxied(target);
    if (!resp.ok) return [];
    const groups = await resp.json() as Array<{ items?: Array<{
      officeId?: string; articleId?: string; officeName?: string;
      datetime?: string; title?: string; titleFull?: string;
      imageOriginLink?: string; mobileNewsUrl?: string;
    }> }>;
    const seen = new Set<string>();
    const out: NaverNews[] = [];
    for (const g of groups ?? []) {
      for (const it of g.items ?? []) {
        if (!it.title || !it.officeId || !it.articleId) continue;
        const id = `${it.officeId}-${it.articleId}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          id,
          title: decodeHtmlEntities(it.titleFull || it.title),
          press: it.officeName ?? "",
          datetime: it.datetime ?? "",
          url: it.mobileNewsUrl
            || `https://n.news.naver.com/mnews/article/${it.officeId}/${it.articleId}`,
          image: it.imageOriginLink,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

// ─── 종목 검색 — 네이버 자동완성 (KOR 6자리만) ───
export interface SearchResult {
  ticker: string;
  name: string;
  market: string;          // KOSPI / KOSDAQ
}

interface NaverACItem {
  code?: string;
  name?: string;
  typeCode?: string;
  nationCode?: string;
  category?: string;
}
interface NaverACResp {
  result?: { items?: NaverACItem[] };
}

// ─── 토스 자동완성 — 자음 검색 + 부분 매칭 지원 (네이버보다 유연) ─────────
// 응답 구조가 토스 내부 변경에 민감하므로 다양한 shape 를 방어적으로 파싱.
interface TossACProduct {
  productCode?: string;            // "A005930"
  ticker?: string;                 // 일부 응답에서 직접 노출
  code?: string;
  symbol?: string;
  productName?: string;            // "삼성전자" (토스 실제 응답)
  name?: string;
  korName?: string;
  fullName?: string;
  keyword?: string;                // autocomplete 추천 키워드
  type?: string;                   // "DOMESTIC_STOCK" 등
  productType?: string;
  exchange?: string;               // KOSPI / KOSDAQ
  marketType?: string;
  market?: string;                 // "KSP" | "KSQ" 등 (토스 단축 표기)
  nationCode?: string;             // "KOR"
  countryCode?: string;
}

// 토스 단축 market 코드 → 표준 라벨
const TOSS_MARKET_LABEL: Record<string, string> = {
  KSP: "KOSPI", KSQ: "KOSDAQ", KNX: "KONEX",
  NYS: "NYSE", NSQ: "NASDAQ", NAS: "NASDAQ", AMX: "AMEX", AMS: "AMEX",
};
const KR_MARKETS = new Set(["KSP", "KSQ", "KNX", "KOSPI", "KOSDAQ", "KONEX"]);
const US_MARKETS = new Set(["NYS", "NSQ", "NAS", "AMX", "AMS", "NYSE", "NASDAQ", "AMEX"]);
// 응답을 재귀 탐색해 종목 정보를 가진 객체들을 평탄화 수집.
// 토스 실제 응답: result[].data.items[] 안에 productCode/productName/symbol/market(KSP|KSQ).
function extractTossProducts(node: unknown, acc: TossACProduct[] = []): TossACProduct[] {
  if (!node || typeof node !== "object") return acc;
  if (Array.isArray(node)) {
    for (const v of node) extractTossProducts(v, acc);
    return acc;
  }
  const o = node as Record<string, unknown>;
  // 종목 객체 인식 — productCode 또는 symbol 이 있고 productName 또는 name 있음
  const hasCode = ["productCode", "code", "ticker", "symbol"].some(k => typeof o[k] === "string");
  const hasName = ["productName", "name", "korName", "fullName", "keyword"].some(k => typeof o[k] === "string");
  if (hasCode && hasName) {
    acc.push(o as TossACProduct);
    return acc;  // 종목 객체 내부엔 더 들어갈 필요 X (중복 방지)
  }
  // 하위 객체도 탐색 (result/data/items/sections 등)
  for (const v of Object.values(o)) extractTossProducts(v, acc);
  return acc;
}

export async function searchTossAutoComplete(
  query: string, limit = 30
): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  // 토스 검색 endpoint (실제 토스 웹 사용 형식 그대로)
  const url = "https://wts-info-api.tossinvest.com/api/v3/search-all/wts-auto-complete";
  const body = JSON.stringify({
    query: q,
    sections: [
      { type: "PRODUCT", option: { addIntegratedSearchResult: true } },
    ],
  });
  try {
    const resp = await fetchProxied(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!resp.ok) return [];
    const json = await resp.json() as unknown;
    const products = extractTossProducts(json);
    const out: SearchResult[] = [];
    const seen = new Set<string>();
    for (const it of products) {
      const productCode = (it.productCode ?? "").trim();   // KR: A005930 / US: US20100629001
      const symbol = (it.symbol ?? it.ticker ?? it.code ?? "").trim();
      const rawMarket = (it.market ?? it.exchange ?? it.marketType ?? "").toString();
      const name = (it.productName ?? it.korName ?? it.name ?? it.fullName ?? it.keyword ?? "").trim();
      let ticker = "";
      const isKr = KR_MARKETS.has(rawMarket) || (!rawMarket && /^A?[\dA-Za-z]{6}$/.test(productCode || symbol));
      if (isKr) {
        // 한국 종목·ETF — A005930 → 005930 (신형 영숫자 코드 "0192L0" 포함)
        ticker = (productCode.replace(/^A/, "") || symbol).trim();
        if (!/^[\dA-Za-z]{6}$/.test(ticker)) continue;
      } else if (US_MARKETS.has(rawMarket) || /^(US|NAS|NSQ|NYS|AMX)/.test(productCode)) {
        // 미국 등 해외 — symbol 이 ticker. 토스 내부코드(productCode) 기억 → 링크용.
        ticker = symbol;
        if (!/^[A-Za-z][A-Za-z.]{0,9}$/.test(ticker)) continue;   // 알파벳 티커만 (TSLA, BRK.B)
        // 한글 정식명이 없으면 토스가 티커를 이름으로 줌(예: VNQ) — 그대로 노출(이름=티커도 허용).
        //  (예전엔 name===ticker 를 레버리지 ETF로 보고 제외했으나 VNQ 같은 정상 ETF까지 누락돼 제거)
        if (productCode) rememberTossCode(ticker, productCode);
      } else {
        continue;   // 알 수 없는 시장 제외
      }
      if (!name || seen.has(ticker)) continue;
      seen.add(ticker);
      out.push({
        ticker, name,
        market: TOSS_MARKET_LABEL[rawMarket] ?? rawMarket ?? "",
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchNaverAutoComplete(
  query: string, limit = 20
): Promise<SearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://m.stock.naver.com/front-api/search/autoComplete`
            + `?query=${encodeURIComponent(q)}&target=stock`;
  try {
    const resp = await fetchProxied(url);
    if (!resp.ok) return [];
    const json = (await resp.json()) as NaverACResp;
    const items = json.result?.items ?? [];
    const out: SearchResult[] = [];
    for (const it of items) {
      const code = (it.code ?? "").trim();
      // 한국 종목·ETF — 6자리 숫자 또는 영숫자(신형 KRX 코드).
      if (!/^[\dA-Za-z]{6}$/.test(code)) continue;
      if (it.nationCode && it.nationCode !== "KOR") continue;
      out.push({
        ticker: code,
        name: it.name ?? code,
        market: it.typeCode || "KOSPI",
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

// ─── 네이버 금융 테마 검색 ─────────────────────────────
// 키워드(예: "mlcc") → 매칭되는 테마(예: "MLCC(적층세라믹콘덴서)") → 구성 종목 리스트.
// 토스 카테고리 API 는 인증 필수라 정적 앱에서 못 씀. 네이버 테마 페이지는 공개 + 프록시 화이트리스트 포함.

export interface NaverTheme { no: number; name: string }
export interface NaverThemeMatch { theme: NaverTheme; stocks: SearchResult[] }

const THEME_LIST_CACHE_KEY = "naver_theme_list_v1";
const THEME_LIST_TS_KEY = "naver_theme_list_ts";
const THEME_LIST_TTL_MS = 24 * 60 * 60 * 1000;   // 24h

// HTML charset 견고 디코드 — 일부 공용 프록시가 Content-Type charset 을 누락하므로
// ①Content-Type → ②HTML <meta charset> 스니핑 → ③기본 UTF-8 순으로 결정.
// (네이버 금융이 EUC-KR→UTF-8 전환 → 프록시가 charset 누락 시 euc-kr 폴백하면 깨짐)
export function decodeHtmlBuf(buf: ArrayBuffer, contentType: string): string {
  let charset = /charset=([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase() || "";
  if (!charset) {
    const head = new TextDecoder("latin1").decode(buf.slice(0, 2048));
    charset = /charset=["']?([\w-]+)/i.exec(head)?.[1]?.toLowerCase() || "utf-8";
  }
  try { return new TextDecoder(charset).decode(buf); }
  catch { return new TextDecoder("utf-8").decode(buf); }
}

// ★ 2026-09-12: finance.naver.com/sise/sise_group.naver 가 SPA 로 바뀌어 HTML 에 테마가 없다.
//   m.stock JSON 으로 갈아탔다 — 목록/상세 모두 같은 계열이고 등락률까지 준다.

// 전체 테마 목록 — 첫 로드 시 1회, 24h 캐시
interface NaverThemeGroupRaw { no?: number; name?: string }
async function loadNaverThemeList(): Promise<NaverTheme[]> {
  try {
    const ts = Number(localStorage.getItem(THEME_LIST_TS_KEY) ?? "0");
    if (Date.now() - ts < THEME_LIST_TTL_MS) {
      const raw = localStorage.getItem(THEME_LIST_CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as NaverTheme[];
        if (cached.length > 0) return cached;
      }
    }
  } catch { /* noop */ }
  // pageSize 100 × 3p = 300 > 전체(266). totalCount 로 끊는다.
  const themes: NaverTheme[] = [];
  const seen = new Set<number>();
  for (let page = 1; page <= 5; page++) {
    try {
      const resp = await fetchProxied(
        `https://m.stock.naver.com/api/stocks/theme?page=${page}&pageSize=100`);
      if (!resp.ok) break;
      const d = await resp.json() as { groups?: NaverThemeGroupRaw[]; totalCount?: number };
      const groups = d.groups ?? [];
      let added = 0;
      for (const g of groups) {
        const no = Number(g.no);
        const name = (g.name ?? "").trim();
        if (!Number.isFinite(no) || no <= 0 || !name || seen.has(no)) continue;
        seen.add(no);
        themes.push({ no, name });
        added++;
      }
      if (added === 0 || themes.length >= (d.totalCount ?? 0)) break;
    } catch { break; }
  }
  if (themes.length > 0) {
    try {
      localStorage.setItem(THEME_LIST_CACHE_KEY, JSON.stringify(themes));
      localStorage.setItem(THEME_LIST_TS_KEY, String(Date.now()));
    } catch { /* noop */ }
  }
  return themes;
}

// 특정 테마의 구성 종목
interface NaverGroupStockRaw { itemCode?: string; stockName?: string; sosok?: string }
export async function fetchNaverThemeStocks(no: number): Promise<SearchResult[]> {
  try {
    const resp = await fetchProxied(
      `https://m.stock.naver.com/api/stocks/theme/${no}?pageSize=100`);
    if (!resp.ok) return [];
    const d = await resp.json() as { stocks?: NaverGroupStockRaw[] };
    const seen = new Set<string>();
    const out: SearchResult[] = [];
    for (const st of d.stocks ?? []) {
      const code = (st.itemCode ?? "").trim();
      const name = (st.stockName ?? "").trim();
      if (!/^[\dA-Za-z]{6}$/.test(code) || !name || seen.has(code)) continue;
      seen.add(code);
      // sosok "0"=코스피, "1"=코스닥 (m.stock 공통 규칙)
      out.push({ ticker: code, name, market: st.sosok === "1" ? "KOSDAQ" : "KOSPI" });
    }
    return out;
  } catch {
    return [];
  }
}

// 키워드로 테마 검색 — 매칭 테마(상위 limit개) + 각 구성 종목.
// 대소문자/공백 무시, 부분 매칭.
export async function searchNaverThemes(
  query: string, limit = 3,
): Promise<NaverThemeMatch[]> {
  const q = query.trim();
  if (!q) return [];
  const all = await loadNaverThemeList();
  if (all.length === 0) return [];
  const qLower = q.toLowerCase().replace(/\s+/g, "");
  const matched = all
    .map(t => ({ t, n: t.name.toLowerCase().replace(/\s+/g, "") }))
    .filter(({ n }) => n.includes(qLower))
    // 시작 매칭 우선 → 그 외 부분 매칭
    .sort((a, b) => {
      const aStart = a.n.startsWith(qLower) ? 0 : 1;
      const bStart = b.n.startsWith(qLower) ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      return a.t.name.length - b.t.name.length;
    })
    .slice(0, limit)
    .map(x => x.t);
  if (matched.length === 0) return [];
  const results = await Promise.all(matched.map(async theme => ({
    theme,
    stocks: await fetchNaverThemeStocks(theme.no),
  })));
  return results.filter(r => r.stocks.length > 0);
}

// 종목별 최근 애널리스트 리포트 목록 (네이버 리서치) — "컨센서스 이유" 표시용.
// 같은 날 여러 리포트가 올라올 수 있어 다건 반환 (최신순).
export interface ResearchReport { title: string; broker: string; date: string; url?: string }
// ★ 2026-09-12: research/company_list.naver 도 SPA 가 됐다. 종목 integration JSON 의
//   researches 배열이 같은 목록을 준다(bnm=증권사, tit=제목, wdt=YYYYMMDD).
interface NaverResearchRaw { id?: number; bnm?: string; tit?: string; wdt?: string }
export async function fetchRecentReports(ticker: string, limit = 8): Promise<ResearchReport[]> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
  try {
    const resp = await fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/integration`);
    if (!resp.ok) return [];
    const d = await resp.json() as { researches?: NaverResearchRaw[] };
    const out: ResearchReport[] = [];
    for (const r of d.researches ?? []) {
      const title = (r.tit ?? "").trim();
      if (!title) continue;
      const w = (r.wdt ?? "").trim();   // "20260819" → "26.08.19" (기존 표기 유지)
      const date = /^\d{8}$/.test(w) ? `${w.slice(2, 4)}.${w.slice(4, 6)}.${w.slice(6, 8)}` : w;
      out.push({
        title,
        broker: (r.bnm ?? "").trim(),
        date,
        url: r.id ? `https://m.stock.naver.com/domestic/stock/${ticker}/research/${r.id}` : undefined,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

// 6자리 코드 → 이름 단건 조회 (m.stock basic JSON — item/main.naver 는 SPA 가 돼 못 쓴다)
export async function fetchStockName(ticker: string): Promise<string | null> {
  if (!/^[\dA-Za-z]{6}$/.test(ticker)) return null;
  try {
    const resp = await fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/basic`);
    if (!resp.ok) return null;
    const d = await resp.json() as { stockName?: string };
    const name = (d.stockName ?? "").trim();
    return name || null;
  } catch {
    return null;
  }
}


// ─── KOSPI/KOSDAQ 히트맵 (TradingView scanner) ────────────────────────────
//   TradingView 스톡 히트맵과 동일 소스. 무인증 POST. 종목별 등락률·거래량·시총·섹터 일괄.
//   ⚠️ scanner.tradingview.com 은 워커 프록시 화이트리스트에 추가 필요(미추가 시 403 Host not allowed)
//      → ProxyHostError 로 구분해 UI 가 워커 수정 안내 + TradingView 원본 링크 폴백.
export class ProxyHostError extends Error {}

export type HeatmapSource =
  | "kospi200" | "kospi" | "kosdaq150" | "kosdaq" | "all" | "kr_valueup"
  | "us_sp500" | "us_ndx" | "us_nasdaq" | "us_dow" | "us_dowcomp" | "us_dowtrans" | "us_dowutil"
  | "us_kbwbank" | "us_r1000" | "us_r2000" | "us_r3000" | "us_all" | "us_tech";
export interface HeatmapItem {
  code: string;      // 6자리 종목코드
  name: string;      // 영문 회사명(scanner description) — 없으면 코드
  logoid: string;    // TradingView 로고 ID (s3-symbol-logo.tradingview.com/{logoid}.svg)
  changePct: number; // 등락률 %(1일)
  close: number;
  volume: number;    // 거래량(1일)
  valueTraded: number; // 거래대금(가격×거래량)
  marketCap: number; // 시가총액(원)
  aum: number;       // ETF 순자산총액(원·달러) — 종목은 0, ETF 는 시가총액 대신 이걸 쓴다
  perfW: number; perf1M: number; perf3M: number; perf6M: number; perfYTD: number; perfY: number; // 기간 수익률 %
  premarketPct: number;  // 프리장 등락률 %(미국만, 한국은 0)
  postmarketPct: number; // 애프터장 등락률 %(미국만)
  sector: string;    // 섹터(영문)
}
// scanner 응답 행 → HeatmapItem. 히트맵 탭(fetchKrHeatmap)·심플 보기 히트맵(fetchHeatmapForTickers)이 같이 쓴다.
const HEAT_COLUMNS = ["name", "description", "logoid", "change", "close", "volume", "Value.Traded",
  "market_cap_basic", "Perf.W", "Perf.1M", "Perf.3M", "Perf.6M", "Perf.YTD", "Perf.Y", "sector",
  "premarket_change", "postmarket_change", "aum"];   // aum = ETF 순자산총액(ETF 는 시가총액이 비어 있다) — 맨 끝에 둬 앞 순서를 안 건드린다
function mapHeatRows(rows: { s: string; d: unknown[] }[]): HeatmapItem[] {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return rows
    .map(r => {
      const d = r.d;
      return {
        code: String(d[0] ?? ""),
        name: typeof d[1] === "string" && d[1] ? d[1] : String(d[0] ?? ""),
        logoid: typeof d[2] === "string" ? d[2] : "",
        changePct: num(d[3]),
        close: num(d[4]),
        volume: num(d[5]),
        valueTraded: num(d[6]),
        marketCap: num(d[7]),
        perfW: num(d[8]), perf1M: num(d[9]), perf3M: num(d[10]),
        perf6M: num(d[11]), perfYTD: num(d[12]), perfY: num(d[13]),
        sector: typeof d[14] === "string" && d[14] ? d[14] : "기타",
        premarketPct: num(d[15]), postmarketPct: num(d[16]),
        aum: num(d[17]),
      };
    })
    .filter(x => x.code && (x.marketCap > 0 || x.volume > 0));
}

/** 지정 종목들의 히트맵 지표 — 심플 보기 히트맵용(2026-10-13). 한국 = KRX:코드, 미국 = 거래소 후보 셋.
 *  키 = 우리 티커(한국 6자리 / 미국 심볼). 미국 값(시총·거래대금)은 **달러** 그대로 — 호출측이 환산한다. */
export async function fetchHeatmapForTickers(tickers: string[]): Promise<Map<string, HeatmapItem>> {
  const kr = tickers.filter(t => /^[\dA-Za-z]{6}$/.test(t) && /\d/.test(t));
  const us = tickers.filter(t => /^[A-Z][A-Z.]{0,6}$/.test(t));
  const scan = async (endpoint: "korea" | "america", syms: string[]) => {
    if (syms.length === 0) return [] as HeatmapItem[];
    const resp = await fetchProxied(`https://scanner.tradingview.com/${endpoint}/scan`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: { tickers: syms }, columns: HEAT_COLUMNS }),
    });
    const j = await resp.json() as { error?: string; data?: { s: string; d: unknown[] }[] };
    if (typeof j.error === "string") {
      if (/host not allowed/i.test(j.error)) throw new ProxyHostError(j.error);
      throw new Error(j.error);
    }
    return mapHeatRows(Array.isArray(j.data) ? j.data : []);
  };
  const [k, u] = await Promise.all([
    scan("korea", kr.map(t => `KRX:${t}`)),
    scan("america", us.flatMap(t => [`NASDAQ:${t}`, `NYSE:${t}`, `AMEX:${t}`])),
  ]);
  const out = new Map<string, HeatmapItem>();
  for (const it of [...k, ...u]) if (!out.has(it.code)) out.set(it.code, it);
  if (out.size === 0) throw new Error("히트맵 지표 0건");   // 일시 실패를 빈 결과로 캐시하지 않게
  return out;
}
// TradingView 심볼 로고 URL. img src 직접 로드(이미지라 프록시 불필요). 없으면 빈 문자열.
export function heatmapLogoUrl(logoid: string): string {
  return logoid ? `https://s3-symbol-logo.tradingview.com/${logoid}.svg` : "";
}
// 히트맵 소스 메타 — region(scanner 엔드포인트), 멤버십 symbolset(null=전체), 라벨, TV 원본 dataSource.
export type HeatmapRegion = "kr" | "us";
interface HeatmapMeta { label: string; region: HeatmapRegion; symbolset: string | null; tvDs: string; sectorFilter?: string }
const HEATMAP_META: Record<HeatmapSource, HeatmapMeta> = {
  kospi200:  { label: "KODEX 200",   region: "kr", symbolset: "SYML:KRX;KOSPI200",  tvDs: "KOSPI200" },
  kospi:     { label: "코스피",  region: "kr", symbolset: "SYML:KRX;KOSPI",     tvDs: "KOSPI" },
  kosdaq150: { label: "KODEX 코스닥150", region: "kr", symbolset: "SYML:KRX;KOSDAQ150", tvDs: "KOSDAQ150" },
  kosdaq:    { label: "코스닥",  region: "kr", symbolset: "SYML:KRX;KOSDAQ",    tvDs: "KOSDAQ" },
  all:       { label: "한국 전체",   region: "kr", symbolset: null,                 tvDs: "allKR" },
  // 코리아 밸류업 — symbolset 미지원. 네이버 편입종목 100코드를 런타임 tickers 로 조회(fetchKrHeatmap 분기).
  kr_valueup:{ label: "코리아 밸류업", region: "kr", symbolset: null,                 tvDs: "allKR" },
  us_sp500:    { label: "S&P 500",       region: "us", symbolset: "SYML:SP;SPX",       tvDs: "SPX500" },
  us_ndx:      { label: "나스닥 100",     region: "us", symbolset: "SYML:NASDAQ;NDX",   tvDs: "NASDAQ100" },
  us_nasdaq:   { label: "나스닥",    region: "us", symbolset: "SYML:NASDAQ;IXIC",  tvDs: "allNASDAQ" },
  us_dow:      { label: "다우 30",        region: "us", symbolset: "SYML:DJ;DJI",       tvDs: "DJDJI" },
  us_dowcomp:  { label: "다우 컴포짓",    region: "us", symbolset: "SYML:DJ;DJA",       tvDs: "DJDJA" },
  us_dowtrans: { label: "다우 운송",      region: "us", symbolset: "SYML:DJ;DJT",       tvDs: "DJDJT" },
  us_dowutil:  { label: "다우 유틸",      region: "us", symbolset: "SYML:DJ;DJU",       tvDs: "DJDJU" },
  us_kbwbank:  { label: "KBW 은행",       region: "us", symbolset: "SYML:NASDAQ;BKX",   tvDs: "KBWBANK" },
  us_r1000:    { label: "러셀 1000",      region: "us", symbolset: "SYML:TVC;RUI",      tvDs: "RUSSELL1000" },
  us_r2000:    { label: "러셀 2000",      region: "us", symbolset: "SYML:TVC;RUT",      tvDs: "RUSSELL2000" },
  us_r3000:    { label: "러셀 3000",      region: "us", symbolset: "SYML:TVC;RUA",      tvDs: "RUSSELL3000" },
  us_all:      { label: "미국 전체",     region: "us", symbolset: null,                tvDs: "allUSA" },
  // 미국 전자기술(반도체·IT HW) — SK하이닉스 ADR(SKHY)·TSM 등 포함. sector 필터.
  us_tech:     { label: "미국 전자기술",   region: "us", symbolset: null,                tvDs: "allUSA", sectorFilter: "Electronic Technology" },
};
export const HEATMAP_SOURCE_LABEL: Record<HeatmapSource, string> =
  Object.fromEntries(Object.entries(HEATMAP_META).map(([k, m]) => [k, m.label])) as Record<HeatmapSource, string>;
export function heatmapRegion(source: HeatmapSource): HeatmapRegion { return HEATMAP_META[source].region; }
export function heatmapTradingViewUrl(source: HeatmapSource): string {
  const cfg = { dataSource: HEATMAP_META[source].tvDs, blockColor: "change", blockSize: "market_cap_basic", grouping: "sector" };
  return `https://kr.tradingview.com/heatmap/stock/#${encodeURIComponent(JSON.stringify(cfg))}`;
}

export async function fetchKrHeatmap(source: HeatmapSource, limit = 500): Promise<HeatmapItem[]> {
  const meta = HEATMAP_META[source];
  const endpoint = meta.region === "us" ? "america" : "korea";
  // 코리아 밸류업 — 네이버 편입종목 100코드를 tickers 로 scanner 조회(symbolset 미지원).
  const tickers = source === "kr_valueup"
    ? (await fetchValueupConstituents()).map(s => `KRX:${s.code}`)
    : null;
  const body = {
    ...(tickers && tickers.length ? { symbols: { tickers } }
      : meta.symbolset ? { symbols: { symbolset: [meta.symbolset] } } : {}),
    ...(meta.sectorFilter ? { filter: [{ left: "sector", operation: "equal", right: meta.sectorFilter }] } : {}),
    columns: HEAT_COLUMNS,
    sort: { sortBy: "market_cap_basic", sortOrder: "desc" },
    range: [0, limit],
  };
  const resp = await fetchProxied(`https://scanner.tradingview.com/${endpoint}/scan`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const text = await resp.text();
  let j: { error?: string; data?: { s: string; d: unknown[] }[] };
  try { j = JSON.parse(text); } catch { throw new Error("히트맵 응답 파싱 실패"); }
  if (typeof j.error === "string") {
    if (/host not allowed/i.test(j.error)) throw new ProxyHostError(j.error);
    throw new Error(j.error);
  }
  const rows = Array.isArray(j.data) ? j.data : [];
  return mapHeatRows(rows);
}

// 웹은 서버 수집본(크롤러 live.js 가 10분마다 19개 소스 전부, lib/liveServer) 먼저 — 없으면 직접 조회. 앱은 직접(30초 폴링 그대로).
//   서버본은 소스별 상한(SOURCE_LIMIT 과 같은 값)까지 담겨 있다.
export interface HeatmapResult { items: HeatmapItem[]; fetchedAt: number; server: boolean }
//   ver = 서버 갱신 시각(index.json) — 주면 그 판을 받는다(같은 판은 브라우저 캐시).
export async function fetchHeatmapPreferServer(source: HeatmapSource, limit = 500, ver?: number): Promise<HeatmapResult> {
  if (preferServer()) {
    const live = await fetchLive<{ fetchedAt: number; rows?: unknown[][] }>(`heatmap/${source}`, ver);
    if (live && Array.isArray(live.rows) && live.rows.length > 0)
      return { items: mapHeatRows(live.rows.map(d => ({ s: "", d }))).slice(0, limit), fetchedAt: live.fetchedAt, server: true };
  }
  return { items: await fetchKrHeatmap(source, limit), fetchedAt: Date.now(), server: false };
}

// ─── 장 운영 상태 (토스 dashboard overview trading-info) ──────────────────
//   국내·해외의 **현재 구간**을 토스가 직접 알려준다 — 우리가 시계를 들고 추정할 필요가 없다.
//   국내: 장 열림 08:30 · 정규장 09:00~15:30 · 시간외 15:30~16:00 · 애프터 16:00~20:00
//   해외(KST): 데이마켓 09:00~17:00(오버나잇) · 프리 17:00~22:30 · 정규 22:30~05:00 · 애프터 05:00~09:00
//   ⚠️ 직접 계산하면 서머타임과 **휴장일**을 우리가 관리해야 한다. 여기엔 isHoliday 가 같이 온다.
//   (실측 2026-09-17 23:43 KST: us marketOpen=true, currentMarketTradingHour="정규장")
export interface MarketSession {
  open: boolean;
  phase: string;        // "정규장" / "프리마켓" / "애프터마켓" / "데이마켓" / "장 닫힘"
  isHoliday: boolean;
}
export async function fetchTossMarketSessions(): Promise<{ kr?: MarketSession; us?: MarketSession }> {
  const resp = await fetchProxied("https://wts-info-api.tossinvest.com/api/v1/dashboard/wts/overview/trading-info");
  if (!resp.ok) throw new Error(`trading-info HTTP ${resp.status}`);
  const j = await resp.json() as {
    result?: { data?: Array<{ key?: string; marketOpen?: boolean | null; currentMarketTradingHour?: string | null; isHoliday?: boolean }> };
  };
  const out: { kr?: MarketSession; us?: MarketSession } = {};
  for (const m of j.result?.data ?? []) {
    if (m.key !== "kr" && m.key !== "us") continue;
    out[m.key] = {
      open: m.marketOpen === true,
      phase: m.currentMarketTradingHour ?? "",
      isHoliday: m.isHoliday === true,
    };
  }
  return out;
}

// ─── 토스 TICS 카테고리 랭킹 (한·미 같은 분류) ─────────────────────────────
//   POST /api/v2/dashboard/wts/overview/tics/ranking
//     body: { nation: "KR"|"US", duration: "1d"|"1w"|"1m"|"3m"|"1y",
//             sortBy: "FLUCTUATION_RATE"|"TRADING_AMOUNT" }   ※ MARKET_CAP 은 400 이다(실측)
//   ★ 이 소스의 값어치는 **한·미가 같은 한글 분류를 쓴다**는 것이다(공통 53개 — 실측).
//     "미국에서 오른 섹터가 한국엔 뭐가 있나" 를 이름만으로 맞출 수 있다.
//   ⚠️ fluctuationRate 의 계산식은 공개돼 있지 않다. 실측(양자컴퓨터, 구성 10종 전부):
//     토스 +6.580% vs 단순평균 +4.995% · 중앙값 +6.237% · 시총가중 +6.375% — 무엇과도 안 맞는다.
//     그래서 우리 섹터 카드(거래대금 상위 20종 중앙값)와 **섞으면 안 된다**. 화면에 '토스 기준' 을 밝힌다.
export type TicsNation = "KR" | "US";
export type TicsDuration = "1d" | "1w" | "1m" | "3m" | "1y";
export type TicsSort = "FLUCTUATION_RATE" | "TRADING_AMOUNT";
export interface TicsCategory {
  ticsId: number;
  name: string;          // 한글 분류명 (한·미 공통 어휘)
  rank: number;
  imageUrl?: string;
  pct: number;           // 등락률 % (토스 기준)
  tradingAmountKrw: number;
  marketCapKrw: number;
  stockCount: number;
  leaderName?: string;   // 주도 종목
  leaderSignal?: string; // 토스가 붙인 한 줄 시그널 ("양자 시뮬레이션 가속" 등)
}
export async function fetchTossTicsRanking(
  nation: TicsNation, duration: TicsDuration = "1d", sortBy: TicsSort = "FLUCTUATION_RATE",
): Promise<{ basedAt: string; items: TicsCategory[] }> {
  const resp = await fetchProxied(
    "https://wts-info-api.tossinvest.com/api/v2/dashboard/wts/overview/tics/ranking",
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nation, duration, sortBy }) });
  if (!resp.ok) throw new Error(`tics ranking HTTP ${resp.status}`);
  const j = await resp.json() as {
    result?: { basedAt?: string; tics?: Array<{
      rank?: number; ticsId?: number; name?: string; imageUrl?: string;
      fluctuationRate?: number; tradingAmountKrw?: number; totalMarketCapKrw?: number;
      stockCount?: number; leadingStock?: { name?: string; signal?: string };
    }> };
  };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const items = (j.result?.tics ?? []).flatMap(t => {
    if (!t.name || typeof t.ticsId !== "number") return [];
    return [{
      ticsId: t.ticsId, name: t.name, rank: num(t.rank), imageUrl: t.imageUrl,
      pct: num(t.fluctuationRate) * 100,
      tradingAmountKrw: num(t.tradingAmountKrw),
      marketCapKrw: num(t.totalMarketCapKrw),
      stockCount: num(t.stockCount),
      leaderName: t.leadingStock?.name,
      leaderSignal: t.leadingStock?.signal,
    }];
  });
  return { basedAt: j.result?.basedAt ?? "", items };
}

// 카테고리 구성종목. POST .../tics/{ticsId}/stocks  body: { nation }
//   ⚠️ size 파라미터는 무시된다 — **한 페이지 10종 고정**이고 page 로만 넘긴다(실측).
export interface TicsStock {
  code: string;          // 토스 productCode
  name: string;          // 한글 종목명
  logo?: string;
  price: number;         // 현지 통화 종가/현재가
  base: number;          // 현지 통화 기준가(직전 종가) — 카드의 등락 표시용
  priceKrw: number;      // 원화 환산 (국내는 null 이라 0)
  baseKrw: number;
  pct: number;           // 등락률 %
  marketCapKrw: number;
  tradingValueKrw: number;
  opinion?: string;      // 애널리스트 의견 (BUY 등)
  signal?: string;
}
// 구성종목 정렬 — **등락률(FLUCTUATION_RATE)은 400 이다**(실측). 서버가 주는 건 이 둘뿐이다.
export type TicsStockSort = "MARKET_CAP" | "TRADING_VALUE";
export async function fetchTossTicsStocks(
  ticsId: number, nation: TicsNation, page = 1, sortBy: TicsStockSort = "MARKET_CAP",
): Promise<{ total: number; page: number; stocks: TicsStock[] }> {
  const resp = await fetchProxied(
    `https://wts-info-api.tossinvest.com/api/v2/dashboard/wts/overview/tics/${ticsId}/stocks`,
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nation, page, sortBy }) });
  if (!resp.ok) throw new Error(`tics stocks HTTP ${resp.status}`);
  const j = await resp.json() as {
    result?: { totalCount?: number; page?: number; stocks?: Array<{
      code?: string; name?: string; logoImageUrl?: string; changeRate?: number;
      price?: { close?: number; base?: number; closeKrw?: number; baseKrw?: number };
      marketCapKrw?: number; tradingValueKrw?: number; analystOpinion?: string; signal?: string;
    }> };
  };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const stocks = (j.result?.stocks ?? []).flatMap(x => {
    if (!x.code || !x.name) return [];
    return [{
      code: x.code, name: x.name, logo: x.logoImageUrl,
      price: num(x.price?.close), base: num(x.price?.base),
      priceKrw: num(x.price?.closeKrw), baseKrw: num(x.price?.baseKrw),
      pct: num(x.changeRate) * 100,
      marketCapKrw: num(x.marketCapKrw), tradingValueKrw: num(x.tradingValueKrw),
      opinion: x.analystOpinion, signal: x.signal,
    }];
  });
  return { total: num(j.result?.totalCount), page: num(j.result?.page) || page, stocks };
}

// ─── 미국 섹터/산업 스캔 (TradingView scanner, america) ───────────────────
//   히트맵과 같은 무인증 POST 다. 한국 섹터(themeFlow)가 분류 파일 + 시세 3콜을 쓰는 것과 달리
//   여기는 **분류(sector·industry)까지 한 콜에 온다** — S&P 500 503종 = 86KB, 1콜.
//   ⚠️ scanner.tradingview.com 은 워커 화이트리스트 필요(히트맵과 같은 호스트라 이미 등록돼 있다).
export interface UsScanRow {
  ticker: string;       // NVDA
  name: string;         // NVIDIA Corporation
  logoid: string;
  exchange: string;     // NASDAQ / NYSE — TradingView 링크용
  changePct: number;    // 정규장 등락률 %
  premarketPct: number;
  postmarketPct: number;
  close: number;        // USD
  valueTraded: number;  // 거래대금(USD)
  marketCap: number;    // 시가총액(USD)
  sector: string;       // 20개 대분류 (Electronic Technology 등)
  industry: string;     // 100개 소분류 (Semiconductors 등)
}
// 스캔 범위. 넓힐수록 산업당 표본이 늘어(=중앙값이 안정) 대신 응답이 커진다 — 실측(2026-09-16):
//   sp500   503종 86KB   · 산업 100개(8종↑ 43)
//   cap1b  5,338종 1.1MB · 산업 128개(8종↑ 110)
//   cap300m 7,023종 1.4MB · 산업 128개(8종↑ 117)  ← 한국 카드의 시총 5,000억 하한과 같은 눈높이
//   all    19,943종 3.9MB · 산업 131개(8종↑ 127)
export type UsScanUniverse = "sp500" | "cap1b" | "cap300m" | "all";
interface UniverseMeta { symbolset?: string; minCap?: number; range: number }
const US_UNIVERSE: Record<UsScanUniverse, UniverseMeta> = {
  sp500:   { symbolset: "SYML:SP;SPX", range: 600 },
  cap1b:   { minCap: 1_000_000_000,  range: 6000 },
  cap300m: { minCap: 300_000_000,    range: 8000 },
  all:     { range: 20000 },
};

// tickers 를 주면 범위(universe) 대신 **그 종목들만** 조회한다 — 테마 바스켓용.
//   심볼셋과 달리 거래소 접두어가 필요 없다(name in_range 필터, 실측 236/236 적중).
export async function fetchUsSectorScan(
  universe: UsScanUniverse = "sp500", tickers?: string[],
): Promise<UsScanRow[]> {
  const meta = US_UNIVERSE[universe];
  const byTicker = tickers && tickers.length > 0;
  const body = {
    ...(byTicker || meta.symbolset === undefined ? {} : { symbols: { symbolset: [meta.symbolset] } }),
    ...(byTicker
      ? { filter: [{ left: "name", operation: "in_range", right: tickers }] }
      : meta.minCap
      ? { filter: [{ left: "market_cap_basic", operation: "egreater", right: meta.minCap }] }
      : {}),
    columns: ["name", "description", "logoid", "exchange", "change", "premarket_change",
      "postmarket_change", "close", "Value.Traded", "market_cap_basic", "sector", "industry"],
    sort: { sortBy: "market_cap_basic", sortOrder: "desc" },
    range: [0, byTicker ? tickers.length : meta.range],
  };
  const resp = await fetchProxied("https://scanner.tradingview.com/america/scan", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const text = await resp.text();
  let j: { error?: string; data?: { s: string; d: unknown[] }[] };
  try { j = JSON.parse(text); } catch { throw new Error("미국 섹터 응답 파싱 실패"); }
  if (typeof j.error === "string") {
    if (/host not allowed/i.test(j.error)) throw new ProxyHostError(j.error);
    throw new Error(j.error);
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return (Array.isArray(j.data) ? j.data : []).flatMap(r => {
    const d = r.d;
    const ticker = str(d[0]);
    if (!ticker) return [];
    return [{
      ticker,
      name: str(d[1]) || ticker,
      logoid: str(d[2]),
      exchange: str(d[3]),
      changePct: num(d[4]),
      premarketPct: num(d[5]),
      postmarketPct: num(d[6]),
      close: num(d[7]),
      valueTraded: num(d[8]),
      marketCap: num(d[9]),
      sector: str(d[10]) || "기타",
      industry: str(d[11]) || "기타",
    }];
  });
}

// ─── 코리아 밸류업 지수 (네이버 KVALUE) ─── 지수탭 카드용. Yahoo 미제공 → 네이버 m.stock 무인증.
//   TradingView symbolset 미지원이라 히트맵이 아닌 '지수 카드 + 구성종목' 형태로 표시.
export interface ValueupIndex {
  price: number;        // 현재 지수값
  diff: number;         // 전일 종가 대비(부호 포함)
  changePct: number;    // 변동률 %(부호 포함)
  sparkline: number[];  // 최근 일봉 종가(오래→최신)
  tradedAt: string;     // 최근 체결 시각(ISO)
}
export interface ValueupStock {
  code: string; name: string; price: number; changePct: number; marketCap: number; logoUrl: string;
}
// 네이버 문자열 숫자("3,452.04")는 상단 naverNum 헬퍼 재사용.
// compareToPreviousPrice.code — 1 상한·2 상승·3 보합·4 하한·5 하락. 하락 계열이면 음수 부호.
export async function fetchValueupIndex(): Promise<ValueupIndex> {
  const [basicR, priceR] = await Promise.all([
    fetchProxied("https://m.stock.naver.com/api/index/KVALUE/basic"),
    fetchProxied("https://m.stock.naver.com/api/index/KVALUE/price?pageSize=60"),
  ]);
  const b = await basicR.json() as {
    closePrice?: string; compareToPreviousClosePrice?: string; fluctuationsRatio?: string;
    localTradedAt?: string;
  };
  // 네이버 응답의 compareToPreviousClosePrice·fluctuationsRatio 는 이미 부호 포함("-7.24").
  //   과거엔 compareToPreviousPrice.code 로 부호를 또 곱해 하락이 +로 뒤집히는 버그가 있었음 → 그대로 사용.
  let sparkline: number[] = [];
  try {
    const arr = await priceR.json() as { closePrice?: string }[];
    // price 응답은 최신→과거(desc) → 뒤집어 과거→최신 순으로.
    sparkline = (Array.isArray(arr) ? arr : []).map(x => naverNum(x.closePrice)).filter(n => n > 0).reverse();
  } catch { /* 스파크라인 없으면 무시 */ }
  return {
    price: naverNum(b.closePrice),
    diff: naverNum(b.compareToPreviousClosePrice),
    changePct: naverNum(b.fluctuationsRatio),
    sparkline,
    tradedAt: b.localTradedAt ?? "",
  };
}

// ─── 하이퍼리퀴드 주식 무기한선물 (xyz DEX) — 24시간 거래 → 한국·미국 장마감 시간외 가늠자 ───
//   API(api.hyperliquid.xyz)가 CORS 완전 개방(ACAO:*)이라 프록시 없이 브라우저에서 직접 호출.
//   coin 은 "xyz:SKHY"(SK하이닉스)·"xyz:SMSN"(삼성전자) 등. 맵 키는 프리픽스 뗀 짧은 이름.
export interface HlPerp { price: number; prevDay: number; changePct: number; volumeUsd: number; }
export async function fetchHlXyzPerps(): Promise<Map<string, HlPerp>> {
  const out = new Map<string, HlPerp>();
  try {
    const resp = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }),
    });
    if (!resp.ok) return out;
    const j = await resp.json() as [
      { universe?: { name?: string }[] },
      { markPx?: string; prevDayPx?: string; dayNtlVlm?: string }[],
    ];
    const uni = j[0]?.universe ?? [];
    const ctxs = j[1] ?? [];
    for (let i = 0; i < uni.length; i++) {
      const c = ctxs[i]; if (!c) continue;
      const price = Number(c.markPx), prev = Number(c.prevDayPx);
      if (!Number.isFinite(price) || !Number.isFinite(prev) || prev <= 0) continue;
      const coin = String(uni[i]?.name ?? "").replace(/^xyz:/, "");
      if (!coin) continue;
      out.set(coin, { price, prevDay: prev, changePct: (price - prev) / prev * 100, volumeUsd: Number(c.dayNtlVlm) || 0 });
    }
  } catch { /* 네트워크 실패 시 빈 맵 */ }
  return out;
}
// coin 은 "xyz:SKHY" 처럼 프리픽스 포함.
// ─── 하이퍼리퀴드 무기한선물 '세션' 그래프 — 다른 선물 카드처럼(사용자 2026-11-02 "48시간 말고 세션으로") ───
//   세션 = **매일 한국 장 마감 시각(15:30 KST) ~ 다음 날 15:30**(24시간, 주말도). 따라가는 종목이 삼성전자·SK하이닉스라 한국 장 마감이 하루의 경계다.
//   · 한국 장중(09:00~15:30) — 기준 = 전 거래일 15:30 가격 → 카드 % 가 그 종목의 오늘 등락과 같은 뜻
//   · 장 마감 뒤·밤 — 기준 = 오늘 15:30 가격 → 카드 % = **한국 장 마감 뒤 시간외 움직임**(이 카드의 쓰임새). 주말은 그날 15:30 기준
//   그림은 rollDay(다른 선물과 같은 굴러가는 창: 직전 세션 끝 + 지금 세션), 세로선 = 세션 경계(한국 15:30) 하나.
const KR_CLOSE_MS = (15 * 60 + 30) * 60_000;
// 매일 15:30 KST 경계(주말 포함) — 24시간 거래라 세션도 늘 24시간. 평일만 경계로 잡으면 주말을 낀 세션이 72시간이 돼
//   '24시간 그래프'가 아니게 됐다(사용자 2026-11-02 "24시간 그래프인데?")
function krCloseSessions(now: number): { s0: number; s1: number; s2: number } {
  const at = (d: number) => d * 86400_000 + KR_CLOSE_MS - 9 * 3600_000;
  let d = Math.floor((now + 9 * 3600_000) / 86400_000);
  if (at(d) > now) d--;
  return { s0: at(d - 1), s1: at(d), s2: at(d + 1) };
}
export interface HlPerpSession extends DaySeries { sessionBase: number; sessionStart: number }
export async function fetchHlPerpSession(coin: string): Promise<HlPerpSession | null> {
  try {
    const now = Date.now();
    const { s0, s1, s2 } = krCloseSessions(now);
    const STEP = 5 * 60_000;
    const resp = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "5m", startTime: s0 - STEP, endTime: now } }),
    });
    if (!resp.ok) return null;
    const all = (await resp.json() as { t?: number; c?: string }[]).flatMap(k => (k.t && Number(k.c) > 0 ? [{ t: k.t, c: Number(k.c) }] : []));
    // 봉 t = 시작 시각 → 끝 시각(t+5분)으로 세션을 가른다. 세션 경계 직전 봉의 종가 = 그 세션 기준가
    const before = (b: number) => { let v: number | undefined; for (const k of all) if (k.t + STEP <= b) v = k.c; return v; };
    const prevBase = before(s0), base = before(s1);
    const arr = all.filter(k => k.t + STEP > s0);
    if (arr.length < 2 || !base) return null;
    const bi = arr.findIndex(k => k.t + STEP > s1);
    const fr = arr.map(k => { const e = k.t + STEP; return e <= s1 ? (e - s0) / (s1 - s0) : (e - s1) / (s2 - s1); });
    const fNow = Math.min(1, (now - s1) / (s2 - s1));
    const r = rollDay({ closes: arr.map(k => k.c), breakIdx: bi > 0 ? bi : undefined }, fr, bi > 0 ? bi : 0, fNow);
    // 세로선 위치 공식은 rollDay 와 같다.
    const full = fNow >= 1, start = full ? 1 + ROLL_GAP : fNow, W = full ? 1 : 1 + ROLL_GAP;
    const marks: MarkX[] = [];
    const put = (g: number, close?: boolean) => { const x = (g - start) / W; if (x > 0.002 && x <= 1 + 1e-9) marks.push({ x: Math.min(1, x), ...(close ? { close: true } : {}) }); };
    // 세로선은 **세션 경계 하나**(직전 세션 끝 = 한국 15:30 마감 = 지금 % 기준) — 세션으로 바꿨으니 09:00 선은 뺐다(사용자 2026-11-02 "선이 하나만 있어야")
    put(1, true);
    return { ...r, markXs: marks, base, ...(prevBase ? { prevBase } : {}), sessionBase: base, sessionStart: s1 };
  } catch { return null; }
}

export async function fetchHlPerpTwoDay(coin: string): Promise<DaySeries | null> {
  // 48시간 반반(사용자 2026-11-02 "24시간인 경우는 48시간 그래프 50%씩") — 왼쪽 = 48~24시간 전(기준 = 48시간 전 가격),
  //   오른쪽 = 최근 24시간(기준 = 24시간 전 가격 = 카드 %(prevDayPx) 기준). 무기한선물은 '하루'가 없어 24시간으로 자른다.
  //   주말이 끼어도 그 전 평일 장이 왼쪽에 보인다. 5분봉 576개 = 1콜(상한 5000).
  try {
    const end = Date.now(), mid = end - 24 * 3600_000, start = end - 48 * 3600_000;
    const resp = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "5m", startTime: start, endTime: end } }),
    });
    if (!resp.ok) return null;
    const arr = (await resp.json() as { t?: number; c?: string }[]).flatMap(k => (k.t && Number(k.c) > 0 ? [{ t: k.t, c: Number(k.c) }] : []));
    if (arr.length < 2) return null;
    const bi = arr.findIndex(k => k.t >= mid);
    // 세로선 = 한국 정규장 09:00 시가·15:30 종가(평일) — 따라가는 종목이 삼성전자·SK하이닉스라 다른 국내 카드와 같은 모양으로,
    //   한국장 동안과 장 밖 움직임이 갈라 보이게(사용자 2026-11-02 "24시간 선물은 24시간 그래프 안 돼?")
    const markXs: MarkX[] = [];
    const kstDay0 = Math.floor((start + 9 * 3600_000) / 86400_000);
    for (let d = kstDay0; d <= kstDay0 + 2; d++) {
      const dow = new Date(d * 86400_000).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      for (const [min, close] of [[9 * 60, false], [15 * 60 + 30, true]] as const) {
        const t = d * 86400_000 + min * 60_000 - 9 * 3600_000;
        if (t > start && t <= end) markXs.push({ x: (t - start) / (48 * 3600_000), ...(close ? { close: true } : {}) });
      }
    }
    // 가운데 = 최근 24시간 시작(카드 % 기준 시각) — 시작선(점선) 하나 더(사용자 2026-11-02 "24시간에 시작 세로선")
    markXs.push({ x: 0.5 });
    markXs.sort((a, b) => a.x - b.x);
    return {
      closes: arr.map(k => k.c), xs: arr.map(k => Math.min(1, Math.max(0, (k.t - start) / (48 * 3600_000)))),
      ...(bi > 0 ? { breakIdx: bi, base: arr[bi].c, prevBase: arr[0].c } : { base: arr[0].c }),
      markXs,
    };
  } catch { return null; }
}

// 3개월 카드용 — 일봉 3개월(약 63거래일, 다른 카드와 같은 길이). 예전엔 최근 24시간 15분봉이라 3개월을 골라도
//   24시간과 같은 그래프였다(사용자 2026-11-02). 상장이 짧으면 있는 만큼.
export async function fetchHlPerpCandles(coin: string, days = 92): Promise<number[]> {
  try {
    const end = Date.now(), start = end - days * 86400_000;
    const resp = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1d", startTime: start, endTime: end } }),
    });
    if (!resp.ok) return [];
    const arr = await resp.json() as { c?: string }[];
    return (Array.isArray(arr) ? arr : []).map(k => Number(k.c)).filter(n => Number.isFinite(n));
  } catch { return []; }
}

// 구성종목 — m.stock enrollStocks JSON(100종). pageSize 50 까지(100 은 빈 응답) → 50 × 2쪽.
//   PC 표(finance.naver entryJongmok, EUC-KR HTML)는 410 폐기(2026-10-29 실측). marketValue = 시가총액(억원)
function valueupLogoUrl(code: string): string {
  return `https://ssl.pstatic.net/imgstock/fn/real/logo/png/stock/Stock${code}.png`;
}
interface NaverEnrollStock { itemCode?: string; stockName?: string; closePrice?: string; fluctuationsRatio?: string; marketValue?: string }
export async function fetchValueupConstituents(): Promise<ValueupStock[]> {
  const seen = new Set<string>();
  const all: ValueupStock[] = [];
  for (let page = 1; page <= 4; page++) {
    let list: NaverEnrollStock[] = [];
    try {
      const resp = await fetchProxied(`https://m.stock.naver.com/api/index/KVALUE/enrollStocks?page=${page}&pageSize=50`);
      if (resp.ok) list = await resp.json() as NaverEnrollStock[];
    } catch { /* 이 쪽만 빠진다 */ }
    if (!Array.isArray(list) || list.length === 0) break;
    for (const s of list) {
      const code = s.itemCode ?? "";
      if (!/^[\dA-Za-z]{6}$/.test(code) || seen.has(code)) continue;
      seen.add(code);
      all.push({ code, name: s.stockName ?? code, price: naverNum(s.closePrice),
        changePct: parseFloat(s.fluctuationsRatio ?? "") || 0, marketCap: naverNum(s.marketValue), logoUrl: valueupLogoUrl(code) });
    }
  }
  return all;
}

// ─── 투자자별 순매수/순매도 종목 랭킹 (토스) ──────────────────────────────
// 1콜로 외국인·기관·개인 × 매수/매도 각 size 건 = 최대 600행. 인증 불필요.
//  amount 는 '순매수(또는 순매도) 금액(원)' — 열 이름이 거래액이라 헷갈리지만,
//  네이버 개별종목 수급(주수×종가)과 2% 이내로 맞는 걸 확인했다.
//  ⚠️ basedAt 이 투자자별로 다르다 — 외국인·기관은 장중, 개인은 하루 밀린다.
//     그래서 컬럼마다 기준시각을 따로 표시해야 오해가 없다.
const INVESTOR_RANK_URL =
  "https://wts-cert-api.tossinvest.com/api/v1/dashboard/wts/overview/rankings/by-investors";

export interface InvestorFlowRow {
  ticker: string;      // 6자리 (토스 A접두 제거)
  name: string;
  logo?: string;
  amount: number;      // 순매수/순매도 금액 (원)
  // 순매수 수량(주) — **이 요청의 tradeType(KRX 또는 NXT) 기준**. 토스 수급(KRX+NXT 합산)에서
  //   빼면 반대쪽 거래소 몫이 나온다 → 종목 hover 패널의 오늘 KRX/NXT 분해에 쓴다.
  //   네이버 경로에만 있다(토스 랭킹은 금액만 준다) → optional.
  volume?: number;
  close: number;
  pct: number;         // (close - base) / base × 100
  // 금액을 '수량 × 현재가' 로 추정했는가. 네이버는 **장중에 금액을 0 으로 준다**
  //   (수량만 채워진다) — 그대로 쓰면 전 종목이 0억이 된다.
  estimated?: boolean;
}
export interface InvestorFlowGroup {
  key: "foreigner" | "institution" | "individual";
  type: string;        // 외국인 / 기관 / 개인
  basedAt: string;     // ISO (UTC)
  src?: "한투";         // 한투 오늘 잠정(가집계)으로 바꿔 넣은 칸(앱 전용)
  buy: InvestorFlowRow[];
  sell: InvestorFlowRow[];
}

interface RawInvestorStock {
  stockCode?: string; name?: string; logoImageUrl?: string;
  amount?: number; base?: number; close?: number;
}
function mapInvestorRows(arr: RawInvestorStock[] | undefined, limit: number): InvestorFlowRow[] {
  if (!Array.isArray(arr)) return [];
  const out: InvestorFlowRow[] = [];
  for (const x of arr) {
    const code = (x.stockCode ?? "").replace(/^A/, "");
    const amount = x.amount, close = x.close, base = x.base;
    if (!code || typeof amount !== "number" || typeof close !== "number") continue;
    out.push({
      ticker: code, name: x.name || code, logo: x.logoImageUrl,
      amount, close,
      pct: typeof base === "number" && base > 0 ? ((close - base) / base) * 100 : 0,
    });
    if (out.length >= limit) break;
  }
  return out;
}

const INVESTOR_ORDER: InvestorFlowGroup["key"][] = ["foreigner", "institution", "individual"];

export async function fetchInvestorRankings(limit = 100): Promise<InvestorFlowGroup[]> {
  // size 는 서버가 주는 최대치 — 화면에는 limit 만 쓰되 한 번에 받아둔다.
  const resp = await fetchProxied(`${INVESTOR_RANK_URL}?size=100`);
  if (!resp.ok) return [];
  const data = await resp.json() as {
    result?: {
      rankings?: Record<string, {
        basedAt?: string; type?: string;
        buyStocks?: RawInvestorStock[]; sellStocks?: RawInvestorStock[];
      }>;
    };
  };
  const rankings = data.result?.rankings;
  if (!rankings) return [];
  const out: InvestorFlowGroup[] = [];
  for (const key of INVESTOR_ORDER) {
    const r = rankings[key];
    if (!r) continue;
    out.push({
      key, type: r.type || key, basedAt: r.basedAt ?? "",
      buy: mapInvestorRows(r.buyStocks, limit),
      sell: mapInvestorRows(r.sellStocks, limit),
    });
  }
  return out;
}

const progNum = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

// ─── 프로그램 매매 시간별 (시장 전체) ────────────────────────────────
//   기존 fetchKrProgramTrading 은 종목별 일봉이다. 이건 시장 전체의 10분 간격 누적이라
//   "장중 어느 시점에 프로그램이 방향을 틀었나" 를 본다.
//   ★ bizdate 를 휴장일로 줘도 무시하고 최근 거래일을 돌려준다(실측) — 응답의 bizdate 를 쓴다.
export interface ProgramTimePoint {
  time: string;         // "HHMMSS"
  arbitrage: number;    // 차익 순매수 금액(원)
  nonArbitrage: number; // 비차익
  total: number;
}
export interface ProgramTimeData { bizdate: string; points: ProgramTimePoint[] }

export async function fetchKrProgramIntraday(
  market: "KOSPI" | "KOSDAQ", bizdate?: string,
): Promise<ProgramTimeData> {
  const d = bizdate ?? nowKstDateStr().replace(/-/g, "");
  const url = "https://stock.naver.com/api/domestic/market/trendProgram/chart"
            + `?tradeType=KRX&krxMarketType=${market}&bizdate=${d}`
            + `&startDate=${d}&endDate=${d}&periodType=TIME`;
  const resp = await fetchProxied(url);
  if (!resp.ok) throw new Error(`프로그램 매매 조회 실패 (HTTP ${resp.status})`);
  const rows = await resp.json() as Record<string, unknown>[];
  if (!Array.isArray(rows) || rows.length === 0) return { bizdate: "", points: [] };
  // 응답은 최신 시각이 먼저다 — 시간순으로 뒤집는다.
  const points = rows
    .map(r => ({
      time: String(r.time ?? ""),
      arbitrage: progNum(r.diffPureBuyAmt),
      nonArbitrage: progNum(r.biDiffPureBuyAmt),
      total: progNum(r.totalDiffPureBuyAmt),
    }))
    .filter(p => /^\d{6}$/.test(p.time))
    .sort((a, b) => a.time.localeCompare(b.time));
  return { bizdate: String(rows[0].bizdate ?? ""), points };
}

// ─── 시장·기간을 나눈 투자자 순매수 랭킹 (네이버 새 증권) ──────────────
//   왜 두 소스인가 — 기본 화면이 쓰는 토스 rankings/by-investors 는 **전체 시장·당일**
//   고정이다(market·period 류 파라미터를 넣어도 전부 무시하고 같은 결과를 준다 — 실측).
//   코스피/코스닥을 나누거나 주·월 누적을 보려면 네이버 쪽밖에 없다.
//
//   ★ 대신 네이버에는 **개인이 없다**(investorType=INDIVIDUAL 은 400). 그래서 이 경로를
//     쓰는 순간 개인 컬럼은 만들 수 없다. 화면이 그 사실을 밝혀야 한다.
//   ★ 상위 N 만 주므로 시장 전체 합계와 다르다. 실측(2026-09-11 코스피 기관):
//     전체 −12,184억인데 상위 100 합은 −18,064억이었다 — 중간 순위가 빠진 탓.
export type FlowRankMarket = "KOSPI" | "KOSDAQ";
// 거래소 — KRX(정규) 와 NXT(넥스트레이드) 는 값이 확연히 다르다.
//   ★ INTEGRATED 도 200 을 주지만 **합이 안 맞는다**(실측 2026-09-11 코스피 외국인:
//     KRX −21,218억 + NXT −1,002억 인데 INTEGRATED 는 −1,469억). 무엇을 합친 값인지
//     설명할 수 없어 노출하지 않는다.
export type FlowRankTrade = "KRX" | "NXT";
// 3개월은 THREE_MONTH 다 — QUARTER·MONTH3 등 다른 표기는 전부 400(실측).
export type FlowRankPeriod = "DAY" | "WEEK" | "MONTH" | "THREE_MONTH";
export const FLOW_RANK_MAX = 100;

/** 응답 기준 구간. from===to 면 하루치. */
export interface FlowRankRange { from: string; to: string }

export async function fetchInvestorRankingsByMarket(
  market: FlowRankMarket, period: FlowRankPeriod,
  trade: FlowRankTrade = "KRX", limit = FLOW_RANK_MAX,
): Promise<{ groups: InvestorFlowGroup[]; range: FlowRankRange }> {
  const size = Math.min(Math.max(limit, 1), FLOW_RANK_MAX);
  const one = async (investorType: "FOREIGNER" | "ORGANIZATION") => {
    const url = "https://stock.naver.com/api/domestic/market/trend/trendForeignOrg"
              + `?investorType=${investorType}&tradeType=${trade}&marketType=${market}`
              + `&startIdx=0&pageSize=${size}&periodType=${period}`;
    const resp = await fetchProxied(url);
    if (!resp.ok) throw new Error(`순매수 랭킹 조회 실패 (HTTP ${resp.status})`);
    return resp.json() as Promise<{
      sections?: { buyRankList?: Record<string, unknown>[]; sellRankList?: Record<string, unknown>[] };
    }>;
  };
  const [fo, org] = await Promise.all([one("FOREIGNER"), one("ORGANIZATION")]);

  const rows = (list: Record<string, unknown>[] = []): InvestorFlowRow[] => list.flatMap(r => {
    const ticker = String(r.itemcode ?? "");
    if (!/^[\dA-Za-z]{6}$/.test(ticker)) return [];
    const close = progNum(r.nowPrice);
    const volume = progNum(r.accTradeVolume);   // 순매수 수량 (매도 상위는 음수)
    let amount = progNum(r.accTradeAmount);
    let estimated = false;
    // ★ 장중에는 금액이 0 으로 온다(실측 2026-09-14 외국인: amount 0, volume 449,429).
    //   수량 × 현재가로 어림한다. 체결가가 제각각이라 정확한 거래대금은 아니지만,
    //   0 억으로 보여주는 것보다 낫고 순위 비교에는 충분하다. 화면에 '추정' 을 밝힌다.
    if (amount === 0 && volume !== 0 && close > 0) {
      amount = volume * close;
      estimated = true;
    }
    return [{
      ticker,
      name: String(r.itemname ?? ""),
      amount, close, estimated, volume,
      pct: progNum(r.prevChangeRate),
    }];
  });
  // ★ 기준일이 투자자마다 다르다 — 실측: 외국인은 당일 장중, 기관은 직전 거래일 종가.
  //   하나로 묶어 표시하면 어제 값을 오늘로 읽게 된다. 컬럼마다 자기 날짜를 들고 간다.
  const rangeOf = (j: typeof fo): FlowRankRange => {
    const f = (j.sections?.buyRankList ?? [])[0] ?? {};
    return { from: String(f.bizdateFrom ?? ""), to: String(f.bizdateTo ?? "") };
  };
  const foRange = rangeOf(fo), orgRange = rangeOf(org);
  const stamp = (r: FlowRankRange) => (r.from && r.from !== r.to ? `${r.from}~${r.to}` : r.to);
  // ★ 장중에는 서버 순위가 **수량 기준**이다(금액을 0 으로 주니까). 우리는 금액을 추정해
  //   보여주므로 그대로 두면 164억 → 13억 → 58억 처럼 뒤죽박죽이 된다.
  //   화면에 보이는 값으로 다시 정렬한다. (금액이 실제로 오는 장 마감 뒤엔 서버 순서와 같다)
  //   다만 **어느 100종목을 고를지는 여전히 서버가 수량으로 정한다** — 이 정렬은 그 안에서만이다.
  const byAmount = (r: InvestorFlowRow[]) =>
    [...r].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const groups: InvestorFlowGroup[] = [
    { key: "foreigner", type: "외국인", basedAt: stamp(foRange),
      buy: byAmount(rows(fo.sections?.buyRankList)), sell: byAmount(rows(fo.sections?.sellRankList)) },
    { key: "institution", type: "기관", basedAt: stamp(orgRange),
      buy: byAmount(rows(org.sections?.buyRankList)), sell: byAmount(rows(org.sections?.sellRankList)) },
  ];
  return { groups, range: foRange };
}


// ─── 종목 실시간 체결 (토스 v2 ticks) ───────────────────────────────
//   체결 하나하나에 매수/매도 구분(tradeType)이 붙어 있다 — 반도체 대시보드의 '지금 사는 쪽이 센가'.
//   ⚠️ 최근 것만 준다: count 는 300 까지(500 이상은 400). 하이닉스 기준 약 50초치 → 화면이 5초마다 받아 쌓는다.
//   과거로 넘기는 파라미터는 없다(실측 2026-10-21). 시각은 KST "HH:MM:SS".
export interface TossTick { time: string; price: number; volume: number; side: "BUY" | "SELL"; cum: number }
// 실시간 호가(토스 quotes) — 매도·매수 10단계 + 총잔량. ⚡체결 팝업 호가창(사용자 요청 2026-10-23)
export interface OrderBook {
  close: number;
  sell: { price: number; qty: number }[];   // 낮은 가격 → 높은 가격(화면은 위가 높게 뒤집어 그린다)
  buy: { price: number; qty: number }[];    // 높은 가격 → 낮은 가격
  sumSell: number; sumBuy: number;
  single: boolean; estPrice?: number;
}
export async function fetchTossOrderBook(code: string): Promise<OrderBook | null> {
  // v3 = 통합(KRX+NXT) 호가 — 토스 화면과 같다. v2 는 KRX 만이라 NXT 프리·애프터엔 어제 마감 호가에 멈춰 있었다
  //   (사용자 2026-11-09 "호가가 3초인데 변하지 않아" — 실측 08:24 삼성 v2 189,700/188,700 · v3 192,300/192,200 = 토스 화면)
  try {
    const r3 = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v3/stock-prices/A${code}/quotes`);
    if (r3.ok) {
      const j = (await r3.json() as { result?: { close?: number; offerPrices?: number[]; offerVolumes?: number[]; bidPrices?: number[]; bidVolumes?: number[];
        offerVolume?: number; bidVolume?: number; singlePrice?: boolean; estimatedPrice?: number } }).result;
      if (j?.offerPrices?.length && j.bidPrices?.length) {
        const sell = j.offerPrices.map((p, i) => ({ price: p, qty: j.offerVolumes?.[i] ?? 0 })).filter(x => x.price > 0).sort((a, b) => a.price - b.price);
        const buy = j.bidPrices.map((p, i) => ({ price: p, qty: j.bidVolumes?.[i] ?? 0 })).filter(x => x.price > 0).sort((a, b) => b.price - a.price);
        if (sell.length && buy.length) return { close: j.close ?? 0, sell, buy, sumSell: j.offerVolume ?? 0, sumBuy: j.bidVolume ?? 0,
          single: !!j.singlePrice, estPrice: j.singlePrice && j.estimatedPrice ? j.estimatedPrice : undefined };
      }
    }
  } catch { /* v2 로 */ }
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-prices/A${code}/quotes`);
  if (!r.ok) throw new Error(`호가 조회 실패 (HTTP ${r.status})`);
  const j = (await r.json() as { result?: { close?: number; sellPrices?: number[]; sellQuantities?: number[]; buyPrices?: number[]; buyQuantities?: number[];
    sumOfSellQuantities?: number; sumOfBuyQuantities?: number; isSinglePrice?: boolean; estimatedPrice?: number } }).result;
  if (!j?.sellPrices || !j.buyPrices) return null;
  const sell = j.sellPrices.map((p, i) => ({ price: p, qty: j.sellQuantities?.[i] ?? 0 })).filter(x => x.price > 0).sort((a, b) => a.price - b.price);
  const buy = j.buyPrices.map((p, i) => ({ price: p, qty: j.buyQuantities?.[i] ?? 0 })).filter(x => x.price > 0).sort((a, b) => b.price - a.price);
  return { close: j.close ?? 0, sell, buy, sumSell: j.sumOfSellQuantities ?? 0, sumBuy: j.sumOfBuyQuantities ?? 0,
    single: !!j.isSinglePrice, estPrice: j.isSinglePrice ? j.estimatedPrice : undefined };
}

// 최근 공시(네이버 — 시각 포함) — ⚡체결 팝업 '새 소식'. fetchKrDisclosures 는 날짜만이라 따로
export interface RecentDisclosure { id: string; title: string; datetime: string; url: string }
export async function fetchNaverRecentDisclosures(ticker: string, size = 20): Promise<RecentDisclosure[]> {
  const r = await fetchProxied(`https://m.stock.naver.com/api/stock/${ticker}/disclosure?page=1&size=${size}`);
  if (!r.ok) throw new Error(`공시 조회 실패 (HTTP ${r.status})`);
  const rows = await r.json() as { disclosureId?: number; title?: string; datetime?: string }[];
  return (Array.isArray(rows) ? rows : []).flatMap(x => x.disclosureId && x.title && x.datetime ? [{
    id: String(x.disclosureId), title: x.title.replace(/^[^)]*\(주\)\s*/, ""), datetime: x.datetime,
    url: `https://m.stock.naver.com/domestic/stock/${ticker}/notice/${x.disclosureId}`,
  }] : []);
}

// 프로그램 매매 최근 n일(주) — ⚡ 실시간 탭 '오늘·5일'. 위 fetchKrProgramTrading(12개월)보다 가볍게 한 페이지만
export interface ProgramDayRow { date: string; buy: number; sell: number; net: number; arbNet: number; nonArbNet: number }
export async function fetchTossProgramRecent(code: string, size = 10): Promise<ProgramDayRow[]> {
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/stock-infos/trade/trend/program-trading?productCode=A${code}&size=${size}`);
  if (!r.ok) throw new Error(`프로그램 매매 조회 실패 (HTTP ${r.status})`);
  const j = await r.json() as { result?: { body?: Record<string, number | string>[] } };
  return (j.result?.body ?? []).flatMap(x => x.baseDate ? [{
    date: String(x.baseDate), buy: Number(x.totalBuyQuantity ?? 0), sell: Number(x.totalSellQuantity ?? 0), net: Number(x.totalNetBuyQuantity ?? 0),
    arbNet: Number(x.arbitrageNetBuyQuantity ?? 0), nonArbNet: Number(x.nonArbitrageNetBuyQuantity ?? 0),
  }] : []);
}

// 거래원(증권사별 매도·매수 상위 5 + 외국계 합계) — 토스 mds/broker/trading-ranking, 장중 실시간. 값 = 원
export interface BrokerSide { name: string; vol: number; val: number; foreign: boolean }
export interface BrokerRanking {
  rows: { ask: BrokerSide; bid: BrokerSide }[];   // 같은 줄의 매도(ask)·매수(bid)는 서로 다른 증권사(각각의 순위)
  foreign: { askVol: number; askVal: number; bidVol: number; bidVal: number };
  updatedAt: string;
}
export async function fetchTossBrokerRanking(code: string): Promise<BrokerRanking | null> {
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/mds/broker/trading-ranking?code=A${code}`);
  if (!r.ok) throw new Error(`거래원 조회 실패 (HTTP ${r.status})`);
  const j = (await r.json() as { result?: Record<string, unknown> & { top5ActivityList?: Record<string, unknown>[] } }).result;
  if (!j?.top5ActivityList) return null;
  const n = (v: unknown) => Number(v ?? 0);
  return {
    rows: j.top5ActivityList.map(x => ({
      ask: { name: String(x.askBrokerName ?? ""), vol: n(x.askTradingVolume), val: n(x.askTradingValue), foreign: x.askBrokerForeignYn === "Y" },
      bid: { name: String(x.bidBrokerName ?? ""), vol: n(x.bidTradingVolume), val: n(x.bidTradingValue), foreign: x.bidBrokerForeignYn === "Y" },
    })),
    foreign: { askVol: n(j.askForeignTradingVolume), askVal: n(j.askForeignTradingValue), bidVol: n(j.bidForeignTradingVolume), bidVal: n(j.bidForeignTradingValue) },
    updatedAt: String(j.updatedAt ?? ""),
  };
}

/** 오늘 1분봉(국내, 토스) — 실시간 체결을 켜기 전 구간을 가격·거래량으로 채운다(사용자 2026-11-09 "빈 값에서 시작해서").
 *  최신 → 과거 450개씩, 오늘 것만(08:00 NXT 프리부터 최대 2콜). 반환은 시각 오름차순 */
// 오늘 1분봉이 하나도 없으면(주말·장 전) 마지막 거래일 1분봉 — 장 마감 뒤엔 바로 전 거래일 그래프(사용자 2026-11-21 "장마감 후에는 바로 전날 그래프, 국내도")
export async function fetchTossMinuteLatest(code: string): Promise<{ date: string; base?: number; bars: { t: string; close: number; volume: number }[] }> {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  let date = "", base: number | undefined;
  const out: { t: string; close: number; volume: number }[] = [];
  let from: string | undefined;
  for (let page = 0; page < 2; page++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/A${code}/min:1?count=450${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; volume?: number; base?: number }[]; nextDateTime?: string } }).result;
    const cs = res?.candles ?? [];
    let older = false;
    for (const c of cs) {
      if (!c.dt || !(c.close! > 0)) continue;
      const d = c.dt.slice(0, 10);
      if (!date) { date = d > today ? today : d; base = c.base; }   // 최신→과거 — 첫 봉의 날짜가 마지막 거래일, base = 그날의 전일 종가
      if (d !== date) { older = true; continue; }
      out.push({ t: c.dt.slice(11, 16), close: c.close!, volume: c.volume ?? 0 });
    }
    if (older || !cs.length || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return { date, base, bars: out.sort((a, b) => a.t.localeCompare(b.t)) };
}

/** 오늘 말고 **바로 전 거래일** 1분봉(토스) — 체결 그래프 앞에 어제를 붙일 때(사용자 2026-12-03 "국내도 어제 시작가부터").
 *  base = 그날의 전일 종가(그날 % 기준). 오늘 봉(최대 720)을 지나야 하니 4쪽까지 */
export async function fetchTossMinutePrevDay(code: string): Promise<{ date: string; base?: number; bars: { t: string; close: number; volume: number }[] }> {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  let date = "", base: number | undefined;
  const out: { t: string; close: number; volume: number }[] = [];
  let from: string | undefined;
  for (let page = 0; page < 4; page++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/A${code}/min:1?count=450${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; volume?: number; base?: number }[]; nextDateTime?: string } }).result;
    const cs = res?.candles ?? [];
    let older = false;
    for (const c of cs) {
      if (!c.dt || !(c.close! > 0)) continue;
      const d = c.dt.slice(0, 10);
      if (d >= today) continue;
      if (!date) { date = d; base = c.base; }
      if (d !== date) { older = true; continue; }
      out.push({ t: c.dt.slice(11, 16), close: c.close!, volume: c.volume ?? 0 });
    }
    if (older || !cs.length || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return { date, base, bars: out.sort((a, b) => a.t.localeCompare(b.t)) };
}

export async function fetchTossMinuteToday(code: string): Promise<{ t: string; close: number; volume: number }[]> {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const out: { t: string; close: number; volume: number }[] = [];
  let from: string | undefined;
  for (let page = 0; page < 2; page++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/A${code}/min:1?count=450${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; volume?: number }[]; nextDateTime?: string } }).result;
    const cs = res?.candles ?? [];
    let older = false;
    for (const c of cs) {
      if (!c.dt || !(c.close! > 0)) continue;
      if (c.dt.slice(0, 10) !== today) { older = true; continue; }
      out.push({ t: c.dt.slice(11, 16), close: c.close!, volume: c.volume ?? 0 });
    }
    if (older || !cs.length || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return out.sort((a, b) => a.t.localeCompare(b.t));
}

/** 최근 며칠 1분봉(국내, 토스) — 백테스트용. 450개씩 pages 번 이어 받아 날짜별로 묶는다(오래된 날 → 최근 날, 각 날은 시각순) */
export async function fetchTossMinuteDays(code: string, pages = 4): Promise<{ date: string; bars: { t: string; close: number; vol: number }[] }[]> {
  const by = new Map<string, { t: string; close: number; vol: number }[]>();
  let from: string | undefined;
  for (let p = 0; p < pages; p++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/kr-s/A${code}/min:1?count=450${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; volume?: number }[]; nextDateTime?: string } }).result;
    const cs = res?.candles ?? [];
    for (const c of cs) {
      if (!c.dt || !(c.close! > 0)) continue;
      const d = c.dt.slice(0, 10);
      (by.get(d) ?? by.set(d, []).get(d)!).push({ t: c.dt.slice(11, 16), close: c.close!, vol: c.volume ?? 0 });
    }
    if (!cs.length || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([date, bars]) => ({ date, bars: bars.sort((x, y) => x.t.localeCompare(y.t)) }));
}

export async function fetchTossTicks(code: string, count = 300): Promise<TossTick[]> {
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-prices/A${code}/ticks?count=${Math.min(300, count)}`);
  if (!r.ok) throw new Error(`체결 조회 실패 (HTTP ${r.status})`);
  const j = await r.json() as { result?: { time?: string; price?: number; volume?: number; tradeType?: string; cumulativeVolume?: number }[] };
  return (j.result ?? []).flatMap(t => t.time && t.price && t.volume && (t.tradeType === "BUY" || t.tradeType === "SELL")
    ? [{ time: t.time, price: t.price, volume: t.volume, side: t.tradeType, cum: t.cumulativeVolume ?? 0 }] : []);
}

// 미국 종목 체결(토스) — 국내 fetchTossTicks 와 같은 주소에 토스 미국 코드(US…/NAS…) 그대로. 시각은 한국 시각, 가격은 달러 + 원화(priceKrw).
//   반도체 수급(미국) 탭(사용자 2026-11-21). base = 직전 정규장 종가(달러) — 등락률 기준
export interface TossUsTick extends TossTick { priceKrw: number; base?: number; baseKrw?: number }
//   ⚠️ 미국 종목은 count 100 이 상한(200 부터 HTTP 400, 실측 2026-11-21) — 엔비디아처럼 체결이 많으면 5초 사이 100건을 넘어 일부만 받는다(표본)
// 미국 종목 오늘(ET 날짜) 1분봉 — 화면을 켜기 전 구간의 가격·거래량(매수·매도 구분은 없다). t = ET "HH:MM", amt = 원화 거래대금(토스 환율)
//   반도체 수급(미국) 탭이 체결이 없는 분을 회색 막대로 채운다(사용자 2026-11-21 "켜기 전의 거래기록은 없어?"). 한 페이지 400봉, 프리~애프터 960분이라 최대 3페이지
export async function fetchTossUsMinuteToday(tossCode: string, etDate: string, count = 400): Promise<{ t: string; close: number; volume: number; amt: number; base?: number }[]> {
  const out: { t: string; close: number; volume: number; amt: number; base?: number }[] = [];
  let from: string | undefined;
  for (let page = 0; page < (count > 400 ? 3 : 1); page++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/us-s/${tossCode}/min:1?count=${Math.min(400, count)}${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; volume?: number; base?: number }[]; nextDateTime?: string; exchangeRate?: number } }).result;
    const fx = res?.exchangeRate ?? 0;
    let older = false;
    for (const c of res?.candles ?? []) {
      if (!c.dt || !(c.close! > 0)) continue;
      if (c.dt.slice(0, 10) !== etDate) { older = true; continue; }   // dt 는 ET(-05:00/-04:00) 시각 그대로
      out.push({ t: c.dt.slice(11, 16), close: c.close!, volume: c.volume ?? 0, amt: (c.close! * (c.volume ?? 0)) * fx, base: c.base });
    }
    if (older || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return out.sort((a, b) => a.t.localeCompare(b.t));
}

// 미국 종목 최근 N시간 5분봉 — 반도체 수급(미국) 48시간 그래프(사용자 2026-11-21 "그래프를 48시간으로 고정"). t = 시각(ms), base = 그 봉의 기준(직전 정규장 종가)
//   min:5 는 한 번에 400봉(약 33시간)이 상한(600 이면 0건, 실측) → nextDateTime 으로 이어 받는다
//   interval "min:1" 도 같은 꼴(400봉 ≈ 6.6시간) — 6시간 이하 기간은 1분봉으로(사용자 2026-11-21 기간 선택)
export async function fetchTossUs5mHours(tossCode: string, hours = 48, interval: "min:1" | "min:5" = "min:5"): Promise<{ t: number; close: number; base?: number; volume?: number }[]> {
  // 기준 = 가장 최근 봉에서 N시간 전 — '지금'에서 재면 주말·휴장엔 지난 거래일이 잘렸다(사용자 2026-11-23 월요일 아침 그래프가 오른쪽 끝에만)
  let since = -Infinity;
  const out: { t: number; close: number; base?: number; volume?: number }[] = [];
  let from: string | undefined;
  for (let page = 0; page < 4; page++) {
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v1/c-chart/us-s/${tossCode}/${interval}?count=400${from ? `&from=${encodeURIComponent(from)}` : ""}`);
    if (!r.ok) break;
    const res = ((await r.json()) as { result?: { candles?: { dt?: string; close?: number; base?: number; volume?: number }[]; nextDateTime?: string } }).result;
    let older = false;
    for (const c of res?.candles ?? []) {
      const t = c.dt ? Date.parse(c.dt) : NaN;
      if (!Number.isFinite(t) || !(c.close! > 0)) continue;
      if (since === -Infinity) since = t - hours * 3600_000;   // 첫 봉(최신)이 기준
      if (t < since) { older = true; continue; }
      out.push({ t, close: c.close!, base: c.base, volume: c.volume });
    }
    if (older || !res?.nextDateTime) break;
    from = res.nextDateTime;
  }
  return out.sort((a, b) => a.t - b.t);
}

export async function fetchTossUsTicks(tossCode: string, count = 100): Promise<TossUsTick[]> {
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v2/stock-prices/${tossCode}/ticks?count=${Math.min(100, count)}`);
  if (!r.ok) throw new Error(`체결 조회 실패 (HTTP ${r.status})`);
  const j = await r.json() as { result?: { time?: string; price?: number; priceKrw?: number; base?: number; baseKrw?: number; volume?: number; tradeType?: string; cumulativeVolume?: number }[] };
  return (j.result ?? []).flatMap(t => t.time && t.price && t.volume && (t.tradeType === "BUY" || t.tradeType === "SELL")
    ? [{ time: t.time, price: t.price, priceKrw: t.priceKrw ?? 0, base: t.base, baseKrw: t.baseKrw, volume: t.volume, side: t.tradeType, cum: t.cumulativeVolume ?? 0 }] : []);
}

// ─── 코스피200 선물·옵션 실시간 (한국경제 markets.hankyung.com) ─────────────
//   네이버 선물 수급은 20분 늦지만 한경 시세는 실시간이다(실측 11:23 요청 → 11:23:12 체결).
//   인증 헤더(사이트 공개 키)는 프록시가 붙인다 — 프론트엔드 번들의 값을 그대로(사이트가 바꾸면 401).
//   옵션은 **투자자별 수급이 아니라 시세**(행사가별 현재가·거래량·미결제) — 풋/콜 비율로 분위기를 본다.
export interface KrFuturesLive {
  price: number; chg: number; pct: number; open: number; high: number; low: number;
  volume: number; oi: number; oiChg: number; basis: number; time: string; month: string;
}
const HK = "https://markets.hankyung.com/api/v2/future/option";
type HkTrader = { chetime?: string; curprc?: number | string; chgprc?: number | string; chgrate?: number | string; openprc?: number | string;
  highprc?: number | string; lowprc?: number | string; volume?: string; mivol?: number | string; basis?: number | string };
type HkOptRow = { stkprice?: string; premivol?: string; option_trader?: HkTrader };
const hkTime = (t?: string) => (t && t.length >= 6 ? `${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}` : "");
type HkKind = "kospi200" | "kosdaq150";
const hkDetailMemo = new Map<HkKind, { at: number; p: Promise<{ future?: { kr_name?: string; premivol?: string; future_trader?: HkTrader }; lastDates?: string[] } | null> }>();
function loadHkDetail(kind: HkKind = "kospi200") {
  const m = hkDetailMemo.get(kind);
  if (m && Date.now() - m.at < 4_000) return m.p;   // 선물·옵션이 같은 응답을 쓴다 — 한 번만
  const p = fetchProxied(`${HK}/${kind}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  hkDetailMemo.set(kind, { at: Date.now(), p });
  return p;
}
export async function fetchKrFuturesLive(kind: HkKind = "kospi200"): Promise<KrFuturesLive | null> {
  const j = await loadHkDetail(kind);
  const f = j?.future, t = f?.future_trader;
  const n = (v: unknown) => Number(v) || 0;
  if (!t || !(n(t.curprc) > 0)) return null;
  return {
    price: n(t.curprc), chg: n(t.chgprc), pct: n(t.chgrate), open: n(t.openprc), high: n(t.highprc), low: n(t.lowprc),
    // 미결제 mivol 은 **천 계약** 단위(144.69 = 144,690 — 전일 premivol 145866 과 비교해 확인)
    volume: n(t.volume), oi: Math.round(n(t.mivol) * 1000), oiChg: Math.round(n(t.mivol) * 1000) - n(f?.premivol),
    basis: n(t.basis), time: hkTime(t.chetime), month: f?.kr_name ?? "",
  };
}

export interface OptionSummary {
  month: string;               // 만기일 "YYYYMMDD"(근월물)
  atm: number;                 // 가운데 행사가
  callVol: number; putVol: number;   // 받은 행사가 범위의 당일 거래량 합
  callOi: number; putOi: number;     // 미결제약정 합
  callOiChg: number; putOiChg: number;   // 전일 대비 미결제 증감
  maxCallOi?: number; maxPutOi?: number; // 미결제가 가장 많은 행사가(콜=위 저항·풋=아래 지지로 흔히 본다)
  range: [number, number];     // 받은 행사가 범위
  time: string;
  strikes?: OptStrike[];       // 행사가별 미결제·증감(사용자 2026-12-07 "행사가를 얼마로 풋/콜을 샀는지" — 누가 샀는지는 출처 없음)
  preOpen?: boolean;           // 장 전(오늘 미결제 아직 0) — 미결제 = 어제 값, 증감은 없음
}
/** 행사가 하나 — k 행사가, 미결제(계약)와 전일 대비 증감 */
export interface OptStrike { k: number; callOi: number; putOi: number; callChg: number; putChg: number; callVol?: number; putVol?: number }   // vol = 오늘 그 행사가 거래량(흐린 막대, 사용자 2026-12-10)
// 근월물 옵션 — 행사가가 위에서부터(높은 값 먼저) 10개씩 페이지로 온다(343개 = 35쪽).
//   지금 가격 근처 3쪽(약 ±37pt)만 받는다 — 1분마다 3~4콜.
export async function fetchKospi200OptionSummary(underlying: number): Promise<OptionSummary | null> {
  const d = await loadHkDetail();
  const month = d?.lastDates?.[0];
  if (!month || !(underlying > 0)) return null;
  const page = async (p: number) => {
    const r = await fetchProxied(`${HK}/kospi200-list?lastDate=${month}&page=${p}`);
    if (!r.ok) return null;
    const j = await r.json() as { data?: Record<string, { call?: HkOptRow[]; put?: HkOptRow[] }> | { call?: HkOptRow[]; put?: HkOptRow[] }[]; last_page?: number };
    // 1쪽은 배열, 2쪽부터는 {"10": …} 객체로 온다(라라벨 페이지네이션) — 둘 다 배열로
    return { last_page: j.last_page, data: Object.values(j.data ?? {}) };
  };
  const first = await page(1);
  const rows0 = first?.data ?? [];
  const top = Number(rows0[0]?.call?.[0]?.stkprice ?? 0), step = Math.abs(top - Number(rows0[1]?.call?.[0]?.stkprice ?? top)) || 2.5;
  if (!top) return null;
  const idx = Math.max(0, Math.round((top - underlying) / step));
  // 가운데 행사가 위·아래 15개씩(±37.5pt) 이 걸치는 쪽들 — 보통 3~4쪽
  const lastPage = first?.last_page ?? 1;
  const p0 = Math.max(1, Math.floor((idx - 15) / 10) + 1), p1 = Math.min(lastPage, Math.floor((idx + 15) / 10) + 1);
  const pages = await Promise.all(Array.from({ length: p1 - p0 + 1 }, (_, i) => p0 + i).map(p => (p === 1 ? Promise.resolve(first) : page(p))));
  const n = (v: unknown) => Number(v) || 0;
  let callVol = 0, putVol = 0, callOi = 0, putOi = 0, callPre = 0, putPre = 0, lo = Infinity, hi = 0, time = "";
  let maxC = { k: 0, oi: -1 }, maxP = { k: 0, oi: -1 };
  const strikes: OptStrike[] = [];
  for (const pg of pages) for (const r of pg?.data ?? []) {
    const c = r.call?.[0], p = r.put?.[0];
    const k = n(c?.stkprice ?? p?.stkprice);
    if (!k) continue;
    lo = Math.min(lo, k); hi = Math.max(hi, k);
    // 오늘 거래가 아직 없는 행사가는 mivol 이 0 으로 온다(실측 12-17 09:02 — 805 콜 0/어제 121·거래 0) → 거래 없으면 미결제도 그대로 = 어제 값
    //   (그대로 두면 증감 = −어제 전부로 '청산'처럼 보였다, 사용자 "눈에 띄게" 화면의 −58·−121 줄)
    const cv0 = n(c?.option_trader?.volume), pv0 = n(p?.option_trader?.volume);
    const co = n(c?.option_trader?.mivol) || (cv0 ? 0 : n(c?.premivol)), po = n(p?.option_trader?.mivol) || (pv0 ? 0 : n(p?.premivol));
    callVol += n(c?.option_trader?.volume); putVol += n(p?.option_trader?.volume);
    callOi += co; putOi += po; callPre += n(c?.premivol); putPre += n(p?.premivol);
    strikes.push({ k, callOi: co, putOi: po, callChg: co - n(c?.premivol), putChg: po - n(p?.premivol), callVol: n(c?.option_trader?.volume), putVol: n(p?.option_trader?.volume) });
    if (co > maxC.oi) maxC = { k, oi: co };
    if (po > maxP.oi) maxP = { k, oi: po };
    const tt = c?.option_trader?.chetime ?? "";
    if (tt > time && tt.length >= 6) time = tt;
  }
  if (!hi) return null;
  // 장 전(오늘 미결제 mivol 이 아직 0) — 그대로 두면 증감 = 0 − 어제 = 어제 미결제 전부가 '청산'으로 보이고 맥스페인·지지·저항이 안 나온다(사용자 2026-12-17 08:33 "그대로인데 ?")
  //   → 미결제 = 어제 값(premivol), 증감 = 0
  const preOpen = callVol + putVol === 0 && callPre + putPre > 0;   // 아직 오늘 거래 0 = 미결제는 전부 어제 값(위에서 행사가마다 대체)
  return {
    month, atm: top - idx * step, callVol, putVol, callOi, putOi, callOiChg: preOpen ? 0 : callOi - callPre, putOiChg: preOpen ? 0 : putOi - putPre,
    maxCallOi: maxC.oi > 0 ? maxC.k : undefined, maxPutOi: maxP.oi > 0 ? maxP.k : undefined,
    range: [lo, hi], time: hkTime(time), strikes: strikes.sort((a, b) => b.k - a.k), preOpen,
  };
}

// 코스피200 선물 1분봉(한경) — 최근 6거래일(08:45~15:45, 하루 약 411개)이 한 콜로 온다. 실시간(11:46 요청 → 11:46 봉).
//   카드 배경용 **어제+오늘** 시계열(buildTwoDaySeries 와 같은 모양): 축은 하루 08:45~15:45, 기준선은 각 날의 전일 종가
//   (봉의 close − chg_net), 세로선은 09:00(현물 개장).
export async function fetchKrFuturesMinute(kind: "kospi200" | "kosdaq150" = "kospi200"): Promise<DaySeries | null> {
  const r = await fetchProxied(`https://markets.hankyung.com/api/v2/future/${kind}/min`);
  if (!r.ok) return null;
  const rows = await r.json() as { mdate?: string; mtime?: string; close?: number; chg_net?: number }[];
  if (!Array.isArray(rows) || !rows.length) return null;
  const days = [...new Set(rows.map(x => x.mdate ?? ""))].filter(Boolean).sort();
  const today = days[days.length - 1], prevDay = days[days.length - 2];
  const START = 8 * 60 + 45, SPAN = 7 * 60;
  const frac = (t = "") => Math.min(1, Math.max(0, (Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) - START) / SPAN));
  const of = (d?: string) => rows.filter(x => x.mdate === d && (x.close ?? 0) > 0);
  const prev = of(prevDay), cur = of(today);
  if (!cur.length) return null;
  const baseOf = (xs: typeof rows) => { const l = xs[xs.length - 1]; return l ? (l.close ?? 0) - (l.chg_net ?? 0) : undefined; };
  const oi = cur.findIndex(x => (x.mtime ?? "") >= "09:00");
  // 선물 정규장 종가 15:45 — 한경 봉 시각은 시작 시각이라 15:45 전 마지막 봉, 장이 끝난 뒤에만
  const ci = cur.some(x => (x.mtime ?? "") >= "15:44") ? cur.map(x => (x.mtime ?? "") < "15:45").lastIndexOf(true) : -1;
  const kst = new Date(Date.now() + 9 * 3600_000);
  const isToday = kst.toISOString().slice(0, 10) === today, nowMin = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const fNow = isToday ? Math.min(1, Math.max(0, (nowMin - START) / SPAN)) : 1;
  // 세로선 — 09:00(현물 개장)·15:45(선물 마감) 시간표 위치
  const sess: SessionMarks = {
    open: frac("09:00"), close: frac("15:45"),
    todayOpen: isToday ? nowMin >= 9 * 60 && oi >= 0 : oi >= 0,
    todayClose: isToday ? nowMin >= 15 * 60 + 45 && oi >= 0 : ci > 0,
    prevOpen: prev.some(x => (x.mtime ?? "") >= "09:00"), prevClose: prev.some(x => (x.mtime ?? "") >= "15:40"),
  };
  return rollDay({
    closes: [...prev.map(x => x.close!), ...cur.map(x => x.close!)],
    base: baseOf(cur), prevBase: baseOf(prev), openIdx: oi >= 0 ? prev.length + oi : undefined,
    closeIdx: ci > 0 ? prev.length + ci : undefined,
    prevOpenIdx: (() => { const i = prev.findIndex(x => (x.mtime ?? "") >= "09:00"); return i > 0 ? i : undefined; })(),
    prevCloseIdx: (() => { const i = prev.map(x => (x.mtime ?? "") < "15:45").lastIndexOf(true); return i > 0 && i < prev.length - 1 ? i : undefined; })(),
    todayTimes: cur.map(x => (x.mtime ?? "").slice(0, 5)),   // 오늘 봉 시각(가설 검증 — 베이시스 시계열)
    date: today, twoDay: true, breakIdx: prev.length > 0 ? prev.length : undefined,
  }, [...prev.map(x => frac(x.mtime)), ...cur.map(x => frac(x.mtime))], prev.length, fNow, sess);
}

// 코스피200·코스닥150 **야간장 동안** 24시간 카드 — 다른 선물처럼 세션 그래프(사용자 2026-11-02 "여기는?").
//   직전 세션 = 주간장(한경 1분봉, 08:45~15:45) · 지금 세션 = 야간장(yasun 1분봉, 18:00~05:00). 굴러가는 창(rollDay), 세로선 = 세션 경계 하나.
//   기준선: 야간 = yasun 기준(카드 %와 같은 값 = 주간 종가 쪽), 주간 = 한경 전일 대비 역산.
export async function fetchKrFuturesNightSession(kind: "kospi200" | "kosdaq150"): Promise<DaySeries | null> {
  const real = kind === "kospi200" ? "^KS200" : "^KQ150";
  const [hk, night, quote] = await Promise.all([
    fetchProxied(`https://markets.hankyung.com/api/v2/future/${kind}/min`).then(r => (r.ok ? r.json() : [])).catch(() => []),
    fetchYasunCandles(real, "night").catch(() => [] as YasunCandle[]),
    fetchYasunQuote(real),
  ]) as [{ mdate?: string; mtime?: string; close?: number; chg_net?: number }[], YasunCandle[], YasunPrice | null];
  // 야간 — 마지막 세션만(30분 넘는 빈틈 뒤)
  let ns = 0;
  for (let i = night.length - 1; i > 0; i--) if (night[i].time - night[i - 1].time > 30 * 60) { ns = i; break; }
  const cur = night.slice(ns).filter(c => c.close > 0);
  if (cur.length < 2) return null;
  // 야간 세션 시작 = 첫 봉의 18:00 KST(자정 넘어 시작한 봉이면 전날 18:00)
  const k0 = new Date(cur[0].time * 1000 + 9 * 3600_000);
  const day0 = Math.floor(k0.getTime() / 86400_000) - (k0.getUTCHours() < 12 ? 1 : 0);
  const nStart = day0 * 86400_000 + 18 * 3600_000 - 9 * 3600_000, N_SPAN = 11 * 3600_000;
  // 주간 — 한경의 가장 최근 날(야간 세션 시작일과 같은 날이어야 이어진다)
  const rows = Array.isArray(hk) ? hk.filter(x => (x.close ?? 0) > 0) : [];
  const dayKey = new Date(nStart + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const prev = rows.filter(x => (x.mdate ?? "").replace(/-/g, "") === dayKey);
  const D_START = 8 * 60 + 45, D_SPAN = 7 * 60;
  const dFrac = (t = "") => Math.min(1, Math.max(0, (Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) - D_START) / D_SPAN));
  const fr = [...prev.map(x => dFrac(x.mtime)), ...cur.map(c => Math.min(1, Math.max(0, (c.time * 1000 - nStart) / N_SPAN)))];
  const fNow = Math.min(1, Math.max(0, (Date.now() - nStart) / N_SPAN));
  const nBase = quote ? quote.price - quote.change : undefined;
  const lp = prev[prev.length - 1];
  const dBase = lp ? (lp.close ?? 0) - (lp.chg_net ?? 0) : undefined;
  const bi = prev.length;
  const r = rollDay({ closes: [...prev.map(x => x.close!), ...cur.map(c => c.close)], breakIdx: bi > 0 ? bi : undefined }, fr, bi, fNow);
  const full = fNow >= 1, start = full ? 1 + ROLL_GAP : fNow, W = full ? 1 : 1 + ROLL_GAP;
  const x = (1 - start) / W;   // 세션 경계(주간 15:45 마감 = 직전 세션 끝)
  return { ...r, markXs: bi > 0 && x > 0.002 && x <= 1 ? [{ x, close: true }] : [], ...(nBase ? { base: nBase } : {}), ...(dBase && dBase > 0 ? { prevBase: dBase } : {}) };
}

// 오늘 하루 전체 체결강도(토스) — 시세 상세의 tradingStrength(매수 체결량 ÷ 매도 체결량 × 100, 장 시작부터 누적)·거래량·거래대금.
//   반도체 대시보드 '오늘 전체' 순매수 근사: 대금 × (S−100)/(S+100). 동시호가처럼 방향 없는 체결도 대금에 섞여 있어 근사다.
export interface DayStrength { strength: number; volume: number; value: number; netAmt: number }
export async function fetchTossDayStrength(codes: string[]): Promise<Map<string, DayStrength>> {
  const out = new Map<string, DayStrength>();
  const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v3/stock-prices/details?productCodes=${codes.map(c => `A${c}`).join(",")}`);
  if (!r.ok) return out;
  const j = await r.json() as { result?: { code?: string; tradingStrength?: number; volume?: number; value?: number }[] };
  for (const x of j.result ?? []) {
    const s = x.tradingStrength ?? 0, v = x.value ?? 0;
    if (!x.code || !(s > 0)) continue;
    out.set(x.code.replace(/^A/, ""), { strength: s, volume: x.volume ?? 0, value: v, netAmt: v * (s - 100) / (s + 100) });
  }
  return out;
}


// 프로그램 매매 **일별**(시장 전체, 네이버) — 가설 검증용 '최근 N거래일 차익·비차익 순매수'.
//   periodType=DAY 에 기간을 주면 그 사이 거래일이 온다(약 20일/콜, 실측 2026-10-21). 값은 그날 순매수(원, 비누적).
export interface ProgramDay { date: string; arbitrage: number; nonArbitrage: number }
export async function fetchKrProgramDaily(market: "KOSPI" | "KOSDAQ", days = 20): Promise<ProgramDay[]> {
  const end = nowKstDateStr().replace(/-/g, "");
  const start = new Date(Date.now() + 9 * 3600_000 - Math.ceil(days * 1.6) * 86400_000).toISOString().slice(0, 10).replace(/-/g, "");
  const r = await fetchProxied("https://stock.naver.com/api/domestic/market/trendProgram/chart"
    + `?tradeType=KRX&krxMarketType=${market}&bizdate=${end}&startDate=${start}&endDate=${end}&periodType=DAY`);
  if (!r.ok) throw new Error(`프로그램 일별 실패 (HTTP ${r.status})`);
  const rows = await r.json() as Record<string, unknown>[];
  return (Array.isArray(rows) ? rows : []).flatMap(x => {
    const d = String(x.bizdate ?? "");
    return d.length === 8 ? [{ date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, arbitrage: progNum(x.diffPureBuyAmt), nonArbitrage: progNum(x.biDiffPureBuyAmt) }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(-days);
}

// 오늘 5분봉(야후 v8) — 시각("HH:MM" KST)과 종가. 가설 검증의 베이시스(선물 − 코스피200 현물) 계산용.
export async function fetchYahooTodayKst(symbol: string): Promise<{ t: string; c: number }[]> {
  const r = await fetchProxied(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m`);
  if (!r.ok) return [];
  const j = await r.json() as { chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] } };
  const res = j.chart?.result?.[0], ts = res?.timestamp ?? [], cl = res?.indicators?.quote?.[0]?.close ?? [];
  // 오늘(KST) 봉만 — 장 시작 전엔 야후 1d 가 어제 세션을 줘서 배경에 어제 그래프가 깔렸다(2026-10-22)
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  return ts.flatMap((t, i) => {
    const c = cl[i], k = new Date((t + 9 * 3600) * 1000).toISOString();
    return c != null && c > 0 && k.slice(0, 10) === today ? [{ t: k.slice(11, 16), c }] : [];
  });
}

// 코스피·코스닥 지수 오늘 1분 시세(다음 금융) — 실시간(09:28 요청 → 09:28 값). 야후 한국 지수는 약 20분 늦어
//   반도체 수급 칸 배경이 장 초반에 몇 점뿐이었다(2026-10-22). 최신 → 과거로 온다. 시각("HH:MM")·종가.
//   base = 전일 종가(tradePrice − changePrice) — 증시 탭 배경 기준선용. 반도체 수급·증시 탭이 같은 쿼리키로 공유.
export async function fetchDaumIndexToday(market: "KOSPI" | "KOSDAQ"): Promise<{ points: { t: string; c: number }[]; base?: number }> {
  const r = await fetchProxied(`https://finance.daum.net/api/market_index/times?page=1&perPage=400&market=${market}`);
  if (!r.ok) return { points: [] };
  const j = await r.json() as { data?: { date?: string; tradePrice?: number; changePrice?: number }[] };
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  // 오늘 것이 없으면(주말·장 전) 마지막 거래일 — 반도체 수급 배경 코스피가 주말에 비었다(사용자 2026-11-21 "배경에 kospi 그래프도 없는데")
  const day = (j.data ?? []).some(d => d.date?.startsWith(today)) ? today : (j.data?.[0]?.date ?? "").slice(0, 10);
  const rows = (j.data ?? []).filter(d => d.date?.startsWith(day) && (d.tradePrice ?? 0) > 0);
  const top = rows[0];
  const base = top && top.changePrice != null ? top.tradePrice! - top.changePrice : undefined;
  return { points: rows.map(d => ({ t: d.date!.slice(11, 16), c: d.tradePrice! })).reverse(), base: base && base > 0 ? base : undefined };
}
