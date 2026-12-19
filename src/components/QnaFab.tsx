// 오른쪽 아래 "질문하기" 버튼 — 누르면 지금 페이지에 바로 메모를 올리고, 이 페이지 글을 본다
import { useCallback, useEffect, useState } from "react";
import { addQna, listQna, openQnaAll, useQnaPage, useQnaVersion, type QnaPost } from "../lib/qna";
import { QnaComposer, QnaPostList } from "./QnaPostList";
import { useEscClose } from "../lib/useEscClose";

export function QnaFab({ mobile }: { mobile?: boolean }) {
  const page = useQnaPage();
  const ver = useQnaVersion();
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
                title={`질문하기 — 「${page.label}」에 메모 남기기`}
                style={mobile ? { bottom: "calc(env(safe-area-inset-bottom, 0px) + 64px)" } : undefined}
                className={`qna-fab fixed z-[45] right-3 ${mobile ? "" : "bottom-4 right-14"} flex items-center gap-1
                            rounded-full bg-emerald-600/90 hover:bg-emerald-600 text-white shadow-lg
                            ${mobile ? "w-10 h-10 justify-center" : "px-3 py-2"} text-sm font-bold`}>
          <span className="text-base leading-none">💬</span>
          {!mobile && <span>질문하기</span>}
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="질문하기"
             style={mobile ? { bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" } : undefined}
             className={`fixed z-[70] ${mobile ? "left-2 right-2" : "bottom-4 right-14 w-[380px]"}
                         max-h-[min(640px,80vh)] flex flex-col rounded-xl border border-emerald-200 bg-white shadow-2xl pg-card`}>
          <header className="flex items-center gap-1.5 px-3 py-2 border-b border-gray-100">
            <span className="text-sm font-bold text-emerald-700">💬 질문하기</span>
            <span className="text-[11px] px-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 truncate" title="이 페이지 이름이 글에 붙어요">
              {page.label}
            </span>
            <button onClick={() => { setOpen(false); openQnaAll(); }} title="모든 페이지 글 한번에 보기"
                    className="ml-auto text-[11px] text-blue-600 hover:underline whitespace-nowrap">전체 보기</button>
            <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600 text-lg leading-none">✕</button>
          </header>
          <div className="px-3 pt-2">
            <QnaComposer autoFocus placeholder={`「${page.label}」에 대한 질문·메모${mobile ? "" : " (Ctrl/⌘+Enter 로 올리기)"}`}
                         onSubmit={async a => { await addQna({ ...a, page: page.key, pageLabel: page.label }); }} />
          </div>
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
