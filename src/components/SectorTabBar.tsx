// 지수(업종) 페이지 안 탭 — 소부장·2차전지·조선·방산·원전·화장품 중 하나만 보여 준다(사용자 2026-11-03 "내부 탭으로").
//   PC·모바일이 같이 쓴다. 고른 탭은 이 기기에 기억(localStorage).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { setQnaSub } from "../lib/qna";
import { SECTOR_OVERVIEW_IDS, type DashboardSection } from "../lib/dashboardGroups";
import { avgMarketNow, isOverseasTicker, useAvgMarket, usePctView, pctViewNow, pickPct, comboPct, type PctView } from "../lib/avgMarket";
import { usePeriod, usePeriodVer, ensurePeriodBases, periodPctOf, periodWaiting } from "../lib/periodPct";
import { sobuSplitNow, useSobuSplit } from "../lib/sobuShow";
import { SECTOR_ETF_ROW } from "../lib/sectorEtfRows";
import { krPreNoTradeYet } from "../lib/format";
import { useSobuMarks, boxMarkKey } from "../lib/sobuMarks";

const KEY = "portfolio_sector_page_tab";
const OVERVIEW = "overview";
/** 하위 칸 하나를 탭으로 — id = 업종id#줄번호, 평균·정렬은 그 칸 종목만(사용자 2026-12-18 "sub섹션별로 보기하면 left에 sub섹션별로 각각") */
function subTabsOf(s: DashboardSection): DashboardSection[] {
  const labels = s.rowLabels ?? [];
  if (s.rows.length < 2) return [s];
  return s.rows.map((r, i) => {
    const lb = labels[i] ?? `${i + 1}`;
    return { ...s, id: `${s.id}#${i}`, short: lb, label: `${s.short ?? s.label} · ${lb}`, rows: [r], rowLabels: [lb], leadByRow: [s.leadByRow?.[i] ?? 1],
             etfs: (s.etfs ?? []).filter(e => SECTOR_ETF_ROW[e] === lb), parentShort: s.short ?? s.label };
  });
}
/** 하위 칸을 하나로 — 해외 대장주끼리·국내 종목끼리 모아 한 판(겹치는 종목은 한 번)(사용자 2026-12-18 "하나로 묶으면 본문은 각 종목을 하나로 합쳐서") */
function mergedOf(s: DashboardSection): DashboardSection {
  if (s.rows.length < 2) return s;
  const lead: string[] = [], kr: string[] = [];
  s.rows.forEach((r, i) => { const n = s.leadByRow?.[i] ?? 1; lead.push(...r.slice(0, n)); kr.push(...r.slice(n)); });
  const L = [...new Set(lead)], K = [...new Set(kr)].filter(x => !L.includes(x));
  return { ...s, rows: [[...L, ...K]], rowLabels: [s.short ?? s.label], leadByRow: [L.length] };
}
/** 체크한 칸이 든 탭 — 하위 칸 탭은 그 칸, 업종 탭은 하위 칸 중 하나라도(또는 묶어 보기 한 판을 체크) */
function tabMarked(s: DashboardSection, marks: Set<string>): boolean {
  if (!marks.size) return false;
  if (s.rows.some((r, i) => marks.has(boxMarkKey(s.rowLabels?.[i] ?? "", r)))) return true;
  const m = mergedOf(s);
  return m !== s && marks.has(boxMarkKey(m.rowLabels?.[0] ?? "", m.rows[0] ?? []));
}
/** 탭 목록 — 맨 앞 '한눈에'(옛 순환매 페이지, 평균은 순환매 줄 종목) + 업종(sobuGrid). split = 하위 칸마다 탭(기본 = 지금 고른 보기) */
export function sectorTabsOf(page: DashboardSection[], split: boolean = sobuSplitNow() === "sub"): DashboardSection[] {
  const rot = page.find(s => s.id === "rotflow");
  const ov = rot ? [{ ...rot, id: OVERVIEW, short: "한눈에", label: "🔄 한눈에" }] : [];
  const secs = page.filter(s => s.render === "sobuGrid");
  return [...ov, ...(split ? secs.flatMap(subTabsOf) : secs)];
}
/** 고른 탭에 보일 블록 — 하위 칸 탭이면 그 칸만, 묶어 보기면 하위 칸을 합친 한 판 */
export function sectionsForTab(page: DashboardSection[], tab: string): DashboardSection[] {
  if (tab === OVERVIEW) return page.filter(s => SECTOR_OVERVIEW_IDS.has(s.id));
  const [id, sub] = tab.split("#");
  const secs = page.filter(s => s.id === id);
  if (sobuSplitNow() === "merge") return secs.map(mergedOf);
  // 나눠 보기에서 하위 칸 탭을 고르면 그 칸을 맨 앞으로 — 다른 칸은 그대로 뒤에(사용자 2026-12-19 "sub를 없애지 말고 순서만 처음으로")
  const i = sub != null ? Number(sub) : -1;
  if (i > 0) return secs.map(s => {
    if (i >= s.rows.length) return s;
    const ord = [i, ...s.rows.map((_, k) => k).filter(k => k !== i)];
    return { ...s, rows: ord.map(k => s.rows[k]), rowLabels: s.rowLabels && ord.map(k => s.rowLabels![k]), leadByRow: s.leadByRow && ord.map(k => s.leadByRow![k]) };
  });
  return secs;
}
export function useSectorTab(sections: DashboardSection[]): [string, (id: string) => void] {
  useSobuSplit();   // 보기를 바꾸면 다시 그리기
  const [id, setId] = useState<string>(() => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } });
  // 보기를 바꿔도 같은 업종에 머문다 — 하위 칸 탭 ↔ 업종 탭
  const cur = sections.some(s => s.id === id) ? id
    : sections.find(s => s.id === id.split("#")[0])?.id ?? sections.find(s => s.id.startsWith(`${id}#`))?.id ?? sections[0]?.id ?? "";
  const set = (v: string) => {
    setId(v); try { localStorage.setItem(KEY, v); } catch { /* 저장 실패 — 이번만 */ }
  };
  // 본문 칸 이름을 누르면 왼쪽에서 같은 업종의 그 하위 칸 탭을 고른다(나눠 보기일 때만 — 하위 칸 탭이 있을 때)
  useEffect(() => {
    const on = (e: Event) => {
      const lb = (e as CustomEvent<string>).detail, parent = cur.split("#")[0];
      const hit = sections.find(s => s.id.startsWith(`${parent}#`) && s.rowLabels?.[0] === lb);
      if (hit) set(hit.id);
    };
    window.addEventListener("sobu-pick-sub", on);
    return () => window.removeEventListener("sobu-pick-sub", on);
  });
  return [cur, set];
}

// 업종 평균 — 국내 종목(.KS) 등락률 단순 평균, 흐린 종목(장 안 열림)은 빼고(다 흐리면 전부). 탭 아래 작게(사용자 2026-11-03)
//   aft = 정규장 마감 뒤(NXT 애프터) 등락률 평균 — 정규장 종가 대비 지금 값(사용자 2026-11-05 "정규장 이후 등락율 평균도"). 애프터 값 있는 종목만
export interface SectorStat { avg: number; up: number; down: number; aft?: number; aftN?: number; sum?: number }   // sum = 통합(정규+장외, 전일 종가 대비 지금)
/** 얇은 상승·하락 막대 + 조각 위 숫자(0 이면 그 조각 없음) — 업종 카드 막대와 같은 꼴 */
function UpDownBar({ up, down }: { up: number; down: number }) {
  const tot = Math.max(1, up + down);
  return (
    <span className="mt-0.5 flex w-full tabular-nums font-bold leading-[11px]">
      {([[up, "bg-rose-300", "text-rose-500"], [down, "bg-blue-300", "text-blue-500"]] as const).map(([v, bg, tx], i) => v > 0 && (
        <span key={i} className="flex flex-col min-w-[1.3em] px-px" style={{ width: `${(v / tot) * 100}%` }}>
          <span className={`text-[9.5px] ${tx} text-center`}>{v}</span>
          <span className={`h-[3px] ${bg} rounded-full`} />
        </span>
      ))}
    </span>
  );
}
export function sectorAvg(s: DashboardSection, pctOf: (sym: string) => number | null, dimOf?: (sym: string) => boolean, afterOf?: (sym: string) => { reg: number; aft: number } | null, freshOf?: (sym: string) => number | null | undefined): SectorStat | null {
  // 종목마다 (정규, 장외|null) 쌍 → 평균·통합·상승/하락 수(지금 고른 정규·장외·통합 기준)(사용자 2026-11-30)
  const view = pctViewNow();
  const stat = (pairs: { r: number; a: number | null }[]): SectorStat | null => {
    if (!pairs.length) return null;
    const as = pairs.flatMap(x => (x.a != null ? [x.a] : []));
    // 종목마다 값 — 장외 움직임이 없으면 정규장 등락(장외·통합 모두)(사용자 2026-11-23 "지금은 프리장 기준으로")
    const mv = (x: { r: number; a: number | null }) => (view === "reg" || x.a == null ? x.r : view === "ext" ? x.a : comboPct(x.r, x.a));
    const avg = pairs.reduce((t, x) => t + x.r, 0) / pairs.length;
    return { avg, up: pairs.filter(x => mv(x) > 0).length, down: pairs.filter(x => mv(x) < 0).length,
      ...(as.length ? { aft: as.reduce((t, v) => t + v, 0) / as.length, aftN: as.length, sum: pairs.reduce((t, x) => t + pickPct(x.r, x.a, "sum"), 0) / pairs.length } : {}) };
  };
  const aftOf = (e: { aft: number } | null | undefined) => (e && Number.isFinite(e.aft) && Math.abs(e.aft) >= 0.005 ? e.aft : null);   // 0 = 장외 체결 없음(값 없음)
  // 미국 모드 — 칸의 해외 대장주로(간밤·지금 미국장)(사용자 2026-11-05)
  if (avgMarketNow() === "US") {
    // 흐린(장 닫힌) 해외 종목은 뺀다 — 업종 한눈에 카드와 같은 기준. 일본 대장주(화낙·야스카와) 지난 등락이 섞여 로봇이 왼쪽에서만 1등이었다(사용자 2026-11-24 "left의 로봇은?")
    //   단 장 밖 움직임(프리·애프터)이 있는 종목은 흐림이어도 넣는다(정규장 등락 + 꼬리표)
    const us = s.rows.flat().filter(isOverseasTicker).filter(x => !dimOf?.(x) || !!afterOf?.(x));
    return stat(us.flatMap(x => { const e = afterOf?.(x) ?? null; const r = e?.reg ?? pctOf(x); return r != null && Number.isFinite(r) ? [{ r, a: aftOf(e) }] : []; }));
  }
  // 프리장(08:00~09:00)에 오늘 체결이 아직 없는 종목은 아예 뺀다 — 어제 애프터 % 가 순위를 끌고 간다(사용자 2026-12-22). 다 빠지면 값 없음
  const kr = s.rows.flat().filter(x => /\.KS$/.test(x)).filter(x => !freshOf || !krPreNoTradeYet(x, freshOf(x)));
  // 정규장 마감 뒤 — 평균은 정규장 등락률로, 애프터는 따로(사용자 2026-11-05 "정규장%(애프터%) 이렇게")
  const ra = afterOf ? kr.map(afterOf).filter((v): v is { reg: number; aft: number } => !!v && Number.isFinite(v.reg) && Number.isFinite(v.aft)) : [];
  if (ra.length) return stat(ra.map(v => ({ r: v.reg, a: aftOf(v) })));
  const live = kr.filter(x => !dimOf?.(x));
  const ps = (live.length ? live : kr).map(pctOf).filter((v): v is number => v != null && Number.isFinite(v));
  return stat(ps.map(r => ({ r, a: null })));
}

/** 1주·1달 업종 평균 — 칸 종목(국내 모드 .KS / 해외 모드 해외 대장주)의 '그때 종가 대비 지금' 단순 평균·오른/내린 수.
 *  흐림(장 마감)은 기간 수익률과 상관없어 안 뺀다. 칸 종목 중 기준가를 아직 받는 중이면 "wait"(사용자 2026-12-09 "left 도 정렬") */
function sectorPeriodAvg(s: DashboardSection, priceOf: (sym: string) => number | null | undefined): SectorStat | "wait" | null {
  const syms = [...new Set(s.rows.flat())].filter(avgMarketNow() === "US" ? isOverseasTicker : (x: string) => /\.KS$/.test(x));
  if (syms.some(periodWaiting)) return "wait";
  const ps = syms.map(x => periodPctOf(x, priceOf(x))).filter((v): v is number => v != null && Number.isFinite(v));
  if (!ps.length) return null;
  return { avg: ps.reduce((t, v) => t + v, 0) / ps.length, up: ps.filter(v => v > 0).length, down: ps.filter(v => v < 0).length };
}

/** 애프터 꼬리표 — 카드 오른쪽 위 배지와 같은 꼴(정규장 종가 대비 지금, 사용자 2026-11-05) */
export function AftPill({ v, n, label }: { v: number; n?: number; label?: string }) {
  return (
    <span className={`tabular-nums ml-1 font-bold text-white px-1 rounded ${v > 0 ? "bg-rose-600/60" : v < 0 ? "bg-blue-600/60" : "bg-gray-400/60"}`}
          title={`정규장 마감 뒤(${label ?? "애프터"}) 등락률 평균 — 정규장 종가 대비 지금 값${n ? `, ${n}종목` : ""}`}>
      {label && <span className="font-normal mr-0.5 opacity-90">{label}</span>}{v > 0 ? "+" : v < 0 ? "−" : ""}{Math.abs(v).toFixed(2)}%
    </span>
  );
}

/** 정규장 평균 + 장외 평균 — 업종 한눈에·타일과 같은 꼴(사용자 2026-11-12 "여기도 통일하자"):
 *  장외 값이 없으면 정규 % 하나, 있으면 '정규 x%' 작게 + 장외 % 크게(구간 이름은 마우스를 올리면).
 *  stacked = 위아래 두 줄(세로 탭), 아니면 한 줄(칸 머리). */
export function RegAftValue({ avg, aft, n, stacked, prefix, className = "", alignEnd, view, sum }: { avg: number; aft?: number | null; n?: number; stacked?: boolean; prefix?: string; className?: string; alignEnd?: boolean; view?: PctView; sum?: number | null }) {   // view = 정규·장외·통합 중 크게(없으면 장외, 예전 모양)   // alignEnd = 쌓을 때 오른쪽 맞춤(칸 머리)
  const tone = (v: number) => v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500";
  const f = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
  if (aft == null) return <span className={`tabular-nums ${tone(avg)} ${className}`}>{prefix ? `${prefix} ` : ""}{f(avg)}</span>;
  if (view && view !== "ext") {
    // 정규·통합을 크게 — 작은 줄은 다른 하나(정규 크게면 장외, 통합 크게면 정규)(사용자 2026-11-30)
    const big = view === "reg" ? avg : (sum ?? comboPct(avg, aft));
    const small = view === "reg" ? { lb: "장외", v: aft } : { lb: "정규", v: avg };
    return (
      <span className={`tabular-nums ${stacked ? `inline-flex flex-col ${alignEnd ? "items-end" : "items-center"} leading-tight` : ""} ${className}`}>
        {view === "sum" && <span className={`text-[9.5px] font-normal opacity-70 ${tone(small.v)} ${stacked ? "block" : "mr-1"}`}>{small.lb} {f(small.v)}</span>}
        <span className={tone(big)} title={view === "reg" ? "정규장 평균(전일 종가 대비)" : `통합 — 정규+장외, 전일 종가 대비 지금${n ? `, 장외 ${n}종목` : ""}`}>{prefix ? `${prefix} ` : ""}{f(big)}</span>
        {view === "reg" && <span className={`text-[9.5px] font-normal opacity-70 ${tone(small.v)} ${stacked ? "block" : "ml-1"}`}>{small.lb} {f(small.v)}</span>}   {/* 정규 크게면 장외는 아래(시간 순) */}
      </span>
    );
  }
  const reg = <span className={`text-[9.5px] font-normal opacity-70 ${tone(avg)} ${stacked ? "block" : "mr-1"}`} title="정규장 평균(전일 종가 대비)">정규 {f(avg)}</span>;
  return (
    <span className={`tabular-nums ${stacked ? `inline-flex flex-col ${alignEnd ? "items-end" : "items-center"} leading-tight` : ""} ${className}`}>
      {stacked ? reg : <>{prefix && <span className={tone(aft)}>{prefix} </span>}{reg}</>}
      <span className={tone(aft)} title={`정규장 마감 뒤(프리·애프터) 평균 — 정규장 종가 대비 지금${n ? `, ${n}종목` : ""}`}>{stacked && prefix ? `${prefix} ` : ""}{f(aft)}</span>
    </span>
  );
}

// 본문 칸 순위(나눠 보기) — 왼쪽 탭 순서를 SobuGrid 칸 이름에 붙인다
let boxRank = new Map<string, number>();
const brs = new Set<() => void>();
function publishBoxRank(m: Map<string, number>) {
  const same = m.size === boxRank.size && [...m].every(([k, v]) => boxRank.get(k) === v);
  if (same) return;
  boxRank = m; brs.forEach(f => f());
}
export function useBoxRank(): Map<string, number> {
  return useSyncExternalStore(cb => { brs.add(cb); return () => { brs.delete(cb); }; }, () => boxRank, () => boxRank);
}
/** 업종 탭 사이에 같은 꼴로 끼는 기준선(KODEX 200·코스닥150 등) — 같은 꼴·상승/하락 수, 맨 위 고정(사용자 2026-11-13) */
export interface TabExtra { id: string; label: string; pct: number | null; aft?: number | null; up: number; down: number; onClick: () => void; hint?: string }   // aft = 장 밖 움직임(있으면 정규 작게·이것 크게)

export function SectorTabBar({ sections, active, onChange, trailing, compact, avgOf, vertical, extras = [], priceOf }: {
  extras?: TabExtra[];
  sections: DashboardSection[]; active: string; onChange: (id: string) => void; trailing?: React.ReactNode; compact?: boolean;
  avgOf?: (s: DashboardSection) => SectorStat | null;
  vertical?: boolean;   // PC 왼쪽 세로 탭
  priceOf?: (sym: string) => number | null | undefined;   // 지금 가격 — 있으면 1주·1달 고를 때 탭 평균·정렬도 그 기간으로(사용자 2026-12-09)
}) {
  const view = usePctView();   // 정규·장외·통합 — 크게 보이는 값·순서(사용자 2026-11-30)
  const avgMkt = useAvgMarket();   // 한국/미국 전환에 다시 그리기(평균은 avgOf → sectorAvg 가 avgMarketNow 로 읽는다)
  // 가로 탭 줄 — 고른 탭이 화면 밖(값 순 정렬이라 뒤로 밀림)이면 보이게 가운데로 민다(사용자 2026-11-18 "현재 섹터가 화면에서 안 보여")
  const barRef = useRef<HTMLDivElement>(null);
  // 페이지가 열릴 때·고른 탭이 바뀔 때만 고른 탭을 따라간다(시세가 늦게 들어와 순서가 바뀌어도) — 손으로 만지면(터치·휠·끌기)
  //   그 뒤로는 안 따라간다. 계속 따라가면 다른 탭을 보려고 밀 때마다 고른 탭으로 끌려왔다(사용자 2026-11-19)
  const follow = useRef<{ id: string; on: boolean }>({ id: "", on: false });
  // 해외/국내를 바꿔도 순서가 통째로 바뀌니 다시 따라간다(사용자 2026-11-19 "해외/국내일 때는 가야지")
  if (follow.current.id !== `${active}|${avgMkt}`) follow.current = { id: `${active}|${avgMkt}`, on: true };
  useEffect(() => {
    if (!follow.current.on) return;
    const bar = barRef.current, el = bar?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(active)}"]`);
    if (!bar || !el) return;
    // PC 세로 탭 — 스크롤은 감싼 aside 가 한다. 고른 탭이 그 안에서 안 보이면 가운데로(사용자 2026-12-07 "현재 선택이 화면에 유지")
    if (vertical) {
      const box = bar.parentElement;
      if (!box || box.scrollHeight <= box.clientHeight) return;
      const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
      if (r.top >= b.top && r.bottom <= b.bottom) return;
      box.scrollTo({ top: box.scrollTop + (r.top - b.top) - (b.height - r.height) / 2, behavior: "smooth" });
      return;
    }
    if (el.offsetLeft >= bar.scrollLeft && el.offsetLeft + el.offsetWidth <= bar.scrollLeft + bar.clientWidth) return;   // 이미 보이면 그대로
    const left = el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2;   // 줄이 relative 라 offsetLeft 는 줄 기준
    bar.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  });
  const stopFollow = () => { follow.current.on = false; };
  // 탭마다 평균은 한 번만 — 정렬과 그리기에서 두 번 계산하던 것(무거움 실측, 2026-11-13)
  // 1주·1달 — 고른 칸 먼저, 나머지 칸 종목 기준가를 뒤에서 받는다(하루 기억, 1주·1달 같은 1콜). 다 받은 칸부터 기간 평균으로 바뀌고 받는 중인 칸은 '…'·맨 아래
  const period = usePeriod(); usePeriodVer();
  const marks = useSobuMarks();   // 카드 체크 종목이 든 탭 = 노란 바탕(사용자 2026-12-23)
  const perOn = !!priceOf && period !== "day";
  const allKey = perOn ? [...sections].sort((a, b) => Number(b.id === active) - Number(a.id === active)).flatMap(x => x.rows.flat()).join(",") : "";
  useEffect(() => { if (allKey) ensurePeriodBases([...new Set(allKey.split(","))]); }, [allKey]);
  const waiting = new Set<string>();
  const stats = new Map(sections.map(x => {
    if (!perOn) return [x.id, avgOf?.(x) ?? null];
    const v = sectorPeriodAvg(x, priceOf!);
    if (v === "wait") { waiting.add(x.id); return [x.id, null]; }
    return [x.id, v];
  }));
  const order = new Map<string, number>();
  // 본문 칸 이름 옆 순위(사용자 2026-12-19 "여기도 숫자") — 고른 업종의 하위 칸 탭 순위를 칸 이름으로 알린다(그린 뒤)
  useEffect(() => {
    const parent = active.split("#")[0];
    const m = new Map<string, number>();
    for (const x of sections) if (x.id.startsWith(`${parent}#`) && order.has(x.id) && x.rowLabels?.[0]) m.set(x.rowLabels[0], order.get(x.id)!);
    publishBoxRank(m);
  });
  // 게시판 — 지금 고른 업종을 페이지 이름에 덧붙인다(나눠·묶어 보기와 무관하게 업종 단위)
  const qCur = sections.find(x => x.id === active);
  const qKey = active.split("#")[0], qLabel = qCur ? (qCur.parentShort ?? qCur.short) : "";
  useEffect(() => { setQnaSub(qLabel ? { key: qKey, label: qLabel } : null); }, [qKey, qLabel]);
  useEffect(() => () => setQnaSub(null), []);
  return (
    <div ref={barRef} onTouchStart={stopFollow} onWheel={stopFollow} onPointerDown={stopFollow} className={vertical ? "flex flex-col gap-1" : `relative flex items-center gap-1 overflow-x-auto ${compact ? "pb-0.5" : ""}`}>
      {/* 업종 탭은 평균 등락률 높은 순(사용자 2026-11-03) — '한눈에' 는 맨 앞 고정, 값 없는 탭은 뒤로 */}
      {(() => {
        order.clear();
        const st = new Map(sections.map(x => { const v = stats.get(x.id); return [x.id, v ? pickPct(v.avg, v.aft, view) : null]; }));   // 크게 보이는 값(장외 있으면 고른 기준) 순
        type Item = { kind: "sec"; s: DashboardSection; v: number | null } | { kind: "ext"; e: TabExtra; v: number | null };
        const items: Item[] = [...sections.map(s => ({ kind: "sec" as const, s, v: st.get(s.id) ?? null })), ...extras.map(e => ({ kind: "ext" as const, e, v: e.pct == null ? null : pickPct(e.pct, e.aft, view) }))];
        // 기준선(extras)은 맨 위 고정 — 정렬에 안 섞는다(사용자 2026-11-13 "sort 는 그대로 두고"). 그다음 한눈에, 나머지는 값 순
        const rank = (i: Item) => i.kind === "ext" ? 0 : i.s.id === OVERVIEW ? 1 : 2;
        const out = items.sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? 0 : (b.v ?? -Infinity) - (a.v ?? -Infinity)));
        // 순위 번호 — 업종 탭만(기준선·한눈에 제외) 지금 정렬 순서대로 1, 2, 3…(사용자 2026-11-18 "순서를 모르겠는데 1.반도체 처럼")
        let k = 0; for (const it of out) if (rank(it) === 2 && it.kind === "sec") order.set(it.s.id, ++k);
        return out;
      })().map(it => it.kind === "ext" ? (() => {
        const e = it.e;
        const updown = vertical
          ? <UpDownBar up={e.up} down={e.down} />
          : <span className={`tabular-nums font-normal whitespace-nowrap ${compact ? "text-[9.5px]" : "text-[10px]"}`}><span className="text-rose-600">▲{e.up}</span> <span className="text-blue-600">▼{e.down}</span></span>;
        return (
          <button key={e.id} onClick={e.onClick} title={e.hint}
                  className={`shrink-0 inline-flex flex-col items-center leading-tight rounded-xl border border-dashed border-gray-400 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold ${vertical ? "text-center w-full px-1.5 py-1 text-[13px]" : compact ? "px-2 py-0.5 text-[12px]" : "px-3 py-1 text-sm"}`}>
            <span>{e.label}</span>   {/* 아이콘 뺐다(사용자 2026-11-25) */}
            {vertical
              ? <span className="flex items-end gap-1.5 w-full">{e.pct != null && <RegAftValue avg={e.pct} aft={e.aft} view={view} stacked className="whitespace-nowrap text-[12px]" />}{e.up + e.down > 0 && <span className="flex-1 min-w-0">{updown}</span>}</span>
              : <>{e.pct != null && <RegAftValue avg={e.pct} aft={e.aft} view={view} stacked className={`whitespace-nowrap ${compact ? "text-[10px]" : "text-[11px]"}`} />}{e.up + e.down > 0 && updown}</>}
          </button>
        );
      })() : (() => { const s = it.s;
        const on = s.id === active;
        const st = stats.get(s.id);
        const avg = st?.avg ?? null;
        return (
          <button key={s.id} data-tab-id={s.id} onClick={() => onChange(s.id)} title="국내 종목 평균 등락률·오른/내린 종목 수(흐린 종목 제외)"
                  className={`relative shrink-0 inline-flex flex-col ${vertical ? "items-center text-center w-full px-1.5 py-1" : "items-center"} leading-tight rounded-xl border ${vertical ? "text-[13px]" : compact ? "px-2 py-0.5 text-[12px]" : "px-3 py-1 text-sm"} font-bold transition
                              ${on ? "bg-indigo-50 text-indigo-900 border-indigo-600 ring-2 ring-indigo-600" : tabMarked(s, marks) ? "bg-yellow-50 text-gray-700 border-yellow-300 hover:bg-yellow-100" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}>
            {/* 순위 = 왼쪽 위 책갈피(사용자 2026-12-19 "순서 숫자 넣자 · left 에는 종목명 말고 책갈피로") */}
            {vertical && order.has(s.id) && <span className={`absolute -top-1.5 -left-1 z-10 px-1 rounded text-[9.5px] font-bold tabular-nums leading-[13px] ${on ? "bg-indigo-200 text-indigo-700" : "bg-gray-200 text-gray-500"}`}>{order.get(s.id)}</span>}
            {/* 세로 탭 = 이름 오른쪽에 % · 아래 얇은 상승·하락 막대(사용자 2026-11-25 "% 오른쪽에") */}
            {/* 한 줄 = 이름(위) · 아래 %(왼쪽) + 상승·하락 막대(오른쪽)(사용자 2026-11-25 "% 오른쪽에" → "상승 하락을 오른쪽에") — 긴 이름이 잘려 이름은 위 줄 그대로 */}
            {vertical ? (
              <span className="flex flex-col w-full">
                {s.parentShort && <span className="text-[9.5px] font-normal text-gray-400 truncate">{s.parentShort}</span>}   {/* 하위 칸 탭 — 어느 업종인지 */}
                <span className="flex items-center justify-center gap-1 w-full">   
                  <span className="truncate min-w-0">{s.short}</span>
                </span>
                <span className="flex items-end gap-1.5 w-full">
                  {avg != null && <RegAftValue avg={avg} aft={st?.aft} n={st?.aftN} sum={st?.sum} view={view} stacked className="whitespace-nowrap text-[12px]" />}
                  {waiting.has(s.id) && <span className="text-[12px] text-gray-400" title="1주·1달 기준가 받는 중">…</span>}
                  {st && st.up + st.down > 0 && <span className="flex-1 min-w-0"><UpDownBar up={st.up} down={st.down} /></span>}
                </span>
              </span>
            ) : (<>
              {s.parentShort && <span className="text-[9px] font-normal text-gray-400">{s.parentShort}</span>}
              <span className="inline-flex items-center gap-1">{order.has(s.id) && <span className="text-[10px] font-normal text-gray-400 tabular-nums">{order.get(s.id)}.</span>}{s.short}</span>
              {avg != null && <RegAftValue avg={avg} aft={st?.aft} n={st?.aftN} sum={st?.sum} view={view} stacked className={`whitespace-nowrap ${compact ? "text-[10px]" : "text-[11px]"}`} />}
              {waiting.has(s.id) && <span className={`text-gray-400 ${compact ? "text-[10px]" : "text-[11px]"}`} title="1주·1달 기준가 받는 중">…</span>}
              {st && <span className={`tabular-nums font-normal whitespace-nowrap ${compact ? "text-[9.5px]" : "text-[10px]"} text-gray-500`}>
                <span className="text-rose-600">▲{st.up}</span> <span className="text-blue-600">▼{st.down}</span>
              </span>}
            </>)}
          </button>
        );
      })())}
      {trailing && <span className="ml-2 shrink-0">{trailing}</span>}
    </div>
  );
}
