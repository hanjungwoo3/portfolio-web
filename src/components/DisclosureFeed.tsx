// 📋 최신공시 — 종목찾기 메뉴 컨센서스 바로 아래 페이지. 보유 국내 종목의 공시를 한 곳에서(종목별로 들어가 보지 않게, 사용자 요청 2026-10-28).
//   출처 = DART 오늘의 공시(유가·코스닥, lib/dartDisclosures) — 날짜 하나씩(기본 오늘, ◀ ▶). 사용자 결정 "오늘의 공시로 바꿔서 이것만".
//   종목 수와 무관하게 하루 몇 콜(예전 네이버 종목별 1콜씩보다 가볍다). 오늘은 10분마다, 지난 날짜는 한 번만.
//   회사명 → 종목코드는 크롤러의 KIND 상장사 표(없으면 보유 종목 이름으로 맞춤). 검색·그룹·종류·'중요만'(lib/disclosureFilter).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchTossPrices, fetchHeatmapForTickers } from "../lib/api";
import { fetchDartDayPreferServer, fetchDartCounts, fetchDartBody, loadListedCorps, normCorp, type DartRow } from "../lib/dartDisclosures";
import { TileCard } from "./HeatTiles";
import { classifyDisclosure, DISC_CATS, DISC_CAT_TONE, DEFAULT_DISC_CATS, loadDiscCats, saveDiscCats, type DiscCat } from "../lib/disclosureFilter";
import { openGoogleAiLater, discAiQuery } from "../lib/googleAi";
import type { ConsensusItem } from "./ConsensusTab";
import { useNarrow } from "../lib/useNarrow";
import { openStockInfo } from "../lib/tickPopup";

type Row = DartRow & { code?: string; name: string; groups: string[]; held: boolean; cat: DiscCat; noise: boolean; corrected: boolean };
const NEW_MIN = 60;
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (ymd: string, d: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);

// 왼쪽 시세 카드 — components/QuoteCard(히트맵 카드 보기와 한 벌)

// 종목 묶음 — 마지막 공시가 늦은 종목 먼저, 종목 안은 시간 역순
function byStock(rows: Row[]): { key: string; code?: string; name: string; groups: string[]; rows: Row[] }[] {
  const m = new Map<string, { key: string; code?: string; name: string; groups: string[]; rows: Row[] }>();
  for (const r of rows) {
    const key = r.code ?? r.corp;
    const g = m.get(key) ?? { key, code: r.code, name: r.name, groups: r.groups, rows: [] }; m.set(key, g);
    g.rows.push(r);
  }
  return [...m.values()];
}

// 정렬 — 최신(공시 시각) / 시총 / 거래대금 / 등락률(사용자 2026-12-21). 고른 값은 기억
type DiscSort = "time" | "cap" | "value" | "pct";
const DISC_SORTS: [DiscSort, string][] = [["time", "최신"], ["cap", "시총"], ["value", "거래대금"], ["pct", "등락률"]];
const DISC_SORT_KEY = "disc_feed_sort";
function loadDiscSort(): DiscSort {
  try { const v = localStorage.getItem(DISC_SORT_KEY); if (v && DISC_SORTS.some(([k]) => k === v)) return v as DiscSort; } catch { /* 없음 */ }
  return "time";
}

// onSelectGroup — 그룹 단추를 뺀 뒤로 안 쓴다(부르는 쪽 호환으로 남김, 사용자 2026-11-10)
export function DisclosureFeed({ items }: { items: ConsensusItem[]; onSelectGroup?: (g: string) => void }) {
  const today = kstToday();
  const [day, setDay] = useState(today);   // 기본 = 오늘(사용자 요청 2026-10-28)
  const isToday = day === today;
  const minDay = shiftDay(today, -40);   // 서버(크롤러)가 최근 40일만 보관 — 그 앞은 고를 수 없게
  // 0건 날(주말·휴장일)은 ◀ ▶ 로 건너뛴다 — 서버 날짜 목록의 건수, 없으면 토·일만(사용자 요청 2026-10-28)
  const { data: counts = {} } = useQuery({ queryKey: ["dart-counts"], queryFn: fetchDartCounts, staleTime: 10 * 60_000 });
  const emptyDay = (d: string) => d !== today && (d in counts ? counts[d] === 0 : [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
  const step = (from: string, dir: -1 | 1) => {
    let d = shiftDay(from, dir);
    while (d > minDay && d < today && emptyDay(d)) d = shiftDay(d, dir);
    return d < minDay ? minDay : d > today ? today : d;
  };
  const { data: dartDay, isLoading, isFetching, error, dataUpdatedAt, refetch } = useQuery({
    queryKey: ["dart-day", day], queryFn: () => fetchDartDayPreferServer(day),
    staleTime: isToday ? 5 * 60_000 : Infinity, refetchInterval: isToday ? 10 * 60_000 : false, refetchOnWindowFocus: false,
    retry: 1,   // 실패하면 길게 붙잡지 말고 바로 이유를 보여 준다(프록시마다 돌고 3번 재시도하면 몇 분 '불러오는 중'이었다)
  });
  const dart = dartDay?.rows ?? [];
  // 상장사 표는 직접 받을 때만 필요(서버 파일엔 종목코드가 이미 있다)
  const { data: corps } = useQuery({ queryKey: ["listed-corps"], queryFn: loadListedCorps, staleTime: 12 * 3600_000, retry: 1, enabled: dartDay?.source === "live" });
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [cats, setCatsRaw] = useState<Set<DiscCat>>(loadDiscCats);   // 기본 = 중요한 종류만, 바꾸면 기억
  const setCats = (next: Set<DiscCat> | ((p: Set<DiscCat>) => Set<DiscCat>)) =>
    setCatsRaw(prev => { const n = typeof next === "function" ? next(prev) : next; saveDiscCats(n); return n; });
  const [importantOnly, setImportantOnly] = useState(true);
  const [heldOnly, setHeldOnly] = useState(false);   // 기본 = 상장사 전체(사용자 요청 2026-10-28 "보유 종목만은 기본 체크 안 하게")
  // 휴대폰은 간소하게(사용자 2026-12-16) — 조작 1줄(◀ 날짜 ▶ 🔍 ⚙️ 🔄), 검색·필터는 눌러야 펼침, 카드는 머리줄+공시
  const narrow = useNarrow();
  const [showSearch, setShowSearch] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [sortBy, setSortByRaw] = useState<DiscSort>(loadDiscSort);
  const setSortBy = (v: DiscSort) => { setSortByRaw(v); try { localStorage.setItem(DISC_SORT_KEY, v); } catch { /* 이번만 */ } };

  const kr = useMemo(() => items.filter(it => /^[\dA-Za-z]{6}$/.test(it.ticker) && /\d/.test(it.ticker)), [items]);
  const byCode = useMemo(() => new Map(kr.map(it => [it.ticker, it])), [kr]);
  const byName = useMemo(() => new Map(kr.map(it => [normCorp(it.name), it])), [kr]);
  const groups = useMemo(() => [...new Set(kr.flatMap(x => x.groups ?? []))].sort((a, b) => a.localeCompare(b, "ko")), [kr]);
  const all: Row[] = useMemo(() => dart.map(d => {
    const n = normCorp(d.corp);
    const code = d.code ?? corps?.get(n) ?? byName.get(n)?.ticker;   // 서버 파일 코드 → 상장사 표 → 보유 종목 이름
    const it = code ? byCode.get(code) : undefined;
    return { ...d, code, name: it?.name ?? d.corp, groups: it?.groups ?? [], held: !!it, ...classifyDisclosure(d.title) };
  }), [dart, corps, byName, byCode]);

  const now = Date.now();
  const needle = q.trim().toLowerCase();
  const base = all.filter(r => (!heldOnly || r.held) && (!group || r.groups.includes(group))
    && (!needle || r.name.toLowerCase().includes(needle) || r.corp.toLowerCase().includes(needle) || (r.code ?? "").includes(needle) || r.title.toLowerCase().includes(needle)));
  const hidden = importantOnly ? base.filter(r => r.noise).length : 0;
  const rows = base.filter(r => (!importantOnly || !r.noise) && cats.has(r.cat));
  const catCount = (c: DiscCat) => base.filter(r => (!importantOnly || !r.noise) && r.cat === c).length;
  const stocks = byStock(rows.slice(0, 600));
  // 화면 종목 시세 — 토스 한 번에 묶어(200종목까지 1콜), 30초마다
  const shownCodes = useMemo(() => [...new Set(stocks.flatMap(s => s.code ? [s.code] : []))].sort().slice(0, 200), [stocks.map(s => s.key).join(",")]);
  const { data: pxList } = useQuery({
    queryKey: ["disc-feed-px", shownCodes.join(",")], queryFn: () => fetchTossPrices(shownCodes),
    enabled: shownCodes.length > 0, refetchInterval: 30_000, staleTime: 15_000,
  });
  // 타일의 로고·시총 — 히트맵과 같은 조회(TradingView 1콜)
  const { data: tv } = useQuery({ queryKey: ["holdings-heat-tv", shownCodes.join(",")], queryFn: () => fetchHeatmapForTickers(shownCodes), enabled: shownCodes.length > 0, staleTime: 5 * 60_000, retry: 1 });
  const pxOf = (code?: string) => {
    const t = code ? pxList?.find(p => p.ticker === code) : undefined;
    return t && t.prevClose > 0 ? { price: t.price, pct: ((t.price - t.prevClose) / t.prevClose) * 100 } : undefined;
  };
  // 정렬 — 값이 아직 없는 종목(시세 전·200종목 넘음)은 뒤로, 같으면 원래 순서(최신)
  const metricOf = (code?: string): number | null => {
    if (!code || sortBy === "time") return null;
    if (sortBy === "pct") return pxOf(code)?.pct ?? null;
    const t = tv?.get(code);
    const v = !t ? 0 : sortBy === "cap" ? (t.marketCap || t.aum) : t.valueTraded;
    return v > 0 ? v : null;
  };
  const shown = sortBy === "time" ? stocks : stocks.map((st, i) => ({ st, i, v: metricOf(st.code) }))
    .sort((a, b) => (a.v == null ? 1 : 0) - (b.v == null ? 1 : 0) || (b.v ?? 0) - (a.v ?? 0) || a.i - b.i).map(x => x.st);
  const sortSeg = (
    <span className="shrink-0 inline-flex rounded border border-gray-300 overflow-hidden text-[11px] font-bold" title="카드 정렬 — 최신 = 공시 시각, 나머지는 큰 순">
      {DISC_SORTS.map(([k, l]) => (
        <button key={k} type="button" onClick={() => setSortBy(k)}
                className={`px-1.5 py-0.5 whitespace-nowrap ${sortBy === k ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{l}</button>
      ))}
    </span>
  );
  const isNewRow = (r: Row) => isToday && now - Date.parse(`${r.date}T${r.time}:00+09:00`) < NEW_MIN * 60_000;
  const toggleCat = (c: DiscCat) => setCats(prev => { const n = new Set(prev); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const navBtn = "px-2 py-0.5 rounded border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 text-xs disabled:opacity-30";

  return (
    <div className="space-y-2">
      {narrow ? (
      <div className="px-1 space-y-1.5">
        <div className="flex items-center gap-1">
          <button className={navBtn} onClick={() => setDay(d => step(d, -1))} disabled={day <= minDay} aria-label="전 거래일">◀</button>
          <input type="date" value={day} min={minDay} max={today} onChange={e => e.target.value && e.target.value >= minDay && setDay(e.target.value)} aria-label="날짜"
                 className="border border-gray-300 rounded px-1 py-0.5 text-xs bg-white text-gray-700 w-[7.6rem]" />
          <button className={navBtn} onClick={() => setDay(d => step(d, 1))} disabled={isToday} aria-label="다음 거래일">▶</button>
          {!isToday && <button className={navBtn} onClick={() => setDay(today)}>오늘</button>}
          <button className={`${navBtn} ${showSearch || q ? "!border-blue-400 !text-blue-700 !bg-blue-50" : ""}`} onClick={() => setShowSearch(v => !v)} aria-label="검색">🔍</button>
          <button className={`${navBtn} min-w-0 truncate ${showFilter ? "!border-blue-400 !text-blue-700 !bg-blue-50" : ""}`} onClick={() => setShowFilter(v => !v)}>
            ⚙️ {[group || null, heldOnly ? "보유만" : null, importantOnly ? "중요만" : null, cats.size === DISC_CATS.length ? "전체" : `${cats.size}종류`].filter(Boolean).join("·")}
          </button>
          <button className={`${navBtn} ml-auto`} onClick={() => void refetch()} disabled={isFetching} aria-label="새로고침">
            <span className={isFetching ? "inline-block animate-spin" : ""}>🔄</span>
          </button>
        </div>
        {(showSearch || q) && (
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="종목명·코드·공시 제목 검색" autoFocus={showSearch && !q}
                 className="border border-gray-300 rounded px-2 py-1 text-xs w-full focus:outline-none focus:border-blue-400" />
        )}
        {showFilter && (
          <div className="rounded border border-gray-200 bg-gray-50 p-1.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {groups.length > 0 && (
                <select value={group} onChange={e => setGroup(e.target.value)} aria-label="그룹"
                        className="border border-gray-300 rounded px-1.5 py-0.5 text-xs bg-white text-gray-700">
                  <option value="">전체 그룹</option>
                  {groups.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              )}
              <label className="flex items-center gap-1 text-[11px] text-gray-700 select-none">
                <input type="checkbox" checked={heldOnly} onChange={e => setHeldOnly(e.target.checked)} className="w-3.5 h-3.5 accent-blue-600" />보유만
              </label>
              <label className="flex items-center gap-1 text-[11px] text-gray-700 select-none">
                <input type="checkbox" checked={importantOnly} onChange={e => setImportantOnly(e.target.checked)} className="w-3.5 h-3.5 accent-blue-600" />
                중요만{hidden > 0 && <span className="text-gray-400">(숨김 {hidden})</span>}
              </label>
            </div>
            <div className="text-[10px] text-gray-400">
              DART 유가·코스닥 {dart.length}건{isToday ? " · 10분마다" : ""}
              {dartDay?.source === "server" && dartDay.builtAt ? ` · 서버 ${new Date(Date.parse(dartDay.builtAt) + 9 * 3600_000).toISOString().slice(11, 16)} 갱신`
                : dataUpdatedAt ? ` · 직접 ${new Date(dataUpdatedAt + 9 * 3600_000).toISOString().slice(11, 16)}` : ""}
            </div>
          </div>
        )}
        <div className="flex items-center gap-1.5"><span className="text-[11px] text-gray-500">정렬</span>{sortSeg}</div>
        {/* 종류 — 한 줄 가로 넘김 */}
        <div className="flex gap-1 overflow-x-auto whitespace-nowrap pb-0.5 [scrollbar-width:none]">
          {DISC_CATS.map(c => { const n = catCount(c); return (
            <button key={c} onClick={() => toggleCat(c)}
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold border ${cats.has(c) ? `${DISC_CAT_TONE[c].on} opacity-80` : "bg-gray-50 text-gray-300 border-gray-200"}`}>
              {c} <span className="opacity-70">{n}</span>
            </button>
          ); })}
          <button className="shrink-0 text-[11px] text-gray-500 px-1"
                  onClick={() => setCats(cats.size === DISC_CATS.length ? new Set() : new Set(DISC_CATS))}>
            {cats.size === DISC_CATS.length ? "선택 해제" : "전체 보기"}
          </button>
          <button className="shrink-0 text-[11px] text-gray-500 px-1" onClick={() => setCats(new Set(DEFAULT_DISC_CATS))}>기본값</button>
        </div>
      </div>
      ) : (<>
      <div className="flex flex-wrap items-center gap-1.5 px-1">
        {/* 날짜 하나씩 — 기본 오늘 */}
        <button className={navBtn} onClick={() => setDay(d => step(d, -1))} disabled={day <= minDay} title="전 거래일">◀</button>
        <input type="date" value={day} min={minDay} max={today} onChange={e => e.target.value && e.target.value >= minDay && setDay(e.target.value)} aria-label="날짜"
               className="border border-gray-300 rounded px-1.5 py-0.5 text-xs bg-white text-gray-700 focus:outline-none focus:border-blue-400" />
        <button className={navBtn} onClick={() => setDay(d => step(d, 1))} disabled={isToday} title="다음 거래일">▶</button>
        {!isToday && <button className={navBtn} onClick={() => setDay(today)}>오늘</button>}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="종목명·코드·공시 제목 검색"
               className="border border-gray-300 rounded px-2 py-1 text-xs w-52 max-w-full focus:outline-none focus:border-blue-400" />
        {groups.length > 0 && (
          <select value={group} onChange={e => setGroup(e.target.value)} aria-label="그룹"
                  className="border border-gray-300 rounded px-1.5 py-1 text-xs bg-white text-gray-700 focus:outline-none focus:border-blue-400">
            <option value="">전체 그룹</option>
            {groups.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        )}
        <label className="flex items-center gap-1 text-[11px] text-gray-700 cursor-pointer select-none">
          <input type="checkbox" checked={heldOnly} onChange={e => setHeldOnly(e.target.checked)} className="w-3.5 h-3.5 accent-blue-600" />
          보유 종목만
        </label>
        <label className="flex items-center gap-1 text-[11px] text-gray-700 cursor-pointer select-none"
               title="감사·사업보고서, 일괄신고·파생결합사채, ETF 안내, 임원 소유 보고 같은 반복 공시를 숨깁니다">
          <input type="checkbox" checked={importantOnly} onChange={e => setImportantOnly(e.target.checked)} className="w-3.5 h-3.5 accent-blue-600" />
          중요만{hidden > 0 && <span className="text-gray-400">(숨김 {hidden})</span>}
        </label>
        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">정렬 {sortSeg}</span>
        <span className="ml-auto text-[10px] text-gray-400">
          DART 유가·코스닥 {dart.length}건{isToday ? " · 10분마다" : ""}
          {dartDay?.source === "server" && dartDay.builtAt ? ` · 서버 ${new Date(Date.parse(dartDay.builtAt) + 9 * 3600_000).toISOString().slice(11, 16)} 갱신`
            : dataUpdatedAt ? ` · 직접 ${new Date(dataUpdatedAt + 9 * 3600_000).toISOString().slice(11, 16)}` : ""}
          {dartDay?.source === "server" && isToday && dartDay.builtAt && Date.now() - Date.parse(dartDay.builtAt) > 30 * 60_000 &&
            <span className="text-amber-600" title="서버(GitHub 예약 실행)가 늦어지고 있습니다 — 다음 실행 때 채워집니다"> · 갱신 지연</span>}
          <button onClick={() => void refetch()} disabled={isFetching} className="ml-1 text-blue-600 hover:underline disabled:opacity-40">{isFetching ? "받는 중…" : "새로고침"}</button>
        </span>
      </div>
      <div className="flex flex-wrap gap-1 px-1">
        {DISC_CATS.map(c => { const n = catCount(c); return (
          <button key={c} onClick={() => toggleCat(c)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${cats.has(c) ? `${DISC_CAT_TONE[c].on} opacity-80` : "bg-gray-50 text-gray-300 border-gray-200 hover:text-gray-500"}`}>
            {c} <span className="opacity-70">{n}</span>
          </button>
        ); })}
        {/* 전체 보기 ↔ 선택 해제 — 해제한 뒤 하나만 누르면 그 종류만(사용자 요청 2026-10-28 "하나만 볼려니 다 꺼야 하는데") */}
        <button className="text-[11px] text-gray-500 hover:underline ml-1"
                onClick={() => setCats(cats.size === DISC_CATS.length ? new Set() : new Set(DISC_CATS))}>
          {cats.size === DISC_CATS.length ? "선택 해제" : "전체 보기"}
        </button>
        <button className="text-[11px] text-gray-500 hover:underline" onClick={() => setCats(new Set(DEFAULT_DISC_CATS))}>기본값</button>
      </div>
      </>)}
      {isLoading ? <div className="p-3 text-xs text-gray-400">DART 공시 불러오는 중…</div>
        : error && !dart.length ? <div className="p-3 text-xs text-rose-600">⚠️ {(error as Error).message}</div>
        : !dart.length && !isToday ? <div className="p-3 text-xs text-gray-400">휴장일이거나 공시가 없는 날입니다 — ◀ ▶ 는 이런 날을 건너뜁니다</div>
        : !cats.size ? <div className="p-3 text-xs text-gray-400">위에서 공시 종류를 하나 이상 고르세요</div>
        : !stocks.length ? <div className="p-3 text-xs text-gray-400">{heldOnly ? "보유 종목의 공시가 없습니다" : "조건에 맞는 공시가 없습니다"}</div>
        : (
        // 종목 = 카드 한 장(왼쪽 시세 · 오른쪽 그날 공시), 넓은 화면 한 줄 3장
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2 items-start">
          {shown.map(st => (
            <div key={st.key} className={`pg-card rounded-lg border border-gray-200 bg-white p-1.5 ${narrow ? "" : "flex gap-2"}`}>
              {/* 휴대폰 = 머리줄(이름·가격·등락) 하나 — 타일이 폭을 먹어 제목이 3~4줄로 꺾였다 */}
              {narrow ? (() => { const px = pxOf(st.code);
                  return (
                    <button type="button" onClick={() => st.code && openStockInfo(st.code, st.name)}
                            className="w-full flex items-baseline gap-1.5 px-0.5 pb-0.5 mb-0.5 border-b border-gray-100 text-left">
                      <span className="min-w-0 truncate text-[13px] font-bold text-gray-900">{st.name}</span>
                      {px && <>
                        <span className="shrink-0 text-[12px] tabular-nums text-gray-700">{px.price.toLocaleString()}</span>
                        <span className={`shrink-0 text-[12px] font-bold tabular-nums ${px.pct > 0 ? "text-red-600" : px.pct < 0 ? "text-blue-600" : "text-gray-500"}`}>
                          {px.pct > 0 ? "+" : ""}{px.pct.toFixed(2)}%</span>
                      </>}
                    </button>
                  ); })()
              /* 왼쪽 = 타일 한 장(히트맵 타일과 같은 모양, 사용자 2026-11-10 "여기도 종목 카드 말고 타일로") */
              : st.code ? (() => { const px = pxOf(st.code); const t = tv?.get(st.code);
                  return <TileCard className="w-[132px] sm:w-[160px] shrink-0 self-start"
                                   t={{ code: st.code, name: st.name, kr: true, pct: px?.pct ?? null, price: px?.price ?? null, cap: t ? (t.marketCap || t.aum) : undefined, logoid: t?.logoid }} />; })()
                : <div className="w-[132px] sm:w-[176px] shrink-0 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[13px] font-bold text-gray-700 truncate">{st.name}</div>}
              <div className="min-w-0 flex-1">
                {/* 'N건' 줄·그룹 단추는 뺐다 — 위 한 칸이 비어 보였다(사용자 2026-11-10 "그룹 표시 없어도 돼") */}
                {st.rows.map(r => {
                  const isNew = isNewRow(r);
                  return (
                    <a key={r.rcpNo} href={r.url} target="_blank" rel="noopener noreferrer"
                       title={r.submitter && r.submitter !== r.corp ? `제출인 ${r.submitter}` : undefined}
                       className={`flex items-start gap-1.5 py-0.5 rounded hover:bg-gray-50 text-[12px] ${r.noise ? "opacity-60" : ""}`}>
                      <span className="w-[34px] shrink-0 text-[10.5px] text-gray-400 tabular-nums pt-px">{r.time}</span>
                      <span className={`shrink-0 px-1 rounded border text-[10px] font-bold leading-[16px] ${DISC_CAT_TONE[r.cat].tag}`}>{r.cat}</span>
                      <span className={`min-w-0 flex-1 leading-snug ${isNew ? "font-bold text-gray-900" : "text-gray-800"}`}>
                        {r.title}
                        {r.submitter && r.submitter !== r.corp && <span className="ml-1 text-[10px] text-gray-400">· {r.submitter}</span>}
                      </span>
                      <button type="button" title="이 공시를 구글 AI 로 요약"
                              onClick={e => {
                                e.preventDefault(); e.stopPropagation();
                                // 본문을 넣어 묻는다(서버 파일 → 없으면 직접). 4초 넘게 걸리면 본문 없이
                                void openGoogleAiLater(async () => {
                                  const body = await Promise.race([fetchDartBody(r.date, r.rcpNo), new Promise<string>(res => setTimeout(() => res(""), 4000))]);
                                  return discAiQuery(r.name, r.code ?? r.corp, r.title, `${r.date} ${r.time}`, r.url, body);
                                });
                              }}
                              className="shrink-0 px-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold leading-[18px]">
                        AI
                      </button>
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
