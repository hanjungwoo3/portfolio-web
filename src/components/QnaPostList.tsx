// 게시판 글 목록·글쓰기 칸 — 오른쪽 아래 창과 전체 게시판이 같이 쓴다
//   글 → 댓글(한 단계), 이미지(붙여넣기·파일, 4장), 답변 필요 체크(기본 켬)
import { useEffect, useRef, useState } from "react";
import {
  addQna, deleteQna, editQna, fmtQnaTime, qnaErrorText, hasLocalToken, qnaImgUrl, shrinkImage,
  QNA_MAX_IMGS, savedNick, saveNick, type QnaPost,
} from "../lib/qna";
import { isSignedIn } from "../lib/googleAuth";

// 이미지 크게 보기 — 아무 데나 누르면 닫힘
function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [onClose]);
  return (
    <div onClick={onClose} className="fixed inset-0 z-[300] bg-black/80 flex items-center justify-center p-3 cursor-zoom-out">
      <img src={src} alt="" className="max-w-full max-h-full object-contain rounded" />
    </div>
  );
}
function Thumbs({ keys }: { keys: string[] }) {
  const [big, setBig] = useState<string | null>(null);
  if (!keys.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {keys.map(k => (
        <img key={k} src={qnaImgUrl(k)} alt="" loading="lazy" onClick={() => setBig(qnaImgUrl(k))}
             className="h-20 max-w-[45%] object-cover rounded border border-gray-200 cursor-zoom-in" />
      ))}
      {big && <Lightbox src={big} onClose={() => setBig(null)} />}
    </div>
  );
}

function needPw(p: QnaPost): boolean {
  // 비밀번호 글인데 이 브라우저에 수정 표가 없으면 비밀번호를 물어야 한다
  return p.kind === "p" && !hasLocalToken(p.id);
}

// 글 하나(댓글도 같은 모양, 작게) — 머리줄·본문·이미지·수정/삭제
function PostBody({ p, admin, showPage, onPage, onChanged, reply, top }: {
  p: QnaPost; admin: boolean; showPage: boolean; onPage?: (page: string) => void; onChanged: () => void;
  reply?: boolean; top?: boolean;   // top = 펼친 글 본문(머리줄은 제목 줄이 대신)
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.text);
  const [tdraft, setTdraft] = useState(p.title);
  const [need, setNeed] = useState(p.needReply);
  const [pwFor, setPwFor] = useState<null | "edit" | "del">(null);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const canEdit = p.mine || p.kind === "p";   // 비밀번호 글은 다른 브라우저에서도 비밀번호로
  const canDel = canEdit || admin;
  const nReplies = p.replies?.length ?? 0;

  async function run(f: () => Promise<unknown>) {
    setBusy(true); setErr("");
    try { await f(); onChanged(); return true; }
    catch (e) { setErr(qnaErrorText(e)); return false; }
    finally { setBusy(false); }
  }
  function askDel() {
    if (!p.mine && !admin && needPw(p)) { setPwFor("del"); return; }
    const kids = !reply && nReplies ? ` (댓글 ${nReplies}개도 같이)` : "";
    if (!confirm((admin && !p.mine ? "관리자 권한으로 이 글을 지울까요?" : "이 글을 지울까요?") + kids)) return;
    void run(() => deleteQna(p.id));
  }
  function startEdit() {
    if (!p.mine && needPw(p)) { setPwFor("edit"); return; }
    setDraft(p.text); setTdraft(p.title); setNeed(p.needReply); setEditing(true);
  }
  async function submitPw() {
    if (pwFor === "del") { await run(() => deleteQna(p.id, pw)); setPwFor(null); }
    else { setPwFor(null); setDraft(p.text); setTdraft(p.title); setNeed(p.needReply); setEditing(true); }   // 비밀번호는 저장할 때 같이
  }
  async function save() {
    const ok = await run(() => editQna(p.id, draft, pw || undefined, reply ? undefined : need, reply ? undefined : tdraft));
    if (ok) { setEditing(false); setPw(""); }
  }

  return (
    <div>
      {!top && <div className="flex items-center gap-1.5 text-[11px] text-gray-500 flex-wrap">
        {!p.admin && <span className="font-bold text-gray-700">{p.nick}</span>}
        {p.admin ? <span className="px-1 rounded bg-rose-50 text-rose-600 border border-rose-200 font-bold">관리자</span>
          : p.kind === "g" && <span title="구글 로그인으로 쓴 글" className="px-1 rounded bg-blue-50 text-blue-600 border border-blue-200">G</span>}
        {!reply && p.needReply && (
          nReplies
            ? <span className="px-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">답변 완료</span>
            : <span className="px-1 rounded bg-amber-50 text-amber-700 border border-amber-300">답변 필요</span>
        )}
        {p.mine && p.notify && <span title="댓글이 달리면 메일로 알려 드려요">✉️</span>}
        {showPage && !reply && (
          <button type="button" onClick={() => onPage?.(p.page)} title="이 페이지 글만 보기"
                  className="px-1 rounded bg-gray-50 text-gray-600 border border-gray-200 truncate max-w-[45%] hover:bg-gray-100">
            {p.pageLabel}
          </button>
        )}
        <span className="ml-auto whitespace-nowrap">{fmtQnaTime(p.created)}{p.updated > p.created + 1000 ? " (수정)" : ""}</span>
      </div>}
      {editing ? (
        <div className="mt-1">
          {!reply && <input value={tdraft} onChange={e => setTdraft(e.target.value)} maxLength={100} placeholder="제목"
                            className="w-full mb-1 border border-gray-300 rounded px-2 py-1 text-sm font-bold" />}
          <textarea value={draft} onChange={e => setDraft(e.target.value)} maxLength={3000} rows={top ? 6 : 3}
                    className="w-full border border-gray-300 rounded px-2 py-1 text-sm" />
          <div className="flex gap-1 items-center justify-end text-[12px]">
            {!reply && (
              <label className="mr-auto flex items-center gap-1 text-[11px] text-gray-600">
                <input type="checkbox" checked={need} onChange={e => setNeed(e.target.checked)} />답변 필요
              </label>
            )}
            <button disabled={busy} onClick={() => { setEditing(false); setPw(""); }} className="px-2 py-0.5 rounded bg-gray-100">취소</button>
            <button disabled={busy || (!reply && !tdraft.trim()) || (reply && !draft.trim() && !p.images.length)} onClick={save} className="px-2 py-0.5 rounded bg-emerald-600 text-white disabled:opacity-50">저장</button>
          </div>
        </div>
      ) : (
        <>
          {p.text && <p className={`mt-0.5 ${reply ? "text-[13px]" : "text-sm"} text-gray-800 whitespace-pre-wrap break-words`}>{p.text}</p>}
          <Thumbs keys={p.images} />
        </>
      )}
      {pwFor && (
        <form className="mt-1 flex gap-1 items-center text-[12px]" onSubmit={e => { e.preventDefault(); void submitPw(); }}>
          <input type="password" autoFocus value={pw} onChange={e => setPw(e.target.value)} placeholder="글 쓸 때 넣은 비밀번호"
                 className="flex-1 min-w-0 border border-gray-300 rounded px-2 py-0.5" />
          <button type="submit" disabled={busy || pw.length < 4} className="px-2 py-0.5 rounded bg-gray-800 text-white disabled:opacity-50">
            {pwFor === "del" ? "지우기" : "수정"}
          </button>
          <button type="button" onClick={() => { setPwFor(null); setPw(""); }} className="px-2 py-0.5 rounded bg-gray-100">취소</button>
        </form>
      )}
      {!editing && !pwFor && (
        <div className="flex gap-2 justify-end items-center text-[11px] text-gray-400">
          {canEdit && <button onClick={startEdit} className="hover:text-gray-700">수정</button>}
          {canDel && <button onClick={askDel} className={`hover:text-rose-600 ${admin && !p.mine ? "text-rose-400" : ""}`}>삭제</button>}
        </div>
      )}
      {err && <div className="text-[11px] text-rose-600 mt-0.5">{err}</div>}
    </div>
  );
}

// 펼친 글 — 다시 그려도(댓글 달기·새로 고침) 펼침 유지
const openIds = new Set<string>();

// 목록 한 줄 = 제목만(사용자 2026-12-19 "내용이 길면 보기 힘들어 목록은 제목만"). 누르면 내용·댓글
function PostItem({ p, admin, showPage, onPage, onChanged }: {
  p: QnaPost; admin: boolean; showPage: boolean; onPage?: (page: string) => void; onChanged: () => void;
}) {
  const replies = p.replies ?? [];
  const [open, setOpenS] = useState(() => openIds.has(p.id));
  const setOpen = (v: boolean) => { if (v) openIds.add(p.id); else openIds.delete(p.id); setOpenS(v); };
  return (
    <li className="border-b border-gray-100 last:border-0">
      <button type="button" onClick={() => setOpen(!open)}
              className={`w-full text-left py-1.5 flex items-center gap-1.5 text-[11px] text-gray-500 hover:bg-gray-50 ${open ? "bg-gray-50" : ""}`}>
        {p.needReply && (replies.length
          ? <span className="shrink-0 px-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">답변 완료</span>
          : <span className="shrink-0 px-1 rounded bg-amber-50 text-amber-700 border border-amber-300">답변 필요</span>)}
        <span className={`min-w-0 truncate text-sm ${open ? "font-bold text-gray-900" : "text-gray-800"}`}>{p.title || p.text.split("\n")[0] || "(제목 없음)"}</span>
        {replies.length > 0 && <span className="shrink-0 text-blue-600 font-bold">[{replies.length}]</span>}
        {p.images.length > 0 && <span className="shrink-0" title={`이미지 ${p.images.length}장`}>📷</span>}
        {p.mine && p.notify && <span className="shrink-0" title="댓글이 달리면 메일로 알려 드려요">✉️</span>}
        <span className="ml-auto shrink-0 flex items-center gap-1">
          {showPage && (
            <span role="link" tabIndex={0} onClick={e => { e.stopPropagation(); onPage?.(p.page); }} title="이 페이지 글만 보기"
                  className="hidden sm:inline px-1 rounded bg-gray-50 text-gray-600 border border-gray-200 max-w-[10rem] truncate hover:bg-gray-100">
              {p.pageLabel}
            </span>
          )}
          {p.admin ? <span className="px-1 rounded bg-rose-50 text-rose-600 border border-rose-200 font-bold">관리자</span>
            : <>{p.nick}{p.kind === "g" && <span title="구글 로그인으로 쓴 글" className="px-1 rounded bg-blue-50 text-blue-600 border border-blue-200">G</span>}</>}
          <span className="whitespace-nowrap">{fmtQnaTime(p.created)}</span>
        </span>
      </button>
      {open && (
        <div className="pb-2 px-1">
          {showPage && <div className="sm:hidden text-[11px] text-gray-500 mb-0.5">{p.pageLabel}</div>}
          <PostBody p={p} admin={admin} showPage={false} onChanged={onChanged} top />
          <div className="mt-1 ml-3 pl-2 border-l-2 border-gray-200 flex flex-col gap-1.5">
            {replies.map(r => (
              <div key={`${r.id}:${r.updated}`} className={r.admin ? "rounded bg-rose-50/60 px-1.5 py-1" : ""}>
                <PostBody p={r} admin={admin} showPage={false} onChanged={onChanged} reply />
              </div>
            ))}
            <QnaComposer compact placeholder="댓글 쓰기"
                         onSubmit={async a => { await addQna({ ...a, page: p.page, pageLabel: p.pageLabel, parent: p.id }); }} />
          </div>
        </div>
      )}
    </li>
  );
}

export function QnaPostList({ posts, admin, showPage, onPage, onChanged, empty }: {
  posts: QnaPost[]; admin: boolean; showPage: boolean; onPage?: (page: string) => void; onChanged: () => void; empty: string;
}) {
  if (!posts.length) return <div className="py-6 text-center text-[12px] text-gray-400">{empty}</div>;
  return (
    <ul>
      {posts.map(p => <PostItem key={`${p.id}:${p.updated}:${p.replies?.length ?? 0}`} p={p} admin={admin} showPage={showPage} onPage={onPage} onChanged={onChanged} />)}
    </ul>
  );
}

// 글쓰기 칸 — 로그인이면 비밀번호 없이, 아니면 비밀번호. 이미지는 붙여넣기(Ctrl/⌘+V)·📎
export function QnaComposer({ onSubmit, placeholder, autoFocus, compact }: {
  onSubmit: (a: { title?: string; text: string; nick: string; password?: string; images?: string[]; needReply?: boolean; notifyEmail?: boolean }) => Promise<void>;
  placeholder: string; autoFocus?: boolean; compact?: boolean;   // compact = 댓글 칸(답변 필요 체크 없음)
}) {
  const signed = isSignedIn();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [nick, setNick] = useState(savedNick);
  const [pw, setPw] = useState("");
  const [imgs, setImgs] = useState<string[]>([]);
  const [need, setNeed] = useState(false);   // 답변 필요 — 기본 끔(사용자 2026-12-19)
  const [mail, setMail] = useState(true);   // 댓글 오면 메일 받기(구글 로그인만)
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [shrinking, setShrinking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const ok = (compact ? (!!text.trim() || imgs.length > 0) : !!title.trim()) && (signed || pw.length >= 4) && !shrinking;

  async function addFiles(files: Blob[]) {
    const room = QNA_MAX_IMGS - imgs.length;
    const pick = files.filter(f => f.type.startsWith("image/")).slice(0, Math.max(0, room));
    if (!pick.length) { if (files.length && room <= 0) setErr(`이미지는 ${QNA_MAX_IMGS}장까지예요`); return; }
    setShrinking(true); setErr("");
    try {
      const out: string[] = [];
      for (const f of pick) out.push(await shrinkImage(f));
      setImgs(v => [...v, ...out].slice(0, QNA_MAX_IMGS));
    } catch (e) { setErr(qnaErrorText(e)); }
    finally { setShrinking(false); }
  }
  async function send() {
    if (!ok || busy) return;
    setBusy(true); setErr("");
    try {
      saveNick(nick.trim());
      await onSubmit({ title: compact ? undefined : title.trim(), text: text.trim(), nick: nick.trim(), password: signed ? undefined : pw, images: imgs.length ? imgs : undefined, needReply: compact ? undefined : need, notifyEmail: !compact && signed ? mail : undefined });
      setTitle(""); setText(""); setImgs([]); setNeed(false);
    } catch (e) { setErr(qnaErrorText(e)); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void send(); }} className="flex flex-col gap-1">
      {!compact && (
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} autoFocus={autoFocus} placeholder="제목"
               onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
               className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm font-bold" />
      )}
      <textarea value={text} onChange={e => setText(e.target.value)} maxLength={3000} rows={compact ? 2 : 3} autoFocus={autoFocus && compact}
                placeholder={placeholder}
                onPaste={e => {
                  const files = [...e.clipboardData.files].filter(f => f.type.startsWith("image/"));
                  if (files.length) { e.preventDefault(); void addFiles(files); }
                }}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }}
                className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm resize-y" />
      {(imgs.length > 0 || shrinking) && (
        <div className="flex flex-wrap gap-1">
          {imgs.map((u, i) => (
            <div key={i} className="relative">
              <img src={u} alt="" className="h-14 w-14 object-cover rounded border border-gray-200" />
              <button type="button" onClick={() => setImgs(v => v.filter((_, j) => j !== i))} title="빼기"
                      className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-gray-800 text-white text-[10px] leading-4">✕</button>
            </div>
          ))}
          {shrinking && <div className="h-14 w-14 rounded border border-dashed border-gray-300 text-[10px] text-gray-400 flex items-center justify-center">줄이는 중</div>}
        </div>
      )}
      <div className="flex gap-1 items-center text-[12px] flex-wrap">
        <button type="button" onClick={() => fileRef.current?.click()} title={`이미지 넣기 (${QNA_MAX_IMGS}장까지 · 붙여넣기도 돼요)`}
                className="px-1.5 py-1 rounded border border-gray-300 hover:bg-gray-50">📎</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden
               onChange={e => { void addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <input value={nick} onChange={e => setNick(e.target.value)} maxLength={20} placeholder="이름(선택)"
               className="w-20 min-w-0 border border-gray-300 rounded px-2 py-1" />
        {signed
          ? <span className="text-[11px] text-blue-600" title="구글 로그인 — 어느 기기에서든 내 글을 수정·삭제할 수 있어요">G 로그인</span>
          : <input type="password" value={pw} onChange={e => setPw(e.target.value)} maxLength={64} placeholder="비밀번호(수정·삭제용)"
                   title="이 브라우저에서는 비밀번호 없이 바로 수정·삭제돼요. 다른 기기에서 고칠 때 필요해요"
                   className="flex-1 min-w-[7rem] border border-gray-300 rounded px-2 py-1" />}
        {!compact && (
          <label className="flex items-center gap-1 text-[11px] text-gray-600 whitespace-nowrap" title="관리자가 답을 달아 주길 원하면 켜 두세요">
            <input type="checkbox" checked={need} onChange={e => setNeed(e.target.checked)} />답변 필요
          </label>
        )}
        {!compact && signed && (
          <label className="flex items-center gap-1 text-[11px] text-gray-600 whitespace-nowrap" title="댓글이 달리면 구글 계정 이메일로 알려 드려요. 이메일은 이 글에만 남고 글을 지우면 같이 지워져요">
            <input type="checkbox" checked={mail} onChange={e => setMail(e.target.checked)} />댓글 오면 메일
          </label>
        )}
        <button type="submit" disabled={!ok || busy}
                className="ml-auto px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40">
          {busy ? "…" : "올리기"}
        </button>
      </div>
      {err && <div className="text-[11px] text-rose-600">{err}</div>}
    </form>
  );
}
