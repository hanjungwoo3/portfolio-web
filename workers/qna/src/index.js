// 게시판 — 페이지별 글·댓글 저장소 (Cloudflare Worker + D1)
//   계정: hanjungwoo@kakao.com(프록시 계정과 한도 분리). R2 는 카드 등록이 필요해 이미지도 D1(imgs 표)에 둔다
//
// 누가 쓰나
//   · 구글 로그인: Authorization: Bearer <구글 access token>(앱이 이미 받는 drive.appdata 토큰)
//       → Drive about 으로 permissionId·이메일을 확인. 이메일은 관리자 판정에만 쓰고 저장하지 않는다.
//         저장하는 건 sha256(permissionId) 뿐.
//   · 로그인 안 함: 글쓸 때 비밀번호(PBKDF2 해시로 저장). 쓴 브라우저에는 "수정 표"를 돌려준다
//       → 그 브라우저는 비밀번호 없이 바로 수정·삭제, 다른 브라우저는 비밀번호로.
//   · 관리자: 구글 이메일 == env.ADMIN_EMAIL(secret) → 아무 글이나 삭제, 답변에 "관리자" 표시.
//
// 글 = parent 없음 / 댓글 = parent = 글 id. 이미지는 imgs 표, 글에는 키 배열만.
// need_reply: 쓴 사람이 답변을 원하는 글(기본 1) — 이 중 댓글 없는 글 수가 게시판 버튼 옆 숫자
//
// 길
//   GET    /me                          {signedIn, admin}
//   GET    /posts?page=&before=&pending=1&ids=   글 목록(최신순) + 각 글의 댓글들
//   GET    /pages                       페이지별 질문 수(+pending)
//   GET    /pending                     답변 필요인데 댓글 없는 글 수
//   POST   /posts                       {page,pageLabel,title(글 필수),text,nick,password?,parent?,images?[dataURL],needReply?}
//   PATCH  /posts/:id                   {text, password?, editToken?}
//   DELETE /posts/:id                   {password?, editToken?}   질문을 지우면 답변·이미지도
//   POST   /status                      {ids[]} 내 글들의 댓글 수·마지막 남의 댓글 시각(알림용)
//   GET    /img/:id/:n.:ext             첨부 이미지(공개)
//
// 메일: 답변 필요 글 → 관리자 / 댓글 → '댓글 오면 메일 받기' 켠 글쓴이(구글 로그인). Apps Script 경유

const ALLOWED_ORIGINS = new Set(["https://hanjungwoo3.github.io"]);
const REVIEW_PAGE = "review";   // 설정 → 💬 사용후기 탭의 한 줄 응원
const MAX_TEXT = 3000, MAX_TITLE = 100, MAX_NICK = 20, MAX_LABEL = 80, MAX_PAGE = 80;
const RL_WINDOW = 10 * 60_000, RL_MAX = 5;           // 10분에 글 5개(답변 포함)
const PBKDF2_ITER = 5000;                             // 무료 CPU 10ms 안쪽
const MAX_IMGS = 4, MAX_IMG_BYTES = 500_000;          // 브라우저가 줄여서 보낸다(긴 변 1600px 이하) — D1 무료 500MB
const IMG_TYPES = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif" };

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
  // email 은 메모리에만(관리자 판정·'댓글 오면 메일 받기'를 켠 글에만 저장)
  const id = { uid: await sha256(`pid:${u.permissionId}`), admin, hasEmail: !!email, email };
  if (idCache.size > 500) idCache.clear();
  idCache.set(th, { id, exp: Date.now() + 10 * 60_000 });
  return id;
}

function clean(s, max) {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}
const imgsOf = row => { try { return JSON.parse(row.images || "[]"); } catch { return []; } };
function view(row, me, tokOk = false) {
  return {
    id: row.id, page: row.page, pageLabel: row.page_label, title: row.title || "", text: row.text, nick: row.nick,
    kind: row.kind, admin: !!row.is_admin, created: row.created, updated: row.updated,
    parent: row.parent || null, images: imgsOf(row), needReply: !!row.need_reply, notify: !!row.notify_email,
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

// data URL → 바이트. 형식·크기 틀리면 null
function decodeImage(s) {
  const m = typeof s === "string" && s.match(/^data:(image\/(?:webp|jpeg|png|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  if (m[2].length * 0.75 > MAX_IMG_BYTES + 4) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length > MAX_IMG_BYTES) return null;
  return { type: m[1], ext: IMG_TYPES[m[1]], bytes };
}
// ─── 메일 — 사용자 Gmail 의 Apps Script(mailer.gs)가 보낸다. 서버는 부르기만 ───
//   MAIL_URL·MAIL_SECRET(secret) 이 없으면 조용히 건너뛴다. 실패해도 글쓰기는 그대로
const SITE_URL = "https://hanjungwoo3.github.io/portfolio-web/";
async function sendMail(env, to, subject, body) {
  if (!env.MAIL_URL || !env.MAIL_SECRET || !to) return;
  try {
    const r = await fetch(env.MAIL_URL, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: env.MAIL_SECRET, to, subject: subject.slice(0, 120), body: body.slice(0, 4000) }),
    });
    if (!r.ok) console.error("mail", r.status);
  } catch (e) { console.error("mail", e && e.message); }
}

// 답변 필요(need_reply)인데 댓글이 하나도 없는 글 수
async function pendingCount(env) {
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM posts q WHERE q.parent IS NULL AND q.need_reply=1 AND NOT EXISTS (SELECT 1 FROM posts a WHERE a.parent=q.id)").first();
  return r?.n ?? 0;
}
async function deleteRows(env, rows) {
  const keys = rows.flatMap(imgsOf);
  for (const k of keys) await env.DB.prepare("DELETE FROM imgs WHERE k=?").bind(k).run();
  for (const r of rows) await env.DB.prepare("DELETE FROM posts WHERE id=?").bind(r.id).run();
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "");

    // 이미지는 <img> 로 불러서 Origin 이 없다 — 공개로 준다
    const im = path.match(/^\/img\/([a-z0-9]{6,40}\/\d\.(?:webp|jpg|png|gif))$/);
    if (req.method === "GET" && im) {
      const obj = await env.DB.prepare("SELECT type, data FROM imgs WHERE k=?").bind(im[1]).first();
      if (!obj) return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(obj.data), { headers: {
        "Content-Type": obj.type || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      } });
    }

    if (!originOk(req)) return json(req, { error: "origin" }, 403);
    try {
      const me = await googleIdentity(req, env);

      if (req.method === "GET" && path === "/me") {
        return json(req, { signedIn: !!(me && !me.invalid), admin: !!me?.admin, hasEmail: !!me?.hasEmail });
      }

      if (req.method === "GET" && path === "/pages") {
        const { results } = await env.DB.prepare(
          "SELECT page, MAX(page_label) AS label, COUNT(*) AS n, MAX(created) AS last FROM posts WHERE parent IS NULL GROUP BY page ORDER BY last DESC LIMIT 200").all();
        return json(req, { pages: results, pending: await pendingCount(env) });
      }

      // 답변 필요인데 댓글 없는 글 수 — 게시판 버튼 옆 숫자
      if (req.method === "GET" && path === "/pending") {
        return json(req, { pending: await pendingCount(env) });
      }

      if (req.method === "GET" && path === "/posts") {
        const page = clean(url.searchParams.get("page"), MAX_PAGE);
        const pending = url.searchParams.get("pending") === "1";
        const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
        const before = parseInt(url.searchParams.get("before") || "0", 10) || Date.now() + 1;
        const conds = ["parent IS NULL", "created<?"], args = [before];
        if (page) { conds.push("page=?"); args.push(page); }
        const ids = (url.searchParams.get("ids") || "").split(",").filter(x => /^[a-z0-9]{6,40}$/.test(x)).slice(0, 100);
        if (ids.length) { conds.push(`id IN (${ids.map(() => "?").join(",")})`); args.push(...ids); }
        if (pending) conds.push("need_reply=1 AND NOT EXISTS (SELECT 1 FROM posts a WHERE a.parent=posts.id)");
        const { results: qs } = await env.DB.prepare(
          `SELECT * FROM posts WHERE ${conds.join(" AND ")} ORDER BY created DESC LIMIT ?`).bind(...args, limit).all();
        let replies = [];
        if (qs.length) {
          const ph = qs.map(() => "?").join(",");
          replies = (await env.DB.prepare(`SELECT * FROM posts WHERE parent IN (${ph}) ORDER BY created ASC`).bind(...qs.map(q => q.id)).all()).results;
        }
        const byParent = new Map();
        for (const r of replies) { if (!byParent.has(r.parent)) byParent.set(r.parent, []); byParent.get(r.parent).push(view(r, me)); }
        const posts = qs.map(q => {
          const rs = byParent.get(q.id) || [];
          return { ...view(q, me), replies: rs, answered: rs.length > 0, adminAnswered: rs.some(r => r.admin) };
        });
        return json(req, { posts, admin: !!me?.admin });
      }

      // 알림 — 내 질문(이 브라우저가 아는 id + 구글 본인 글)의 답변 현황
      if (req.method === "POST" && path === "/status") {
        const body = await req.json().catch(() => ({}));
        const ids = (Array.isArray(body.ids) ? body.ids : []).filter(x => typeof x === "string" && /^[a-z0-9]{6,40}$/.test(x)).slice(0, 100);
        const conds = [], args = [];
        if (ids.length) { conds.push(`q.id IN (${ids.map(() => "?").join(",")})`); args.push(...ids); }
        if (me && !me.invalid) { conds.push("q.uid=?"); args.push(me.uid); }
        if (!conds.length) return json(req, { items: [] });
        const { results } = await env.DB.prepare(
          `SELECT q.id, q.page_label AS pageLabel, COALESCE(NULLIF(q.title,''), substr(q.text,1,60)) AS text,
                  (SELECT COUNT(*) FROM posts a WHERE a.parent=q.id) AS n,
                  (SELECT MAX(created) FROM posts a WHERE a.parent=q.id AND (a.uid IS NULL OR a.uid IS NOT q.uid)) AS last
             FROM posts q WHERE q.parent IS NULL AND (${conds.join(" OR ")}) ORDER BY q.created DESC LIMIT 100`).bind(...args).all();
        return json(req, { items: results });
      }

      if (req.method === "POST" && path === "/posts") {
        const body = await req.json().catch(() => ({}));
        const text = clean(body.text, MAX_TEXT);
        const title = body.parent ? "" : clean(body.title, MAX_TITLE).replace(/\s+/g, " ");
        let page = clean(body.page, MAX_PAGE) || "etc";
        let pageLabel = clean(body.pageLabel, MAX_LABEL) || page;
        const nick = clean(body.nick, MAX_NICK) || "익명";
        const rawImgs = Array.isArray(body.images) ? body.images : [];
        if (rawImgs.length > MAX_IMGS) return json(req, { error: "image" }, 400);
        const imgs = rawImgs.map(decodeImage);
        if (imgs.some(x => !x)) return json(req, { error: "image" }, 400);
        if (!body.parent && !title) return json(req, { error: "title" }, 400);
        if (!text && !imgs.length && !title) return json(req, { error: "empty" }, 400);
        if (me?.invalid) return json(req, { error: "auth" }, 401);
        let parent = null, parentRow = null;
        if (body.parent) {
          parentRow = await env.DB.prepare("SELECT id, page, page_label, parent, uid, title, text, notify_email FROM posts WHERE id=?").bind(String(body.parent)).first();
          if (!parentRow || parentRow.parent) return json(req, { error: "notfound" }, 404);
          parent = parentRow.id; page = parentRow.page; pageLabel = parentRow.page_label;   // 댓글은 글의 페이지를 따른다
        }
        let kind = "p", uid = null, pwHash = null, pwSalt = null, tokHash = null, editToken;
        if (me) { kind = "g"; uid = me.uid; }
        else {
          const pw = typeof body.password === "string" ? body.password : "";
          // 사용후기 한 줄은 비밀번호 없이 받는다(사용자 2026-12-19) — 고치기·지우기는 쓴 브라우저(토큰)·관리자만
          const pwFree = !parent && page === REVIEW_PAGE && !pw;
          if (!pwFree) {
            if (pw.length < 4 || pw.length > 64) return json(req, { error: "password" }, 400);
            pwSalt = randHex(16);
            pwHash = await pbkdf2(pw, pwSalt);
          }
          editToken = randHex(24);
          tokHash = await sha256(editToken);
        }
        const needReply = !parent && body.needReply === true ? 1 : 0;   // 기본 끔(사용자 2026-12-19)
        // '댓글 오면 메일 받기' — 구글 로그인 + 본인이 켰을 때만 이메일을 글에 남긴다(글 지우면 같이 사라짐)
        const notifyEmail = !parent && me && !me.invalid && me.email && body.notifyEmail === true ? me.email : null;
        if (!me?.admin && await rateLimited(req, env)) return json(req, { error: "rate" }, 429);
        const now = Date.now();
        const id = `${now.toString(36)}${randHex(4)}`;
        const keys = [];
        for (let i = 0; i < imgs.length; i++) {
          const k = `${id}/${i}.${imgs[i].ext}`;
          await env.DB.prepare("INSERT INTO imgs(k, type, data, created) VALUES(?,?,?,?)").bind(k, imgs[i].type, imgs[i].bytes, now).run();
          keys.push(k);
        }
        await env.DB.prepare(
          "INSERT INTO posts(id,page,page_label,title,text,nick,kind,uid,pw_hash,pw_salt,tok_hash,is_admin,created,updated,parent,images,need_reply,notify_email) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
            .bind(id, page, pageLabel, title, text, me?.admin ? "관리자" : nick, kind, uid, pwHash, pwSalt, tokHash, me?.admin ? 1 : 0, now, now, parent, keys.length ? JSON.stringify(keys) : null, needReply, notifyEmail).run();
        const row = await env.DB.prepare("SELECT * FROM posts WHERE id=?").bind(id).first();
        // 메일 — 응답을 막지 않게 뒤에서
        const shown = me?.admin ? "관리자" : nick;
        if (!parent && needReply && !me?.admin && env.ADMIN_EMAIL) {
          ctx.waitUntil(sendMail(env, env.ADMIN_EMAIL, `[게시판] 답변 필요 — ${title}`,
            `${shown} 님이 답변이 필요한 글을 올렸어요.\n\n제목: ${title}\n페이지: ${pageLabel}\n\n${text || "(내용 없음)"}${keys.length ? `\n\n이미지 ${keys.length}장` : ""}\n\n답변하기: ${SITE_URL}`));
        }
        if (parentRow?.notify_email && !(uid && parentRow.uid === uid)) {   // 내가 내 글에 단 댓글은 안 보냄
          ctx.waitUntil(sendMail(env, parentRow.notify_email, `[게시판] 내 글에 댓글이 달렸어요 — ${parentRow.title || pageLabel}`,
            `내 글: ${parentRow.title || String(parentRow.text).slice(0, 80)}\n\n${shown} 님의 댓글:\n${text || "(이미지)"}\n\n보러 가기: ${SITE_URL}\n\n(이 메일은 글 쓸 때 '댓글 오면 메일 받기'를 켜서 보냈어요. 글을 지우면 더 오지 않아요.)`));
        }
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
          const kids = row.parent ? [] : (await env.DB.prepare("SELECT * FROM posts WHERE parent=?").bind(row.id).all()).results;
          await deleteRows(env, [...kids, row]);
          return json(req, { ok: true });
        }
        if (right !== "own") return json(req, { error: "forbidden" }, 403);   // 관리자는 지우기만
        const text = clean(body.text, MAX_TEXT);
        const title = row.parent ? "" : typeof body.title === "string" ? clean(body.title, MAX_TITLE).replace(/\s+/g, " ") : row.title || "";
        if (!row.parent && !title) return json(req, { error: "title" }, 400);
        if (!text && !imgsOf(row).length && !title) return json(req, { error: "empty" }, 400);
        const now = Date.now();
        const need = row.parent ? 0 : typeof body.needReply === "boolean" ? (body.needReply ? 1 : 0) : row.need_reply;
        await env.DB.prepare("UPDATE posts SET title=?, text=?, updated=?, need_reply=? WHERE id=?").bind(title, text, now, need, row.id).run();
        return json(req, { post: view({ ...row, title, text, updated: now, need_reply: need }, me, true) });
      }

      return json(req, { error: "notfound" }, 404);
    } catch (e) {
      console.error("qna", e && e.stack || e);
      return json(req, { error: "server" }, 500);
    }
  },
};
