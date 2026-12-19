// 전체 질문하기 — 모든 페이지에 올라온 메모를 한곳에서 (예전 Padlet 임베드를 대신한다)
//   페이지 칩으로 거르고, 여기서도 바로 쓸 수 있다(페이지 = "전체 질문하기")
import { useCallback, useEffect, useRef, useState } from "react";
import { useEscClose } from "../lib/useEscClose";
import { addQna, listQna, listQnaPages, useQnaVersion, OPEN_QNA_ALL, type QnaPost } from "../lib/qna";
import { QnaComposer, QnaPostList } from "./QnaPostList";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export function FeedbackDialog({ isOpen, onClose }: Props) {
  const downOnBackdropRef = useRef(false);
  useEscClose(isOpen, onClose);
  const ver = useQnaVersion();
  const [filter, setFilter] = useState<string>("");
  const [posts, setPosts] = useState<QnaPost[]>([]);
  const [pages, setPages] = useState<{ page: string; label: string; n: number }[]>([]);
  const [admin, setAdmin] = useState(false);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const [r, pg] = await Promise.all([listQna(filter || undefined), listQnaPages()]);
      setPosts(r.posts); setAdmin(r.admin); setPages(pg); setMore(r.posts.length >= 50);
    } catch { setErr("글을 불러오지 못했어요 — 잠시 후 다시 열어 주세요"); }
    finally { setLoading(false); }
  }, [filter]);
  useEffect(() => { if (isOpen) void load(); }, [isOpen, load, ver]);

  async function loadMore() {
    const last = posts[posts.length - 1];
    if (!last) return;
    const r = await listQna(filter || undefined, last.created).catch(() => null);
    if (!r) return;
    setPosts(p => [...p, ...r.posts]); setMore(r.posts.length >= 50);
  }

  if (!isOpen) return null;
  const total = pages.reduce((s, p) => s + p.n, 0);

  return (
    <div
      onMouseDown={e => { if (e.target === e.currentTarget) downOnBackdropRef.current = true; }}
      onMouseUp={e => {
        if (e.target === e.currentTarget && downOnBackdropRef.current) onClose();
        downOnBackdropRef.current = false;
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <div role="dialog" aria-label="전체 질문하기"
           className="bg-white w-full max-w-3xl h-full sm:h-[85vh] rounded-none sm:rounded-lg shadow-xl flex flex-col pg-card">
        <header className="px-4 py-3 border-b bg-gray-50 flex items-center gap-2">
          <h2 className="text-base font-bold whitespace-nowrap">💬 전체 질문하기</h2>
          <span className="hidden sm:inline text-[11px] text-gray-500 truncate">각 페이지 오른쪽 아래 💬 로 올린 글이 모두 모여요</span>
          <button onClick={onClose} className="ml-auto text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </header>
        <div className="px-4 pt-2 flex flex-wrap gap-1 text-[11px]">
          <button onClick={() => setFilter("")}
                  className={`px-2 py-0.5 rounded-full border ${!filter ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-gray-600 border-gray-300"}`}>
            전체 {total || ""}
          </button>
          {pages.map(p => (
            <button key={p.page} onClick={() => setFilter(p.page)}
                    className={`px-2 py-0.5 rounded-full border ${filter === p.page ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-gray-600 border-gray-300 hover:bg-emerald-50"}`}>
              {p.label} {p.n}
            </button>
          ))}
        </div>
        <div className="px-4 pt-2">
          <QnaComposer placeholder="기능 요청·버그·질문 무엇이든 (Ctrl/⌘+Enter 로 올리기)"
                       onSubmit={async a => {
                         const cur = pages.find(p => p.page === filter);
                         await addQna({ ...a, page: filter || "all", pageLabel: cur?.label ?? "전체 질문하기" });
                       }} />
        </div>
        <div className="px-4 pb-3 mt-1 flex-1 min-h-0 overflow-y-auto">
          {err ? <div className="py-6 text-center text-[12px] text-rose-600">{err}</div>
            : <QnaPostList posts={posts} admin={admin} showPage={!filter} onPage={setFilter} onChanged={load}
                           empty={loading ? "불러오는 중…" : "아직 올라온 글이 없어요"} />}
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
