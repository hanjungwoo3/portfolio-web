// 업종 화면 보기 — 해외(노란 블럭 대장주)·국내(한국 종목)·ETF 를 각각 켜고 끈다(사용자 2026-12-18 "해외/국내/ETF 체크박스로 보고 싶은것만").
//   전체 = 셋 다(해외·국내 순서는 지금처럼 시간 자동 · 해외|국내 기준 단추). 마지막 하나는 못 끈다. 카드만 숨기고 칸 평균은 그대로. PC·모바일 한 벌
import { useSyncExternalStore } from "react";
import { avgMarketNow, setAvgMarket, onAvgMarketChange, autoAvgMarket } from "./avgMarket";

export type SobuShow = { ov: boolean; kr: boolean; etf: boolean };
const KEY = "sobu_show";
const ALL: SobuShow = { ov: true, kr: true, etf: true };
let cur: SobuShow = (() => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as SobuShow | null; if (v && (v.ov || v.kr || v.etf)) return { ov: !!v.ov, kr: !!v.kr, etf: !!v.etf }; } catch { /* 없음 */ }
  return ALL;
})();
const ls = new Set<() => void>();
function set(v: SobuShow) {
  const was = lockedMarket(cur);
  cur = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 이번만 */ } ls.forEach(f => f());
  if (was && !lockedMarket(v)) setAvgMarket(autoAvgMarket());   // 묶임이 풀리면(전체 등) 기준은 다시 시간 자동
  syncMarket();
}
// 해외만 보면 기준도 해외, 해외를 끄면 기준은 국내(사용자 2026-12-18 "해외만 선택하면 기준도 해외로") — 08:00·20:00 자동 전환이나 기준 단추로 엇갈려도 다시 맞춘다.
//   둘 다 보일 때(전체·해외+국내)만 지금처럼 시간 자동·기준 단추
export function lockedMarket(v: SobuShow = cur): "US" | "KR" | null { return v.ov && !v.kr && !v.etf ? "US" : !v.ov ? "KR" : null; }
function syncMarket() { const m = lockedMarket(); if (m && avgMarketNow() !== m) setAvgMarket(m); }
if (typeof window !== "undefined") { onAvgMarketChange(syncMarket); syncMarket(); }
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

// 업종 하위 칸(sub섹션) 보기 — "sub" = 왼쪽 탭을 하위 칸마다 따로(정렬도 하위 칸끼리), 본문은 지금처럼 업종 전체(고른 칸으로 스크롤)
//   "merge" = 왼쪽은 업종 그대로, 본문은 하위 칸을 하나로 합쳐 한 판(사용자 2026-12-18 "sub섹션을 하나로 묶거나 sub섹션별로")
export type SobuSplit = "sub" | "merge";
const SPLIT_KEY = "sobu_split";
let split: SobuSplit = (() => { try { return localStorage.getItem(SPLIT_KEY) === "merge" ? "merge" : "sub"; } catch { return "sub"; } })();
const sls = new Set<() => void>();
export const sobuSplitNow = () => split;
export function setSobuSplit(v: SobuSplit) { split = v; try { localStorage.setItem(SPLIT_KEY, v); } catch { /* 이번만 */ } sls.forEach(f => f()); }
export function useSobuSplit(): SobuSplit {
  return useSyncExternalStore(cb => { sls.add(cb); return () => { sls.delete(cb); }; }, () => split, () => split);
}
