// 게시판 — 페이지별 글·댓글(이미지·답변 필요 체크). 서버는 workers/qna(Cloudflare Worker + D1, kakao 계정).
//   · 구글 로그인돼 있으면 그 토큰으로 올린다(본인 글은 어느 기기서든 수정·삭제)
//   · 아니면 비밀번호를 받아 올리고, 이 브라우저엔 "수정 표"를 기억 → 여기선 바로 수정·삭제
//   · 관리자(구글 이메일 판정은 서버가)는 아무 글이나 삭제
import { useEffect, useSyncExternalStore } from "react";
import { getAccessToken, isSignedIn } from "./googleAuth";

export const QNA_URL = "https://portfolio-qna.hanjungwoo-07a.workers.dev";   // kakao 계정(프록시와 한도 분리)

export type QnaPost = {
  id: string; page: string; pageLabel: string; title: string; text: string; nick: string;
  kind: "g" | "p"; admin: boolean; created: number; updated: number; mine: boolean;
  parent: string | null; images: string[]; needReply: boolean; notify?: boolean;
  replies?: QnaPost[]; answered?: boolean; adminAnswered?: boolean;   // 질문에만
};
export const qnaImgUrl = (key: string) => `${QNA_URL}/img/${key}`;

// ─── 지금 보는 페이지 — App·Mobile 이 탭 바뀔 때 알린다, 업종 탭은 sub 로 덧붙인다 ───
type PageRef = { key: string; label: string };
let top: PageRef = { key: "home", label: "홈" };
let sub: PageRef | null = null;
const subs = new Set<() => void>();
let snap = { key: "home", label: "홈" };
function recompute() {
  snap = sub ? { key: `${top.key}/${sub.key}`, label: `${top.label} › ${sub.label}` } : { ...top };
  subs.forEach(f => f());
}
// 탭 → 게시판 페이지. 내가 만든 그룹·폴더 이름은 개인 정보라 글에 붙이지 않는다("내 종목 그룹" 하나로)
export function qnaPageOf(key: string, label: string): PageRef {
  if (!key.startsWith("__") || key.startsWith("__folder_all__")) return { key: "group", label: "내 종목 그룹" };
  return { key, label: label.replace(/^[^\p{L}\p{N}]+/u, "").trim() || key };
}
export function setQnaPage(key: string, label: string) {
  if (top.key === key && top.label === label) return;
  top = { key, label }; sub = null; recompute();
}
export function setQnaSub(s: PageRef | null) {
  if ((s?.key ?? null) === (sub?.key ?? null) && (s?.label ?? null) === (sub?.label ?? null)) return;
  sub = s; recompute();
}
export function useQnaPage(): PageRef {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => snap);
}

// ─── 이 브라우저가 쓴 비밀번호 글의 수정 표 ───
const TOK_KEY = "qna_edit_tokens";
function tokens(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(TOK_KEY) || "{}") || {}; } catch { return {}; }
}
function saveTok(id: string, t: string | null) {
  try {
    const all = tokens();
    if (t) all[id] = t; else delete all[id];
    localStorage.setItem(TOK_KEY, JSON.stringify(all));
  } catch { /* noop */ }
}
export function hasLocalToken(id: string): boolean { return !!tokens()[id]; }

const NICK_KEY = "qna_nick";
export function savedNick(): string { try { return localStorage.getItem(NICK_KEY) || ""; } catch { return ""; } }
export function saveNick(n: string) { try { localStorage.setItem(NICK_KEY, n); } catch { /* noop */ } }

// 로그인돼 있으면 토큰(팝업 없이). 없으면 null → 비밀번호 글
async function authHeader(): Promise<Record<string, string>> {
  if (!isSignedIn()) return {};
  const t = await getAccessToken({ allowPopupRefresh: false }).catch(() => null);
  return t ? { Authorization: `Bearer ${t}` } : {};
}

export class QnaError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}
const MSG: Record<string, string> = {
  empty: "내용을 입력해 주세요",
  title: "제목을 입력해 주세요",
  password: "비밀번호는 4~64자로 입력해 주세요",
  image: "이미지는 4장까지, 한 장 500KB 이하만 올릴 수 있어요",
  rate: "잠시 후 다시 올려 주세요 (10분에 5개까지)",
  forbidden: "비밀번호가 맞지 않거나 권한이 없어요",
  auth: "구글 로그인이 만료됐어요 — 설정에서 다시 로그인해 주세요",
  notfound: "이미 지워진 글이에요",
  origin: "허용되지 않은 주소에서 열었어요",
  network: "서버에 닿지 않아요 — 잠시 후 다시 시도해 주세요",
};
export function qnaErrorText(e: unknown): string {
  return MSG[(e as QnaError)?.code] ?? "알 수 없는 오류가 났어요";
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${QNA_URL}${path}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(await authHeader()) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new QnaError("network"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new QnaError(j.error || "server");
  return j as T;
}

function markLocal(p: QnaPost): QnaPost {
  const q = p.mine || !hasLocalToken(p.id) ? p : { ...p, mine: true };
  return q.replies ? { ...q, replies: q.replies.map(markLocal) } : q;
}

export async function listQna(page?: string, before?: number, pending?: boolean): Promise<{ posts: QnaPost[]; admin: boolean }> {
  const q = new URLSearchParams();
  if (page) q.set("page", page);
  if (pending) q.set("pending", "1");
  if (before) q.set("before", String(before));
  q.set("limit", "50");
  const j = await call<{ posts: QnaPost[]; admin: boolean }>("GET", `/posts?${q}`);
  const posts = j.posts.map(markLocal);
  markSeen(posts);
  return { posts, admin: j.admin };
}
// 내 글 — 이 브라우저가 쓴 글(수정 표) + 구글 본인 글. status 로 id 를 받고 목록은 그 글들만
export async function listMyQna(): Promise<{ posts: QnaPost[]; admin: boolean }> {
  const st = await call<{ items: { id: string }[] }>("POST", "/status", { ids: Object.keys(tokens()) });
  if (!st.items.length) return { posts: [], admin: false };
  const j = await call<{ posts: QnaPost[]; admin: boolean }>("GET", `/posts?ids=${st.items.map(x => x.id).join(",")}`);
  const posts = j.posts.map(markLocal);
  markSeen(posts);
  return { posts, admin: j.admin };
}
export async function listQnaPages(): Promise<{ page: string; label: string; n: number; last: number }[]> {
  return (await call<{ pages: { page: string; label: string; n: number; last: number }[] }>("GET", "/pages")).pages;
}
export async function addQna(a: { page: string; pageLabel: string; title?: string; text: string; nick: string; password?: string; parent?: string; images?: string[]; needReply?: boolean; notifyEmail?: boolean }): Promise<QnaPost> {
  const j = await call<{ post: QnaPost; editToken?: string }>("POST", "/posts", a);
  if (j.editToken) saveTok(j.post.id, j.editToken);
  if (j.post.parent) markSeen([{ ...j.post, id: j.post.parent, replies: [j.post] }]);   // 내가 단 댓글은 새 댓글 알림 아님
  bump();
  return j.post;
}
export async function editQna(id: string, text: string, password?: string, needReply?: boolean, title?: string): Promise<QnaPost> {
  const j = await call<{ post: QnaPost }>("PATCH", `/posts/${id}`, { title, text, password, needReply, editToken: tokens()[id] });
  bump();
  return j.post;
}
export async function deleteQna(id: string, password?: string): Promise<void> {
  await call("DELETE", `/posts/${id}`, { password, editToken: tokens()[id] });
  saveTok(id, null);
  bump();
}

// 쓰기·고치기·지우기 뒤 목록들을 새로 — 버튼 창과 전체 화면이 같이 본다
let ver = 0;
const verSubs = new Set<() => void>();
function bump() { ver++; verSubs.forEach(f => f()); void refreshCounts(); }
export function useQnaVersion(): number {
  return useSyncExternalStore(f => { verSubs.add(f); return () => { verSubs.delete(f); }; }, () => ver, () => ver);
}

// 전체 게시판 열기 — 어디서든
export const OPEN_QNA_ALL = "open-qna-all";
export type QnaAllView = "" | "pending" | "mine";
export function openQnaAll(view: QnaAllView = "") { window.dispatchEvent(new CustomEvent(OPEN_QNA_ALL, { detail: view })); }
// 전체 게시판이 처음 열 때 볼 칸 — 열기 이벤트가 상태를 먼저 놓는다
let wantView: QnaAllView = "";
export function takeQnaAllView(): QnaAllView { const v = wantView; wantView = ""; return v; }
if (typeof window !== "undefined") window.addEventListener(OPEN_QNA_ALL, e => { wantView = ((e as CustomEvent).detail as QnaAllView) || ""; }, true);

export function fmtQnaTime(ts: number): string {
  const d = new Date(ts), now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

// ─── 이미지 — 브라우저에서 줄여 data URL 로(긴 변 1600px, webp). 새로 그리므로 위치 정보(EXIF)도 빠진다 ───
export const QNA_MAX_IMGS = 4;
export async function shrinkImage(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  for (const [side, q] of [[1600, 0.8], [1280, 0.72], [1000, 0.62], [800, 0.55]] as const) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", q);
    if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", q);   // webp 못 쓰는 브라우저
    if (url.length * 0.75 < 480_000) return url;   // 서버 한도 500KB(D1 무료 500MB 안에서)
  }
  throw new QnaError("image");
}

// ─── 숫자 — 답변 없는 질문 수(버튼 옆) · 내 질문에 새 답변(알림) ───
const SEEN_KEY = "qna_seen";
function seenMap(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; } catch { return {}; }
}
// 목록에 보인 질문 = 그 답변까지 봤다
function markSeen(posts: QnaPost[]) {
  const m = seenMap(); let changed = false;
  for (const p of posts) {
    const last = Math.max(0, ...(p.replies ?? []).map(r => r.created));   // 목록에 보였으면 내 댓글이든 남의 댓글이든 본 것
    if (last && (m[p.id] ?? 0) < last) { m[p.id] = last; changed = true; }
  }
  if (!changed) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch { /* noop */ }
  counts = { ...counts, newReplies: counts.newReplies.filter(x => (m[x.id] ?? 0) < x.last) };
  countSubs.forEach(f => f());
}
type NewReply = { id: string; pageLabel: string; text: string; last: number };
let counts: { pending: number | null; newReplies: NewReply[] } = { pending: null, newReplies: [] };
const countSubs = new Set<() => void>();
let lastFetch = 0;
async function refreshCounts() {
  lastFetch = Date.now();
  try {
    const [p, st] = await Promise.all([
      call<{ pending: number }>("GET", "/pending"),
      call<{ items: { id: string; pageLabel: string; text: string; n: number; last: number | null }[] }>("POST", "/status", { ids: Object.keys(tokens()) }),
    ]);
    const seen = seenMap();
    counts = { pending: p.pending, newReplies: st.items.filter(x => x.last && (seen[x.id] ?? 0) < x.last).map(x => ({ id: x.id, pageLabel: x.pageLabel, text: x.text, last: x.last! })) };
    countSubs.forEach(f => f());
  } catch { /* 숫자는 못 받아도 그만 */ }
}
export function useQnaCounts() {
  useEffect(() => {
    if (Date.now() - lastFetch > 60_000) void refreshCounts();
    const t = setInterval(() => { if (document.visibilityState === "visible") void refreshCounts(); }, 3 * 60_000);
    return () => clearInterval(t);
  }, []);
  return useSyncExternalStore(f => { countSubs.add(f); return () => { countSubs.delete(f); }; }, () => counts, () => counts);
}
