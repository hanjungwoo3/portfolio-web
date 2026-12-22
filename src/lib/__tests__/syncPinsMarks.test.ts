// 지수 📌 고정·업종 칸 체크 Drive 동기화(사용자 2026-12-23) — 지문에 들어가야 바뀐 게 올라가고, 없을 땐 옛 지문과 같아야 충돌을 다시 안 묻는다
import { describe, it, expect } from "vitest";
import { normalize } from "../syncManager";
import { detectPortfolioJson } from "../portfolioImport";
import type { ExportPayload } from "../db";

const p = (settings: ExportPayload["settings"]): ExportPayload => ({ holdings: [], peaks: {}, memos: [], trades: [], exported_at: "t", settings });

describe("지수 고정·칸 체크 동기화", () => {
  it("값이 없으면 지문에 키가 안 생긴다(옛 지문과 같음)", () => {
    expect(normalize(p({ drawerPins: undefined, sobuBoxMarks: undefined }))).toBe(normalize(p({})));
    expect(normalize(p({ sobuBoxMarks: [] }))).toBe(normalize(p({})));
  });
  it("고정·체크가 바뀌면 지문이 바뀐다", () => {
    expect(normalize(p({ drawerPins: ["^KS11"] }))).not.toBe(normalize(p({ drawerPins: ["^KS11", "^KQ11"] })));
    expect(normalize(p({ sobuBoxMarks: ["메모리|MU"] }))).not.toBe(normalize(p({})));
  });
  it("체크 순서만 다르면 같은 지문", () => {
    expect(normalize(p({ sobuBoxMarks: ["a|1", "b|2"] }))).toBe(normalize(p({ sobuBoxMarks: ["b|2", "a|1"] })));
  });
  it("불러오기 검사가 두 값을 살린다", () => {
    const d = detectPortfolioJson(JSON.stringify({ holdings: [], settings: { drawerPins: ["^KS11", 3], sobuBoxMarks: ["메모리|MU"] } }));
    const out = d && "settings" in d ? d.settings : undefined;
    expect(out?.drawerPins).toEqual(["^KS11"]);
    expect(out?.sobuBoxMarks).toEqual(["메모리|MU"]);
  });
});
