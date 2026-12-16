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
  /** 현재가 위·아래 합(±band 안) — 현재가를 모르면 null */
  split: { callAbove: number; putAbove: number; callBelow: number; putBelow: number } | null;
}

export async function fetchOptionExpiries(toss: string): Promise<OptionExpiry[]> {
  const r = await fetchProxied(`${BASE}/option-maturity-date/get-all?underlyingGuid=${encodeURIComponent(toss)}`);
  if (!r.ok) throw new Error(`옵션 만기 조회 실패 (HTTP ${r.status})`);
  const items = ((await r.json()) as { result?: { items?: { maturityDate?: string; displayLiquidationDateTime?: string }[] } }).result?.items ?? [];
  // 「거래 종료」= 미국 날짜가 안 넘어가 목록에 남은 끝난 만기(수요일 만기가 있는 종목만 남아 종목마다 첫 만기가 갈렸다) → 뺀다
  return items.filter(x => x.maturityDate && (x.displayLiquidationDateTime ?? "").trim() !== "거래 종료").map(x => ({ date: x.maturityDate!, label: x.displayLiquidationDateTime ?? undefined }));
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

/** 현재가 위·아래로 나눠 센다(사용자 2026-12-17 "풋 콜 모두 현재가 상방/하방도 중요하지 않아 ?")
 *   방향을 읽는 쪽 = 위쪽 콜(오르면 돈 되는 베팅) vs 아래쪽 풋(떨어지면 돈 되는 대비). 위쪽 풋·아래쪽 콜은 이미 돈이 되는 자리라 비율에서 뺀다
 *   — 엔비디아 12/18 ±10%: 섞어 세면 1.42(하방) / 위 콜 19.3만 vs 아래 풋 20.3만 = 1.05(팽팽)
 *   범위 = 현재가 ±band(멀리 쌓인 콜 $170~220 이 비율을 뒤집었다), 맥스페인 = 전체. 콜 최다는 위에서만·풋 최다는 아래에서만 */
//   scope = 셀 행사가를 직접 줄 때(화면 표의 13개) — 풀이와 표 머리 숫자가 달랐다(사용자 2026-12-17 "아래풋 12.9만 ? 7.3만 ?")
export function summarizeOptions(strikes: OptionStrike[], price?: number, band = 0.1, scope?: OptionStrike[]): OptionSummary {
  const hasPx = !!price && price > 0;
  const near = scope ?? (hasPx ? strikes.filter(s => s.k >= price! * (1 - band) && s.k <= price! * (1 + band)) : strikes);
  const above = hasPx ? near.filter(s => s.k > price!) : near, below = hasPx ? near.filter(s => s.k <= price!) : near;
  const sum = (a: OptionStrike[], f: (s: OptionStrike) => number) => a.reduce((t, s) => t + f(s), 0);
  const split = { callAbove: sum(above, s => s.c), putAbove: sum(above, s => s.p), callBelow: sum(below, s => s.c), putBelow: sum(below, s => s.p) };
  const callOI = hasPx ? split.callAbove : sum(near, s => s.c), putOI = hasPx ? split.putBelow : sum(near, s => s.p);
  let callWall: number | null = null, putWall: number | null = null, cm = 0, pm = 0;
  for (const s of above) if (s.c > cm) { cm = s.c; callWall = s.k; }
  for (const s of below) if (s.p > pm) { pm = s.p; putWall = s.k; }
  let maxPain: number | null = null, best = Infinity;
  for (const at of strikes) {
    let pain = 0;
    for (const s of strikes) pain += s.c * Math.max(0, at.k - s.k) + s.p * Math.max(0, s.k - at.k);
    if (pain < best) { best = pain; maxPain = at.k; }
  }
  return { strikes, callOI, putOI, pcr: callOI > 0 ? putOI / callOI : null, callWall, putWall, maxPain: sum(strikes, s => s.c + s.p) > 0 ? maxPain : null, split: hasPx ? split : null };
}
