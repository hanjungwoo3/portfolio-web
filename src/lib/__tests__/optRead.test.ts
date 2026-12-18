import { describe, it, expect } from "vitest";
import { optRead } from "../optRead";

// SK하이닉스 1/14 만기(사용자 2026-12-18 화면) 일부 — 쌓인 건 풋, 오늘은 콜
const rows = [
  { k: 1400000, cOi: 1362, pOi: 300, cChg: 248, pChg: 0, cVol: 1100, pVol: 0 },
  { k: 1300000, cOi: 163, pOi: 1650, cChg: -63, pChg: 0, cVol: 228, pVol: 0 },
  { k: 1200000, cOi: 367, pOi: 605, cChg: -50, pChg: 12, cVol: 216, pVol: 50 },
  { k: 1100000, cOi: 91, pOi: 3330, cChg: 0, pChg: 4, cVol: 0, pVol: 20 },
];
describe("optRead", () => {
  const out = optRead({ rows, px: 1222500, callWall: 1400000, putWall: 1100000, maxPain: 1300000, expiry: "2027-01-14", size: { mult: 10, unit: "원", thin: true } });
  const t = out.map(x => x.t).join("\n");
  it("쌓인 것과 오늘이 다르면 짚는다", () => { expect(t).toMatch(/쌓인 건 풋\(하락\) 쪽인데 오늘 새로 들어온 돈은 콜\(상승\) 쪽/); });
  it("오래된 지지 덩어리 · 새 저항", () => { expect(t).toMatch(/지지 1,100,000 풋 3,330\(오늘 \+4\) 오늘 거의 그대로/); expect(t).toMatch(/저항 1,400,000 콜 1,362\(오늘 \+248\) 오늘 새로 크게 쌓임/); });
  it("붐빈 곳 = 140만 콜", () => { expect(t).toMatch(/오늘 붐빈 곳 — 1,400,000 콜 미결제 \+248 · 거래 1,100/); });
  it("규모·만기", () => { expect(t).toMatch(/규모 — 표의 미결제 합 약 [\d,]+억 원/); expect(t).toMatch(/만기 — \d+일 남음 → 아직 멀어/); });
  it("빈 표는 빈 줄", () => { expect(optRead({ rows: [] })).toEqual([]); });
});
