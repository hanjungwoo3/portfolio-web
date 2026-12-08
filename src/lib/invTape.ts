// 종목 외국인·기관 수급 시간별 기록 — 토스는 '오늘 누적' 하나만 준다(시각별 기록 없음, 실측 2026-12-07)
//   → 수급 표가 1분마다 받는 값을 시각과 함께 쌓는다(켠 뒤부터). 그래프의 외국인 선(사용자 2026-12-07 "외국인 수급을 그래프에 시간별로").
//   bigStore(IndexedDB) 에 날짜별로 — 새로고침해도 오늘 쌓은 건 남는다. 최근 5일치만 둔다.
import { bigGet, bigSet, bigRemove } from "./bigStore";

/** t = HH:MM(KST), f = 외국인 누적 순매수(억원), i = 기관(억원) */
export interface InvPt { t: string; f: number; i: number }

export const INV_TAPE_EVENT = "pg-inv-tape";
/** 코스피200 옵션 외국인 기록용 가짜 코드 — f = 외국인 콜 순매수(억) · i = 외국인 풋(억). 기록은 lib/futuresTape 기록기 */
export const OPT_TAPE_CODE = "K200OPT";
/** 외국인 콜·풋 매수·매도 총액(억) — f = 매수 누적 · i = 매도 누적. 막대 그래프의 흐린 위·아래(사용자 2026-12-08 "한 라인에 위아래 바") */
export const OPT_GROSS_CALL = "K200OPT_C", OPT_GROSS_PUT = "K200OPT_P";
const INDEX_KEY = "inv_tape_dates";
const KEEP_DAYS = 5;
const keyOf = (code: string, date: string) => `inv_tape_${date}_${code}`;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString();
export const kstDate = () => kst().slice(0, 10);

export function readInvTape(code: string, date = kstDate()): InvPt[] {
  try { const v = bigGet(keyOf(code, date)); return v ? (JSON.parse(v) as InvPt[]) : []; } catch { return []; }
}

/** 오늘 누적값 한 번 기록 — 값이 바뀐 때만 점을 더한다(같은 분이면 덮어쓴다). 바뀌었으면 true */
export function recordInv(code: string, f: number, i: number): boolean {
  if (!Number.isFinite(f) || !Number.isFinite(i)) return false;
  const date = kstDate(), t = kst().slice(11, 16);
  const pts = readInvTape(code, date);
  const last = pts[pts.length - 1];
  const r = (v: number) => Math.round(v * 10) / 10;
  if (last && r(last.f) === r(f) && r(last.i) === r(i)) return false;
  if (last && last.t === t) pts[pts.length - 1] = { t, f, i }; else pts.push({ t, f, i });
  bigSet(keyOf(code, date), JSON.stringify(pts));
  // 날짜 목록 — 새 날짜가 오면 오래된 날 기록을 지운다
  try {
    const dates: string[] = JSON.parse(bigGet(INDEX_KEY) ?? "[]");
    if (!dates.includes(date)) {
      dates.push(date); dates.sort();
      const codes: string[] = JSON.parse(bigGet(`${INDEX_KEY}_codes`) ?? "[]");
      while (dates.length > KEEP_DAYS) { const d = dates.shift()!; for (const c of codes) bigRemove(keyOf(c, d)); }
      bigSet(INDEX_KEY, JSON.stringify(dates));
    }
    const codes: string[] = JSON.parse(bigGet(`${INDEX_KEY}_codes`) ?? "[]");
    if (!codes.includes(code)) bigSet(`${INDEX_KEY}_codes`, JSON.stringify([...codes, code]));
  } catch { /* 목록이 깨져도 기록은 남긴다 */ }
  return true;
}
