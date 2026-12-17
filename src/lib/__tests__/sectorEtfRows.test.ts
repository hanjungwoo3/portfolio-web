import { describe, it, expect } from "vitest";
import { buildDashboardPage } from "../dashboardGroups";
import { SECTOR_ETF_ROW } from "../sectorEtfRows";

// 칸 이름 오타는 조용히 ETF 를 아래 블럭에 남긴다 — 업종별 ETF 가 모두 자기 업종의 칸 이름을 가리키는지
describe("업종 ETF 칸 배정", () => {
  const secs = [...buildDashboardPage("sobu"), ...buildDashboardPage("krx")].filter(s => s.etfs?.length);
  it("업종 ETF 는 모두 칸이 정해져 있고, 그 칸이 그 업종에 있다", () => {
    const bad: string[] = [];
    for (const s of secs) for (const e of s.etfs ?? []) {
      const lab = SECTOR_ETF_ROW[e];
      if (!lab || !(s.rowLabels ?? []).includes(lab)) bad.push(`${s.id}:${e}→${lab ?? "없음"}`);
    }
    expect(bad).toEqual([]);
  });
  it("표에 있는 ETF 가 다 업종 ETF 목록에 있다(죽은 항목 없음)", () => {
    const all = new Set(secs.flatMap(s => s.etfs ?? []));
    expect(Object.keys(SECTOR_ETF_ROW).filter(e => !all.has(e))).toEqual([]);
  });
});
