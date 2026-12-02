// 타일 보기 — 작은 칸에 로고·이름·등락률·값·시총(kospimap 증시 전광판처럼). 히트맵 탭·그룹 히트맵 팝업·업종 칸 팝업이 **한 벌**을 쓴다
//   (사용자 2026-11-10 "그룹의 히트맵도 타일 보기를 기본으로", "기판을 클릭하면 관련 종목만 히트맵의 타일 보기로").
//   맨 위 = 오른·내린 종목 수 막대 + [시총순 | 등락순]. 누르면 국내는 종목정보, 해외는 토스.
import { useMemo, useState, type ReactNode } from "react";
import { heatmapLogoUrl } from "../lib/api";
import { openStockInfo } from "../lib/tickPopup";
import { openTossStock } from "../lib/toss";
import { canForeignInfo, openForeignStockInfo } from "../lib/foreignInfo";
import { pickPct, comboPct, type PctView } from "../lib/avgMarket";

export interface Tile {
  code: string; name: string;
  pct: number | null;          // 등락률(%) — 모르면 null
  price?: number | null;       // 현재가(국내 원·해외 달러)
  yen?: boolean;               // 일본 종목 — 엔(¥)으로 표시
  kr: boolean;                 // 국내 종목인가(값·시총 단위, 누르면 종목정보)
  cap?: number;                // 시총(국내 원 · 해외 달러)
  logoid?: string;             // TradingView 로고
  dim?: boolean;               // 흐림(장 안 열림·체결 멈춤)
  ext?: number | null;         // 정규장 뒤(프리·애프터·NXT) 정규장 종가 대비 % — 있으면 등락률 아래 꼬리표
  extLabel?: string;           // 그 구간 이름(애프터·프리·데이…)
  vol?: number;                // 오늘 거래량(주)
  amt?: number;                // 오늘 거래대금(국내 원 · 해외 달러)
  lead?: boolean;              // 해외 대장주 — 따로 묶고 보라 테두리(업종 카드와 같은 표시, 사용자 2026-11-10 "해외는 별도로, 테두리")
}

const capText = (v: number | undefined, kr: boolean) => !v ? "" : kr
  ? (v >= 1e12 ? `${(v / 1e12).toFixed(v >= 1e14 ? 0 : 1)}조` : `${Math.round(v / 1e8).toLocaleString()}억`)
  : (v >= 1e12 ? `$${(v / 1e12).toFixed(1)}T` : `$${Math.round(v / 1e9)}B`);

const volText = (v?: number) => !v ? "" : v >= 1e8 ? `${(v / 1e8).toFixed(1)}억주` : v >= 1e4 ? `${Math.round(v / 1e4).toLocaleString()}만주` : `${Math.round(v).toLocaleString()}주`;
const amtText = (v: number | undefined, kr: boolean) => !v ? "" : kr
  ? (v >= 1e12 ? `${(v / 1e12).toFixed(1)}조` : `${Math.round(v / 1e8).toLocaleString()}억`)
  : (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${Math.round(v / 1e6)}M`);
/** 타일 누름 기본 — 국내 = 종목정보, 미국·일본 = 해외 종목정보 창(사용자 2026-11-27), 그 밖 = 토스·야후 */
const openTileDefault = (t: Tile) => (t.kr ? openStockInfo(t.code, t.name) : canForeignInfo(t.code) ? openForeignStockInfo(t.code, t.name) : openTossStock(t.code));
export type TileSort = "cap" | "pct";
/** 크게 보이는 값 — 장외(프리·애프터) 값이 있으면 그것(업종 한눈에 줄과 같은 규칙) */
// ext 0 = 장외(애프터)에서 안 움직였다 → '정규' 뱃지 위 + 아래 '변동 없음'(사용자 2026-11-27 "정규가를 동일하게 뱃지로 올리고 애프터에 변동없음")
const extOf = (t: Tile) => t.ext ?? null;
// view = 정규·장외·통합 중 크게(업종 한눈에 팝업만 넘긴다, 사용자 2026-11-30). 없으면 장외(예전 모양)
const shownPct = (t: Tile, view: PctView = "ext") => (t.pct == null ? extOf(t) : pickPct(t.pct, extOf(t), view));
/** 시총순 | 등락순 단추 — HeatTiles 안쪽 또는 팝업 머리에서 같은 모양으로 */
export function TileSortToggle({ sort, onSort }: { sort: TileSort; onSort: (s: TileSort) => void }) {
  return (
    <span className="inline-flex rounded border border-gray-300 overflow-hidden text-[11px] font-bold">
      {(["cap", "pct"] as const).map(k => (
        <button key={k} onClick={() => onSort(k)} className={`px-2 py-0.5 ${sort === k ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{k === "cap" ? "시총순" : "등락순"}</button>
      ))}
    </span>
  );
}

export function HeatTiles({ tiles, limit, cols = "grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10", onOpen, sort: props_sort, view = "ext", leadFirst = true, blocks = false }: {
  leadFirst?: boolean;         // 해외(대장주) 묶음을 먼저 — false 면 국내 먼저(그룹 히트맵 해외/국내 단추)
  blocks?: boolean;            // 업종 탭처럼 묶음 상자(먼저 보이는 쪽 노란 배경), 해외 보라 테두리 없음, 등락순일 때만 나눔(그룹 히트맵, 사용자 2026-12-02)
  view?: PctView;              // 정규·장외·통합 중 크게·정렬(업종 한눈에 팝업)
  tiles: Tile[];
  limit?: number;              // 많을 때 앞에서부터만(내려가면 더 — 부모가 늘린다)
  cols?: string;
  onOpen?: (t: Tile) => void;  // 기본 = 국내 종목정보 · 해외 토스
  sort?: TileSort;             // 바깥(팝업 머리)에서 정렬 단추를 들 때 — 주면 안쪽 단추를 숨긴다(사용자 2026-11-10 "시총순 등락순은 위로")
}) {
  const [sortIn, setSort] = useState<TileSort>("pct")   // 등락순 기본(사용자 2026-11-12);
  const outer = props_sort !== undefined;
  const sort = props_sort ?? sortIn;
  const sorted = useMemo(() => [...tiles].sort((a, b) => sort === "cap" ? (b.cap ?? 0) - (a.cap ?? 0) : (shownPct(b, view) ?? -1e9) - (shownPct(a, view) ?? -1e9)), [tiles, sort, view]);
  const hasLead = tiles.some(t => t.lead);
  // 오른·내린 종목 수 막대 — 해외 대장주가 섞이면 해외·국내 따로(사용자 2026-11-10 "상승 하락도 해외 국내 따로")
  //   길이 = 많은 쪽 종목 수를 100% 로(해외 1 · 국내 15 면 해외 막대는 1/15)(사용자 2026-11-10)
  const bar = (ts: Tile[], label?: string, tone = "text-gray-600", scale = 1) => {
    // 흐린 종목은 회색으로만 센다 — 업종 표 막대와 같은 기준(사용자 2026-11-12 "색이 안 맞는데")
    const live = ts.filter(t => !t.dim);
    // 장 밖(프리·애프터·데이) 움직임(ext)이 있으면 그것으로 센다 — 타일 큰 숫자와 같은 기준(사용자 2026-11-23 "다 정규장 기준 같은데")
    const mv = (t: (typeof live)[number]) => (view === "ext" ? (t.ext != null && Math.abs(t.ext) >= 0.005 ? t.ext : (t.pct ?? 0)) : (shownPct(t, view) ?? 0));   // 고른 기준(정규·통합)이면 그 값으로   // 장 밖 움직임 없으면 정규장 등락(타일 색과 같게)
    const up = live.filter(t => mv(t) > 0).length, dn = live.filter(t => mv(t) < 0).length, fl = ts.length - up - dn, tot = Math.max(1, ts.length);
    return (
      <div className="flex items-center gap-2 text-[12px] font-bold tabular-nums">
        {/* 이름·▲ 칸 폭 고정 — 해외·국내 막대 시작점을 맞춘다(사용자 2026-11-10) */}
        {label && <span className={`shrink-0 w-[3.4em] text-[11px] ${tone}`}>{label} {ts.length}</span>}
        <span className="shrink-0 w-[2.8em] text-rose-600">{up > 0 ? `▲ ${up}` : ""}</span>
        <div className="flex-1 min-w-0 flex items-center gap-2">
        <div className="h-2 rounded-full overflow-hidden flex bg-gray-200" style={{ width: `${Math.max(3, scale * 100)}%` }} title={`오른 종목 ${up} · 그대로 ${fl} · 내린 종목 ${dn}`}>
          <div className="bg-rose-300" style={{ width: `${(up / tot) * 100}%` }} />
          <div className="bg-gray-200" style={{ width: `${(fl / tot) * 100}%` }} />
          <div className="bg-blue-300" style={{ width: `${(dn / tot) * 100}%` }} />
        </div>
        {dn > 0 && <span className="shrink-0 text-blue-600">▼ {dn}</span>}
        </div>
      </div>
    );
  };
  const open = onOpen ?? openTileDefault;
  const tile = (t: Tile) => <TileCard key={t.code} t={t} onOpen={open} view={view} noRing={blocks} />;

  return (
    <div>
      {(!hasLead || !outer) && (
        <div className="flex items-center gap-2 mb-1.5">
          <div className="flex-1 min-w-0">{!hasLead && bar(tiles)}</div>
          {!outer && <TileSortToggle sort={sort} onSort={setSort} />}
        </div>
      )}
      {(() => {
        // blocks 면 시총순은 한 판(해외·국내 섞어 시총 큰 순) — 나누기는 등락순일 때만(사용자 2026-12-02)
        const leads = blocks && sort === "cap" ? [] : sorted.filter(t => t.lead), rest = blocks && sort === "cap" ? sorted : sorted.filter(t => !t.lead);
        const grid = (ts: Tile[]) => (
          <div className={`grid ${cols} ${ts.some(t => t.ext != null) ? "gap-x-1.5 gap-y-3 pt-1.5" : "gap-1.5"}`}>
            {ts.slice(0, limit ?? ts.length).map(tile)}
          </div>
        );
        if (!leads.length) return grid(rest);
        const mx = Math.max(leads.length, rest.length);
        const ov = <div className="mb-1">{bar(leads, "해외", "text-violet-700", leads.length / mx)}</div>;
        const kr = rest.length > 0 ? <div className="mb-1">{bar(rest, "국내", "text-gray-600", rest.length / mx)}</div> : null;
        if (blocks) {
          // 업종 탭 묶음 상자와 같은 꼴 — 먼저 보이는 쪽 노란 배경·흰 테두리(사용자 2026-12-02 "해외먼저일 때 업종처럼 배경을 노랗게, 국내도")
          const box = (first: boolean, head: ReactNode, ts: Tile[]) => (
            <div className={`p-1.5 rounded-xl border pg-mktgroup ${first ? "bg-yellow-50 border-white" : "bg-white border-white"}`}>{head}{grid(ts)}</div>
          );
          const a = leadFirst ? [ov, leads] as const : [kr, rest] as const, b = leadFirst ? [kr, rest] as const : [ov, leads] as const;
          return (<div className="space-y-2">
            {a[1].length > 0 && box(true, a[0], a[1])}
            {b[1].length > 0 && box(a[1].length === 0, b[0], b[1])}
          </div>);
        }
        return leadFirst ? (<>
          {ov}{grid(leads)}
          {kr && <div className="mt-2.5">{kr}{grid(rest)}</div>}
        </>) : (<>
          {kr && <>{kr}{grid(rest)}</>}
          <div className={kr ? "mt-2.5" : ""}>{ov}{grid(leads)}</div>
        </>);
      })()}
    </div>
  );
}

/** 타일 한 장 — 판(HeatTiles) 밖에서도 같은 모양으로(최신공시 왼쪽 등, 사용자 2026-11-10 "여기도 종목 카드 말고 타일로") */
export function TileCard({ t, onOpen, className = "", view = "ext", noRing = false }: { t: Tile; onOpen?: (t: Tile) => void; className?: string; view?: PctView; noRing?: boolean }) {
  const open = onOpen ?? openTileDefault;

    // 장외(프리·애프터·NXT)면 업종 한눈에처럼 — 위에 '정규 x%' 작게, 아래 그 구간 % 크게(사용자 2026-11-12 "정규장에 배경을… 이렇게 하던지")
    const ext = extOf(t), pct = shownPct(t, view), reg = ext != null ? t.pct : null, flat = ext != null && Math.abs(ext) < 0.005;
    const tone = (v: number | null) => v == null ? "text-gray-300" : v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500";
    const f = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
    const bg = pct == null ? "bg-gray-50 border-gray-200" : pct >= 3 ? "bg-rose-100 border-rose-300" : pct > 0 ? "bg-rose-50 border-rose-200" : pct <= -3 ? "bg-blue-100 border-blue-300" : pct < 0 ? "bg-blue-50 border-blue-200" : "bg-gray-50 border-gray-200";
    return (
      <button type="button" title={`${t.name}${reg != null ? ` 정규 ${f(reg)} · ${t.extLabel ?? "애프터"} ${flat ? "변동 없음" : `${f(ext!)}(정규장 종가 대비)`}` : pct != null ? ` ${f(pct)}` : ""} · 누르면 종목정보`}
              onClick={() => open(t)}
              className={`${className} pg-card relative text-left rounded-md border px-1.5 py-1 hover:brightness-95 ${bg} ${t.lead && !noRing ? "ring-2 ring-violet-400 ring-inset" : ""} ${t.dim ? "opacity-50" : ""}`}>
        {/* 3줄 — ① 로고·이름 · 시총 ② 현재가 · 큰 %(고른 기준, 기본 통합) ③ 나머지 둘(정규·장외) 작게 한 줄(사용자 2026-12-02 "공간을 잘 구성", "현재 금액과 통합% 크기를 키우고") */}
        <div className="flex items-center gap-1 min-w-0">
          {t.logoid && <img src={heatmapLogoUrl(t.logoid)} alt="" loading="lazy" className="w-4 h-4 rounded-full bg-white object-contain shrink-0" />}
          <b className={`truncate text-[12px] ${pct == null || pct === 0 ? "text-gray-900" : tone(pct)}`}>{t.name}</b>   {/* 이름 색 = 큰 %(기본 통합)와 같게(사용자 2026-12-02) */}
          {t.cap ? <span className="shrink-0 text-[10px] text-gray-400 tabular-nums">({capText(t.cap, t.kr)})</span> : null}   {/* 시총은 이름 옆 괄호로(사용자 2026-12-02) */}
        </div>
        <div className="flex items-baseline justify-between gap-1 tabular-nums leading-tight mt-0.5">
          <span className="text-[13px] font-semibold text-gray-800 truncate">{t.price == null || !(t.price > 0) ? "" : t.kr ? t.price.toLocaleString() : t.yen ? `¥${Math.round(t.price).toLocaleString()}` : `$${t.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}</span>
          <span className={`shrink-0 text-[15px] font-bold ${tone(pct)}`}>{pct == null ? "—" : f(pct)}</span>
        </div>
        {(t.vol || t.amt) ? (
          <div className="flex items-baseline justify-between gap-1 text-[10px] text-gray-500 tabular-nums leading-tight">
            {/* 거래량 = 몇 주 / 금액(사용자 2026-12-02 "거래량은 몇주/금액") */}
            <span>거래 {volText(t.vol)}</span><span>{amtText(t.amt, t.kr)}</span>
          </div>
        ) : null}
        {/* 정규·장외는 카드 위 책갈피로(보유 카드 노란 마감 꼬리표와 같은 모양, 사용자 2026-12-02 "정규와 데이는 책갈피로") — 크게 보인 것은 뺀다 */}
        {reg != null && (
          <span className="absolute -top-2 right-1 z-10 px-1 rounded border bg-yellow-50 border-yellow-400/60 text-[9.5px] font-bold leading-tight tabular-nums whitespace-nowrap">
            {(["reg", "ext", "sum"] as const).filter(k => k !== view).map(k => {
              const v = k === "reg" ? reg : k === "ext" ? ext! : comboPct(reg, ext!);
              const lab = k === "reg" ? "정규" : k === "ext" ? (t.extLabel ?? "애프터") : "통합";
              if (k === "ext") return flat
                ? <span key={k} className="ml-1 text-gray-500 font-medium">{lab} 변동 없음</span>
                : <span key={k} className={`ml-1 px-0.5 rounded text-white ${v > 0 ? "bg-rose-600/60" : "bg-blue-600/60"}`}>{lab} {f(v)}</span>;
              return <span key={k} className={tone(v)}>{lab} {f(v)}</span>;
            })}
          </span>
        )}
      </button>
    );
  }
