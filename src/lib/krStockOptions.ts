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

export interface ChainResult { strikes: OptStrike[]; at: string; failed: number; errors: string[] }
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
  return { strikes: out.sort((a, b) => b.k - a.k), at: kst, failed, errors: [...new Set(errors)].slice(0, 4) };
}
