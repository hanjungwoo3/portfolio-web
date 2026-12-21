import { describe, it, expect } from "vitest";
import { sectorPresets } from "../sectorPresets";

describe("성적표 섹터 묶음 = 업종별", () => {
  it("모든 종목에 표시 이름이 있다 (네이버 조회가 비면 코드만 보이던 문제)", () => {
    const missing = sectorPresets().flatMap(p => p.tickers.filter(t => !p.names[t]).map(t => `${p.label}/${t}`));
    expect(missing).toEqual([]);
  });
  it("세부 분류가 있는 섹터는 모든 종목에 분류가 붙어 있다", () => {
    const missing = sectorPresets().filter(p => p.subs)
      .flatMap(p => p.tickers.filter(t => !p.subs![t]).map(t => `${p.label}/${t}`));
    expect(missing).toEqual([]);
    const labels = sectorPresets().filter(p => p.subs).map(p => p.label);
    for (const l of ["반도체", "소부장", "화장품", "자동차", "바이오"]) expect(labels).toContain(l);
  });
  it("업종별 탭 순서·이름 그대로, 레버리지·배당채권은 없다", () => {
    const labels = sectorPresets().map(p => p.label);
    expect(labels.slice(0, 2)).toEqual(["반도체", "소부장"]);
    for (const l of ["2차전지·ESS", "조선", "금융", "바이오", "콘텐츠", "소비·유통"]) expect(labels).toContain(l);
    expect(labels).not.toContain("레버리지");
    expect(labels).not.toContain("배당·채권");
  });
  it("한 섹터 안에 같은 종목이 두 번 나오지 않는다", () => {
    for (const p of sectorPresets()) expect(new Set(p.tickers).size).toBe(p.tickers.length);
  });
});
