// 설정 → 💬 사용후기 탭 — PC·모바일 공용(사용자 2026-12-19).
//   메인 = 한 줄 응원·후기 남기기 + 최근 후기 목록, 부가 = 카카오페이 후원(작게, PC 는 눌러야 QR).
// 저장은 게시판 서버(workers/qna)의 page="review" 글 — 제목 칸에 한 줄을 넣는다(내용은 비움).
//   로그인 안 해도 비밀번호 없이 받는다(서버가 이 페이지만 허용). 지우기는 쓴 브라우저·구글 본인·관리자.
//   게시판 전체 보기에선 "사용후기" 칩으로 따로 보이고, 답변 기다림 숫자엔 안 들어간다(답변 필요 꺼짐).
// 예전 머리줄 '후원하기' 단추·창(계좌이체·광고 배너)은 같은 날 뺐다.
import { useEffect, useState } from "react";
import {
  addQna, deleteQna, fmtQnaTime, listQna, qnaErrorText, savedNick, saveNick, useQnaVersion,
  type QnaPost,
} from "../lib/qna";

const KAKAOPAY_URL = "https://qr.kakaopay.com/FCscirjeF";
const KAKAOPAY_QR_IMG =
  `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(KAKAOPAY_URL)}`;

export const REVIEW_PAGE = "review";
const REVIEW_LABEL = "사용후기";
const MAX_LEN = 100;   // 서버 제목 한도와 같다
const SHOW = 20;

export function ReviewSection() {
  const ver = useQnaVersion();
  const [posts, setPosts] = useState<QnaPost[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [more, setMore] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [text, setText] = useState("");
  const [nick, setNick] = useState(savedNick);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [qr, setQr] = useState(false);

  useEffect(() => {
    let alive = true;
    listQna(REVIEW_PAGE)
      .then(r => { if (alive) { setPosts(r.posts); setAdmin(r.admin); setLoadErr(""); } })
      .catch(e => { if (alive) setLoadErr(qnaErrorText(e)); });
    return () => { alive = false; };
  }, [ver]);

  const submit = async () => {
    const t = text.trim().replace(/\s+/g, " ");
    if (!t || busy) return;
    setBusy(true); setMsg("");
    try {
      const n = nick.trim();
      saveNick(n);
      await addQna({ page: REVIEW_PAGE, pageLabel: REVIEW_LABEL, title: t, text: "", nick: n });
      setText("");
      setMsg("💛 고맙습니다! 남겨 주신 한 줄은 큰 힘이 됩니다.");
    } catch (e) { setMsg(`⚠️ ${qnaErrorText(e)}`); }
    finally { setBusy(false); }
  };

  const remove = async (p: QnaPost) => {
    if (!confirm(admin && !p.mine ? "관리자 권한으로 이 후기를 지울까요?" : "이 후기를 지울까요?")) return;
    try { await deleteQna(p.id); } catch (e) { alert(qnaErrorText(e)); }
  };

  const shown = posts ? (more ? posts : posts.slice(0, SHOW)) : [];

  return (
    <div className="space-y-3">
      {/* ── 메인: 한 줄 남기기 ── */}
      <div className="border border-gray-200 rounded p-3 bg-emerald-50/40 space-y-2">
        <div className="text-sm font-bold text-gray-800">💬 사용후기 · 응원 한 줄</div>
        <p className="text-[11px] text-gray-600 leading-relaxed">
          써 보신 느낌이나 응원 한마디를 남겨 주세요. 가입·비밀번호 없이 바로 올라갑니다.
          <span className="text-gray-400"> (질문·요청은 💬 게시판이 더 빨라요)</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          <input value={text} maxLength={MAX_LEN}
                 onChange={e => setText(e.target.value)}
                 onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit(); }}
                 placeholder="예: 매일 아침 잘 쓰고 있어요!"
                 className="flex-1 min-w-[12rem] border border-gray-300 rounded px-2 py-1.5 text-sm
                            focus:outline-none focus:border-emerald-500" />
          <input value={nick} maxLength={20}
                 onChange={e => setNick(e.target.value)}
                 placeholder="이름 (비우면 익명)"
                 className="w-32 border border-gray-300 rounded px-2 py-1.5 text-xs
                            focus:outline-none focus:border-emerald-500" />
          <button onClick={() => void submit()} disabled={busy || !text.trim()}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40
                             text-white text-sm font-bold">
            {busy ? "올리는 중…" : "남기기"}
          </button>
        </div>
        <div className="flex justify-between text-[10px] text-gray-400">
          <span className={msg ? "text-gray-700 font-medium" : ""}>{msg || "Enter 로 바로 남깁니다"}</span>
          <span className="tabular-nums">{text.length}/{MAX_LEN}</span>
        </div>
      </div>

      {/* ── 최근 후기 ── */}
      <div className="border border-gray-200 rounded p-3 space-y-1">
        <div className="text-xs font-bold text-gray-700">
          최근 후기{posts && posts.length > 0 && <span className="font-normal text-gray-400"> · {posts.length}{posts.length >= 50 ? "+" : ""}개</span>}
        </div>
        {loadErr && <div className="text-[11px] text-amber-700">{loadErr}</div>}
        {!posts && !loadErr && <div className="text-[11px] text-gray-400">불러오는 중…</div>}
        {posts && posts.length === 0 && (
          <div className="text-[11px] text-gray-400">아직 후기가 없어요 — 첫 한 줄을 남겨 주세요.</div>
        )}
        <ul className="divide-y divide-gray-100">
          {shown.map(p => (
            <li key={p.id} className="py-1.5 text-[12px] leading-snug">
              <div className="flex items-baseline gap-1.5">
                <span className={`shrink-0 font-bold ${p.admin ? "text-rose-600" : "text-gray-700"}`}>
                  {p.admin ? "관리자" : p.nick}
                </span>
                <span className="flex-1 min-w-0 break-words text-gray-800">{p.title}</span>
                <span className="shrink-0 text-[10px] text-gray-400 tabular-nums">{fmtQnaTime(p.created)}</span>
                {(p.mine || admin) && (
                  <button onClick={() => void remove(p)} title="지우기"
                          className={`shrink-0 text-[10px] hover:text-rose-600 ${admin && !p.mine ? "text-rose-300" : "text-gray-400"}`}>
                    ✕
                  </button>
                )}
              </div>
              {/* 관리자 등이 게시판에서 단 댓글 — 한 줄씩 들여 보여 준다 */}
              {p.replies?.map(r => (
                <div key={r.id} className="pl-4 mt-0.5 text-[11px] text-gray-600">
                  ↳ <b className={r.admin ? "text-rose-600" : "text-gray-600"}>{r.admin ? "관리자" : r.nick}</b> {r.text}
                </div>
              ))}
            </li>
          ))}
        </ul>
        {posts && posts.length > SHOW && !more && (
          <button onClick={() => setMore(true)} className="text-[11px] text-blue-600 hover:underline">
            더 보기 ({posts.length - SHOW}개)
          </button>
        )}
      </div>

      {/* ── 부가: 카카오페이 후원(작게) ── */}
      <div className="rounded border border-yellow-200 bg-yellow-50/60 px-3 py-2 text-[11px] text-gray-600">
        <div className="flex flex-wrap items-center gap-2">
          <span>☕ 도움이 되셨다면 커피 한 잔 —</span>
          {/* PC 는 QR 을 펼치고, 휴대폰은 카카오페이를 바로 연다 */}
          <button onClick={() => setQr(q => !q)}
                  className="hidden sm:inline px-2 py-0.5 rounded font-bold text-[#191919] hover:brightness-95"
                  style={{ backgroundColor: "#FEE500" }}>
            카카오페이로 후원하기 {qr ? "▴" : "▾"}
          </button>
          <a href={KAKAOPAY_URL} target="_blank" rel="noopener noreferrer"
             className="sm:hidden px-2 py-0.5 rounded font-bold text-[#191919]"
             style={{ backgroundColor: "#FEE500" }}>
            카카오페이로 후원하기 ↗
          </a>
        </div>
        {qr && (
          <div className="hidden sm:flex items-center gap-3 mt-2">
            <div className="bg-[#FEE500] rounded-lg p-2">
              <img src={KAKAOPAY_QR_IMG} alt="카카오페이 QR" width={120} height={120} className="block" />
            </div>
            <div className="space-y-1">
              <div>카카오톡 앱의 QR 스캔이 가장 빠릅니다 (카메라·토스 스캔도 가능)</div>
              <a href={KAKAOPAY_URL} target="_blank" rel="noopener noreferrer"
                 className="text-blue-600 underline">이 브라우저에서 열기 ↗</a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
