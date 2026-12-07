// 큰 오늘 기록(체결·선물·프로그램·미국 체결·K200 선물)은 IndexedDB 에 — localStorage(약 5MB)가 가득 차 체결·프로그램 저장이 멈추고
//   새로고침하면 그동안 모은 기록이 날아갔다(사용자 2026-12-03 "저장 공간을 늘릴 방법은?" → "2번 진행").
//   IndexedDB 는 읽기가 비동기라: 앱 시작 때 한 번 전부 읽어 메모리(mem)에 두고(initBigStore — main.tsx 가 그린 뒤 기다림),
//   읽기는 메모리에서 바로, 쓰기는 메모리 + 뒤에서 IndexedDB 로(키마다 0.5초 모아서).
//   처음 켤 때 localStorage 에 있던 같은 키는 옮기고 지운다(공간 확보). IndexedDB 를 못 쓰는 환경(사생활 모드 등)이면 예전처럼 localStorage.
//   저장소를 이 한 곳으로 감싼다 — 나중에 앱만 파일 저장으로 바꿔도 여기만 고치면 된다.
import Dexie, { type Table } from "dexie";
import { lsSet } from "./lsGuard";

/** 이리로 옮기는 키 */
export const BIG_KEY = /^(semi_tickflow_|semi_futflow_|us_tickflow_|prog_kis_|inv_tape_|k200_oi_intraday|k200_frgn_kis)/;

class BigDB extends Dexie {
  kv!: Table<{ k: string; v: string }, string>;
  constructor() {
    super("pg_bigstore");
    this.version(1).stores({ kv: "k" });
  }
}

let db: BigDB | null = null;
let ready = false;
const mem = new Map<string, string>();
const pending = new Map<string, string | null>();   // null = 지우기
let flushT: ReturnType<typeof setTimeout> | null = null;

/** 앱 시작 때 한 번 — 다 읽고 localStorage 의 같은 키를 옮긴다. 실패하면 localStorage 그대로 쓴다 */
export async function initBigStore(): Promise<void> {
  if (ready || typeof indexedDB === "undefined") return;
  try {
    const d = new BigDB();
    await d.open();
    for (const r of await d.kv.toArray()) mem.set(r.k, r.v);
    // localStorage → IndexedDB(옮긴 뒤 지운다). 같은 키가 둘 다 있으면 **localStorage 쪽이 최신** —
    //   옮긴 뒤엔 localStorage 에 안 쓰므로, 남아 있다면 그 뒤에 옛 버전 화면(다른 창·미리보기 전 본 사이트)이나 IndexedDB 실패 때 쓴 것
    const moved: { k: string; v: string }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !BIG_KEY.test(k)) continue;
      const v = localStorage.getItem(k);
      if (v != null && mem.get(k) !== v) { mem.set(k, v); moved.push({ k, v }); }
    }
    if (moved.length) await d.kv.bulkPut(moved);
    for (const { k } of moved) try { localStorage.removeItem(k); } catch { /* */ }
    db = d; ready = true;
  } catch { db = null; ready = false; }   // 못 쓰면 localStorage
}

export const bigStoreReady = () => ready;

export function bigGet(key: string): string | null {
  if (ready) return mem.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}

function flushSoon() {
  if (flushT) return;
  flushT = setTimeout(() => {
    flushT = null;
    const d = db; if (!d) return;
    const puts: { k: string; v: string }[] = [], dels: string[] = [];
    for (const [k, v] of pending) (v == null ? dels.push(k) : puts.push({ k, v }));
    pending.clear();
    void (async () => {
      try { if (puts.length) await d.kv.bulkPut(puts); if (dels.length) await d.kv.bulkDelete(dels); }
      catch { for (const p of puts) if (!pending.has(p.k)) pending.set(p.k, p.v); flushSoon(); }   // 다음에 다시
    })();
  }, 500);
}

/** 저장 — IndexedDB 면 늘 true(메모리엔 바로, 디스크는 0.5초 안에). 아니면 localStorage(가득 차면 false) */
export function bigSet(key: string, val: string): boolean {
  if (!ready) return lsSet(key, val);
  mem.set(key, val); pending.set(key, val); flushSoon();
  return true;
}

export function bigRemove(key: string): void {
  if (!ready) { try { localStorage.removeItem(key); } catch { /* */ } return; }
  mem.delete(key); pending.set(key, null); flushSoon();
}

// 창을 닫기 직전 — 남은 쓰기를 바로 보낸다(완료는 보장 못 하지만 0.5초 모으는 사이 닫힌 걸 줄인다)
if (typeof window !== "undefined") window.addEventListener("pagehide", () => { if (flushT) { clearTimeout(flushT); flushT = null; } if (pending.size) { flushT = null; const d = db; if (d) { const puts = [...pending].filter(([, v]) => v != null).map(([k, v]) => ({ k, v: v! })); pending.clear(); void d.kv.bulkPut(puts).catch(() => {}); } } });
