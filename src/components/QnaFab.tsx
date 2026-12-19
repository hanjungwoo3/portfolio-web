// 오른쪽 아래 "게시판" 버튼 — 누르면 지금 페이지에 바로 글을 올리고, 이 페이지 글을 본다
//   버튼 옆 숫자 = 답변 필요인데 댓글 없는 글 수, 빨간 점 = 내 글에 새 댓글
import { useCallback, useEffect, useState } from "react";
import { addQna, listQna, openQnaAll, useQnaCounts, useQnaPage, useQnaVersion, type QnaPost } from "../lib/qna";
import { QnaComposer, QnaPostList } from "./QnaPostList";
import { useEscClose } from "../lib/useEscClose";

export function QnaFab({ mobile }: { mobile?: boolean }) {
  const page = useQnaPage();
  const ver = useQnaVersion();
  const counts = useQnaCounts();
  const pending = counts.pending ?? 0, fresh = counts.newReplies.length;
  const [open, setOpen] = useState(false);
  const [posts, setPosts] = useState<QnaPost[]>([]);
  const [admin, setAdmin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  useEscClose(open, () => setOpen(false));

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try { const r = await listQna(page.key); setPosts(r.posts); setAdmin(r.admin); }
    catch { setErr("글을 불러오지 못했어요"); }
    finally { setLoading(false); }
  }, [page.key]);
  useEffect(() => { if (open) void load(); }, [open, load, ver]);

  return (
    <>
      {!open && (
        <button type="button" onClick={() => setOpen(true)}
                title={`게시판 — 「${page.label}」에 글 남기기${pending ? ` · 답변 기다리는 글 ${pending}` : ""}${fresh ? ` · 내 글에 새 댓글 ${fresh}` : ""}`}
                style={mobile ? { bottom: "calc(env(safe-area-inset-bottom, 0px) + 64px)" } : undefined}
                className={`qna-fab fixed z-[45] right-3 ${mobile ? "" : "bottom-4 right-14"} flex items-center gap-1
                            rounded-full bg-emerald-600/90 hover:bg-emerald-600 text-white shadow-lg
                            ${mobile ? "w-10 h-10 justify-center" : "px-3 py-2"} text-sm font-bold`}>
          <span className="text-base leading-none">💬</span>
          {!mobile && <span>게시판</span>}
          {pending > 0 && (
            <span className={`${mobile ? "absolute -top-1 -left-1" : ""} min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-gray-900 text-[11px] leading-[18px] text-center`}>{pending}</span>
          )}
          {fresh > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />}
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="게시판"
             style={mobile ? { bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" } : undefined}
             className={`fixed z-[70] ${mobile ? "left-2 right-2" : "bottom-4 right-14 w-[380px]"}
                         max-h-[min(640px,80vh)] flex flex-col rounded-xl border border-emerald-200 bg-white shadow-2xl pg-card`}>
          <header className="flex items-center gap-1.5 px-3 py-2 border-b border-gray-100">
            <span className="text-sm font-bold text-emerald-700 whitespace-nowrap">💬 게시판</span>
            <span className="text-[11px] px-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 truncate" title="이 페이지 이름이 글에 붙어요">
              {page.label}
            </span>
            <button onClick={() => { setOpen(false); openQnaAll(); }} title="모든 페이지 글 한번에 보기"
                    className="ml-auto text-[11px] text-blue-600 hover:underline whitespace-nowrap">전체 보기</button>
            <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600 text-lg leading-none">✕</button>
          </header>
          <div className="px-3 pt-2">
            <QnaComposer autoFocus placeholder={`「${page.label}」에 대한 글 — 질문·요청·의견 무엇이든${mobile ? "" : " (이미지 붙여넣기 · Ctrl/⌘+Enter 로 올리기)"}`}
                         onSubmit={async a => { await addQna({ ...a, page: page.key, pageLabel: page.label }); }} />
          </div>
          {fresh > 0 && (
            <button onClick={() => { setOpen(false); openQnaAll("mine"); }}
                    className="mx-3 mt-2 px-2 py-1 rounded bg-rose-50 border border-rose-200 text-[12px] text-rose-700 text-left">
              🔔 내 글에 새 댓글 {fresh}개 — 눌러서 보기
            </button>
          )}
          <div className="px-3 pb-2 mt-1 overflow-y-auto min-h-0 flex-1">
            <div className="text-[11px] text-gray-400 py-1">이 페이지 글 {loading ? "…" : posts.length}</div>
            {err ? <div className="py-4 text-center text-[12px] text-rose-600">{err}</div>
              : <QnaPostList posts={posts} admin={admin} showPage={false} onChanged={load} empty={loading ? "불러오는 중…" : "아직 이 페이지에 올라온 글이 없어요"} />}
          </div>
        </div>
      )}
    </>
  );
}

// 상단 '게시판' 단추 옆 숫자 — 답변 필요인데 댓글 없는 글 수(+ 내 글 새 댓글 빨간 점)
export function QnaCountBadge() {
  const c = useQnaCounts();
  const n = c.pending ?? 0, fresh = c.newReplies.length;
  if (!n && !fresh) return null;
  return (
    <>
      {n > 0 && <span title={`답변 기다리는 글 ${n}`} className="ml-1 min-w-[18px] h-[18px] px-1 inline-block rounded-full bg-amber-400 text-gray-900 text-[11px] leading-[18px] text-center font-bold">{n}</span>}
      {fresh > 0 && <span title={`내 글에 새 댓글 ${fresh}`} className="ml-0.5 inline-block w-2 h-2 rounded-full bg-rose-500 align-top" />}
    </>
  );
}
