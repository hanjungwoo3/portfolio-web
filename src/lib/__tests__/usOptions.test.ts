import { describe, it, expect } from "vitest";
import { summarizeOptions } from "../usOptions";

describe("summarizeOptions", () => {
  it("현재가 없으면 전체로 센다", () => {
    const s = summarizeOptions([
      { k: 90, c: 10, p: 300 },
      { k: 100, c: 200, p: 200 },
      { k: 110, c: 500, p: 20 },
    ]);
    expect(s.callOI).toBe(710);
    expect(s.putOI).toBe(520);
    expect(s.callWall).toBe(110);
    expect(s.putWall).toBe(90);
    // 90: 풋 (10*200 + 20*20)=2400 / 100: 콜 100 + 풋 200 = 300 / 110: 콜 200+2000 = 2200
    expect(s.maxPain).toBe(100);
    expect(s.split).toBeNull();
  });
  it("빈 체인", () => {
    const s = summarizeOptions([]);
    expect(s.pcr).toBeNull();
    expect(s.maxPain).toBeNull();
  });
  it("현재가 위 콜 vs 아래 풋 — 위쪽 풋·아래쪽 콜·멀리 쌓인 콜은 비율에서 빠진다", () => {
    const rows = [
      { k: 110, c: 40, p: 300 }, { k: 118, c: 60, p: 100 },   // 아래: 콜 100(이미 돈 되는 쪽) · 풋 400
      { k: 122, c: 250, p: 500 }, { k: 130, c: 150, p: 10 },  // 위: 콜 400 · 풋 510(이미 돈 되는 쪽)
      { k: 200, c: 9000, p: 0 },                              // +66% — 범위 밖
    ];
    const s = summarizeOptions(rows, 120);
    expect(s.split).toEqual({ callAbove: 400, putAbove: 510, callBelow: 100, putBelow: 400 });
    expect(s.pcr).toBeCloseTo(1);
    expect(s.callWall).toBe(122);   // 위에서만
    expect(s.putWall).toBe(110);    // 아래에서만
    expect(s.maxPain).toBe(summarizeOptions(rows).maxPain);   // 맥스페인은 전체
  });
});

describe("summarizeOptions scope", () => {
  it("scope 를 주면 그 행사가만 센다", () => {
    const rows = [{ k: 100, c: 1, p: 50 }, { k: 110, c: 2, p: 40 }, { k: 120, c: 30, p: 3 }, { k: 130, c: 20, p: 1 }];
    const s = summarizeOptions(rows, 115, 0.5, rows.slice(1, 3));
    expect(s.split).toEqual({ callAbove: 30, putAbove: 3, callBelow: 2, putBelow: 40 });
  });
});

describe("summarizeOptions 소수 현재가", () => {
  it("현재가 125.7 이면 126 행사가는 위(반올림하면 아래로 새던 버그)", () => {
    const rows = [{ k: 125, c: 5, p: 70 }, { k: 126, c: 7, p: 8 }, { k: 127, c: 9, p: 2 }];
    const s = summarizeOptions(rows, 125.7, 0.5, rows);
    expect(s.split).toEqual({ callAbove: 16, putAbove: 10, callBelow: 5, putBelow: 70 });
  });
});
