// 미국 종목 옵션 — 토스 만기 목록 + 행사가별 콜·풋 미결제약정(만기 하나 1콜). 사용자 2026-12-17 "반도체 수급(미국)에 풋 콜 정보"
//   주소: option-maturity-date/get-all?underlyingGuid=<토스코드>, option-both-chain/get-all?underlyingGuid=&maturityDate=
//   거래량은 계약마다 따로 불러야 해서(수백 콜) 빼고 미결제약정만 쓴다. 미결제는 하루 한 번 바뀐다.
import { fetchProxied } from "./api";

const BASE = "https://wts-info-api.tossinvest.com/api/v1";

export interface OptionExpiry { date: string; label?: string }
export interface OptionStrike { k: number; c: number; p: number; cg?: string; pg?: string }   // cg/pg = 콜·풋 계약 코드(거래량 조회용)
export interface OptionSummary {
  strikes: OptionStrike[];
  callOI: number; putOI: number; pcr: number | null;
  callWall: number | null; putWall: number | null; maxPain: number | null;
}

export async function fetchOptionExpiries(toss: string): Promise<OptionExpiry[]> {
  const r = await fetchProxied(`${BASE}/option-maturity-date/get-all?underlyingGuid=${encodeURIComponent(toss)}`);
  if (!r.ok) throw new Error(`옵션 만기 조회 실패 (HTTP ${r.status})`);
  const items = ((await r.json()) as { result?: { items?: { maturityDate?: string; displayLiquidationDateTime?: string }[] } }).result?.items ?? [];
  return items.filter(x => x.maturityDate).map(x => ({ date: x.maturityDate!, label: x.displayLiquidationDateTime ?? undefined }));
}

export async function fetchOptionChain(toss: string, date: string): Promise<OptionStrike[]> {
  const r = await fetchProxied(`${BASE}/option-both-chain/get-all?underlyingGuid=${encodeURIComponent(toss)}&maturityDate=${date}`);
  if (!r.ok) throw new Error(`옵션 체인 조회 실패 (HTTP ${r.status})`);
  const rows = ((await r.json()) as { result?: { strikePrice?: number; callOpenInterest?: number; putOpenInterest?: number; callGuid?: string; putGuid?: string }[] }).result ?? [];
  return rows.filter(x => x.strikePrice != null).map(x => ({ k: x.strikePrice!, c: x.callOpenInterest ?? 0, p: x.putOpenInterest ?? 0, cg: x.callGuid, pg: x.putGuid })).sort((a, b) => a.k - b.k);
}

/** 계약별 오늘 거래량 — 가격 상세 묶음 조회(한 번에 60개까지 실측 OK). 어제 대비 미결제 증감은 토스 응답에 없다 */
export async function fetchOptionVolumes(codes: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < codes.length; i += 60) {
    const part = codes.slice(i, i + 60);
    const r = await fetchProxied(`https://wts-info-api.tossinvest.com/api/v3/stock-prices/details?productCodes=${part.map(encodeURIComponent).join(",")}`);
    if (!r.ok) throw new Error(`옵션 거래량 조회 실패 (HTTP ${r.status})`);
    for (const x of ((await r.json()) as { result?: { code?: string; volume?: number }[] }).result ?? []) if (x.code) out.set(x.code, x.volume ?? 0);
  }
  return out;
}

/** 현재가 근처 N개 행사가(높은 값 → 낮은 값) — 국내 옵션 칸과 같은 범위 */
export function nearStrikesDesc(all: OptionStrike[], px?: number, N = 13): OptionStrike[] {
  if (!all.length) return [];
  const at = px && px > 0 ? all.reduce((bi, r, i) => (Math.abs(r.k - px) < Math.abs(all[bi].k - px) ? i : bi), 0) : Math.floor(all.length / 2);
  const s0 = Math.max(0, Math.min(all.length - N, at - Math.floor(N / 2)));
  return all.slice(s0, s0 + N).reverse();
}

/** 풋/콜 비율(미결제)·콜·풋 최다 행사가 = **현재가 ±band** 안에서만, 맥스페인 = 전체(옵션 산 쪽 손실이 가장 큰 = 내재가치 합이 가장 작은 가격)
 *   전체로 세면 멀리 쌓인 콜($170~220, 현재가 $120)이 비율을 뒤집었다 — 엔비디아 12/18 전체 0.65 vs ±10% 1.42(사용자 2026-12-17 "풋이 더 많은거 아냐 ?") */
export function summarizeOptions(strikes: OptionStrike[], price?: number, band = 0.1): OptionSummary {
  const near = price && price > 0 ? strikes.filter(s => s.k >= price * (1 - band) && s.k <= price * (1 + band)) : strikes;
  const callOI = near.reduce((a, s) => a + s.c, 0), putOI = near.reduce((a, s) => a + s.p, 0);
  let callWall: number | null = null, putWall: number | null = null, cm = 0, pm = 0;
  for (const s of near) {
    if (s.c > cm) { cm = s.c; callWall = s.k; }
    if (s.p > pm) { pm = s.p; putWall = s.k; }
  }
  let maxPain: number | null = null, best = Infinity;
  for (const at of strikes) {
    let pain = 0;
    for (const s of strikes) pain += s.c * Math.max(0, at.k - s.k) + s.p * Math.max(0, s.k - at.k);
    if (pain < best) { best = pain; maxPain = at.k; }
  }
  return { strikes, callOI, putOI, pcr: callOI > 0 ? putOI / callOI : null, callWall, putWall, maxPain: callOI + putOI > 0 ? maxPain : null };
}
