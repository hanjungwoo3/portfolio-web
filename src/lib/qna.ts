// 질문하기 — 페이지별 메모. 서버는 workers/qna(Cloudflare Worker + D1).
//   · 구글 로그인돼 있으면 그 토큰으로 올린다(본인 글은 어느 기기서든 수정·삭제)
//   · 아니면 비밀번호를 받아 올리고, 이 브라우저엔 "수정 표"를 기억 → 여기선 바로 수정·삭제
//   · 관리자(구글 이메일 판정은 서버가)는 아무 글이나 삭제
import { useSyncExternalStore } from "react";
import { getAccessToken, isSignedIn } from "./googleAuth";

export const QNA_URL = "https://portfolio-qna.hanjungwoo.workers.dev";

export type QnaPost = {
  id: string; page: string; pageLabel: string; text: string; nick: string;
  kind: "g" | "p"; admin: boolean; created: number; updated: number; mine: boolean;
};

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
// 탭 → 질문하기 페이지. 내가 만든 그룹·폴더 이름은 개인 정보라 글에 붙이지 않는다("내 종목 그룹" 하나로)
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
  password: "비밀번호는 4~64자로 입력해 주세요",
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
  return p.mine || !hasLocalToken(p.id) ? p : { ...p, mine: true };
}

export async function listQna(page?: string, before?: number): Promise<{ posts: QnaPost[]; admin: boolean }> {
  const q = new URLSearchParams();
  if (page) q.set("page", page);
  if (before) q.set("before", String(before));
  q.set("limit", "50");
  const j = await call<{ posts: QnaPost[]; admin: boolean }>("GET", `/posts?${q}`);
  return { posts: j.posts.map(markLocal), admin: j.admin };
}
export async function listQnaPages(): Promise<{ page: string; label: string; n: number; last: number }[]> {
  return (await call<{ pages: { page: string; label: string; n: number; last: number }[] }>("GET", "/pages")).pages;
}
export async function addQna(a: { page: string; pageLabel: string; text: string; nick: string; password?: string }): Promise<QnaPost> {
  const j = await call<{ post: QnaPost; editToken?: string }>("POST", "/posts", a);
  if (j.editToken) saveTok(j.post.id, j.editToken);
  bump();
  return j.post;
}
export async function editQna(id: string, text: string, password?: string): Promise<QnaPost> {
  const j = await call<{ post: QnaPost }>("PATCH", `/posts/${id}`, { text, password, editToken: tokens()[id] });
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
function bump() { ver++; verSubs.forEach(f => f()); }
export function useQnaVersion(): number {
  return useSyncExternalStore(f => { verSubs.add(f); return () => { verSubs.delete(f); }; }, () => ver, () => ver);
}

// 전체 질문하기 열기 — 어디서든
export const OPEN_QNA_ALL = "open-qna-all";
export function openQnaAll() { window.dispatchEvent(new CustomEvent(OPEN_QNA_ALL)); }

export function fmtQnaTime(ts: number): string {
  const d = new Date(ts), now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return hm;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
