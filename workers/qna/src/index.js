// 질문하기 — 페이지별 메모 저장소 (Cloudflare Worker + D1)
//
// 누가 쓰나
//   · 구글 로그인: Authorization: Bearer <구글 access token>(앱이 이미 받는 drive.appdata 토큰)
//       → Drive about 으로 permissionId·이메일을 확인. 이메일은 관리자 판정에만 쓰고 저장하지 않는다.
//         저장하는 건 sha256(permissionId) 뿐.
//   · 로그인 안 함: 글쓸 때 비밀번호(PBKDF2 해시로 저장). 쓴 브라우저에는 "수정 표"를 돌려준다
//       → 그 브라우저는 비밀번호 없이 바로 수정·삭제, 다른 브라우저는 비밀번호로.
//   · 관리자: 구글 이메일 == env.ADMIN_EMAIL(secret) → 아무 글이나 삭제.
//
// 길
//   GET    /me                       {signedIn, admin}
//   GET    /posts?page=&limit=&before=   목록(최신순). page 없으면 전체
//   GET    /pages                    페이지별 글 수
//   POST   /posts                    {page,pageLabel,text,nick,password?}  → {post, editToken?}
//   PATCH  /posts/:id                {text, password?, editToken?}
//   DELETE /posts/:id                {password?, editToken?}

const ALLOWED_ORIGINS = new Set(["https://hanjungwoo3.github.io"]);
const MAX_TEXT = 1000, MAX_NICK = 20, MAX_LABEL = 80, MAX_PAGE = 80;
const RL_WINDOW = 10 * 60_000, RL_MAX = 5;           // 10분에 글 5개
const PBKDF2_ITER = 5000;                             // 무료 CPU 10ms 안쪽

function originOk(req) {
  const o = req.headers.get("Origin");
  if (!o) return false;
  try {
    const h = new URL(o).hostname;
    if (h === "localhost" || h === "127.0.0.1") return true;
  } catch { return false; }
  return ALLOWED_ORIGINS.has(o);
}
function cors(req) {
  return {
    "Access-Control-Allow-Origin": req.headers.get("Origin") || "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
const json = (req, body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors(req) } });

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
async function pbkdf2(pw, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: PBKDF2_ITER }, key, 256);
  return hex(bits);
}
// 길이가 같을 때 시간 차 없이 비교
function sameHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ─── 구글 신원 — 토큰 해시별 10분 메모리 캐시 ───────────────────
const idCache = new Map();
async function googleIdentity(req, env) {
  const auth = req.headers.get("Authorization") || "";
  const m = auth.match(/^Bearer\s+(\S{20,4096})$/);
  if (!m) return null;
  const th = await sha256(m[1]);
  const hit = idCache.get(th);
  if (hit && hit.exp > Date.now()) return hit.id;
  const r = await fetch("https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)", {
    headers: { Authorization: `Bearer ${m[1]}` },
  });
  if (!r.ok) return { invalid: true };
  const u = (await r.json()).user || {};
  if (!u.permissionId) return { invalid: true };
  const email = String(u.emailAddress || "").toLowerCase();
  const admin = !!env.ADMIN_EMAIL && email === String(env.ADMIN_EMAIL).toLowerCase();
  const id = { uid: await sha256(`pid:${u.permissionId}`), admin, hasEmail: !!email };
  if (idCache.size > 500) idCache.clear();
  idCache.set(th, { id, exp: Date.now() + 10 * 60_000 });
  return id;
}

function clean(s, max) {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}
function view(row, me, tokOk = false) {
  return {
    id: row.id, page: row.page, pageLabel: row.page_label, text: row.text, nick: row.nick,
    kind: row.kind, admin: !!row.is_admin, created: row.created, updated: row.updated,
    // 이 사람이 고칠 수 있나 — 구글 본인 / 관리자(삭제만) / 수정 표
    mine: !!(me && !me.invalid && row.kind === "g" && row.uid === me.uid) || tokOk,
  };
}

async function rateLimited(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "?";
  const day = new Date().toISOString().slice(0, 10);
  const k = await sha256(`${day}:${ip}:${env.RL_SALT || "qna"}`);
  const now = Date.now();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM rl WHERE k=? AND ts>?").bind(k, now - RL_WINDOW).first();
  if (n >= RL_MAX) return true;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rl(k, ts) VALUES(?, ?)").bind(k, now),
    env.DB.prepare("DELETE FROM rl WHERE ts<?").bind(now - 86_400_000),
  ]);
  return false;
}

// 이 글을 고칠/지울 권한 — "own"(작성자) / "admin" / null
async function rightsOn(row, me, body) {
  if (me && !me.invalid && row.kind === "g" && row.uid === me.uid) return "own";
  if (row.kind === "p") {
    const tok = typeof body.editToken === "string" ? body.editToken : "";
    if (tok && row.tok_hash && sameHex(await sha256(tok), row.tok_hash)) return "own";
    const pw = typeof body.password === "string" ? body.password : "";
    if (pw && row.pw_hash && sameHex(await pbkdf2(pw, row.pw_salt), row.pw_hash)) return "own";
  }
  if (me && me.admin) return "admin";
  return null;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (!originOk(req)) return json(req, { error: "origin" }, 403);
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "");
    try {
      const me = await googleIdentity(req, env);

      if (req.method === "GET" && path === "/me") {
        return json(req, { signedIn: !!(me && !me.invalid), admin: !!me?.admin, hasEmail: !!me?.hasEmail });
      }

      if (req.method === "GET" && path === "/pages") {
        const { results } = await env.DB.prepare(
          "SELECT page, MAX(page_label) AS label, COUNT(*) AS n, MAX(created) AS last FROM posts GROUP BY page ORDER BY last DESC LIMIT 200").all();
        return json(req, { pages: results });
      }

      if (req.method === "GET" && path === "/posts") {
        const page = clean(url.searchParams.get("page"), MAX_PAGE);
        const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
        const before = parseInt(url.searchParams.get("before") || "0", 10) || Date.now() + 1;
        const q = page
          ? env.DB.prepare("SELECT * FROM posts WHERE page=? AND created<? ORDER BY created DESC LIMIT ?").bind(page, before, limit)
          : env.DB.prepare("SELECT * FROM posts WHERE created<? ORDER BY created DESC LIMIT ?").bind(before, limit);
        const { results } = await q.all();
        return json(req, { posts: results.map(r => view(r, me)), admin: !!me?.admin });
      }

      if (req.method === "POST" && path === "/posts") {
        const body = await req.json().catch(() => ({}));
        const text = clean(body.text, MAX_TEXT);
        const page = clean(body.page, MAX_PAGE) || "etc";
        const pageLabel = clean(body.pageLabel, MAX_LABEL) || page;
        const nick = clean(body.nick, MAX_NICK) || "익명";
        if (!text) return json(req, { error: "empty" }, 400);
        if (me?.invalid) return json(req, { error: "auth" }, 401);
        let kind = "p", uid = null, pwHash = null, pwSalt = null, tokHash = null, editToken;
        if (me) { kind = "g"; uid = me.uid; }
        else {
          const pw = typeof body.password === "string" ? body.password : "";
          if (pw.length < 4 || pw.length > 64) return json(req, { error: "password" }, 400);
          pwSalt = randHex(16);
          pwHash = await pbkdf2(pw, pwSalt);
          editToken = randHex(24);
          tokHash = await sha256(editToken);
        }
        if (!me?.admin && await rateLimited(req, env)) return json(req, { error: "rate" }, 429);
        const now = Date.now();
        const id = `${now.toString(36)}${randHex(4)}`;
        await env.DB.prepare(
          "INSERT INTO posts(id,page,page_label,text,nick,kind,uid,pw_hash,pw_salt,tok_hash,is_admin,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .bind(id, page, pageLabel, text, me?.admin ? "관리자" : nick, kind, uid, pwHash, pwSalt, tokHash, me?.admin ? 1 : 0, now, now).run();
        const row = await env.DB.prepare("SELECT * FROM posts WHERE id=?").bind(id).first();
        return json(req, { post: view(row, me, !!editToken), editToken });
      }

      const m = path.match(/^\/posts\/([a-z0-9]{6,40})$/);
      if (m && (req.method === "PATCH" || req.method === "DELETE")) {
        const body = await req.json().catch(() => ({}));
        const row = await env.DB.prepare("SELECT * FROM posts WHERE id=?").bind(m[1]).first();
        if (!row) return json(req, { error: "notfound" }, 404);
        const right = await rightsOn(row, me, body);
        if (!right) return json(req, { error: "forbidden" }, 403);
        if (req.method === "DELETE") {
          await env.DB.prepare("DELETE FROM posts WHERE id=?").bind(row.id).run();
          return json(req, { ok: true });
        }
        if (right !== "own") return json(req, { error: "forbidden" }, 403);   // 관리자는 지우기만
        const text = clean(body.text, MAX_TEXT);
        if (!text) return json(req, { error: "empty" }, 400);
        const now = Date.now();
        await env.DB.prepare("UPDATE posts SET text=?, updated=? WHERE id=?").bind(text, now, row.id).run();
        return json(req, { post: view({ ...row, text, updated: now }, me, true) });
      }

      return json(req, { error: "notfound" }, 404);
    } catch (e) {
      console.error("qna", e && e.stack || e);
      return json(req, { error: "server" }, 500);
    }
  },
};
