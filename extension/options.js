// 증권사 키 — 저장(암호화)·잠금 풀기·잠그기·지우기. background.js 와 같은 저장 자리를 쓴다.
//   local.kis_enc / local.toss_enc = { salt, iv, data, hint, mode? } — PBKDF2(비밀번호, 25만 회) → AES-GCM 으로 {id, secret} 을 암호화
//   session.kis_creds / session.toss_creds = { id, secret, mode? } — 푼 키(메모리, 브라우저를 닫으면 사라짐)
//   비밀번호는 두 증권사가 **같은 것 하나** — 잠금 풀기 한 번에 둘 다 풀린다. 이미 하나가 있으면 새로 저장할 때 그 비밀번호가 맞아야 한다.
//   웹페이지는 이 값들을 읽을 수 없다(session 기본 접근 = 확장 내부만, local 은 암호문만).
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const B = { kis: { enc: "kis_enc", creds: "kis_creds", token: "kis_token" }, toss: { enc: "toss_enc", creds: "toss_creds", token: "toss_token" } };
const editing = { kis: false, toss: false };

async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base,
                                 { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function decryptEntry(e, pw) {
  const key = await deriveKey(pw, unb64(e.salt));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, key, unb64(e.data));
  return JSON.parse(dec.decode(plain));
}
async function encryptEntry(obj, pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pw, salt);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
  return { salt: b64(salt), iv: b64(iv), data: b64(data) };
}
async function all() {
  const l = await chrome.storage.local.get(["kis_enc", "toss_enc"]);
  const s = await chrome.storage.session.get(["kis_creds", "toss_creds"]);
  return { kisEnc: l.kis_enc, tossEnc: l.toss_enc, kis: s.kis_creds, toss: s.toss_creds };
}
function say(text, cls) { const m = $("msg"); m.textContent = text; m.className = cls || "muted"; }

/** 저장할 때 쓸 비밀번호 확인 — 이미 저장된 게 있으면 그걸 풀 수 있어야(같은 비밀번호), 없으면 새로 정하기(8자+, 확인 일치) */
async function checkPw() {
  const pw = $("pw").value, a = await all(), other = a.kisEnc || a.tossEnc;
  if (other) {
    try { await decryptEntry(other, pw); return pw; } catch { say("비밀번호가 기존과 다릅니다 — 이미 저장한 키와 같은 비밀번호를 써 주세요", "err"); return null; }
  }
  if (pw.length < 8) { say("비밀번호는 8자 이상으로 정해 주세요", "err"); return null; }
  if (pw !== $("pw2").value) { say("비밀번호 확인이 다릅니다", "err"); return null; }
  return pw;
}

async function render() {
  const a = await all();
  const st = (el, creds, e, label) => {
    if (creds) { el.textContent = `연결 가능${label ? `(${label})` : ""} · 키 ${creds.id.slice(0, 4)}…`; el.className = "st ok"; }
    else if (e) { el.textContent = `잠김 · 키 ${e.hint}…`; el.className = "st warn"; }
    else { el.textContent = "키 없음"; el.className = "st err"; }
  };
  st($("kisSt"), a.kis, a.kisEnc, a.kis ? (a.kis.mode === "paper" ? "모의" : "실전") : "");
  st($("tossSt"), a.toss, a.tossEnc, "");
  const any = a.kisEnc || a.tossEnc, locked = (a.kisEnc && !a.kis) || (a.tossEnc && !a.toss);
  $("pw2Box").classList.toggle("hidden", !!any);
  $("unlockBtn").classList.toggle("hidden", !locked);
  $("lockBtn").classList.toggle("hidden", !(a.kis || a.toss));
  $("pwHelp").textContent = !any ? "처음이면 새 비밀번호(8자 이상)를 정해 아래 키와 함께 저장합니다. 두 증권사가 같은 비밀번호를 씁니다."
    : locked ? "브라우저를 다시 켜서 잠겼습니다. 비밀번호를 넣고 잠금 풀기를 눌러 주세요."
    : "키를 새로 넣거나 바꿀 때도 같은 비밀번호를 넣어 주세요.";
  $("kisForm").classList.toggle("hidden", !!a.kisEnc && !editing.kis);
  $("kisEdit").classList.toggle("hidden", !a.kisEnc || editing.kis);
  $("kisClear").classList.toggle("hidden", !a.kisEnc);
  $("tossForm").classList.toggle("hidden", !!a.tossEnc && !editing.toss);
  $("tossEdit").classList.toggle("hidden", !a.tossEnc || editing.toss);
  $("tossClear").classList.toggle("hidden", !a.tossEnc);
  if (a.kisEnc) document.querySelectorAll("input[name=mode]").forEach((r) => { r.checked = r.value === a.kisEnc.mode; });
}

async function saveBroker(b, id, secret, mode) {
  if (!id || !secret) return say("두 칸을 모두 넣어 주세요", "err");
  const pw = await checkPw(); if (!pw) return;
  const e = await encryptEntry({ id, secret }, pw);
  await chrome.storage.local.set({ [B[b].enc]: { ...e, hint: id.slice(0, 4), ...(mode ? { mode } : {}) } });
  await chrome.storage.session.set({ [B[b].creds]: { id, secret, ...(mode ? { mode } : {}) } });
  await chrome.storage.session.remove(B[b].token);   // 키가 바뀌면 토큰도 새로
  editing[b] = false;
  $("pw").value = ""; $("pw2").value = "";
  say("저장했습니다. 웹 설정에서 '상태 다시 보기' → '연결 시험'을 눌러 확인해 주세요.", "ok");
  render();
}
$("kisSave").onclick = async () => {
  await saveBroker("kis", $("appKey").value.trim(), $("appSecret").value.trim(), document.querySelector("input[name=mode]:checked").value);
  $("appKey").value = ""; $("appSecret").value = "";
};
$("tossSave").onclick = async () => {
  await saveBroker("toss", $("tossId").value.trim(), $("tossSecret").value.trim());
  $("tossId").value = ""; $("tossSecret").value = "";
};

$("unlockBtn").onclick = async () => {
  const a = await all(), pw = $("pw").value;
  let n = 0, bad = false;
  for (const [b, e] of [["kis", a.kisEnc], ["toss", a.tossEnc]]) {
    if (!e) continue;
    try { const { id, secret } = await decryptEntry(e, pw); await chrome.storage.session.set({ [B[b].creds]: { id, secret, ...(e.mode ? { mode: e.mode } : {}) } }); n++; }
    catch { bad = true; }
  }
  $("pw").value = "";
  say(n && !bad ? "잠금을 풀었습니다." : n ? "일부만 풀렸습니다(다른 비밀번호로 저장된 키가 있음)." : "비밀번호가 맞지 않습니다", n ? "ok" : "err");
  render();
};
$("pw").addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("unlockBtn").classList.contains("hidden")) $("unlockBtn").click(); });
$("lockBtn").onclick = async () => {
  await chrome.storage.session.remove(["kis_creds", "kis_token", "toss_creds", "toss_token"]);
  say("잠갔습니다.", "ok"); render();
};
for (const b of ["kis", "toss"]) {
  $(`${b}Edit`).onclick = () => { editing[b] = true; render(); };
  $(`${b}Clear`).onclick = async () => {
    if (!confirm(`${b === "kis" ? "한국투자" : "토스"} 키를 이 브라우저에서 지울까요?`)) return;
    await chrome.storage.local.remove(B[b].enc);
    await chrome.storage.session.remove([B[b].creds, B[b].token]);
    editing[b] = false;
    say("키를 지웠습니다.", "ok"); render();
  };
}

// 지금 내 공인 IP — 토스 허용 IP 에 등록할 값. 누를 때만 묻는다(ipify)
$("ipBtn").onclick = async () => {
  $("ip").textContent = "확인 중…";
  try {
    const r = await fetch("https://api.ipify.org?format=json", { cache: "no-store" });
    const j = await r.json();
    $("ip").innerHTML = `<code>${String(j.ip).replace(/[^0-9a-fA-F.:]/g, "")}</code> — 토스 허용 IP 에 이 값을 등록하세요`;
  } catch {
    $("ip").textContent = "확인하지 못했습니다 — 검색창에 '내 IP' 를 쳐서 확인해 주세요";
  }
};

// 구글 드라이브 백업(1.3.4~) — 키가 없으면 열 때 드라이브에서 되살리기, 상태 줄에 마지막 백업 시각
const keysDrive = (op, interactive) => new Promise((res) => chrome.runtime.sendMessage({ type: "keysDrive", op, interactive }, (r) => res(r || { error: chrome.runtime.lastError?.message || "응답 없음" })));
const bname = (b) => (b === "kis" ? "한국투자" : "토스");
async function driveLine() {
  const l = await chrome.storage.local.get(["keys_backup_at", "kis_enc", "toss_enc"]);
  const el = $("driveSt");
  if (!l.kis_enc && !l.toss_enc) { el.textContent = "백업할 키 없음"; el.className = "muted"; return; }
  el.textContent = l.keys_backup_at ? `구글 드라이브에 백업됨 · ${new Date(l.keys_backup_at).toLocaleString("ko-KR")}` : "아직 백업 안 됨 — 아래 '지금 백업'을 눌러 주세요";
  el.className = l.keys_backup_at ? "ok" : "warn";
}
$("driveBackup").onclick = async () => {
  say("드라이브에 백업 중…");
  const r = await keysDrive("backup", true);
  say(r.error ? `백업 실패: ${r.error}` : "암호화된 키를 구글 드라이브에 백업했습니다.", r.error ? "err" : "ok"); driveLine();
};
$("driveRestore").onclick = async () => {
  say("드라이브에서 찾는 중…");
  const r = await keysDrive("restore", true);
  say(r.error ? `복원 실패: ${r.error}` : r.restored?.length ? `드라이브에서 키를 되살렸습니다(${r.restored.map(bname).join("·")}). 비밀번호로 잠금을 풀어 주세요.` : r.none ? "드라이브에 백업이 없습니다." : "되살릴 키가 없습니다(이미 있음).", r.error ? "err" : "ok");
  render(); driveLine();
};
chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && (ch.keys_backup_at || ch.kis_enc || ch.toss_enc)) { render(); driveLine(); } });
(async () => {
  render(); driveLine();
  const a = await all();
  if (!a.kisEnc || !a.tossEnc) {   // 키가 없으면(새로 설치 등) 드라이브에서 조용히 찾아본다
    const r = await keysDrive("restore", false);
    if (r.restored?.length) say(`드라이브 백업에서 키를 되살렸습니다(${r.restored.map(bname).join("·")}). 비밀번호로 잠금을 풀어 주세요.`, "ok");
  }
})();
