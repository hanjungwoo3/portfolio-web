// 서비스워커 — 앱을 대신해 시세를 가져온다(가정용 IP).
//
// Yahoo 는 목록에 없다. 가정용 IP 를 429("Edge: Too Many Requests")로 막기 때문에
// 확장으로 보내면 오히려 실패한다 — 앱이 Yahoo 만 클라우드 프록시로 보낸다.
const ALLOWED_HOSTS = new Set([
  "wts-info-api.tossinvest.com",
  "wts-cert-api.tossinvest.com",
  "tossinvest.com",
  "finance.naver.com",
  "m.stock.naver.com",
  "stock.naver.com",
  "polling.finance.naver.com",
  "navercomp.wisereport.co.kr",
  "api.investing.com",
  "yasun.gg",
  "finance.daum.net",
  "production.dataviz.cnn.io",
  "hq.sinajs.cn",
  "stock2.finance.sina.com.cn",
  "moneyland.co.kr",
  "markets.hankyung.com",
  "scanner.tradingview.com",
  // 야후 — 앱은 아직 여기로 안 보낸다(blocksResidentialIp 로 클라우드 프록시행).
  //   가정용 IP 가 정말 막히는지 서비스워커 콘솔에서 직접 시험하려고 열어둔 상태.
  //   v8/chart 는 crumb 이 필요 없지만 v7/quote·quoteSummary 는 필요하다.
  "query1.finance.yahoo.com",
  "query2.finance.yahoo.com",
]);

// ─── Yahoo crumb 인증 ────────────────────────────────────────
// v7/quote·quoteSummary 는 crumb 없이는 401. v8/chart 는 필요 없다(실측).
// 워커와 달리 쿠키를 직접 나를 필요가 없다 — credentials:"include" 로 부르면
// 브라우저 쿠키 저장소가 알아서 유지·전송한다.
const CRUMB_TTL_MS = 30 * 60 * 1000;
let crumbCache = null;   // { crumb, ts }

function needsCrumb(u) {
  return u.hostname.endsWith("yahoo.com") &&
         (u.pathname.includes("/quoteSummary") ||
          u.pathname.includes("/v7/finance/quote") ||
          u.pathname.includes("/v6/finance/quote"));
}

async function getYahooCrumb() {
  if (crumbCache && Date.now() - crumbCache.ts < CRUMB_TTL_MS) return crumbCache.crumb;
  try {
    // 1) 세션 쿠키 발급 — 응답은 안 봐도 된다. 쿠키만 저장소에 들어가면 된다.
    await fetch("https://fc.yahoo.com/", { credentials: "include" }).catch(() => {});
    // 2) crumb 발급 — 위에서 받은 쿠키가 자동으로 실려 나간다.
    const r = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb",
                          { credentials: "include" });
    if (!r.ok) return null;
    const c = (await r.text()).trim();
    if (!c || c.length > 50) return null;   // 에러 페이지를 crumb 으로 오인하지 않게
    crumbCache = { crumb: c, ts: Date.now() };
    return c;
  } catch {
    return null;
  }
}

// ─── 요청 헤더 재작성 ────────────────────────────────────────
// Origin·Referer 는 fetch() 로 못 바꾼다(브라우저 금지 헤더). 확장 서비스워커도 마찬가지라
// declarativeNetRequest 로 갈아끼운다. 토스는 Origin 이 tossinvest.com 이 아니면 403 이다
// (실측: Origin 없음 200 / chrome-extension:// 403 / tossinvest.com 200).
//
// ⚠️ condition.tabIds = [-1] — '탭에서 나오지 않은 요청', 즉 이 확장이 보낸 것만 대상.
//    이게 없으면 사용자가 브라우저로 토스·네이버를 볼 때까지 헤더가 바뀐다.
// 토스 — 2026-10-22 부터 `_browserId` 쿠키 없으면 400(값은 아무거나). 확장이 보내는 요청엔 브라우저의 토스 쿠키가
//   실리지 않아 확장 사용자 종목이 안 나왔다(사용자 제보 2026-10-23). 확장 시작마다 아무 값 하나를 만들어 직접 싣는다.
const TOSS_BROWSER_ID = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
// 2026-10-29 18:00 경부터 `deviceId=WTS-<32자>` 쿠키도 같이 있어야 200(둘 중 하나만이면 400, 실측) — 값은 아무거나
// 2026-11-12 저녁부터 `BTK=<아무 값>` 쿠키도 있어야 200(없으면 400 invalid-client-state, 실측 — 값은 검사하지 않는다)
const TOSS_DEVICE_ID = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const HEADER_GROUPS = [
  {
    domains: ["wts-info-api.tossinvest.com", "wts-cert-api.tossinvest.com", "tossinvest.com"],
    exclude: ["openapi.tossinvest.com"],   // requestDomains 는 하위 도메인까지 잡는다 — 공식 Open API(1.3.1~)에는 가짜 쿠키·Origin 을 싣지 않는다
    headers: { Origin: "https://tossinvest.com", Referer: "https://tossinvest.com/", Cookie: `_browserId=${TOSS_BROWSER_ID}; deviceId=WTS-${TOSS_DEVICE_ID}; BTK=${TOSS_BROWSER_ID}` },
  },
  {
    domains: ["finance.naver.com", "m.stock.naver.com", "stock.naver.com",
              "polling.finance.naver.com", "navercomp.wisereport.co.kr"],
    headers: { Referer: "https://finance.naver.com/", "Accept-Language": "ko-KR,ko;q=0.9" },
  },
  { domains: ["yasun.gg"], headers: { Referer: "https://yasun.gg/" } },
  { domains: ["finance.daum.net"], headers: { Referer: "https://finance.daum.net/" } },
  { domains: ["hq.sinajs.cn", "stock2.finance.sina.com.cn"], headers: { Referer: "https://finance.sina.com.cn/" } },   // 리튬·니켈 — 없으면 403
  {
    domains: ["markets.hankyung.com"],   // 한경 선물·옵션 — 사이트 공개 키 없으면 403
    headers: { Authorization: "Bearer 0ZdNlr7LrQoawewqweq78k6usasBsqhqSIaUarSTf8mxnHuQVh9CvKAfpUy94LhBmZMg", Referer: "https://markets.hankyung.com/" },
  },
  {
    domains: ["production.dataviz.cnn.io"],   // CNN 공포·탐욕 — 없으면 418(봇)
    headers: { Origin: "https://edition.cnn.com", Referer: "https://edition.cnn.com/", "Accept-Language": "en-US,en;q=0.9" },
  },
  {
    domains: ["query1.finance.yahoo.com", "query2.finance.yahoo.com"],
    headers: { Origin: "https://finance.yahoo.com", Referer: "https://finance.yahoo.com/" },
  },
  {
    domains: ["api.investing.com"],
    headers: {
      "domain-id": "www",
      Origin: "https://www.investing.com",
      Referer: "https://www.investing.com/",
      "Accept-Language": "en-US,en;q=0.9",
    },
  },
];

async function installRules() {
  const kisRule = {
    id: 100, priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "Origin", operation: "remove" }] },
    condition: { requestDomains: ["openapi.koreainvestment.com", "openapivts.koreainvestment.com", "openapi.tossinvest.com"], tabIds: [-1], resourceTypes: ["xmlhttprequest", "other"] },
  };
  const rules = [kisRule, ...HEADER_GROUPS.map((g, i) => ({
    id: i + 1,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: Object.entries(g.headers).map(([header, value]) => ({
        header, operation: "set", value,
      })),
    },
    condition: {
      requestDomains: g.domains,
      ...(g.exclude ? { excludedRequestDomains: g.exclude } : {}),
      tabIds: [-1],                                  // 확장이 보낸 요청만
      resourceTypes: ["xmlhttprequest", "other"],
    },
  }))];
  try {
    const old = await chrome.declarativeNetRequest.getSessionRules();
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: old.map(r => r.id),
      addRules: rules,
    });
  } catch (e) {
    console.error("[포트폴리오 프록시] 헤더 규칙 등록 실패", e);
  }
}
chrome.runtime.onInstalled.addListener(installRules);
chrome.runtime.onStartup.addListener(installRules);
installRules();   // 서비스워커가 깨어날 때마다 (세션 규칙은 재시작 시 사라진다)

// ArrayBuffer → base64. 응답을 텍스트로 넘기면 네이버 자금동향(EUC-KR) 이 깨지므로
// 바이트를 그대로 옮기고 디코딩은 앱에 맡긴다. 큰 응답에서 스택이 터지지 않게 청크 단위.
function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

async function doFetch(msg) {
  let u;
  try { u = new URL(msg.url); } catch { return { error: "invalid-url" }; }
  if (!ALLOWED_HOSTS.has(u.hostname)) return { error: `host-not-allowed: ${u.hostname}` };
  try {
    let url = msg.url;
    // Yahoo 는 쿠키가 필요하고(crumb 발급·검증), 일부 엔드포인트는 crumb 자체가 필요하다.
    const isYahoo = u.hostname.endsWith("yahoo.com");
    if (needsCrumb(u)) {
      const crumb = await getYahooCrumb();
      if (crumb) {
        const withCrumb = new URL(url);
        withCrumb.searchParams.set("crumb", crumb);
        url = withCrumb.toString();
      }
    }
    const init = msg.method === "POST"
      ? { method: "POST", body: msg.body,
          headers: msg.contentType ? { "Content-Type": msg.contentType } : {} }
      : { method: "GET" };
    if (isYahoo) init.credentials = "include";
    const r = await fetch(url, init);
    return {
      status: r.status,
      contentType: r.headers.get("Content-Type") || "application/octet-stream",
      b64: toBase64(await r.arrayBuffer()),
    };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

// 툴바 아이콘 클릭 → 앱을 탭으로 연다.
//   팝업(최대 800×600)이나 사이드 패널을 iframe 으로 감싸면 크기 제약과 축소가 따라붙는다.
//   그냥 탭으로 열면 브라우저 크기 그대로라 제약이 없고, 콘텐트 스크립트는 URL 기준으로
//   주입되므로 프록시는 똑같이 동작한다.
//   이미 열려 있으면 새로 만들지 않고 그 탭으로 이동한다.
const APP_URL = "https://hanjungwoo3.github.io/portfolio-web/";

chrome.action.onClicked.addListener(async () => {
  try {
    const [tab] = await chrome.tabs.query({ url: `${APP_URL}*` });
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: APP_URL });
    }
  } catch (e) {
    console.error("[포트폴리오] 탭 열기 실패", e);
    chrome.tabs.create({ url: APP_URL });
  }
});

// ─── 구글 액세스 토큰 ────────────────────────────────────────────
// 왜 확장이 해주나 — 웹 페이지에서 GIS 로 조용히 갱신하는 길이 막혔다.
//   prompt:"none" 이어도 GIS 는 팝업을 띄우는데, 만료 타이머에서 부르면 사용자 제스처가
//   없어 브라우저가 그 팝업을 즉시 닫는다(실측: error_callback · popup_closed).
//   그래서 웹만으로는 1시간마다 로그아웃된다.
//   chrome.identity 는 팝업을 안 쓴다 — 한 번 동의하면 interactive:false 로 조용히 재발급된다.
//
// 계정은 크롬 프로필에 로그인된 것을 쓴다(고를 수 없다). 프로필 로그인이 없으면 실패한다.
function getGoogleToken(interactive) {
  return new Promise((resolve) => {
    try {
      chrome.identity.getAuthToken({ interactive: !!interactive }, (token) => {
        const err = chrome.runtime.lastError;
        if (err || !token) { resolve({ error: err ? err.message : "no-token" }); return; }
        // 구글 액세스 토큰은 1시간이다. 확장은 만료 시각을 안 주므로 그렇게 본다.
        resolve({ token, expiresIn: 3600 });
      });
    } catch (e) {
      resolve({ error: String(e) });
    }
  });
}

// 캐시된 토큰 폐기 — 401 을 받았을 때. 안 비우면 크롬이 같은 죽은 토큰을 계속 돌려준다.
function clearGoogleToken(token) {
  return new Promise((resolve) => {
    if (!token) { resolve({ ok: true }); return; }
    try {
      chrome.identity.removeCachedAuthToken({ token }, () => resolve({ ok: true }));
    } catch {
      resolve({ ok: true });
    }
  });
}

// ─── 배경 깨우기(1.3.2~, 사용자 2026-12-14 "탭 켜져 있을 때 수집하는거 작업하자") ─────────
//   크롬은 숨긴 탭(다른 탭·최소화)의 타이머를 5분 뒤부터 1분에 한 번으로 늦춘다 → 5초 체결·1초 웹소켓 받기가 끊긴다.
//   확장이 5초마다 그 탭에 'tick' 을 보내면 탭은 메시지를 받는 즉시 깨어 할 일을 한다(메시지는 늦추지 않는다).
//   탭이 tick 마다 다시 등록(bgwake on)하므로 그 메시지가 서비스워커도 계속 깨워 둔다. 3분 동안 소식 없는 탭·닫힌 탭은 뺀다.
const WAKE = new Map();   // tabId → 마지막 등록 시각
const WAKE_MS = 5000, WAKE_TTL = 3 * 60_000;
let wakeTimer = null;
function wakeLoop() {
  const now = Date.now();
  for (const [tab, at] of WAKE) {
    if (now - at > WAKE_TTL) { WAKE.delete(tab); continue; }
    chrome.tabs.sendMessage(tab, { type: "tick" }, { frameId: 0 }).catch(() => WAKE.delete(tab));   // 맨 위 프레임만(팝업 iframe 제외)
  }
  if (!WAKE.size && wakeTimer) { clearInterval(wakeTimer); wakeTimer = null; }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "ping") { sendResponse({ ok: true }); return; }
  if (msg.type === "fetch") {
    doFetch(msg).then(sendResponse);
    return true;   // 비동기 응답
  }
  if (msg.type === "googleToken") {
    getGoogleToken(msg.interactive).then(sendResponse);
    return true;
  }
  if (msg.type === "googleTokenClear") {
    clearGoogleToken(msg.token).then(sendResponse);
    return true;
  }
  if (msg.type === "bgwake") {
    // 배경 깨우기 등록·해제(1.3.2~) — 앱 페이지 탭만
    const from = (_sender && (_sender.url || (_sender.tab && _sender.tab.url))) || "";
    const tab = _sender && _sender.tab && _sender.tab.id;
    if (tab == null || !/^https:\/\/hanjungwoo3\.github\.io\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(from)) return;
    if (msg.on) { WAKE.set(tab, Date.now()); if (!wakeTimer) wakeTimer = setInterval(wakeLoop, WAKE_MS); }
    else WAKE.delete(tab);
    return;
  }
  if (msg.type === "keysDrive") {
    // 증권사 키 드라이브 백업·복원(1.3.4~) — 이 확장의 설정 화면에서 온 것만
    const from = (_sender && _sender.url) || "";
    if (!from.startsWith(chrome.runtime.getURL("options.html"))) { sendResponse({ error: "허용되지 않은 페이지" }); return; }
    (msg.op === "restore" ? keysRestore(!!msg.interactive) : keysBackup(!!msg.interactive)).then(sendResponse, (e) => sendResponse({ error: String(e && e.message ? e.message : e) }));
    return true;
  }
  if (msg.type === "broker") {
    // 한국투자 — 앱 페이지(콘텐트 스크립트)에서 온 것만. 다른 사이트에서 온 메시지는 받지 않는다
    const from = (_sender && (_sender.url || (_sender.tab && _sender.tab.url))) || "";
    if (!/^https:\/\/hanjungwoo3\.github\.io\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(from)) { sendResponse({ error: "허용되지 않은 페이지" }); return; }
    brokerCmd(msg).then(sendResponse, (e) => sendResponse({ error: String(e && e.message ? e.message : e) }));
    return true;
  }
});

// ─── 증권사 키 구글 드라이브 백업(1.3.4~, 사용자 2026-12-17 "확장설치하면 키가 사라져 ?" → "키는 유지해야지" → 구글 드라이브) ───
//   확장을 '삭제'하면 크롬이 chrome.storage 를 지운다 → 암호문(kis_enc·toss_enc)을 드라이브 숨은 폴더(appDataFolder)에도 둔다.
//   올리는 건 **암호문 그대로**(비밀번호로 PBKDF2 25만 회 + AES-GCM) — 비밀번호·푼 키는 어디에도 안 올린다. 되살린 뒤엔 잠금만 풀면 된다.
//   언제: 키를 저장·바꾸·지울 때 올림(지우면 백업에서도 지움) / 새로 설치될 때·설정 화면을 열었는데 키가 없을 때 받아 옴.
//   ※ 웹앱도 같은 구글 앱으로 드라이브 숨은 폴더를 쓴다(portfolio.json) — 이 파일도 볼 수는 있지만 암호문이라 비밀번호 없이는 못 푼다.
const KEYS_FILE = "broker-keys-backup.json";
const DRIVE = "https://www.googleapis.com";
async function driveToken(interactive) {
  const t = await getGoogleToken(interactive);
  if (!t.token) throw new Error(`구글 로그인 필요 — ${t.error || "토큰 없음"}`);
  return t.token;
}
async function driveFindKeys(token) {
  const q = encodeURIComponent(`name='${KEYS_FILE}'`);
  const r = await fetch(`${DRIVE}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) { await clearGoogleToken(token); throw new Error("구글 로그인이 만료됨 — 다시 시도해 주세요"); }
  if (!r.ok) throw new Error(`드라이브 조회 실패 ${r.status}`);
  return ((await r.json()).files || [])[0] || null;
}
async function keysBackup(interactive) {
  const l = await chrome.storage.local.get(["kis_enc", "toss_enc"]);
  const token = await driveToken(interactive);
  const f = await driveFindKeys(token);
  if (!l.kis_enc && !l.toss_enc) {   // 둘 다 지웠다 → 백업도 지운다(안 그러면 다시 깔 때 되살아난다)
    if (f) await fetch(`${DRIVE}/drive/v3/files/${f.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    return { ok: true, deleted: true };
  }
  const body = JSON.stringify({ v: 1, savedAt: new Date().toISOString(), ...(l.kis_enc ? { kis_enc: l.kis_enc } : {}), ...(l.toss_enc ? { toss_enc: l.toss_enc } : {}) });
  let r;
  if (f) {
    r = await fetch(`${DRIVE}/upload/drive/v3/files/${f.id}?uploadType=media`, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body });
  } else {
    const bd = "pfx" + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: KEYS_FILE, parents: ["appDataFolder"], mimeType: "application/json" });
    r = await fetch(`${DRIVE}/upload/drive/v3/files?uploadType=multipart`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${bd}` },
      body: `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--` });
  }
  if (!r.ok) throw new Error(`드라이브 저장 실패 ${r.status}`);
  await chrome.storage.local.set({ keys_backup_at: Date.now() });
  return { ok: true };
}
const encOk = (e) => !!(e && typeof e.salt === "string" && typeof e.iv === "string" && typeof e.data === "string");
async function keysRestore(interactive) {
  const l = await chrome.storage.local.get(["kis_enc", "toss_enc"]);
  if (l.kis_enc && l.toss_enc) return { ok: true, restored: [] };
  const token = await driveToken(interactive);
  const f = await driveFindKeys(token);
  if (!f) return { ok: true, restored: [], none: true };
  const r = await fetch(`${DRIVE}/drive/v3/files/${f.id}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`드라이브 읽기 실패 ${r.status}`);
  const j = await r.json();
  const put = {}, restored = [];
  if (!l.kis_enc && encOk(j.kis_enc)) { put.kis_enc = j.kis_enc; restored.push("kis"); }
  if (!l.toss_enc && encOk(j.toss_enc)) { put.toss_enc = j.toss_enc; restored.push("toss"); }
  if (restored.length) { keysRestoring = true; try { await chrome.storage.local.set(put); } finally { setTimeout(() => { keysRestoring = false; }, 500); } }
  return { ok: true, restored, savedAt: j.savedAt || null };
}
// 키가 바뀌면 백업 — 되살리는 중엔 안 올린다(받은 걸 그대로 다시 올릴 필요 없음). 연달아 바뀌면 한 번만
let keysRestoring = false, keysBackupT = null;
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local" || !(ch.kis_enc || ch.toss_enc) || keysRestoring) return;
  if (keysBackupT) clearTimeout(keysBackupT);
  keysBackupT = setTimeout(() => { keysBackupT = null; void keysBackup(false).catch(() => { /* 로그인 전 등 — 설정 화면에서 다시 */ }); }, 1500);
});
// 새로 설치되면 조용히 되살리기(크롬 프로필에 구글 로그인 + 전에 동의했으면 창 없이 된다)
chrome.runtime.onInstalled.addListener((d) => { if (d && d.reason === "install") void keysRestore(false).catch(() => {}); });

// ─── 한국투자(KIS) — 앱 없이 브라우저에서(사용자 2026-12-12 "앱은 사용 안 할거야" → 확장으로) ─────────
//   데스크톱 앱(desktop/src-tauri/src/broker.rs·kis_ws.rs)이 하던 일을 그대로 옮겼다. 웹페이지에는 **결과만** 넘긴다.
//   · 키: 확장 설정 화면(options.html)에서만 넣는다 — 웹페이지 JS 는 키를 본 적이 없다.
//     비밀번호로 암호화(PBKDF2 → AES-GCM)해 chrome.storage.local 에, 푼 키는 chrome.storage.session(메모리, 브라우저를 닫으면 사라짐)에.
//   · GET 만 — 주문·정정·취소는 전부 POST 라 이 길로는 애초에 못 보낸다. 예외 POST 는 토큰(/oauth2/tokenP)·웹소켓 접속키(/oauth2/Approval) 둘뿐.
//   · 토큰은 1분에 1번만 발급(EGW00133) → session 에 두고 24시간 재사용.
const KIS_HOST = { real: "https://openapi.koreainvestment.com:9443", paper: "https://openapivts.koreainvestment.com:29443" };
const KIS_WS = { real: "ws://ops.koreainvestment.com:21000/tryitout", paper: "ws://ops.koreainvestment.com:31000/tryitout" };

async function kisCreds() {
  const s = await chrome.storage.session.get("kis_creds");
  return s.kis_creds || null;   // { id, secret, mode }
}
async function kisLocked() {
  const l = await chrome.storage.local.get("kis_enc");
  return l.kis_enc || null;     // { salt, iv, data, hint, mode }
}

let kisTokenBusy = null;
async function kisToken(force) {
  const c = await kisCreds();
  if (!c) throw new Error("한국투자 키가 잠겨 있습니다 — 확장 설정에서 잠금을 풀어 주세요");
  if (!force) {
    const t = (await chrome.storage.session.get("kis_token")).kis_token;
    if (t && t.mode === c.mode && t.exp > Date.now() / 1000 + 60) return t.token;
  }
  if (kisTokenBusy) return kisTokenBusy;
  kisTokenBusy = (async () => {
    const r = await fetch(`${KIS_HOST[c.mode]}/oauth2/tokenP`, {
      method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ grant_type: "client_credentials", appkey: c.id, appsecret: c.secret }),
    });
    const text = await r.text();
    if (r.status !== 200) {
      if (text.includes("EGW00133")) throw new Error("한국투자 토큰은 1분에 한 번만 발급됩니다 — 1분 뒤 다시 시도해 주세요");
      if ([401, 403].includes(r.status) || /EGW0000[12]/.test(text)) throw new Error("앱키·앱시크릿이 맞지 않습니다 — 확장 설정에서 다시 넣어 주세요(실전/모의 키가 다릅니다)");
      throw new Error(`한국투자 토큰 발급 실패 (${r.status}): ${text.slice(0, 200)}`);
    }
    const j = JSON.parse(text);
    const exp = Date.now() / 1000 + (Number(j.expires_in) || 86400);
    await chrome.storage.session.set({ kis_token: { token: j.access_token, exp, mode: c.mode } });
    return j.access_token;
  })();
  try { return await kisTokenBusy; } finally { kisTokenBusy = null; }
}

// 앱의 broker_status 와 같은 모양 — 잠겨 있으면 configured:false + locked:true
async function kisStatus() {
  const c = await kisCreds(), enc = await kisLocked();
  return { configured: !!c, client_id_hint: c ? c.id.slice(0, 4) : (enc ? enc.hint : ""), mode: c ? c.mode : (enc ? enc.mode : null), locked: !c && !!enc };
}

// 앱의 broker_fetch(kis) — GET 만, 경로는 /uapi/ 로 시작해야 한다
async function kisFetch(msg) {
  const path = String(msg.path || "");
  if (!path.startsWith("/uapi/") || path.includes("..") || path.includes("://")) return { error: `허용되지 않는 경로: ${path}` };
  try {
    let token = await kisToken(false);
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await kisCreds();
      if (!c) return { error: "한국투자 키가 잠겨 있습니다 — 확장 설정에서 잠금을 풀어 주세요" };
      const r = await fetch(`${KIS_HOST[c.mode]}${path}`, {
        method: "GET",
        headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${token}`,
                   appkey: c.id, appsecret: c.secret, custtype: "P", tr_id: msg.trId || "", tr_cont: msg.trCont || "" },
      });
      const body = await r.text();
      if ((r.status === 401 || /EGW0012[13]/.test(body)) && attempt === 0) { token = await kisToken(true); continue; }
      return { status: r.status, body, tr_cont: (r.headers.get("tr_cont") || "").trim() };
    }
    return { error: "요청 재시도 실패" };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

// ─── 실시간(웹소켓) — 앱의 kis_ws_poll 과 같은 약속: 웹이 1초마다 보고 싶은 종목 목록을 보내고, 그 사이 쌓인 원문을 가져간다 ───
//   키: 6자리 = 체결 · Q+코드 = 호가 · M+코드 = 거래원 · F+선물코드 = 주식선물 · O+옵션코드 = 주식옵션(1.3.5~). 30초 동안 poll 이 없으면 등록을 풀고 끊는다.
const WS = { sock: null, want: new Set(), subscribed: new Set(), buf: [], status: "", lastPoll: 0, key: "", mode: "real", fails: 0, timer: null, starting: false,
             openedAt: 0, lastSrv: "", why: "", retryAt: 0, reconnT: null };   // 끊긴 이유(1.3.3~, 사용자 2026-12-17 "웹소켓이 계속 끊깁니다" — 이유를 버리고 있었다)
const WS_MAX_CODES = 40, WS_MAX_BUF = 5000, WS_IDLE_MS = 30_000;
function wsTrId(code, paper) {
  const h = code[0];
  if (h === "Q") return paper ? "H0STASP0" : "H0UNASP0";
  if (h === "M") return paper ? "H0STMBC0" : "H0UNMBC0";
  if (h === "F") return "H0ZFCNT0";
  if (h === "O") return "H0ZOCNT0";   // 주식옵션 실시간 체결가(1.3.5~, 종목정보 옵션 칸)
  return paper ? "H0STCNT0" : "H0UNCNT0";
}
function wsSubMsg(code, on) {
  const paper = WS.mode === "paper";
  return JSON.stringify({ header: { approval_key: WS.key, custtype: "P", tr_type: on ? "1" : "2", "content-type": "utf-8" },
                          body: { input: { tr_id: wsTrId(code, paper), tr_key: /^O/.test(code) ? code.slice(1) : code.replace(/^[QMF]/, "") } } });
}
async function wsApproval() {
  const c = await kisCreds();
  if (!c) throw new Error("한국투자 키가 잠겨 있습니다 — 확장 설정에서 잠금을 풀어 주세요");
  const r = await fetch(`${KIS_HOST[c.mode]}/oauth2/Approval`, {
    method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ grant_type: "client_credentials", appkey: c.id, secretkey: c.secret }),
  });
  const text = await r.text();
  let key = "";
  try { key = JSON.parse(text).approval_key || ""; } catch { /* 본문이 JSON 아님 */ }
  if (r.status !== 200 || !key) throw new Error(`접속키 발급 실패 (${r.status}): ${text.slice(0, 160)}`);
  WS.key = key; WS.mode = c.mode;
}
function wsSync() {
  const s = WS.sock;
  if (!s || s.readyState !== WebSocket.OPEN) return;
  if (Date.now() - WS.lastPoll > WS_IDLE_MS || !WS.want.size) { wsStop(); return; }
  for (const c of [...WS.subscribed]) if (!WS.want.has(c)) { s.send(wsSubMsg(c, false)); WS.subscribed.delete(c); }
  for (const c of WS.want) {
    if (WS.subscribed.has(c)) continue;
    if (WS.mode === "paper" && c.startsWith("F")) continue;   // 모의엔 주식선물 실시간이 없다
    s.send(wsSubMsg(c, true)); WS.subscribed.add(c);
  }
}
function wsStop() {
  const s = WS.sock;
  if (s && s.readyState === WebSocket.OPEN) { for (const c of WS.subscribed) { try { s.send(wsSubMsg(c, false)); } catch { /* noop */ } } }
  try { s && s.close(); } catch { /* noop */ }
  WS.sock = null; WS.subscribed.clear();
  if (WS.reconnT) { clearTimeout(WS.reconnT); WS.reconnT = null; }
  if (WS.timer) { clearInterval(WS.timer); WS.timer = null; }
  if (WS.status === "live" || WS.status === "connecting") WS.status = "";
}
function wsConnect() {
  WS.status = "connecting";
  let s;
  try { s = new WebSocket(KIS_WS[WS.mode]); } catch (e) { WS.status = `error: 웹소켓 연결 실패 — ${e && e.message ? e.message : e}`; return; }
  WS.sock = s; WS.subscribed.clear(); WS.openedAt = 0;
  s.onopen = () => { WS.status = "live"; WS.openedAt = Date.now(); wsSync(); };
  s.onmessage = (ev) => {
    const t = String(ev.data);
    if (t[0] === "0" || t[0] === "1") {
      WS.fails = 0;
      WS.buf.push(t);
      if (WS.buf.length > WS_MAX_BUF) WS.buf.splice(0, WS.buf.length - WS_MAX_BUF);
    } else if (t.includes("PINGPONG")) {
      try { s.send(t); } catch { /* noop */ }   // 브라우저 웹소켓은 Pong 프레임을 직접 못 보낸다 — 받은 PINGPONG 을 그대로 돌려준다(공식 예제 방식)
    } else {
      // 서버 알림 — 오류면 마지막 하나를 기억(끊긴 이유로 보여 준다). 'ALREADY IN SUBSCRIBE' 는 다시 등록한 것뿐이라 무시
      try {
        const v = JSON.parse(t), b = v.body || {};
        if (b.rt_cd && b.rt_cd !== "0" && !/ALREADY IN SUBSCRIBE/i.test(b.msg1 || "")) { WS.lastSrv = `${b.msg_cd || ""} ${b.msg1 || ""}`.trim(); WS.status = `error: ${WS.lastSrv}`; }
      } catch { /* noop */ }
    }
  };
  s.onclose = (ev) => {
    if (WS.sock !== s) return;   // 일부러 끊은 것
    WS.sock = null; WS.subscribed.clear();
    WS.fails++;
    // 이유 — 연결 자체가 안 됐나 / 붙었다가 끊겼나(몇 초 만에) + 닫힘 코드 + 서버가 마지막에 보낸 오류
    WS.why = WS.openedAt
      ? `연결 ${Math.round((Date.now() - WS.openedAt) / 1000)}초 뒤 끊김(코드 ${ev.code}${ev.reason ? ` ${ev.reason}` : ""})${WS.lastSrv ? ` · 서버: ${WS.lastSrv}` : ""}`
      : `연결이 안 됨(코드 ${ev.code}) — 브라우저가 막았거나 서버가 받지 않음`;
    if (WS.fails >= 5) { WS.status = `error: 웹소켓이 계속 끊깁니다 — ${WS.why}`; WS.retryAt = Date.now() + 60_000; return; }
    // 다시 붙기는 이 타이머 하나만 — poll 이 그 사이 또 붙으면 같은 접속키로 연결이 둘이 돼 한투가 하나를 끊었다(1.3.3)
    if (Date.now() - WS.lastPoll < WS_IDLE_MS && WS.want.size) WS.reconnT = setTimeout(() => { WS.reconnT = null; if (!WS.sock) wsConnect(); }, 2000 * WS.fails);
  };
  s.onerror = () => { if (!WS.openedAt) WS.status = "error: 웹소켓 연결 실패(브라우저가 막았거나 서버 응답 없음)"; };
  if (!WS.timer) WS.timer = setInterval(wsSync, 500);
}
async function kisWsPoll(msg) {
  const codes = (Array.isArray(msg.codes) ? msg.codes : [])
    .filter(c => /^[QMF]?[\dA-Za-z]{6}$/.test(String(c)) || /^O[\dA-Za-z]{8,9}$/.test(String(c))).slice(0, WS_MAX_CODES);   // O+옵션코드(9자리) = 주식옵션(1.3.5~). 한투 한 연결 한도 41
  WS.want = new Set(codes);
  WS.lastPoll = Date.now();
  // 5번 끊기면 1분 쉬고 다시(예전엔 다음 poll 에 바로 다시 — 접속키를 계속 새로 받으며 돌았다)
  if (!WS.sock && !WS.reconnT && WS.want.size && !WS.starting && Date.now() >= WS.retryAt) {
    WS.starting = true;
    try { await wsApproval(); WS.fails = 0; WS.lastSrv = ""; wsConnect(); }
    catch (e) { WS.status = `error: ${e && e.message ? e.message : e}`; }
    finally { WS.starting = false; }
  }
  if (!WS.want.size && WS.sock) wsStop();
  const data = WS.buf.splice(0);
  const status = WS.status;
  if (status.startsWith("error") && !WS.sock && !WS.reconnT && Date.now() >= WS.retryAt) { WS.status = ""; WS.fails = 0; }   // 쉬는 시간이 지나면 다음 poll 에서 다시 시도
  return { status, data };
}

// ─── 토스증권 Open API(1.3.1~, 사용자 2026-12-12 "토스 연결 어떻게 해?" → "진행해") ───
//   앱(broker.rs)과 같은 규칙: 토큰은 HTTP Basic + 폼(grant_type) — 본문에 id/secret 을 넣으면 401(실측 2026-09-09), 경로 /api/v1/, 계좌 헤더 X-Tossinvest-Account.
//   ⚠️ 허용 IP 필수 — 요청은 이 브라우저가 쓰는 인터넷의 공인 IP 로 나간다. 등록 안 된 곳(회사·테더링·VPN)이면 403.
//   한도: 계좌성 경로는 1.1초에 1건, 그 밖(시세)은 0.08초.
const TOSS_HOST = "https://openapi.tossinvest.com";
const TOSS_SLOW = ["/api/v1/accounts", "/api/v1/holdings", "/api/v1/orders", "/api/v1/conditional-orders", "/api/v1/buying-power", "/api/v1/sellable-quantity", "/api/v1/commissions"];
const tossNext = { account: 0, market: 0 };
async function tossTurn(path) {
  const g = TOSS_SLOW.some(p => path.startsWith(p)) ? "account" : "market", gap = g === "account" ? 1100 : 80;
  const now = Date.now(), at = Math.max(now, tossNext[g]);
  tossNext[g] = at + gap;
  if (at > now) await new Promise(r => setTimeout(r, at - now));
}
async function tossCreds() { return (await chrome.storage.session.get("toss_creds")).toss_creds || null; }
let tossTokenBusy = null;
async function tossToken(force) {
  const c = await tossCreds();
  if (!c) throw new Error("토스 키가 잠겨 있습니다 — 확장 설정에서 잠금을 풀어 주세요");
  if (!force) {
    const t = (await chrome.storage.session.get("toss_token")).toss_token;
    if (t && t.exp > Date.now() / 1000 + 60) return t.token;
  }
  if (tossTokenBusy) return tossTokenBusy;
  tossTokenBusy = (async () => {
    const r = await fetch(`${TOSS_HOST}/oauth2/token`, {
      method: "POST",
      headers: { authorization: `Basic ${btoa(`${c.id}:${c.secret}`)}`, "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    const text = await r.text();
    if (r.status !== 200) {
      const b = text.toLowerCase();
      if (r.status === 403 || b.includes("edge-blocked")) throw new Error("토스가 요청을 막았습니다(403) — 지금 인터넷의 공인 IP 가 토스 Open API 허용 IP 에 등록돼 있는지 확인해 주세요(집·회사·테더링·VPN 이 바뀌면 다시 등록). 확장 설정 화면에서 지금 IP 를 볼 수 있습니다");
      if (r.status === 401 || b.includes("invalid_client")) throw new Error("토스 키가 맞지 않습니다(invalid_client) — WTS 설정 > Open API 의 복사 버튼으로 다시 넣어 주세요");
      throw new Error(`토스 토큰 발급 실패 (${r.status}): ${text.slice(0, 200)}`);
    }
    const j = JSON.parse(text);
    const exp = Date.now() / 1000 + (Number(j.expires_in) || 3600);
    await chrome.storage.session.set({ toss_token: { token: j.access_token, exp } });
    return j.access_token;
  })();
  try { return await tossTokenBusy; } finally { tossTokenBusy = null; }
}
async function tossStatus() {
  const c = await tossCreds(), enc = (await chrome.storage.local.get("toss_enc")).toss_enc || null;
  return { configured: !!c, client_id_hint: c ? c.id.slice(0, 4) : (enc ? enc.hint : ""), mode: null, locked: !c && !!enc };
}
async function tossFetch(msg) {
  const path = String(msg.path || "");
  if (!path.startsWith("/api/v1/") || path.includes("..") || path.includes("://")) return { error: `허용되지 않는 경로: ${path}` };
  try {
    let token = await tossToken(false);
    for (let attempt = 0; attempt < 2; attempt++) {
      await tossTurn(path);
      const headers = { authorization: `Bearer ${token}` };
      if (msg.account) headers["X-Tossinvest-Account"] = String(msg.account);
      const r = await fetch(`${TOSS_HOST}${path}`, { method: "GET", headers });
      const body = await r.text();
      if (r.status === 401 && attempt === 0) { token = await tossToken(true); continue; }
      return { status: r.status, body, tr_cont: "" };
    }
    return { error: "요청 재시도 실패" };
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

// 웹페이지 → 앱과 같은 명령 이름(broker_status·broker_fetch·kis_ws_poll)
async function brokerCmd(msg) {
  const a = msg.args || {};
  if (msg.cmd === "broker_status") return a.broker === "kis" ? await kisStatus() : a.broker === "toss" ? await tossStatus() : { error: "모르는 증권사" };
  if (msg.cmd === "broker_fetch") return a.broker === "kis" ? await kisFetch(a) : a.broker === "toss" ? await tossFetch(a) : { error: "모르는 증권사" };
  if (msg.cmd === "kis_ws_poll") return await kisWsPoll(a);
  if (msg.cmd === "open_options") { chrome.runtime.openOptionsPage(); return { ok: true }; }
  return { error: `모르는 명령: ${msg.cmd}` };
}

// 설정 화면이 키를 바꾸거나 잠그면 토큰·웹소켓을 정리
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "session" && ch.kis_creds) { wsStop(); WS.status = ""; WS.fails = 0; WS.key = ""; WS.retryAt = 0; }
  if (area === "session" && ch.toss_creds) { void chrome.storage.session.remove("toss_token"); }
});
