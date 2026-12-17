import { describe, it, expect, vi, afterEach } from "vitest";
import { sortHoldings } from "../sortHoldings";
import type { Stock, Price } from "../../types";

// 2026-12-17 09:18 KST(목) — 국내 정규장, 미국 정규장 밖(주간거래)
afterEach(() => vi.useRealTimers());
const st = (ticker: string) => ({ ticker, name: ticker, shares: 1, avg_price: 1 }) as unknown as Stock;
const kr = (ticker: string, pct: number): Price => ({ ticker, price: 100 * (1 + pct / 100), base: 100, prevClose: 100, trade_dt: "2026-12-17T00:18:00Z" }) as unknown as Price;
// 정규장 종가 regClose(전일 대비 regPct) + 주간 변동 ext
const us = (ticker: string, regPct: number, ext: number): Price => {
  const regClose = 1000, price = regClose * (1 + ext / 100);
  return { ticker, price, base: regClose, prevClose: regClose, usRegClose: regClose, usRegPct: regPct, priceUsd: price / 1450, currency: "KRW", trade_dt: "2026-12-17T00:17:00Z" } as unknown as Price;
};

describe("sortHoldings 미국 보유", () => {
  it("금일 변동 큰순 — 미국은 카드 큰 %(정규장 전날 종가 대비)로, 국내와 섞여서", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-17T00:18:00Z"));
    const prices = new Map<string, Price>([
      ["A", kr("A", 3.17)], ["B", kr("B", 1.81)],
      ["ANT", us("ANT", 1.69, 0.88)], ["NVDA", us("NVDA", 3.41, 0.61)], ["MU", us("MU", 7.69, 0.56)],
    ]);
    const out = sortHoldings(["A", "B", "ANT", "NVDA", "MU"].map(st), prices, new Map(), "dayChange", "desc").map(s => s.ticker);
    expect(out).toEqual(["MU", "NVDA", "A", "ANT", "B"]);   // 8.29 · 4.04 · 3.17 · 2.58 · 1.81
  });
  it("한국 밤(국내 장 닫힘)에도 체결 중인 미국 종목은 맨 아래로 안 간다, 1시간 넘게 멈추면 쉼", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-17T14:00:00Z"));   // 23:00 KST
    const live = { ...us("NVDA", 3.41, 0.61), trade_dt: "2026-12-17T13:59:00Z" } as Price;
    const stale = { ...us("MU", 7.69, 0.56), trade_dt: "2026-12-17T12:00:00Z" } as Price;
    const prices = new Map<string, Price>([["K", kr("K", 9)], ["NVDA", live], ["MU", stale]]);
    const out = sortHoldings(["K", "MU", "NVDA"].map(st), prices, new Map(), "dayChange", "desc").map(s => s.ticker);
    expect(out[0]).toBe("NVDA");
    expect(out[2]).toBe("MU");
  });
});
