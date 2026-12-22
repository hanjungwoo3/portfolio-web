// 업종별 하위 칸 체크 — 칸(메모리·파운드리·팹리스…) 오른쪽 위 체크박스로 고른 칸은 메뉴(업종 탭)만 노랑(칸 바탕은 그대로)
//   (사용자 2026-12-23 "반도체로 지정하지 말고 체크박스 체크한 것을 노랗게" → "종목별로 말고 메모리, 파운드리, 팹리스 별로"). 이 기기에만 저장
//   칸 키 = 칸 이름|칸 첫 종목 — '소재' 처럼 같은 이름이 여러 업종에 있어 이름만으론 겹친다
import { useSyncExternalStore } from "react";

const KEY = "sobu_box_marks";
let marks: Set<string> = (() => { try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { return new Set<string>(); } })();
const subs = new Set<() => void>();

export const boxMarkKey = (label: string, row: readonly string[]) => `${label}|${row[0] ?? ""}`;
export function toggleSobuMark(key: string) {
  const next = new Set(marks);
  if (next.has(key)) next.delete(key); else next.add(key);
  marks = next;
  try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* 이번만 */ }
  subs.forEach(f => f());
}
/** Drive 동기화용(사용자 2026-12-23 "체크값 구글드라이브에 sync") — 비어 있으면 안 보낸다(옛 지문과 같게) */
export function getSobuMarksForSync(): string[] | undefined { return marks.size ? [...marks].sort() : undefined; }
export function setSobuMarks(v: string[]) {
  marks = new Set(v.filter(x => typeof x === "string"));
  try { localStorage.setItem(KEY, JSON.stringify([...marks])); } catch { /* 이번만 */ }
  subs.forEach(f => f());
}
export function useSobuMarks(): Set<string> {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => marks);
}
