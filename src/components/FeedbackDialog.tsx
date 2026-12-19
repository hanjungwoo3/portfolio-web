// 전체 게시판 — 모든 페이지에 올라온 글을 한곳에서 (예전 Padlet 임베드를 대신한다)
//   칸: 전체 / 답변 기다림(답변 필요인데 댓글 없음) / 내 글 / 페이지별. 여기서도 바로 쓸 수 있다
import { useCallback, useEffect, useRef, useState } from "react";
import { useEscClose } from "../lib/useEscClose";
import {
  addQna, listMyQna, listQna, listQnaPages, takeQnaAllView, useQnaCounts, useQnaVersion, OPEN_QNA_ALL, type QnaPost,
} from "../lib/qna";
import { QnaComposer, QnaPostList } from "./QnaPostList";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

// filter: "" 전체 / "@pending" 답변 기다림 / "@mine" 내 글 / 그 밖 = 페이지 키
export function FeedbackDialog({ isOpen, onClose }: Props) {
  const downOnBackdropRef = useRef(false);
  useEscClose(isOpen, onClose);
  const ver = useQnaVersion();
  const counts = useQnaCounts();
  const [filter, setFilter] = useState<string>("");
  const [posts, setPosts] = useState<QnaPost[]>([]);
  const [pages, setPages] = useState<{ page: string; label: string; n: number }[]>([]);
  const [admin, setAdmin] = useState(false);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  // 열 때 — 버튼이 고른 칸(답변 기다림·내 글)으로
  useEffect(() => {
    if (!isOpen) return;
    const v = takeQnaAllView();
    setFilter(v === "pending" ? "@pending" : v === "mine" ? "@mine" : "");
  }, [isOpen]);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const listP = filter === "@mine" ? listMyQna()
        : filter === "@pending" ? listQna(undefined, undefined, true)
        : listQna(filter || undefined);
      const [r, pg] = await Promise.all([listP, listQnaPages()]);
      setPosts(r.posts); setAdmin(r.admin); setPages(pg); setMore(filter !== "@mine" && r.posts.length >= 50);
    } catch { setErr("글을 불러오지 못했어요 — 잠시 후 다시 열어 주세요"); }
    finally { setLoading(false); }
  }, [filter]);
  useEffect(() => { if (isOpen) void load(); }, [isOpen, load, ver]);

  async function loadMore() {
    const last = posts[posts.length - 1];
    if (!last) return;
    const r = await listQna(filter.startsWith("@") ? undefined : filter || undefined, last.created, filter === "@pending").catch(() => null);
    if (!r) return;
    setPosts(p => [...p, ...r.posts]); setMore(r.posts.length >= 50);
  }

  if (!isOpen) return null;
  const total = pages.reduce((s, p) => s + p.n, 0);
  const chip = (key: string, label: string, tone = "emerald") => (
    <button key={key} onClick={() => setFilter(key)}
            className={`px-2 py-0.5 rounded-full border whitespace-nowrap ${filter === key
              ? tone === "amber" ? "bg-amber-500 text-white border-amber-500" : tone === "rose" ? "bg-rose-500 text-white border-rose-500" : "bg-emerald-600 text-white border-emerald-600"
              : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}>
      {label}
    </button>
  );

  return (
    <div
      onMouseDown={e => { if (e.target === e.currentTarget) downOnBackdropRef.current = true; }}
      onMouseUp={e => {
        if (e.target === e.currentTarget && downOnBackdropRef.current) onClose();
        downOnBackdropRef.current = false;
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <div role="dialog" aria-label="전체 게시판"
           className="bg-white w-full max-w-3xl h-full sm:h-[85vh] rounded-none sm:rounded-lg shadow-xl flex flex-col pg-card">
        <header className="px-4 py-3 border-b bg-gray-50 flex items-center gap-2">
          <h2 className="text-base font-bold whitespace-nowrap">💬 게시판</h2>
          <span className="hidden sm:inline text-[11px] text-gray-500 truncate">질문·요청·의견 무엇이든 — 각 페이지 오른쪽 아래 💬 로 쓴 글도 모두 여기 모여요</span>
          <button onClick={onClose} className="ml-auto text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </header>
        <div className="px-4 pt-2 flex flex-wrap gap-1 text-[11px]">
          {chip("", `전체 ${total || ""}`)}
          {chip("@pending", `답변 기다림 ${counts.pending ?? ""}`, "amber")}
          {chip("@mine", `내 글${counts.newReplies.length ? ` · 새 댓글 ${counts.newReplies.length}` : ""}`, "rose")}
          {pages.map(p => chip(p.page, `${p.label} ${p.n}`))}
        </div>
        <div className="px-4 pt-2">
          <QnaComposer placeholder="내용 — 질문·요청·버그·의견 무엇이든 (이미지 붙여넣기 · Ctrl/⌘+Enter 로 올리기)"
                       onSubmit={async a => {
                         const cur = pages.find(p => p.page === filter);
                         await addQna({ ...a, page: cur ? cur.page : "all", pageLabel: cur?.label ?? "게시판" });
                       }} />
        </div>
        <div className="px-4 pb-3 mt-1 flex-1 min-h-0 overflow-y-auto">
          {err ? <div className="py-6 text-center text-[12px] text-rose-600">{err}</div>
            : <QnaPostList posts={posts} admin={admin} showPage={!filter || filter.startsWith("@")} onPage={setFilter} onChanged={load}
                           empty={loading ? "불러오는 중…" : filter === "@pending" ? "답변을 기다리는 글이 없어요" : filter === "@mine" ? "이 브라우저·구글 계정으로 쓴 글이 없어요" : "아직 올라온 글이 없어요"} />}
          {more && !err && (
            <button onClick={loadMore} className="w-full mt-2 py-1.5 text-[12px] rounded bg-gray-50 hover:bg-gray-100 text-gray-600">더 보기</button>
          )}
        </div>
      </div>
    </div>
  );
}

// 어디서든 openQnaAll() 로 열 수 있게 — App·Mobile 이 이 훅으로 상태를 연다
export function useOpenQnaAllListener(open: () => void) {
  useEffect(() => {
    const f = () => open();
    window.addEventListener(OPEN_QNA_ALL, f);
    return () => window.removeEventListener(OPEN_QNA_ALL, f);
  }, [open]);
}
