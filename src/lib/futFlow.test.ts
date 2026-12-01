import { describe, it, expect } from "vitest";
import { ingestFut, futFlow } from "./futFlow";
import type { KisFutTick } from "./kisWs";

const tk = (time: string, price: number, cumBuy: number, cumSell: number): KisFutTick =>
  ({ code: "A11612", time, price, pct: 0, vol: 0, cumVol: 0, basis: 0, oi: 0, oiChg: 0, cttr: 0, cumBuy, cumSell });

describe("ingestFut", () => {
  it("첫 체결은 기준만, 그다음부터 누적 차이 × 10주 × 가격을 그 분에", () => {
    ingestFut("T1", [tk("10:00:01", 100, 1000, 900)]);
    expect(futFlow("T1").minutes["10:00"]).toBeUndefined();
    ingestFut("T1", [tk("10:00:30", 100, 1003, 901), tk("10:01:05", 101, 1004, 905)]);
    expect(futFlow("T1").minutes["10:00"]).toMatchObject({ b: 3 * 10 * 100, s: 1 * 10 * 100 });
    expect(futFlow("T1").minutes["10:01"]).toMatchObject({ b: 1 * 10 * 101, s: 4 * 10 * 101 });
  });
  it("2분 넘게 끊겼다 다시 오면 그 사이 누적을 한 분에 몰지 않는다", () => {
    ingestFut("T2", [tk("10:00:01", 100, 1000, 900)]);
    ingestFut("T2", [tk("10:30:00", 100, 5000, 4000)]);
    expect(futFlow("T2").minutes["10:30"]).toBeUndefined();
  });
});
