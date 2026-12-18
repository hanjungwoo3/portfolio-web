// 업종 화면 보기 — 해외(노란 블럭 대장주)·국내(한국 종목)·ETF 를 각각 켜고 끈다(사용자 2026-12-18 "해외/국내/ETF 체크박스로 보고 싶은것만").
//   전체 = 셋 다(해외·국내 순서는 지금처럼 시간 자동 · 해외|국내 기준 단추). 마지막 하나는 못 끈다. 카드만 숨기고 칸 평균은 그대로. PC·모바일 한 벌
import { useSyncExternalStore } from "react";

export type SobuShow = { ov: boolean; kr: boolean; etf: boolean };
const KEY = "sobu_show";
const ALL: SobuShow = { ov: true, kr: true, etf: true };
let cur: SobuShow = (() => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as SobuShow | null; if (v && (v.ov || v.kr || v.etf)) return { ov: !!v.ov, kr: !!v.kr, etf: !!v.etf }; } catch { /* 없음 */ }
  return ALL;
})();
const ls = new Set<() => void>();
function set(v: SobuShow) { cur = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 이번만 */ } ls.forEach(f => f()); }
export const sobuShowAll = () => set(ALL);
export function toggleSobuShow(k: keyof SobuShow) {
  const v = { ...cur, [k]: !cur[k] };
  if (!v.ov && !v.kr && !v.etf) return;   // 셋 다 끄기는 막는다
  set(v);
}
export const isSobuShowAll = (v: SobuShow) => v.ov && v.kr && v.etf;
export function useSobuShow(): SobuShow {
  return useSyncExternalStore(cb => { ls.add(cb); return () => { ls.delete(cb); }; }, () => cur, () => cur);
}
