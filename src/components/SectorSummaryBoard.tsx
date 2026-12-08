// 업종 한눈에 대시보드 — 지수(업종) '한눈에' 탭(사용자 2026-11-07 "한눈에는 요약만, 카드는 섹터별로" → "한눈에 보는 대시보드").
//   표 한 줄 = 업종 하나:  [업종 이름 / 해외 / 국내]  [칸1 이름 / 해외 / 국내]  [칸2 …] …
//            주기기·건설   설계·정비
//   원전 해외  해외 x      해외 y
//        국내  국내 x      국내 y
//   값 = 평균 등락(장 밖이면 정규장 % + 프리·애프터·데이 꼬리표) · ▲▼. 업종 이름 = 그 탭(카드 보기)으로.
//   줄 순서 = 지금 고른 국내/해외 평균 큰 순. PC·모바일이 같이 쓴다(compact = 모바일 — 칸이 줄 바꿈).
import { useRef, useState } from "react";
import { usePeriod, setPeriod, PERIOD_LABEL, periodPending, usePeriodVer, type Period } from "../lib/periodPct";
import { openTilePopup } from "../lib/tilePopupNav";
import type { DashboardSection } from "../lib/dashboardGroups";
import { isMarketOpen } from "../lib/format";
import { avgOfSyms, rotRowAvg, isOverseasTicker, useAvgMarket, usSessionLabel, usePctView, setPctView, rowPick, PCT_VIEW_LABEL, type PctView, type RowAvg, type Ses } from "../lib/avgMarket";

type RegExt = (s: string) => { reg: number; aft: number; ses?: Ses } | null;
const tone = (v: number) => (v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-600");
/** 지금 크게 보이는 값 — 장 밖이면 고른 기준(정규·장외·통합), 아니면 정규장 %(정렬 기준도 이것) */
const shown = (v: RowAvg | null | undefined, view: PctView) => (v ? rowPick(v, view) : -Infinity);

/** 오늘 | 1주 | 1달 — 업종 칸 카드 큰 %·칸 평균·정렬을 그 기간 수익률로(사용자 2026-12-08 "일주일/한달 전에 샀으면") */
export function PeriodToggle({ className = "" }: { className?: string }) {
  const v = usePeriod(); usePeriodVer();
  const tip: Record<Period, string> = { day: "오늘 등락률(지금처럼)", "1w": "7일 전 종가에 샀으면 지금 몇 % — 휴장이면 그 전 거래일 종가", "1m": "한 달 전 같은 날 종가에 샀으면 지금 몇 %" };
  const n = v !== "day" ? periodPending() : 0;
  return (
    <span className={`inline-flex rounded border border-gray-300 overflow-hidden align-middle font-bold text-[11px] ${className}`}>
      {(["day", "1w", "1m"] as const).map(k => (
        <button key={k} type="button" onClick={() => setPeriod(k)} title={`${tip[k]} — 크게 보이고 이 값으로 정렬`}
                className={`px-1.5 py-0 whitespace-nowrap ${v === k ? "bg-indigo-700 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>{PERIOD_LABEL[k]}{v === k && n > 0 ? ` ·${n}` : ""}</button>
      ))}
    </span>
  );
}
/** 정규 | 장외 | 통합 — 장 밖(애프터·데이·프리)에만 보인다. 고른 것이 크게·정렬 기준, 나머지 둘은 작게(사용자 2026-11-30) */
export function PctViewToggle({ className = "" }: { className?: string }) {
  const v = usePctView();
  const tip: Record<PctView, string> = { reg: "정규장 등락(전일 종가 대비)", ext: "정규장 뒤(애프터·데이·프리) 움직임 — 정규장 종가 대비", sum: "정규 + 장외를 이은 값 — 전일 종가 대비 지금" };
  return (
    <span className={`inline-flex rounded border border-gray-300 overflow-hidden align-middle font-bold text-[11px] ${className}`}>
      {(["reg", "ext", "sum"] as const).map(k => (
        <button key={k} type="button" onClick={() => setPctView(k)} title={`${tip[k]} — 크게 보이고 이 값으로 정렬`}
                className={`px-1.5 py-0 whitespace-nowrap ${v === k ? "bg-gray-800 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>{PCT_VIEW_LABEL[k]}</button>
      ))}
    </span>
  );
}
const fmt = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export function SectorSummaryBoard({ sections, pctOf, rawPctOf, priceOf, regExtOf, onOpen, compact, nameOf, toggle }: {
  sections: DashboardSection[];                 // 업종 탭(한눈에 제외)
  pctOf: (s: string) => number | null;
  rawPctOf?: (s: string) => number | null;
  priceOf?: (s: string) => number | null;   // 팝업 타일 가격(일본 종목 — 팝업이 따로 못 받는다)   // 흐림(쉬는 중)이어도 마지막 등락 — 팝업 타일용(일본 종목이 빈칸이었다, 사용자 2026-11-23 "일본은?")
  regExtOf: RegExt;
  nameOf?: (s: string) => string;
  onOpen: (sectionId: string) => void;
  renderDetail?: unknown;                        // (예전 칸 제목 펼치기 — 지금은 표가 대신)
  compact?: boolean;
  toggle?: React.ReactNode;   // 해외/국내 단추 — 제목 아래·첫 카드 위(사용자 2026-11-12, PC)
}) {
  const mkt = useAvgMarket();
  const view = usePctView();
  // 팝업은 고른 쪽(해외/국내) 종목만 — 막대 숫자와 같게(사용자 2026-11-23 "해외 국내 각각 자기 것만")
  const mine = (syms: string[]) => syms.filter(x => (mkt === "US" ? isOverseasTicker(x) : /\.(KS|KQ)$/.test(x)));
  const tileItems = (syms: string[]) => mine(syms).map(x => { const e = regExtOf(x); return { sym: x, name: nameOf?.(x) ?? x, pct: pctOf(x) ?? rawPctOf?.(x) ?? null, reg: e?.reg ?? null, aft: e && Math.abs(e.aft) >= 0.005 ? e.aft : null, ses: e?.ses, dim: pctOf(x) == null && !e, price: priceOf?.(x) ?? null }; });
  const mLb = mkt === "US" ? "해외" : "국내";
  const latest = useRef(tileItems); latest.current = tileItems;   // 팝업이 5초마다 부르는 최신 값(렌더마다 새 시세로 바뀐다)
  // 단계 줄은 전부 같이 펴고 접는다 — 위 단추 하나, 기기에 기억(사용자 2026-11-23 "모든 폴더 같이 열리고 닫히게", "각각 열리는 건 삭제")
  const [allOpen, setAllOpenS] = useState<boolean>(() => { try { return localStorage.getItem("sector_summary_all_open") === "1"; } catch { return false; } });
  const setAllOpen = (v: boolean) => { setAllOpenS(v); try { localStorage.setItem("sector_summary_all_open", v ? "1" : "0"); } catch { /* 이번만 */ } };
  const rows = sections.map(s => {
    const all = s.rows.flat();
    // 국내가 전부 흐리면(장 시작 전 등) 흐린 값이라도 쓴다 — 왼쪽 탭 줄(sectorAvg)과 같은 기준. 안 그러면 여기만 '—' 가 되어 순서가 달랐다(사용자 2026-12-01 "left 와 전체보기 순위가 달라")
    const krAll = all.filter(x => /\.(KS|KQ)$/.test(x));
    const krDim = rawPctOf && krAll.length > 0 && krAll.every(x => pctOf(x) == null);
    const pOf = krDim ? (x: string) => pctOf(x) ?? (/\.(KS|KQ)$/.test(x) ? rawPctOf!(x) : null) : pctOf;
    return {
      s,
      ov: avgOfSyms(all.filter(isOverseasTicker), pctOf, regExtOf),
      kr: avgOfSyms(krAll, pOf, regExtOf),
      boxes: (s.rowLabels ?? []).map((lb, i) => ({ lb, syms: s.rows[i] ?? [], ...rotRowAvg(s, i, pOf, regExtOf) })),
      // 종목 수(흐린 것 포함) — 막대의 회색 = 흐린(장 안 열림·체결 없음) 종목(사용자 2026-11-12 "흐림도 표시하자, 회색으로")
      nKr: all.filter(x => /\.(KS|KQ)$/.test(x)).length, nOv: all.filter(isOverseasTicker).length,
    };
  }).sort((a, b) => {
    const k = (r: typeof a) => shown(mkt === "US" ? r.ov : r.kr, view);   // 카드 순서도 지금 크게 보이는 값
    return k(b) - k(a);
  });
  // 장외 값이 있는 줄이 하나라도 있으면 정규·장외·통합 단추를 보인다(정규장 중·국내 프리엔 값이 하나라 숨김)
  const hasExt = rows.some(r => (mkt === "US" ? r.ov : r.kr)?.aft != null);
  // 업종마다 카드 하나(사용자 2026-11-07 "업종별로 레이어를 분리") — 맨 위 업종 이름·해외·국내(크게), 아래 칸마다 한 줄씩.
  //   카드 안은 [이름 | 해외 | 국내] 고정 격자라 칸 줄끼리 세로줄이 맞는다. 카드 순서 = 고른 국내/해외 평균 큰 순.
  return (
    <div className="space-y-1.5">
      <div className="px-1 text-[10.5px] text-gray-400 flex items-center gap-2 flex-wrap">{toggle}
        <button type="button" onClick={() => setAllOpen(!allOpen)}
                className="px-1.5 py-0.5 rounded border border-gray-300 bg-white font-bold text-gray-600 hover:bg-gray-100">{allOpen ? "▴ 단계 접기" : "▾ 단계별 펼치기"}</button>
        {hasExt && !compact && <PctViewToggle />}   {/* 모바일은 탭 줄 위 해외/국내 옆에 같은 단추가 있다 */}
        <span>{hasExt ? `큰 숫자·순서 = ${PCT_VIEW_LABEL[view]} · 장외 = 그 뒤(${isMarketOpen("US_INDEX") ? "미국은 지금 정규장 중" : `미국 지금 '${usSessionLabel()}'`} · 국내 NXT 애프터) 정규장 종가 대비 · 통합 = 전일 종가 대비 지금`
                      : "숫자 = 정규장 평균 — 장중이면 값 하나"}</span></div>
      <div className={`grid gap-2 ${compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"}`}>
        {rows.map(({ s, ov, kr, boxes, nKr, nOv }) => {
          const emoji = s.label.split(" ")[0];
          return (
            // 거래원 칸처럼 단순하게 — 줄마다 "이름 +11.33% (해외 +8.10%)" + 아래 얇은 상승·하락 선(사용자 2026-11-11 "업종 카드 구성이 너무 산만해")
            <div key={s.id} className="relative rounded-lg border border-gray-200 bg-white shadow-sm px-2.5 pt-1.5 pb-1.5">
              {/* 업종 이름 = 첫 줄(업종 평균) 이름 칸 — 비어 있던 자리(사용자 2026-11-12 "바이오를 아래로 내려도 될 거 같은데 비어 있어서"). 예전엔 위 테두리 책갈피 */}
              {/* 카드 전체가 한 격자 — 이름 칸은 가장 긴 이름에 맞춰 늘고(안 잘린다), 증감률·(해외)·선이 줄마다 세로로 맞는다(사용자 2026-11-11) */}
              {/*   칸 폭은 모든 카드가 같게 고정 — 카드끼리도 세로줄이 맞는다(사용자 2026-11-11 "전체적으로 정렬을 고정하자") */}
              <div className="grid grid-cols-[7.6em_5.6em_6.2em_minmax(3.5rem,1fr)] gap-x-1.5 items-center text-[12.5px]">
              {/* 업종 줄 — 이름을 누르면 그 탭, 나머지(숫자·막대)를 누르면 업종 전체 종목 팝업(사용자 2026-11-23 "7/4 눌러도 후공정처럼 팝업") */}
              <SimpleRow onClick={() => { const syms = [...new Set(boxes.flatMap(b => b.syms))]; openTilePopup({ title: `${s.short} 전체 · ${mLb}`, items: tileItems(syms), refresh: () => latest.current(syms) }); }}
                         hint={`${s.short} ${mLb} 종목을 타일로 보기 — 이름을 누르면 ${s.short} 탭`}
                         name={<span role="link" onClick={e => { e.stopPropagation(); onOpen(s.id); }} className="font-bold text-[13px] hover:underline" title={`${s.short} 탭으로 — 종목 카드 보기`}>{emoji} {s.short}</span>}   /* '국내/해외' 글자는 뺐다 — 위 단추가 알려 준다(사용자 2026-11-12) */
                         main={mkt === "US" ? ov : kr} other={mkt === "US" ? kr : ov} otherLb={mkt === "US" ? "국내" : "해외"} view={view} scale={1} total={mkt === "US" ? nOv : nKr} big />
              {allOpen && <div className="col-span-4 my-0.5 border-t border-gray-100" />}
                {/* 칸 줄은 증감률 큰 순(고른 쪽 기준, 값 없으면 뒤로)(사용자 2026-11-11 "증감순으로 소팅") */}
                {allOpen && [...boxes].sort((x, y) => shown(mkt === "US" ? y.ov : y.kr, view) - shown(mkt === "US" ? x.ov : x.kr, view)).map(b => {
                  const main = mkt === "US" ? b.ov : b.kr;
                  const tot = mkt === "US" ? b.syms.filter(isOverseasTicker).length : b.syms.filter(x => /\.(KS|KQ)$/.test(x)).length;
                  const allTot = mkt === "US" ? nOv : nKr;
                  return (
                    <SimpleRow key={b.lb}
                               onClick={() => openTilePopup({ title: `${s.short} · ${b.lb} · ${mLb}`, items: tileItems(b.syms), refresh: () => latest.current(b.syms) })}
                               hint={`${b.lb} ${mLb} 종목 ${mine(b.syms).length}개를 타일로 보기`}
                               name={<span className="text-[12.5px] font-medium">{b.lb}</span>}
                               main={main} other={mkt === "US" ? b.kr : b.ov} otherLb={mkt === "US" ? "국내" : "해외"} view={view}
                               total={tot} scale={allTot > 0 ? tot / allTot : 1} />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="px-1 text-[10.5px] text-gray-400">
        해외 = 해외 대장주 평균(미국·일본) · 국내 = 국내 종목 평균 · 업종 이름을 누르면 그 탭(카드) · 카드 순서 = {mkt === "US" ? "해외" : "국내"} 평균 큰 순(왼쪽 국내/해외 단추)
      </div>
    </div>
  );
}


/** 한 줄 — 이름 · 고른 쪽 평균(크게) · 장외 꼬리표 · (다른 쪽 평균, 작게) + 바로 아래 얇은 상승·하락 선(길이 = 업종 전체 대비 종목 수) */
function SimpleRow({ name, main, other, otherLb, scale, total, big, onClick, hint, view }: { name: React.ReactNode; main: RowAvg | null; other: RowAvg | null; otherLb: string; scale: number; total: number; big?: boolean; onClick?: () => void; hint?: string; view: PctView }) {
  // 회색 = 흐린 종목 + 값이 그대로(0%)인 종목(사용자 2026-11-12 "가격 변동이 없는 건 회색으로 통합")
  const up = main?.up ?? 0, dn = main?.dn ?? 0, dim = Math.max(0, total - up - dn);
  const tot = Math.max(1, up + dn + dim);
  // 네 칸(이름 · 증감률 · (해외/국내) · 상승·하락 선)을 부모 격자에 그대로 — 줄 전체를 누른다(사용자 2026-11-11 "클릭을 줄 전체에")
  const cell = `py-0.5 ${onClick ? "cursor-pointer" : ""}`;
  const title = `${hint ? hint + " — " : ""}상승 ${up} · 하락 ${dn}${dim ? ` · 회색(보합·장 안 열림·체결 없음) ${dim}` : ""}`;
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={e => { if (e.key === "Enter") onClick?.(); }} title={title}
         className="contents [&:hover>*]:bg-indigo-50/60">
      <span className={`${cell} min-w-0 truncate rounded-l pl-1 ${main ? tone(rowPick(main, view)) : "text-gray-700"}`}>{name}</span>
      {/* 정규장 중 = 정규장 % 크게. 장 밖(프리·애프터·데이) = 위에 정규장 % 작게, 아래에 그 구간 %(정규장 종가 대비) 크게
          (사용자 2026-11-11 "정규장 시간엔 정규장이 메인, 프리장엔 전날 정규장 위 작게·프리장 아래 메인, 애프터엔 오늘 정규장 위 작게·애프터 아래 메인") */}
      <span className={`${cell} text-right leading-tight`}>
        {!main ? <span className="text-gray-300 text-[12px]">—</span>
          : main.aft == null ? <b className={`tabular-nums ${tone(main.avg)} ${big ? "text-[14px]" : "text-[13px]"}`}>{fmt(main.avg)}</b>
          : (() => {
              // 장 밖 — 고른 값 크게, 나머지 둘은 위에 작게(사용자 2026-11-30 "정규·애프터·통합")
              const vals: Record<PctView, number> = { reg: main.avg, ext: main.aft, sum: rowPick(main, "sum") };
              const lb: Record<PctView, string> = { reg: "정규", ext: main.ses ?? "장외", sum: "통합" };
              // 줄 순서는 늘 정규 → 장외(데이·애프터·프리) → 통합(시간 순, 마지막이 합) — 고른 것만 크게(사용자 2026-11-30 "순서는 변경하지 않는게")
              return (<>
                {(["reg", "ext", "sum"] as const).map(k => k === view
                  ? <b key={k} className={`block tabular-nums leading-tight ${tone(vals[k])} ${big ? "text-[14px]" : "text-[13px]"}`} title={`${lb[k]}${k === "ext" ? " — 정규장 종가 대비 지금" : k === "sum" ? " — 전일 종가 대비 지금" : " — 전일 종가 대비"}`}>{fmt(vals[k])}</b>
                  : <span key={k} className={`block text-[9px] leading-[11px] tabular-nums opacity-70 whitespace-nowrap ${tone(vals[k])}`}>{lb[k]} {fmt(vals[k])}</span>)}
              </>);
            })()}
      </span>
      <span className={`${cell} text-[9.5px] text-gray-400 tabular-nums whitespace-nowrap`}>{other ? <>({otherLb} <span className={tone(rowPick(other, view))}>{fmt(rowPick(other, view))}</span>)</> : ""}</span>
      <span className={`${cell} rounded-r pr-1 min-w-0`}>
        {total > 0 ? (
          // 얇은 선 + 각 조각 위에 그 수(빨강 상승 · 파랑 하락 · 회색 흐림)(사용자 2026-11-12 "바를 얇게, 숫자를 바 위에, 3가지 색")
          <span className="flex min-w-0 tabular-nums font-bold leading-[11px]" style={{ width: `${Math.max(6, Math.min(1, scale) * 100)}%` }}>
            {([[up, "bg-rose-300", "text-rose-500"], [dn, "bg-blue-300", "text-blue-500"], [dim, "bg-gray-300", "text-gray-400"]] as const).map(([v, bg, tx], i) => v > 0 && (
              <span key={i} className="flex flex-col min-w-[1.3em] pr-px" style={{ width: `${(v / tot) * 100}%` }}>   {/* 작은 조각도 숫자가 겹치지 않게 최소 폭 */}
                <span className={`text-[9.5px] ${tx} whitespace-nowrap text-center`}>{v}</span>   {/* 숫자는 조각 가운데(사용자 2026-11-12) */}
                <span className={`${big ? "h-[4px]" : "h-[3px]"} ${bg} ${i === 0 ? "rounded-l-full" : ""} ${(i === 2 || (i === 1 && !dim) || (i === 0 && !dn && !dim)) ? "rounded-r-full" : ""}`} />
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </div>
  );
}
