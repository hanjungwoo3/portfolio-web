// 업종 칸 등락률 기간 — 오늘 / 1주 / 1달(사용자 2026-12-08 "일주일/한달 전에 샀으면 — 등락율을 바꾸면서 정렬되도록").
//   1주 = 달력 7일 전 그날 종가(휴장이면 그 전 거래일), 1달 = 한 달 전 같은 날 종가. 지금 가격은 카드 실시간 값 그대로.
//   기준가 = 토스 일봉(국내 kr-s · 미국 us-s) 종목당 1콜, 그날 하루 기억(지난 종가는 안 바뀐다). 일본(.T) 등은 없음('-').
//   1주·1달을 고를 때만, 보는 업종 칸 종목만 받는다(ensurePeriodBases).
import { useSyncExternalStore } from "react";
import { fetchTossKrCandles, fetchTossUsStockRows } from "./api";

export type Period = "day" | "1w" | "1m";
export const PERIOD_LABEL: Record<Period, string> = { day: "오늘", "1w": "1주", "1m": "1달" };
const PKEY = "sector_pct_period";
let period: Period = (() => { try { const v = localStorage.getItem(PKEY); return v === "1w" || v === "1m" ? v : "day"; } catch { return "day"; } })();
const ls = new Set<() => void>();
let ver = 0;
const bump = () => { ver++; ls.forEach(f => f()); };
const sub = (cb: () => void) => { ls.add(cb); return () => { ls.delete(cb); }; };
export const periodNow = () => period;
export function setPeriod(v: Period) { period = v; try { localStorage.setItem(PKEY, v); } catch { /* 이번만 */ } bump(); }
export function usePeriod(): Period { return useSyncExternalStore(sub, () => period, () => period); }
/** 기준가가 새로 들어올 때마다 바뀌는 번호 — 다시 그리기용 */
export function usePeriodVer(): number { return useSyncExternalStore(sub, () => ver, () => ver); }

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
function targetDate(p: "1w" | "1m", today = kstToday()): string {
  const d = new Date(`${today}T00:00:00Z`);
  if (p === "1w") d.setUTCDate(d.getUTCDate() - 7);
  else { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); }
  return d.toISOString().slice(0, 10);
}

type Base = { w: number | null; m: number | null; wd?: string; md?: string };
const CKEY = "sector_period_base";
let cacheDay = "";
let cache: Record<string, Base> = {};
function load() {
  const today = kstToday();
  if (cacheDay === today) return;
  cacheDay = today; cache = {};
  try { const v = JSON.parse(localStorage.getItem(CKEY) ?? "null"); if (v?.d === today && v.b) cache = v.b; } catch { /* 새로 */ }
}
function save() { try { localStorage.setItem(CKEY, JSON.stringify({ d: cacheDay, b: cache })); } catch { /* 이번만 */ } }

const isKr = (s: string) => /^[\dA-Za-z]{6}\.(KS|KQ)$/.test(s);
const isUs = (s: string) => /^[A-Z][A-Z.-]{0,6}$/.test(s);
async function rowsOf(sym: string): Promise<{ date: string; close: number }[]> {
  if (isKr(sym)) return (await fetchTossKrCandles(sym.slice(0, 6), "day", 30)).map(r => ({ date: r.date, close: r.close }));
  if (isUs(sym)) return fetchTossUsStockRows(sym, 30);
  return [];
}
function pick(rows: { date: string; close: number }[], target: string) {
  let hit: { date: string; close: number } | null = null;
  for (const r of rows) if (r.date <= target) hit = r;   // 과거→최신 — target 이하 중 가장 최근
  return hit;
}

const inflight = new Set<string>();
const failed = new Set<string>();
const queue: string[] = [];
let running = 0;
function pump() {
  while (running < 4 && queue.length) {
    const sym = queue.shift()!;
    running++;
    rowsOf(sym).then(rows => {
      load();
      const today = cacheDay;
      const w = pick(rows, targetDate("1w", today)), m = pick(rows, targetDate("1m", today));
      if (rows.length) { cache[sym] = { w: w?.close ?? null, m: m?.close ?? null, wd: w?.date, md: m?.date }; save(); }
      else failed.add(sym);   // 빈 응답은 기억하지 않는다(다음에 다시) — 이번 화면에서만 건너뜀
    }).catch(() => { failed.add(sym); }).finally(() => { running--; inflight.delete(sym); bump(); pump(); });
  }
}
/** 이 종목들의 1주·1달 기준가를 (없으면) 받는다 — 1주·1달일 때만 부를 것 */
export function ensurePeriodBases(syms: string[]) {
  load();
  const want = syms.filter(s => !cache[s] && !inflight.has(s) && !failed.has(s) && (isKr(s) || isUs(s)));
  if (!want.length) return;
  want.forEach(s => inflight.add(s));
  queue.push(...want);
  pump();
}
/** 고른 기간의 기준 종가 — 오늘이면 null */
export function periodBaseOf(sym: string, p: Period = period): { price: number; date?: string } | null {
  if (p === "day") return null;
  load();
  const b = cache[sym]; if (!b) return null;
  const v = p === "1w" ? b.w : b.m;
  return v && v > 0 ? { price: v, date: p === "1w" ? b.wd : b.md } : null;
}
/** 지금 가격 → 고른 기간 등락률(%). 기준가 없으면 null */
export function periodPctOf(sym: string, price: number | null | undefined, p: Period = period): number | null {
  const b = periodBaseOf(sym, p);
  return b && price != null && price > 0 ? (price / b.price - 1) * 100 : null;
}
/** 받는 중인지(남은 수) */
export const periodPending = () => inflight.size;
/** 이 종목 기준가를 아직 기다리는 중인지 — 받을 수 있는 종목인데 기억에도 없고 실패도 아님(왼쪽 업종 줄 '…' 표시용) */
export function periodWaiting(sym: string): boolean {
  load();
  return (isKr(sym) || isUs(sym)) && !cache[sym] && !failed.has(sym);
}
