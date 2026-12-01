// 주식선물 1분 매수·매도 통 — 현물 체결(tickStore)·프로그램처럼 **배경에서 모으고, 빈 분은 거슬러 채운다**(사용자 2026-12-01 "체결이나 프로그램처럼 백그라운드에서 수집하고 없으면 역으로 조금씩 채우고").
//   ① 실측: 한투 웹소켓 H0ZFCNT0(앱 0.1.21+, 실전만)의 누적 매수·매도 체결 수량 차이 → 1분 원(계약 × 10주 × 가격).
//      앱이면 창을 안 열어도 대표 종목(삼성전자·SK하이닉스)을 계속 받는다(startBackgroundFut — 현물 배경 수집과 같이 켜진다).
//   ② 거슬러 채우기: 실측이 없는 분은 한투 선물 1분봉(가격·거래량, 매수·매도 구분 없음 — API 에 없다)으로 **추정**:
//      그 분 종가가 앞 분보다 오르면 매수, 내리면 매도, 같으면 반반(틱 규칙). est 로 표시해 화면에서 연하게.
//      5분마다 한 번, 1분봉은 페이지 사이 1.1초 쉬며 조금씩(초당 한도 EGW00201).
//   오늘치는 localStorage 에 저장(날짜 바뀌면 버림). 앱을 껐다 켜면 끊긴 동안은 ②로 메운다.
import { kisWsAvailable, subscribeKisFutTicks, type KisFutTick } from "./kisWs";
import { futCodeOf, fetchKisFutMinutes } from "./kisFutures";
import { isKisLinkOn } from "./broker";
import { lsSet } from "./lsGuard";

export interface FutMinute { b: number; s: number; close: number; est?: boolean }   // b·s = 원
interface Box { date: string; minutes: Record<string, FutMinute>; prev?: { b: number; s: number; t: string }; last?: KisFutTick }

const MULT = 10;   // 주식선물 거래승수(1계약 = 10주)
const kstDate = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const key = (code: string) => `semi_futflow_${code}`;
const boxes = new Map<string, Box>();
const listeners = new Map<string, Set<() => void>>();

function box(code: string): Box {
  const today = kstDate();
  let b = boxes.get(code);
  if (b && b.date === today) return b;
  try { const v = JSON.parse(localStorage.getItem(key(code)) ?? "null") as Box | null; b = v && v.date === today ? v : undefined; } catch { b = undefined; }
  b ??= { date: today, minutes: {} };
  boxes.set(code, b);
  return b;
}
const saveT: Record<string, ReturnType<typeof setTimeout>> = {};
function save(code: string) {
  clearTimeout(saveT[code]);
  saveT[code] = setTimeout(() => { try { const b = box(code); lsSet(key(code), JSON.stringify({ date: b.date, minutes: b.minutes, prev: b.prev })); } catch { /* 저장 실패 — 화면은 그대로 */ } }, 1_000);
}
const notify = (code: string) => listeners.get(code)?.forEach(f => f());
export function onFut(code: string, f: () => void): () => void {
  (listeners.get(code) ?? listeners.set(code, new Set()).get(code)!).add(f);
  return () => { listeners.get(code)?.delete(f); };
}
/** 오늘 1분 매수·매도("HH:MM" → 원)와 마지막 실시간 체결 */
export function futFlow(code: string): { minutes: Record<string, FutMinute>; last?: KisFutTick } {
  const b = box(code);
  return { minutes: b.minutes, last: b.last };
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** 실시간 체결 넣기 — 누적 수량 차이를 그 분에. 앞 기록과 2분 넘게 떨어졌으면(앱을 껐던 동안) 기준만 다시 잡는다(그 사이는 거슬러 채우기로) */
export function ingestFut(code: string, ts: KisFutTick[]) {
  if (!ts.length) return;
  const b = box(code);
  for (const t of ts) {
    const p = b.prev, m = t.time.slice(0, 5);
    if (p && t.cumBuy >= p.b && t.cumSell >= p.s && toMin(m) - toMin(p.t) <= 2 && (t.cumBuy > p.b || t.cumSell > p.s)) {
      const x = b.minutes[m];
      const cur = !x || x.est ? { b: 0, s: 0, close: t.price } : x;   // 추정으로 채운 분을 실측이 만나면 실측으로
      cur.b += (t.cumBuy - p.b) * MULT * t.price; cur.s += (t.cumSell - p.s) * MULT * t.price; cur.close = t.price;
      b.minutes[m] = cur;
    }
    if (!p || t.cumBuy >= p.b) b.prev = { b: t.cumBuy, s: t.cumSell, t: m };
  }
  b.last = ts[ts.length - 1];
  save(code); notify(code);
}

const filling = new Set<string>();
const lastFill: Record<string, number> = {};
/** 실측이 없는 분을 1분봉으로 추정해 채운다(5분에 한 번) */
export async function backfillFut(code: string, force = false): Promise<void> {
  if (!isKisLinkOn() || filling.has(code) || !futCodeOf(code)) return;
  if (!force && Date.now() - (lastFill[code] ?? 0) < 5 * 60_000) return;
  filling.add(code); lastFill[code] = Date.now();
  try {
    const rows = await fetchKisFutMinutes(code);
    const b = box(code);
    let changed = false;
    rows.forEach((r, i) => {
      const x = b.minutes[r.t];
      if (x && !x.est) return;   // 실측 있는 분은 그대로
      if (!(r.vol > 0)) return;
      const amt = r.vol * MULT * r.close, pc = i ? rows[i - 1].close : r.close;
      const v: FutMinute = r.close > pc ? { b: amt, s: 0, close: r.close, est: true } : r.close < pc ? { b: 0, s: amt, close: r.close, est: true } : { b: amt / 2, s: amt / 2, close: r.close, est: true };
      if (!x || x.b !== v.b || x.s !== v.s) { b.minutes[r.t] = v; changed = true; }
    });
    if (changed) { save(code); notify(code); }
  } catch { /* 다음 번에 다시 */ } finally { filling.delete(code); }
}

/** 화면·배경 공용 구독 — 같은 종목을 두 번 등록해도 체결은 한 번만 넣는다 */
const subs = new Map<string, { n: number; off: () => void; timer: ReturnType<typeof setInterval> }>();
export function watchFut(code: string): () => void {
  const fc = futCodeOf(code);
  if (!fc || !kisWsAvailable()) return () => {};
  let e = subs.get(code);
  if (!e) {
    const off = subscribeKisFutTicks(fc, ts => ingestFut(code, ts));
    void backfillFut(code, true);
    e = { n: 0, off, timer: setInterval(() => { void backfillFut(code); }, 60_000) };
    subs.set(code, e);
  }
  e.n++;
  return () => {
    const x = subs.get(code); if (!x) return;
    if (--x.n <= 0) { x.off(); clearInterval(x.timer); subs.delete(code); }
  };
}
