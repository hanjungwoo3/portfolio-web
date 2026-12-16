// 미국 종목 옵션 — 토스 만기 목록 + 행사가별 콜·풋 미결제약정(만기 하나 1콜). 사용자 2026-12-17 "반도체 수급(미국)에 풋 콜 정보"
//   주소: option-maturity-date/get-all?underlyingGuid=<토스코드>, option-both-chain/get-all?underlyingGuid=&maturityDate=
//   거래량은 계약마다 따로 불러야 해서(수백 콜) 빼고 미결제약정만 쓴다. 미결제는 하루 한 번 바뀐다.
import { fetchProxied } from "./api";

const BASE = "https://wts-info-api.tossinvest.com/api/v1";

export interface OptionExpiry { date: string; label?: string }
export interface OptionStrike { k: number; c: number; p: number }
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
  const rows = ((await r.json()) as { result?: { strikePrice?: number; callOpenInterest?: number; putOpenInterest?: number }[] }).result ?? [];
  return rows.filter(x => x.strikePrice != null).map(x => ({ k: x.strikePrice!, c: x.callOpenInterest ?? 0, p: x.putOpenInterest ?? 0 })).sort((a, b) => a.k - b.k);
}

/** 풋/콜 비율(미결제), 콜·풋이 가장 많이 쌓인 행사가, 맥스페인(옵션 산 쪽 손실이 가장 큰 = 내재가치 합이 가장 작은 가격) */
export function summarizeOptions(strikes: OptionStrike[]): OptionSummary {
  const callOI = strikes.reduce((a, s) => a + s.c, 0), putOI = strikes.reduce((a, s) => a + s.p, 0);
  let callWall: number | null = null, putWall: number | null = null, cm = 0, pm = 0;
  for (const s of strikes) {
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
