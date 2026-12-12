// 한국투자 키 — 저장(암호화)·잠금 풀기·잠그기·지우기. background.js 의 kisCreds()/kisLocked() 와 같은 저장 자리를 쓴다.
//   local.kis_enc  = { salt, iv, data, hint, mode } — PBKDF2(비밀번호, 25만 회) → AES-GCM 으로 {id, secret} 을 암호화한 것
//   session.kis_creds = { id, secret, mode }      — 푼 키(메모리, 브라우저를 닫으면 사라짐)
//   웹페이지는 이 둘을 읽을 수 없다(session 기본 접근 = 확장 내부만).
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base,
                                 { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function say(text, cls) { const m = $("msg"); m.textContent = text; m.className = cls || "muted"; }

async function render() {
  const { kis_enc } = await chrome.storage.local.get("kis_enc");
  const { kis_creds } = await chrome.storage.session.get("kis_creds");
  const st = $("status"), help = $("statusHelp");
  $("unlockBox").classList.toggle("hidden", !(kis_enc && !kis_creds));
  $("manageBox").classList.toggle("hidden", !kis_enc);
  $("saveBox").classList.toggle("hidden", !!kis_enc && !window.__editing);
  $("saveTitle").textContent = kis_enc ? "키 바꾸기" : "키 저장";
  if (kis_creds) {
    st.textContent = `연결 가능(${kis_creds.mode === "paper" ? "모의" : "실전"}) · 키 ${kis_creds.id.slice(0, 4)}…`; st.className = "status ok";
    help.textContent = "포트폴리오 웹에서 한국투자 기능을 쓸 수 있습니다.";
  } else if (kis_enc) {
    st.textContent = `잠김 · 키 ${kis_enc.hint}…`; st.className = "status warn";
    help.textContent = "비밀번호로 잠금을 풀어야 웹에서 쓸 수 있습니다.";
  } else {
    st.textContent = "키 없음"; st.className = "status err";
    help.textContent = "아래에 앱키·앱시크릿을 넣어 주세요.";
  }
  if (kis_enc) document.querySelectorAll("input[name=mode]").forEach((r) => { r.checked = r.value === kis_enc.mode; });
}

$("saveBtn").onclick = async () => {
  const id = $("appKey").value.trim(), secret = $("appSecret").value.trim(), pw = $("pw").value, pw2 = $("pw2").value;
  const mode = document.querySelector("input[name=mode]:checked").value;
  if (!id || !secret) return say("앱키와 앱시크릿을 모두 넣어 주세요", "err");
  if (pw.length < 8) return say("비밀번호는 8자 이상으로 정해 주세요", "err");
  if (pw !== pw2) return say("비밀번호 확인이 다릅니다", "err");
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pw, salt);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify({ id, secret })));
  await chrome.storage.local.set({ kis_enc: { salt: b64(salt), iv: b64(iv), data: b64(data), hint: id.slice(0, 4), mode } });
  await chrome.storage.session.set({ kis_creds: { id, secret, mode } });
  await chrome.storage.session.remove("kis_token");   // 키가 바뀌면 토큰도 새로
  ["appKey", "appSecret", "pw", "pw2"].forEach((k) => { $(k).value = ""; });
  window.__editing = false;
  say("저장했습니다. 웹 설정에서 '연결 시험'을 눌러 확인해 주세요.", "ok");
  render();
};

$("unlockBtn").onclick = async () => {
  const { kis_enc } = await chrome.storage.local.get("kis_enc");
  if (!kis_enc) return;
  try {
    const key = await deriveKey($("unlockPw").value, unb64(kis_enc.salt));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(kis_enc.iv) }, key, unb64(kis_enc.data));
    const { id, secret } = JSON.parse(dec.decode(plain));
    await chrome.storage.session.set({ kis_creds: { id, secret, mode: kis_enc.mode } });
    $("unlockPw").value = "";
    say("잠금을 풀었습니다.", "ok");
  } catch {
    say("비밀번호가 맞지 않습니다", "err");
  }
  render();
};
$("unlockPw").addEventListener("keydown", (e) => { if (e.key === "Enter") $("unlockBtn").click(); });

$("lockBtn").onclick = async () => { await chrome.storage.session.remove(["kis_creds", "kis_token"]); say("잠갔습니다.", "ok"); render(); };
$("changeBtn").onclick = () => { window.__editing = true; render(); };
$("clearBtn").onclick = async () => {
  if (!confirm("한국투자 키를 이 브라우저에서 지울까요?")) return;
  await chrome.storage.local.remove("kis_enc");
  await chrome.storage.session.remove(["kis_creds", "kis_token"]);
  window.__editing = false;
  say("키를 지웠습니다.", "ok");
  render();
};

render();
