// 관심종목 표 보기(components/WatchTable) — 카드/표 선택 저장과 판 나누기. PC·모바일 공용.
import { useSyncExternalStore } from "react";
import type { Stock } from "../types";
import { normalizeAccount } from "./account";
import { getGroupFolders, folderNameOfAllKey } from "./groupFolders";

// ─── 카드/표 선택 — 하나만 기억해 어느 그룹·폴더로 옮겨 가도 그대로(사용자 2026-12-04 "기억해서 이동해도 적용되게") ───
const LS_KEY = "pg-watch-table-on";
const EVT = "pg-watch-table-change";
let memo: boolean | null = null;   // 저장 못 하는 환경(사생활 모드 등)에서도 이 화면 동안은 유지
function read(): boolean {
  if (memo != null) return memo;
  try { return localStorage.getItem(LS_KEY) === "1"; } catch { return false; }
}
function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === LS_KEY) { memo = null; cb(); } };   // 다른 창에서 바꾸면 따라간다
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", onStorage);
  return () => { window.removeEventListener(EVT, cb); window.removeEventListener("storage", onStorage); };
}
export function useWatchTableMode(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read);
  const set = (v: boolean) => {
    memo = v;
    try { localStorage.setItem(LS_KEY, v ? "1" : "0"); } catch { /* 메모리 값으로 */ }
    window.dispatchEvent(new Event(EVT));
  };
  return [on, set];
}

// ─── 판 나누기 — 폴더 전체보기면 폴더 안 그룹 순서대로, 각 판 안은 이미 정렬된 순서(sorted) 그대로 ───
export interface WatchPanel { name: string; stocks: Stock[] }
export function watchPanelsOf(tabKey: string, label: string, holdings: Stock[], sorted: Stock[]): WatchPanel[] {
  const folderName = folderNameOfAllKey(tabKey);
  if (folderName == null) return [{ name: label, stocks: sorted }];
  const folder = getGroupFolders().find(f => f.name === folderName);
  if (!folder) return [{ name: label, stocks: sorted }];
  const out: WatchPanel[] = [];
  for (const g of folder.groups) {
    const inG = new Set(holdings.filter(h => normalizeAccount(h.account) === g).map(h => h.ticker));
    const stocks = sorted.filter(s => inG.has(s.ticker));
    if (stocks.length) out.push({ name: g, stocks });
  }
  return out.length ? out : [{ name: label, stocks: sorted }];
}


// 모바일(short)은 만 단위 — 41,420,091 처럼 길면 좁은 폰에서 가로 스크롤이 생긴다
export function fmtVol(v: number, short?: boolean): string {
  if (!(v > 0)) return "";
  if (short && v >= 1e8) return `${(v / 1e8).toFixed(1)}억`;
  if (short && v >= 1e4) return `${Math.round(v / 1e4)}만`;   // 쉼표 없이(3,143만 이 두 줄로 꺾였다)
  return Math.round(v).toLocaleString();
}
