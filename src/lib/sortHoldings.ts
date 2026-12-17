// 보유/관심 종목 정렬 — 8가지 옵션 + asc/desc 토글
// sleeping (장마감/거래 정지) 종목은 정렬 키에 관계없이 항상 맨 아래.

import type { Stock, Price } from "../types";
import { isHoldingSleeping, isMarketOpen } from "./format";

export type SortKey =
  | "dayChange"   // 금일 변동% (기본)
  | "dayPnl"      // 오늘 손익(원) — shares × dayDiff
  | "totalPnl"    // 전체 손익(원) — shares × (price - avg_price)
  | "volume"      // 거래량
  | "input"       // 입력 순서
  | "name"        // 이름 가나다
  | "investment"  // 투자금액
  | "sector"      // 섹터
  | "pnl"         // 수익률
  | "buyDate";    // 매수일

export type SortDirection = "asc" | "desc";

export const SORT_LABELS: Record<SortKey, string> = {
  dayChange:  "금일 변동",
  dayPnl:     "오늘 손익",
  totalPnl:   "전체 손익",
  volume:     "거래량",
  input:      "입력 순서",
  name:       "이름 (가나다)",
  investment: "투자금액",
  sector:     "섹터",
  pnl:        "수익률",
  buyDate:    "매수일",
};

// 키별 적응형 방향 라벨 — 의미가 자연 언어로 직관적
export const DIRECTION_LABELS: Record<SortKey, { asc: string; desc: string }> = {
  dayChange:  { asc: "작은순", desc: "큰순" },
  dayPnl:     { asc: "손실순", desc: "수익순" },
  totalPnl:   { asc: "손실순", desc: "수익순" },
  volume:     { asc: "적은순",     desc: "많은순" },
  input:      { asc: "처음순",   desc: "나중순" },
  name:       { asc: "ㄱ → ㅎ",   desc: "ㅎ → ㄱ" },
  investment: { asc: "작은순", desc: "큰순" },
  sector:     { asc: "ㄱ → ㅎ",   desc: "ㅎ → ㄱ" },
  pnl:        { asc: "작은순", desc: "큰순" },
  buyDate:    { asc: "오래된순",   desc: "최신순" },
};

// 각 옵션의 자연스러운 default 방향
export const DEFAULT_DIR: Record<SortKey, SortDirection> = {
  dayChange:  "desc",  // 큰 % 가 위
  dayPnl:     "desc",  // 많이 번 종목 위
  totalPnl:   "desc",  // 많이 번 종목 위 (손절 후보는 asc 로 토글)
  volume:     "desc",  // 많이 거래된 순
  input:      "asc",   // 입력순 (위에서 아래)
  name:       "asc",   // ㄱ → ㅎ
  investment: "desc",  // 큰 금액 위
  sector:     "asc",   // 알파벳/가나다
  pnl:        "desc",  // 큰 수익 위
  buyDate:    "asc",   // 오래된 순 (사용자 요청)
};

// localStorage 키
const KEY_SORT = "portfolio_sort_key";
const KEY_DIR = "portfolio_sort_dir";

export function loadSortKey(): SortKey {
  try {
    const v = localStorage.getItem(KEY_SORT) as SortKey | null;
    if (v && v in SORT_LABELS) return v;
  } catch { /* noop */ }
  return "dayChange";
}

export function loadSortDir(): SortDirection {
  try {
    const v = localStorage.getItem(KEY_DIR);
    if (v === "asc" || v === "desc") return v;
  } catch { /* noop */ }
  return "desc";
}

export function saveSortKey(k: SortKey): void {
  try { localStorage.setItem(KEY_SORT, k); } catch { /* noop */ }
}
export function saveSortDir(d: SortDirection): void {
  try { localStorage.setItem(KEY_DIR, d); } catch { /* noop */ }
}

interface SortContext {
  prices: Map<string, Price>;
  sectors: Map<string, string>;       // ticker → sector
  inputOrder: Map<string, number>;    // ticker → original index
}

// 정렬 함수 (대부분 ascending — direction 적용은 호출 측에서)
type CmpFn = (a: Stock, b: Stock, ctx: SortContext) => number;

// 표시와 동일 — 거래일엔 base 기준, 비거래일(자정 롤오버로 dayDiff=0)이면 prevClose(마지막 거래일) 기준 유지.
// 미국 보유(토스) — 정규장이 닫혀 있으면 카드 큰 % 는 '정규장 전날 종가 대비'(StockCard usTag·WatchTable regExtRow 와 같은 식)
//   정렬은 price/base(주간·애프터 구간만의 변동)를 써서 카드에 보이는 % 와 순서가 엇갈렸다
//   (사용자 2026-12-17 09:18 — 앤트로픽 +2.58%·엔비디아 +4.03%·마이크론 +8.29% 가 국내 +1.81% 보다 아래, 그것도 작은 순으로)
function usDisplayPrior(p: Price): number | null {
  if (!((p.usRegClose ?? 0) > 0) || p.usRegPct == null || !(p.price > 0) || isMarketOpen("US_INDEX")) return null;
  if (Math.abs(p.usRegClose! - p.price) / p.price >= 0.15) return null;
  return p.usRegClose! / (1 + p.usRegPct / 100);
}
const isUsPrice = (p?: Price) => !!p && ((p.usRegClose ?? 0) > 0 || p.priceUsd != null);
// 미국은 국내 장 시간과 상관없이 거의 23시간 거래(토스 주간·프리·정규·애프터, project_us_23h_toss_no_pause)
//   → 국내 장 판정(isHoldingSleeping)으로 재우면 한국 밤·새벽에 미국 종목이 통째로 맨 아래로 갔다. 마지막 체결이 1시간 넘게 멈췄을 때만 쉼
function usSleeping(p: Price): boolean {
  const t = p.trade_dt ? Date.parse(p.trade_dt) : NaN;
  return !Number.isFinite(t) || Date.now() - t > 60 * 60_000;
}
function dayDiffUnit(p?: Price): number {
  if (!p) return 0;
  const d = p.price - p.base;   // 오늘 손익(dayPnl) 정렬용 — 카드 손익도 price.base 기준이라 그대로
  return d !== 0 ? d : p.price - (p.prevClose || p.price);
}
function dayPctUnit(p?: Price): number {
  if (!p) return 0;
  const prior = usDisplayPrior(p);
  if (prior != null) return prior > 0 ? p.price / prior - 1 : 0;
  const d = p.price - p.base;
  if (d !== 0) return p.base > 0 ? d / p.base : 0;
  return p.prevClose > 0 ? (p.price - p.prevClose) / p.prevClose : 0;
}

const COMPARATORS: Record<SortKey, CmpFn> = {
  dayChange: (a, b, ctx) => {
    const pctA = dayPctUnit(ctx.prices.get(a.ticker));
    const pctB = dayPctUnit(ctx.prices.get(b.ticker));
    return pctA - pctB;
  },
  dayPnl: (a, b, ctx) => {
    // 오늘 손익(원) = shares × (현재가 - 기준가). 관심종목(shares=0)은 0.
    const pa = ctx.prices.get(a.ticker);
    const pb = ctx.prices.get(b.ticker);
    const krwA = dayDiffUnit(pa) * a.shares;
    const krwB = dayDiffUnit(pb) * b.shares;
    return krwA - krwB;
  },
  totalPnl: (a, b, ctx) => {
    // 전체 손익(원) = shares × (현재가 - 평단가). 관심종목(shares=0)은 0.
    const pa = ctx.prices.get(a.ticker);
    const pb = ctx.prices.get(b.ticker);
    const krwA = pa && a.avg_price > 0 ? (pa.price - a.avg_price) * a.shares : 0;
    const krwB = pb && b.avg_price > 0 ? (pb.price - b.avg_price) * b.shares : 0;
    return krwA - krwB;
  },
  volume: (a, b, ctx) => {
    const va = ctx.prices.get(a.ticker)?.volume ?? 0;
    const vb = ctx.prices.get(b.ticker)?.volume ?? 0;
    return va - vb;
  },
  input: (a, b, ctx) => {
    return (ctx.inputOrder.get(a.ticker) ?? 0)
         - (ctx.inputOrder.get(b.ticker) ?? 0);
  },
  name: (a, b) => (a.name ?? "").localeCompare(b.name ?? "", "ko"),
  investment: (a, b) => (a.shares * a.avg_price) - (b.shares * b.avg_price),
  sector: (a, b, ctx) => {
    const sa = ctx.sectors.get(a.ticker) ?? "";
    const sb = ctx.sectors.get(b.ticker) ?? "";
    return sa.localeCompare(sb, "ko");
  },
  pnl: (a, b, ctx) => {
    const pa = ctx.prices.get(a.ticker);
    const pb = ctx.prices.get(b.ticker);
    const curA = pa?.price ?? a.avg_price;
    const curB = pb?.price ?? b.avg_price;
    const pctA = a.avg_price > 0 ? (curA - a.avg_price) / a.avg_price : 0;
    const pctB = b.avg_price > 0 ? (curB - b.avg_price) / b.avg_price : 0;
    return pctA - pctB;
  },
  buyDate: (a, b) => (a.buy_date ?? "").localeCompare(b.buy_date ?? ""),
};

// 메인 정렬 — sleeping 항상 맨 아래
export function sortHoldings(
  holdings: Stock[],
  prices: Map<string, Price>,
  sectors: Map<string, string>,
  sortKey: SortKey,
  sortDir: SortDirection,
): Stock[] {
  // 입력 순서 보존 (동일 키일 때 안정 정렬용)
  const inputOrder = new Map(holdings.map((s, i) => [s.ticker, i]));
  const ctx: SortContext = { prices, sectors, inputOrder };

  const cmpBase = COMPARATORS[sortKey];
  const sign = sortDir === "asc" ? 1 : -1;

  return [...holdings].sort((a, b) => {
    // sleeping 우선 (항상 맨 아래)
    const pa = prices.get(a.ticker);
    const pb = prices.get(b.ticker);
    // 시간외 단일가(NXT 등) 진행 중이면 거래중으로 간주 — 맨 아래로 강등 안 함
    const sleepOf = (p?: Price) => !p || p.base <= 0 || (isUsPrice(p) ? usSleeping(p) : isHoldingSleeping(p.trade_dt) && !p.singlePrice);
    const aSleep = sleepOf(pa), bSleep = sleepOf(pb);
    if (aSleep !== bSleep) return aSleep ? 1 : -1;

    // 메인 정렬 키
    const cmp = cmpBase(a, b, ctx) * sign;
    if (cmp !== 0) return cmp;

    // tiebreak — 입력 순서
    return (inputOrder.get(a.ticker) ?? 0) - (inputOrder.get(b.ticker) ?? 0);
  });
}
