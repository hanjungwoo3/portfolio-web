// 성적표 섹터 비교(종목찾기·섹터별) — 표에 올릴 종목 묶음. **업종별 페이지에서 그대로 만든다**(사용자 2026-12-21 "업종별 sub섹터와 동기화").
//   칩 = 업종별 왼쪽 탭(같은 이름·순서), 종목 = 그 업종의 국내 개별 종목(해외 대장주·ETF 제외), 분류 = 업종별 하위 칸.
//   업종별(lib/dashboardGroups 의 sobuGrid 블록)을 고치면 여기도 따라간다 — 따로 적어 두는 목록 없음.
import { buildDashboardPage } from "./dashboardGroups";
import { US_PAIRS } from "./usMarketData";

export interface SectorPreset {
  key: string; label: string; tickers: string[]; names: Record<string, string>;
  subs?: Record<string, string>;   // 세부 분류(업종별 하위 칸) — 있으면 표에 분류 열·필터
  subOrder?: string[];
}

// 섹터 비교에 맞지 않는 업종 — 레버리지(ETF 묶음)·배당·채권(해외·ETF 위주)
const SKIP = new Set(["levflow", "usdefflow"]);

let cache: SectorPreset[] | null = null;
export function sectorPresets(): SectorPreset[] {
  if (cache) return cache;
  const pairs = new Map(US_PAIRS.map(p => [p.symbol, p]));
  const out: SectorPreset[] = [];
  for (const sec of buildDashboardPage("sobu", false).filter(s => s.render === "sobuGrid" && !SKIP.has(s.id))) {
    const tickers: string[] = [], names: Record<string, string> = {}, subs: Record<string, string> = {}, order: string[] = [];
    sec.rows.forEach((row, i) => {
      const label = sec.rowLabels?.[i] ?? sec.short;
      for (const sym of row) {
        const p = pairs.get(sym);
        if (!p?.krStock) continue;   // 국내 개별 종목만(해외 대장주·ETF 는 krStock 이 없다)
        const t = sym.slice(0, 6);
        if (names[t] != null) continue;   // 두 칸에 있으면 앞 칸
        tickers.push(t); names[t] = p.name; subs[t] = label;
        if (!order.includes(label)) order.push(label);
      }
    });
    if (!tickers.length) continue;
    out.push({ key: `ub:${sec.id}`, label: sec.short, tickers, names, ...(order.length > 1 ? { subs, subOrder: order } : {}) });
  }
  cache = out;
  return cache;
}
