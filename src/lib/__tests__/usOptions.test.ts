import { describe, it, expect } from "vitest";
import { summarizeOptions } from "../usOptions";

describe("summarizeOptions", () => {
  it("풋/콜 비율·벽·맥스페인", () => {
    const s = summarizeOptions([
      { k: 90, c: 10, p: 300 },
      { k: 100, c: 200, p: 200 },
      { k: 110, c: 500, p: 20 },
    ]);
    expect(s.callOI).toBe(710);
    expect(s.putOI).toBe(520);
    expect(s.pcr).toBeCloseTo(520 / 710);
    expect(s.callWall).toBe(110);
    expect(s.putWall).toBe(90);
    // 90: 콜 0 + 풋 (10*200 + 20*20)=2400 / 100: 콜 10*10=100 + 풋 20*10=200 → 300 / 110: 콜 10*20+200*10=2200
    expect(s.maxPain).toBe(100);
  });
  it("빈 체인", () => {
    const s = summarizeOptions([]);
    expect(s.pcr).toBeNull();
    expect(s.maxPain).toBeNull();
  });
});

describe("summarizeOptions 현재가 범위", () => {
  it("멀리 쌓인 콜은 비율·최다에서 빠지고 맥스페인은 전체", () => {
    const rows = [
      { k: 110, c: 10, p: 300 }, { k: 120, c: 50, p: 400 }, { k: 130, c: 60, p: 50 },
      { k: 200, c: 5000, p: 0 },   // 현재가 120 의 +66% — 전체로 세면 콜 쏠림으로 뒤집힌다
    ];
    const all = summarizeOptions(rows);
    expect(all.pcr!).toBeLessThan(1);
    const near = summarizeOptions(rows, 120);
    expect(near.pcr).toBeCloseTo(750 / 120);
    expect(near.callWall).toBe(130);
    expect(near.maxPain).toBe(all.maxPain);
  });
});
