// 카드 배경 차트 기간 토글 [3개월|24시간] — 앱 전체 설정(lib/chartRange). 어디 달아도 같은 값을 바꾼다.
import { setChartRange, useChartRange, CHART_RANGES, type ChartRange } from "../lib/chartRange";

import { useAvgMarket, setAvgMarket } from "../lib/avgMarket";
import { useSobuShow, toggleSobuShow, sobuShowAll, isSobuShowAll, lockedMarket, useSobuSplit, setSobuSplit, type SobuShow } from "../lib/sobuShow";

export function ChartRangeToggle({ small = false, className = "" }: { small?: boolean; className?: string }) {
  const range = useChartRange();
  // 선택 상자 하나로(사용자 2026-11-12 "select box 로 5년 1년 6개월 3개월 1개월 24시간")
  return (
    <select value={range} onChange={e => setChartRange(e.target.value as ChartRange)}
            title="카드 배경 차트 기간 (전체 설정) — 5년은 점을 솎아 그린다"
            className={`align-middle rounded border border-indigo-300 bg-white text-indigo-700 font-bold ${small ? "text-[11px] px-0.5 py-0" : "text-[11px] px-1 py-0.5"} ${className}`}>
      {CHART_RANGES.map(r => <option key={r.v} value={r.v}>{r.label}</option>)}
    </select>
  );
}

/** 평균 시장 — 한국(국내 종목) / 미국(미국 대장주). 기본은 시간 자동(평일 08~20시 한국)(사용자 2026-11-05) */
export function AvgMarketToggle({ className = "" }: { className?: string }) {
  const m = useAvgMarket();
  const lock = lockedMarket(useSobuShow());   // 업종 보기가 한쪽만이면 기준도 그쪽으로 묶여 다른 쪽은 못 누른다
  return (
    <span className={`inline-flex rounded border border-gray-300 overflow-hidden align-middle font-bold text-[11px] ${className}`}
          title="왼쪽 업종 탭 평균을 국내 종목으로 낼지 해외 대장주(미국·일본)로 낼지 — 기본은 시간 자동(평일 08:00~20:00 국내, 그 밖·주말 해외)">
      {(["US", "KR"] as const).map(v => (   // 해외 | 국내 순(표의 왼쪽 해외·오른쪽 국내와 맞춤, 사용자 2026-11-10)
        <button key={v} onClick={() => setAvgMarket(v)} disabled={!!lock && lock !== v}
                title={lock && lock !== v ? `보기에서 ${lock === "US" ? "해외만" : "국내·ETF만"} 골라 기준도 ${lock === "US" ? "해외" : "국내"}로 묶였습니다` : undefined}
                className={`px-1.5 py-0 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${m === v ? "bg-indigo-600 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>
          {v === "KR" ? "국내" : "해외"}
        </button>
      ))}
    </span>
  );
}

/** 업종 화면 보기 — 해외·국내·ETF 각각 켜고 끄기 + 전체(사용자 2026-12-18). 셋 다 켜면 '전체'가 켜진 모양 */
export function SobuShowToggle({ className = "" }: { className?: string }) {
  const v = useSobuShow();
  const all = isSobuShowAll(v);
  const btn = (on: boolean) => `px-1.5 py-0 whitespace-nowrap ${on ? "bg-emerald-600 text-white" : "bg-white text-gray-400 hover:bg-gray-100"}`;
  return (
    <span className={`inline-flex rounded border border-gray-300 overflow-hidden align-middle font-bold text-[11px] ${className}`}
          title="보고 싶은 것만 — 해외(노란 블럭 대장주)·국내(한국 종목)·ETF 를 각각 켜고 끈다. 전체 = 셋 다(해외·국내 순서는 시간 자동). 칸 평균은 그대로">
      {([["ov", "해외"], ["kr", "국내"], ["etf", "ETF"]] as [keyof SobuShow, string][]).map(([k, l]) => (
        <button key={k} type="button" onClick={() => toggleSobuShow(k)} className={btn(v[k] && !all)} aria-pressed={v[k]}>{v[k] ? "☑" : "☐"} {l}</button>
      ))}
      <button type="button" onClick={sobuShowAll} className={btn(all)}>전체</button>
    </span>
  );
}

/** 업종 하위 칸 — 나눠 보기(왼쪽 탭도 하위 칸마다) / 묶어 보기(본문을 한 판으로)(사용자 2026-12-18) */
export function SobuSplitToggle({ className = "" }: { className?: string }) {
  const v = useSobuSplit();
  return (
    <span className={`inline-flex rounded border border-gray-300 overflow-hidden align-middle font-bold text-[11px] ${className}`}
          title="나눠 보기 = 왼쪽 탭을 하위 칸(광부품·모듈 등)마다 따로 정렬, 본문은 칸별 / 묶어 보기 = 왼쪽은 업종, 본문은 하위 칸을 합친 한 판">
      {([["sub", "나눠 보기"], ["merge", "묶어 보기"]] as const).map(([k, l]) => (
        <button key={k} type="button" onClick={() => setSobuSplit(k)}
                className={`px-1.5 py-0 whitespace-nowrap ${v === k ? "bg-teal-600 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>{l}</button>
      ))}
    </span>
  );
}
