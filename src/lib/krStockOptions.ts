// 국내 종목 옵션(삼성전자·SK하이닉스 등 약 60종목) — 종목정보 창 '옵션' 칸(사용자 2026-12-17 "국내 종목은 이거 못해 ? · 종목별로 종목정보에서")
//   코드 목록 = 크롤러(portfolio-etf-index/scripts/stock-options.js)가 한투 공개 종목마스터에서 매일 06:00 KST 에 만든 stock-options.json(0콜)
//   시세 = 한투 선물옵션 현재가(FHMIF10000000)를 **행사가마다** 콜·풋 따로 — 전광판(한 번에 전부)은 지수 옵션 전용이라.
//     한투 초당 한도(1.1초 간격, broker 큐)라 13개 행사가 = 26콜 ≈ 30초 → 버튼을 눌러야 시작하고 진행률을 보인다.
//   토스에는 국내 종목 옵션이 없다(실측 12-17: 삼성전자 만기 목록 빈 배열).
import { useQuery } from "@tanstack/react-query";
import { kisGet, isKisLinkOn } from "./broker";
import type { OptStrike } from "./api";

const URL_OPTS = "https://raw.githubusercontent.com/hanjungwoo3/portfolio-etf-index/main/data/stock-options.json";

/** [행사가, 콜코드, 풋코드] */
export type StockOptRow = [number, string, string];
export interface StockOptFile {
  meta: { builtAt: string };
  items: Record<string, { name: string; mult: number; months: Record<string, StockOptRow[]> }>;
}

async function loadStockOptions(): Promise<StockOptFile> {
  const r = await fetch(URL_OPTS, { cache: "no-store" });
  if (!r.ok) throw new Error(`stock-options HTTP ${r.status}`);
  return await r.json() as StockOptFile;
}
export function useStockOptionList(code: string | null | undefined) {
  const q = useQuery({ queryKey: ["stock-options-file"], queryFn: loadStockOptions, staleTime: 6 * 3600_000, gcTime: 24 * 3600_000, retry: 1 });
  const k = (code ?? "").replace(/^A/, "");
  return { ...q, item: k ? q.data?.items?.[k] : undefined };
}

/** 그 달 둘째 목요일(국내 옵션 만기) "YYYY-MM-DD" */
export function krOptExpiry(month: string): string {
  const y = +month.slice(0, 4), m = +month.slice(4, 6);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();   // 0=일
  const d = 1 + ((4 - first + 7) % 7) + 7;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** 아직 안 끝난 만기들(오늘이 만기일이면 포함) */
export function liveMonths(months: string[]): string[] {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  return months.filter(m => krOptExpiry(m) >= today).sort();
}

/** 현재가 근처 N개 행사가(낮은 값 → 높은 값) */
export function nearRows(rows: StockOptRow[], px: number | undefined, N = 13): StockOptRow[] {
  if (!rows.length) return [];
  const at = px && px > 0 ? rows.reduce((bi, r, i) => (Math.abs(r[0] - px) < Math.abs(rows[bi][0] - px) ? i : bi), 0) : Math.floor(rows.length / 2);
  const s0 = Math.max(0, Math.min(rows.length - N, at - Math.floor(N / 2)));
  return rows.slice(s0, s0 + N);
}

export function krStockOptAvailable(): boolean { return isKisLinkOn(); }

type Out = Record<string, string>;
const num = (v?: string) => { const n = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : NaN; };
const pick = (r: Out, re: RegExp) => { const k = Object.keys(r).find(x => re.test(x)); return k ? num(r[k]) : NaN; };

// 시장 분류 코드 — 공식 예제엔 F(지수선물)·O(지수옵션)만 적혀 있다. 주식옵션 = JO 로 먼저, 안 되면 O(이 기기에서 통한 값을 기억)
const MKT_KEY = "kis_stock_opt_mkt";
const MKT_CANDIDATES = ["JO", "O"];

export interface ContractQuote { oi: number; chg: number; vol: number; price: number }
async function quoteOne(code: string, tried: string[]): Promise<ContractQuote> {
  let saved: string | null = null;
  try { saved = localStorage.getItem(MKT_KEY); } catch { /* noop */ }
  const order = saved ? [saved, ...MKT_CANDIDATES.filter(x => x !== saved)] : MKT_CANDIDATES;
  let lastErr: unknown = null;
  for (const mkt of order) {
    try {
      const { body } = await kisGet<{ rt_cd?: string; msg_cd?: string; msg1?: string; output1?: Out }>(
        "/uapi/domestic-futureoption/v1/quotations/inquire-price", "FHMIF10000000",
        { FID_COND_MRKT_DIV_CODE: mkt, FID_INPUT_ISCD: code });
      const o = body.output1 ?? {};
      const oi = pick(o, /^hts_otst_stpl_qty$|otst_stpl_qty$/i);
      if (!Number.isFinite(oi) && !Object.keys(o).length) throw new Error(`빈 응답(${mkt})`);
      if (mkt !== saved) { try { localStorage.setItem(MKT_KEY, mkt); } catch { /* noop */ } saved = mkt; }
      return {
        oi: Number.isFinite(oi) ? oi : 0,
        chg: (() => { const v = pick(o, /otst_stpl_qty_icdc$/i); return Number.isFinite(v) ? v : 0; })(),
        vol: (() => { const v = pick(o, /^acml_vol$/i); return Number.isFinite(v) ? v : 0; })(),
        price: (() => { const v = pick(o, /_prpr$/i); return Number.isFinite(v) ? v : 0; })(),
      };
    } catch (e) {
      lastErr = e;
      tried.push(`${mkt}: ${e instanceof Error ? e.message : String(e)}`);
      if (/잠겨|키가 없|미연결|EGW00/.test(String(e))) break;   // 키 문제·한도는 시장 코드를 바꿔도 같다
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export interface ChainResult { strikes: OptStrike[]; at: string; failed: number; errors: string[]; via?: "board" | "each" }
/** 행사가들을 차례로(콜·풋) — onProgress(끝난 수, 전체). 첫 계약이 실패하면 바로 멈춘다(26번 다 실패를 기다리지 않게) */
export async function fetchKrStockOptChain(rows: StockOptRow[], onProgress?: (done: number, total: number) => void, signal?: { stop: boolean }): Promise<ChainResult> {
  const total = rows.length * 2;
  let done = 0, failed = 0;
  const errors: string[] = [];
  const out: OptStrike[] = [];
  for (const [k, cc, pc] of rows) {
    const one = async (code: string) => {
      if (!code) return null;
      if (signal?.stop) return null;
      try { return await quoteOne(code, errors); }
      catch (e) {
        failed++;
        if (done === 0) throw e;   // 첫 조회부터 실패 = 이 방식이 안 통함 → 오류를 그대로 보인다
        return null;
      } finally { done++; onProgress?.(done, total); }
    };
    const c = await one(cc);
    const p = await one(pc);
    out.push({ k, callOi: c?.oi ?? 0, putOi: p?.oi ?? 0, callChg: c?.chg ?? 0, putChg: p?.chg ?? 0, callVol: c?.vol ?? 0, putVol: p?.vol ?? 0 });
    if (signal?.stop) break;
  }
  const kst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(11, 16);
  return { strikes: out.sort((a, b) => b.k - a.k), at: kst, failed, errors: [...new Set(errors)].slice(0, 4), via: "each" };
}

// ─── 전광판으로 한 번에(시험, 사용자 2026-12-17 "시험해보자") ───
//   공식 예시엔 지수 옵션만 있지만 콜·풋 전광판(FHPIF05030100)에 종목 옵션 조건을 넣어 본다.
//   후보 = 시장 분류(JO·O) × 조건 시장 구분(상품 번호 "11" = 코드 B11701077 의 2~3번째 · 종목코드 005930).
//   받은 행사가가 우리 목록과 맞아야만 쓴다(조건을 무시하고 코스피200 판을 돌려줄 수 있어서) — 맞는 조합을 기억, 다 틀리면 "none" 으로 다음부턴 바로 행사가별
const BOARD_KEY = "kis_stock_opt_board";
type BoardOut = Record<string, string>;
export async function fetchKrStockOptBoard(under: string, month: string, all: StockOptRow[], near: StockOptRow[], tried: string[]): Promise<ChainResult | null> {
  let saved: string | null = null;
  try { saved = localStorage.getItem(BOARD_KEY); } catch { /* noop */ }
  if (saved === "none") return null;
  const product = (all.find(r => r[1])?.[1] ?? "").slice(1, 3);
  const cands: [string, string][] = [["JO", product], ["JO", under], ["O", product], ["O", under]];
  const pat = (div: string, cls: string) => `${div}|${cls === under ? "U" : "P"}`;
  const order = saved ? cands.filter(([d, c]) => pat(d, c) === saved) : cands;
  const want = new Set(all.map(r => r[0]));
  for (const [div, cls] of order) {
    if (!cls) continue;
    try {
      const { body } = await kisGet<{ rt_cd?: string; output1?: BoardOut[]; output2?: BoardOut[] }>(
        "/uapi/domestic-futureoption/v1/quotations/display-board-callput", "FHPIF05030100",
        { FID_COND_MRKT_DIV_CODE: div, FID_COND_SCR_DIV_CODE: "20503", FID_MRKT_CLS_CODE: "CO", FID_MTRT_CNT: month, FID_MRKT_CLS_CODE1: "PO", FID_COND_MRKT_CLS_CODE: cls });
      const by = (rows: BoardOut[] | undefined) => {
        const m = new Map<number, { oi: number; chg: number; vol: number }>();
        for (const r of rows ?? []) {
          const k = pick(r, /^acpr$|optn_acpr|acpr/i);
          if (!(k > 0)) continue;
          const o = pick(r, /otst_stpl_qty$|hts_otst_stpl_qty/i), c = pick(r, /otst_stpl_qty_icdc/i), v = pick(r, /acml_vol/i);
          m.set(k, { oi: o > 0 ? o : 0, chg: Number.isFinite(c) ? c : 0, vol: v > 0 ? v : 0 });
        }
        return m;
      };
      const c = by(body.output1), p = by(body.output2);
      const ks = [...new Set([...c.keys(), ...p.keys()])];
      const hit = ks.filter(k => want.has(k)).length;
      tried.push(`전광판 ${div}/${cls}: 행사가 ${ks.length}개 중 맞음 ${hit}`);
      if (!ks.length || hit < Math.max(2, ks.length * 0.6)) continue;   // 코스피200 판이거나 빈 판
      try { localStorage.setItem(BOARD_KEY, pat(div, cls)); } catch { /* noop */ }
      const kst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(11, 16);
      return {
        strikes: near.map(([k]) => ({ k, callOi: c.get(k)?.oi ?? 0, putOi: p.get(k)?.oi ?? 0, callChg: c.get(k)?.chg ?? 0, putChg: p.get(k)?.chg ?? 0, callVol: c.get(k)?.vol ?? 0, putVol: p.get(k)?.vol ?? 0 })).sort((a, b) => b.k - a.k),
        at: kst, failed: 0, errors: [], via: "board",
      };
    } catch (e) {
      tried.push(`전광판 ${div}/${cls}: ${e instanceof Error ? e.message : String(e)}`);
      if (/잠겨|키가 없|미연결/.test(String(e))) throw e;
    }
  }
  if (!saved) { try { localStorage.setItem(BOARD_KEY, "none"); } catch { /* noop */ } }   // 다 안 맞음 — 다음부턴 바로 행사가별
  else { try { localStorage.removeItem(BOARD_KEY); } catch { /* noop */ } }   // 기억한 조합이 이번엔 안 맞음 — 다음에 다시 찾기
  return null;
}
