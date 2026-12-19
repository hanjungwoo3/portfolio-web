// 질문하기 글 목록 — 오른쪽 아래 창과 전체 화면이 같이 쓴다
import { useState } from "react";
import { deleteQna, editQna, fmtQnaTime, qnaErrorText, hasLocalToken, type QnaPost } from "../lib/qna";
import { isSignedIn } from "../lib/googleAuth";

function needPw(p: QnaPost): boolean {
  // 비밀번호 글인데 이 브라우저에 수정 표가 없으면 비밀번호를 물어야 한다
  return p.kind === "p" && !hasLocalToken(p.id);
}

function PostItem({ p, admin, showPage, onPage, onChanged }: {
  p: QnaPost; admin: boolean; showPage: boolean; onPage?: (page: string) => void; onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.text);
  const [pwFor, setPwFor] = useState<null | "edit" | "del">(null);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // 비밀번호 글은 다른 브라우저에서도 비밀번호로 고칠 수 있다 → 버튼은 늘 보인다
  const canEdit = p.mine || p.kind === "p";
  const canDel = canEdit || admin;

  async function run(f: () => Promise<unknown>) {
    setBusy(true); setErr("");
    try { await f(); onChanged(); return true; }
    catch (e) { setErr(qnaErrorText(e)); return false; }
    finally { setBusy(false); }
  }
  function askDel() {
    if (!p.mine && !admin && needPw(p)) { setPwFor("del"); return; }
    if (!confirm(admin && !p.mine ? "관리자 권한으로 이 글을 지울까요?" : "이 글을 지울까요?")) return;
    void run(() => deleteQna(p.id));
  }
  function startEdit() {
    if (!p.mine && needPw(p)) { setPwFor("edit"); return; }
    setDraft(p.text); setEditing(true);
  }
  async function submitPw() {
    if (pwFor === "del") {
      await run(() => deleteQna(p.id, pw));
      setPwFor(null);
    } else {
      setPwFor(null); setDraft(p.text); setEditing(true);   // 비밀번호는 저장할 때 같이 보낸다
    }
  }
  async function save() {
    const ok = await run(() => editQna(p.id, draft, pw || undefined));
    if (ok) { setEditing(false); setPw(""); }
  }

  return (
    <li className="py-2 border-b border-gray-100 last:border-0">
      <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
        <span className={`font-bold ${p.admin ? "text-rose-600" : "text-gray-700"}`}>{p.nick}</span>
        {p.admin ? <span className="px-1 rounded bg-rose-50 text-rose-600 border border-rose-200">관리자</span>
          : p.kind === "g" && <span title="구글 로그인으로 쓴 글" className="px-1 rounded bg-blue-50 text-blue-600 border border-blue-200">G</span>}
        {showPage && (
          <button type="button" onClick={() => onPage?.(p.page)} title="이 페이지 글만 보기"
                  className="px-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 truncate max-w-[45%] hover:bg-emerald-100">
            {p.pageLabel}
          </button>
        )}
        <span className="ml-auto whitespace-nowrap">{fmtQnaTime(p.created)}{p.updated > p.created + 1000 ? " (수정)" : ""}</span>
      </div>
      {editing ? (
        <div className="mt-1">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} maxLength={1000} rows={3}
                    className="w-full border border-gray-300 rounded px-2 py-1 text-sm" />
          <div className="flex gap-1 justify-end text-[12px]">
            <button disabled={busy} onClick={() => { setEditing(false); setPw(""); }} className="px-2 py-0.5 rounded bg-gray-100">취소</button>
            <button disabled={busy || !draft.trim()} onClick={save} className="px-2 py-0.5 rounded bg-emerald-600 text-white disabled:opacity-50">저장</button>
          </div>
        </div>
      ) : (
        <p className="mt-0.5 text-sm text-gray-800 whitespace-pre-wrap break-words">{p.text}</p>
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
      {!editing && !pwFor && (canEdit || canDel) && (
        <div className="flex gap-2 justify-end text-[11px] text-gray-400">
          {canEdit && (p.mine || p.kind === "p") && <button onClick={startEdit} className="hover:text-gray-700">수정</button>}
          {canDel && <button onClick={askDel} className={`hover:text-rose-600 ${admin && !p.mine ? "text-rose-400" : ""}`}>삭제</button>}
        </div>
      )}
      {err && <div className="text-[11px] text-rose-600 mt-0.5">{err}</div>}
    </li>
  );
}

export function QnaPostList({ posts, admin, showPage, onPage, onChanged, empty }: {
  posts: QnaPost[]; admin: boolean; showPage: boolean; onPage?: (page: string) => void; onChanged: () => void; empty: string;
}) {
  if (!posts.length) return <div className="py-6 text-center text-[12px] text-gray-400">{empty}</div>;
  return (
    <ul>
      {posts.map(p => <PostItem key={`${p.id}:${p.updated}`} p={p} admin={admin} showPage={showPage} onPage={onPage} onChanged={onChanged} />)}
    </ul>
  );
}

// 글쓰기 칸 — 로그인 여부에 따라 비밀번호 칸
export function QnaComposer({ onSubmit, placeholder, autoFocus }: {
  onSubmit: (a: { text: string; nick: string; password?: string }) => Promise<void>;
  placeholder: string; autoFocus?: boolean;
}) {
  const signed = isSignedIn();
  const [text, setText] = useState("");
  const [nick, setNick] = useState(() => { try { return localStorage.getItem("qna_nick") || ""; } catch { return ""; } });
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = !!text.trim() && (signed || pw.length >= 4);

  async function send() {
    if (!ok || busy) return;
    setBusy(true); setErr("");
    try {
      try { localStorage.setItem("qna_nick", nick.trim()); } catch { /* noop */ }
      await onSubmit({ text: text.trim(), nick: nick.trim(), password: signed ? undefined : pw });
      setText("");
    } catch (e) { setErr(qnaErrorText(e)); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void send(); }} className="flex flex-col gap-1">
      <textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} autoFocus={autoFocus}
                placeholder={placeholder}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }}
                className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm resize-y" />
      <div className="flex gap-1 items-center text-[12px]">
        <input value={nick} onChange={e => setNick(e.target.value)} maxLength={20} placeholder="이름(선택)"
               className="w-24 min-w-0 border border-gray-300 rounded px-2 py-1" />
        {signed
          ? <span className="text-[11px] text-blue-600" title="구글 로그인 — 어느 기기에서든 내 글을 수정·삭제할 수 있어요">G 로그인으로 올림</span>
          : <input type="password" value={pw} onChange={e => setPw(e.target.value)} maxLength={64} placeholder="비밀번호(수정·삭제용)"
                   title="이 브라우저에서는 비밀번호 없이 바로 수정·삭제돼요. 다른 기기에서 고칠 때 필요해요"
                   className="flex-1 min-w-0 border border-gray-300 rounded px-2 py-1" />}
        <button type="submit" disabled={!ok || busy}
                className="ml-auto px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40">
          {busy ? "…" : "올리기"}
        </button>
      </div>
      {err && <div className="text-[11px] text-rose-600">{err}</div>}
    </form>
  );
}
