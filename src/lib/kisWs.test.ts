import { describe, it, expect } from "vitest";
import { parseKisTicks, parseKisFutTicks } from "./kisWs";

// 공식 예제 H0STCNT0 46필드 — 두 건 이어 붙은 메시지
const rec = (code: string, hhmmss: string, price: number, vol: number, cum: number, dvsn: string) => {
  const f = Array(46).fill("0");
  f[0] = code; f[1] = hhmmss; f[2] = String(price); f[12] = String(vol); f[13] = String(cum); f[21] = dvsn;
  return f.join("^");
};
describe("parseKisTicks", () => {
  it("건수만큼 나눠 매수·매도로 바꾼다(장전 3 은 뺀다)", () => {
    const raw = `0|H0STCNT0|003|${rec("005930", "093015", 71000, 10, 1000, "1")}^${rec("005930", "093016", 70900, 5, 1005, "5")}^${rec("005930", "085959", 70000, 1, 1, "3")}`;
    const t = parseKisTicks(raw);
    expect(t.map(x => [x.code, x.tick.time, x.tick.price, x.tick.volume, x.tick.side, x.tick.cum])).toEqual([
      ["005930", "09:30:15", 71000, 10, "BUY", 1000],
      ["005930", "09:30:16", 70900, 5, "SELL", 1005],
    ]);
  });
  it("다른 TR·깨진 메시지는 무시", () => {
    expect(parseKisTicks("0|H0STASP0|001|x^y")).toEqual([]);
    expect(parseKisTicks("garbage")).toEqual([]);
  });
});

// 주식선물 H0ZFCNT0 49필드 — 공식 예제 stock_futures_realtime_conclusion 순서
describe("parseKisFutTicks", () => {
  const rec = (code: string, hms: string, price: number, buy: number, sell: number) => {
    const f = Array(49).fill("0");
    f[0] = code; f[1] = hms; f[2] = String(price); f[5] = "2.76"; f[9] = "3"; f[10] = "1000"; f[13] = "500";
    f[18] = "123456"; f[19] = "-78"; f[30] = "105.2"; f[41] = String(sell); f[42] = String(buy);
    return f.join("^");
  };
  it("두 건 이어 붙은 메시지를 나눈다", () => {
    const raw = `0|H0ZFCNT0|002|${rec("A11612", "122851", 197500, 600, 400)}^${rec("A11612", "122852", 197600, 610, 402)}`;
    const ts = parseKisFutTicks(raw);
    expect(ts).toHaveLength(2);
    expect(ts[0]).toMatchObject({ code: "A11612", time: "12:28:51", price: 197500, pct: 2.76, oi: 123456, oiChg: -78, cttr: 105.2, cumBuy: 600, cumSell: 400 });
    expect(ts[1].cumBuy - ts[0].cumBuy).toBe(10);
  });
  it("다른 TR 은 무시", () => { expect(parseKisFutTicks("0|H0STCNT0|001|a^b")).toEqual([]); });
});
