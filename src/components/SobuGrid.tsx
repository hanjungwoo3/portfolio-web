// 지수(소부장) — 단계별 4칸(기판 / 전공정 / 후공정 / 소재·부품)을 **한 화면에**(사용자 2026-11-02 "한 줄씩 하지 말고 화면을 4등분").
//   칸마다 해외 대장주(테두리 굵게, 미국은 간밤·일본은 지금 장중) ➜ 국내 종목. 카드는 최신공시·히트맵과 같은 QuoteCard(24시간·3개월 설정 따름).
//   칸 제목 옆 = 국내 종목 평균 등락률(동일가중) — 오늘 어느 단계가 강한지. PC 2×2, 모바일 세로로 한 칸씩.
//   + 카드 왼쪽 아래 공시·뉴스 개수 — 누르면 떠 있는 창(칸 아래 목록은 뺐다, 사용자 2026-11-02). 공시 = 최근 5거래일 DART(최신공시와 같은 서버 파일) · 칸별 외국인·기관(금융투자 제외) 5·20일 순매수
//     (크롤러 investor-flows.json — 수급 매집 탭과 같은 파일, 추가 호출 0). 사용자 2026-11-02 "1, 2번 진행".
import { useSobuMarks, toggleSobuMark, boxMarkKey } from "../lib/sobuMarks";
import { openCompare, compareTicker } from "../lib/compareNav";
import { RegAftValue, useBoxRank } from "./SectorTabBar";
import { useSobuShow } from "../lib/sobuShow";
import { isOverseasTicker, usePctView, pickPct, useAvgMarket, type PctView } from "../lib/avgMarket";
import { usePeriod, usePeriodVer, ensurePeriodBases, periodPctOf } from "../lib/periodPct";
import { Fragment, useEffect, useRef, useState } from "react";
import { SECTOR_ETF_ROW } from "../lib/sectorEtfRows";
import { useRecentDisc } from "../lib/recentDisclosures";
import { useQueries, useQuery } from "@tanstack/react-query";
import { US_PAIRS } from "../lib/usMarketData";
import { fetchDartBody, parseContract } from "../lib/dartDisclosures";
import { DISC_CAT_TONE } from "../lib/disclosureFilter";
import { openStockInfo } from "../lib/tickPopup";
import { fetchNaverNews } from "../lib/api";
import { loadInvestorFlows, type FlowStock } from "../lib/investorFlows";
import { openExternal } from "../lib/toss";
import { QuoteCard } from "./QuoteCard";
import { Sparkline } from "./Sparkline";
import { useWatchTableMode, fmtVol } from "../lib/watchTable";
import { DayCandle } from "./WatchTable";
import { fetchTossPrices } from "../lib/api";
import { dayChangeDiff } from "../lib/format";
import type { Price } from "../types";
import { canAnyStockInfo, openAnyStockInfo } from "../lib/foreignInfo";

const NAME = new Map(US_PAIRS.map(p => [p.symbol, p.name]));

const eok = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v) >= 100 ? Math.round(Math.abs(v)).toLocaleString() : Math.abs(v).toFixed(1)}억`;
const tone = (v: number) => (v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500");

export function SobuGrid({ rows, labels, leadByRow, quote: quoteIn, dimOf, etfs, renderCard, hotOf, headersOnly, sparkOf }: {
  rows: string[][]; labels: string[]; leadByRow: number[];
  etfs?: string[];   // 업종 ETF — 칸들 위 한 줄
  quote: (sym: string) => { price: number; pct: number; reg?: { price: number; pct: number } } | undefined;
  // 지수 탭 종목 카드 그대로(사용자 2026-11-03 "지수에 있는 종목 카드와 동일하게, 똑같은 기능으로") — 주면 QuoteCard 대신 이걸 그린다
  renderCard?: (sym: string) => import("react").ReactNode;
  hotOf?: (sym: string) => number;   // 거래대금 급증 배수(한국투자 레이더) — 0 이 아니면 칸 맨 앞으로
  headersOnly?: boolean;   // 칸 제목(국내·해외 평균)만 — 5일/20일 수급 줄도 뺀다 — 지수(업종) 한눈에(사용자 2026-11-07 "한눈에 이거 다 넣으면")
  sparkOf?: (sym: string) => number[] | undefined;   // 표 보기 줄 끝 24시간 작은 선(카드 배경 그래프와 같은 자료)
  dimOf?: (sym: string) => boolean;   // 장 마감 흐림 — 지수 탭 카드와 같은 판정(dashboardCardDim, 설정 따름)
}) {
  const view = usePctView();   // 정규·장외·통합 — 칸 머리 큰 숫자(업종 한눈에와 같은 단추, 사용자 2026-11-30)
  // 오늘 / 1주 / 1달(사용자 2026-12-08) — 1주·1달이면 시세의 % 를 '그때 종가 대비 지금'으로 바꿔 끼운다(정규·장외 나눔 없음).
  //   칸 평균·▲▼·카드 정렬·표가 전부 이 quote 를 보니 한 곳에서 바뀐다. 흐림(장 마감)은 기간 수익률과 상관없어 통계·정렬에서 안 본다
  const period = usePeriod(); usePeriodVer();
  const allSyms = [...new Set([...rows.flat(), ...(etfs ?? [])])];
  useEffect(() => { if (period !== "day") ensurePeriodBases(allSyms); }, [period, allSyms.join(",")]);   // eslint-disable-line react-hooks/exhaustive-deps
  const quote = (sym: string) => {
    const q = quoteIn(sym);
    if (period === "day") return q;
    const v = periodPctOf(sym, q?.price);
    return q && v != null ? { price: q.price, pct: v } : undefined;
  };
  const dimS = period === "day" ? dimOf : undefined;
  const [tableOn] = useWatchTableMode();   // 카드/표 — 관심종목과 같은 기억값(사용자 2026-12-05 "업종별도 카드/표")
  const table = tableOn && !headersOnly;
  // 국내 종목은 관심종목 표와 칸을 같게(사용자 2026-12-05 "국내는 종목카드와 동일하게 빼는거 없이") — 이 화면 시세엔
  //   대비·거래량·고가·저가가 없어 표 모드일 때만 토스 묶음 1번(60초마다)
  const krAll = [...new Set([...rows.flat(), ...(etfs ?? [])].filter(x => /\.(KS|KQ)$/.test(x)).map(x => x.slice(0, 6)))];
  const krPx = useQuery({ queryKey: ["sobu-table-prices", krAll.join(",")], queryFn: () => fetchTossPrices(krAll),
                          enabled: table && krAll.length > 0, refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const krPxMap = new Map((krPx.data ?? []).map(p => [p.ticker, p]));
  const boxRank = useBoxRank();   // 나눠 보기 — 왼쪽 탭 순위를 칸 이름에(사용자 2026-12-19)
  const show = useSobuShow();   // 해외·국내·ETF 보기(사용자 2026-12-18) — 카드만 숨김, 칸 평균은 그대로
  const mkt = useAvgMarket();   // 해외/국내 단추 — 국내면 국내 종목이 위, 해외면 해외 대장주가 위(사용자 2026-12-01)
  // 다섯 단계 → 네 칸: 소재·부품을 한 칸으로
  const boxes: { label: string; lead: string[]; kr: string[]; etf: string[]; first: string; mk: string }[] = [];
  rows.forEach((r, i) => {
    const n = leadByRow[i] ?? 1;
    const lead = r.slice(0, n), kr = r.slice(n);
    if (i >= 4 && boxes[3]) { boxes[3].label = `${boxes[3].label}·${labels[i]}`; boxes[3].lead.push(...lead); boxes[3].kr.push(...kr); }
    else boxes.push({ label: labels[i], lead: [...lead], kr: [...kr], etf: [], first: labels[i], mk: boxMarkKey(labels[i] ?? "", r) });
  });
  // ETF 도 칸마다(사용자 2026-12-17 "ETF도 sub섹션별로", "모든 업종에") — 칸 이름은 lib/sectorEtfRows 한 벌. 칸을 못 찾은 ETF 만 아래 블럭에
  const etfRest: string[] = [];
  const etfSet = new Set(etfs ?? []);   // ETF 카드는 보라 테두리 — 종목과 한눈에 구분(사용자 2026-12-21). 보라 = 이 화면 ETF 색
  const marks = useSobuMarks();   // 칸 체크 상태(체크한 칸 = 메뉴 탭 노랑, 사용자 2026-12-23)
  for (const e of etfs ?? []) {
    const ri = labels.indexOf(SECTOR_ETF_ROW[e] ?? "\u0000");
    const bx = ri < 0 ? (boxes.length === 1 ? boxes[0] : undefined) : boxes[ri >= 4 && boxes[3] ? 3 : ri];   // 한 판(묶어 보기·하위 칸 하나)이면 ETF 도 그 판 국내 블럭에
    if (bx) bx.etf.push(e); else etfRest.push(e);
  }
  const krCodes = new Set(rows.flat().filter(s => /\.KS$/.test(s)).map(s => s.slice(0, 6)));
  // 공시 = 전 종목 공통 자료(lib/recentDisclosures — 지수·내 종목 카드와 같은 한 번 받기)
  const discMap = useRecentDisc();
  const disc = { data: [...krCodes].flatMap(c => discMap.get(c) ?? []).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)), isLoading: false };
  const contractRows = (disc.data ?? []).filter(r => r.cat === "계약");
  // 계약 공시 본문 → 금액·매출액 대비·상대(오늘·어제치는 서버 파일, 그 전은 직접 — 웹에선 프록시가 막으면 빈칸)
  const bodyQs = useQueries({
    queries: contractRows.map(r => ({
      queryKey: ["dart-contract", r.rcpNo], queryFn: async () => parseContract(await fetchDartBody(r.date, r.rcpNo)),
      staleTime: 24 * 3600_000, retry: 0,
    })),
  });
  const info = new Map(contractRows.map((r, i) => [r.rcpNo, bodyQs[i]?.data ?? null]));
  // 뉴스 — 종목마다 1콜(네이버, 10분마다). 칸마다 그 단계 종목 기사(사용자 2026-11-02 "각각 안에서 공시/뉴스도")
  const krList = [...krCodes];
  const newsQs = useQueries({
    queries: krList.map(c => ({
      queryKey: ["sobu-news", c], queryFn: () => fetchNaverNews(c, 6),
      staleTime: 5 * 60_000, refetchInterval: 10 * 60_000, retry: 0,
    })),
  });
  const news = (() => {
    const seen = new Set<string>(), out: { code: string; id: string; title: string; press: string; dt: string; url: string }[] = [];
    newsQs.forEach((q, i) => (q.data ?? []).forEach(n => { if (seen.has(n.id)) return; seen.add(n.id); out.push({ code: krList[i], id: n.id, title: n.title, press: n.press, dt: n.datetime, url: n.url }); }));
    return out.sort((a, b) => b.dt.localeCompare(a.dt));
  })();
  const flows = useQuery({ queryKey: ["investor-flows"], queryFn: loadInvestorFlows, staleTime: 3 * 3600_000, retry: 1 });
  const flowBy = new Map<string, FlowStock>((flows.data?.stocks ?? []).map(x => [x.code, x]));
  const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const card = (sym: string) => {
    const kr = /\.KS$/.test(sym);
    const code = kr ? sym.slice(0, 6) : sym;
    const q = quote(sym);
    // 카드 왼쪽 아래 — 공시(5거래일)·뉴스(최근 2일) 개수(사용자 2026-11-02). 없으면 안 붙인다
    const since = new Date(Date.now() + 9 * 3600_000 - 2 * 86400_000).toISOString().replace(/\D/g, "").slice(0, 12);
    const nN = kr ? news.filter(n => n.code === code && n.dt >= since).length : 0;
    // 누르면 그 종목 공시·뉴스를 카드 옆 떠 있는 창으로(사용자 2026-11-02 "클릭하면 레이어로, 마우스 hover 는 빼고")
    const openPeek = (e: import("react").MouseEvent) => {
      // 카드 아래 꼬리표 줄(VI·실적·고배당·📊·AI)로 들어왔으면 공시·뉴스 창을 띄우지 않는다 — 꼬리표 자기 설명이 먼저(사용자 2026-11-04)
      if ((e.target as Element | null)?.closest?.("[data-no-peek]")) return;
      e.stopPropagation(); keepPeek();
      const el = (e.currentTarget as HTMLElement).closest("[data-sobu-card]") as HTMLElement | null;
      const r = (el ?? (e.currentTarget as HTMLElement)).getBoundingClientRect();
      const left = r.right + 340 > window.innerWidth;   // 오른쪽 자리가 없으면 카드 왼쪽에
      const next = { code, name: NAME.get(sym) ?? code, x: left ? r.left - 8 : r.right + 8, y: r.top, left };
      setPeek(p => (e.type === "click" && p?.code === code ? null : next));
    };
    // 카드 왼쪽 아래 공시 종류 꼬리표는 QuoteCard 가 직접 붙인다(DiscTags — 지수·내 종목 카드와 같은 부품)
    return (
      <div key={sym} className={`relative rounded-lg transition ${peek?.code === code ? "ring-4 ring-amber-400 shadow-lg z-20" : etfSet.has(sym) ? "ring-2 ring-violet-400" : ""}`}
           data-sobu-card>   {/* 카드 전체 hover 는 뺐다 — 아래 📰 버튼에만(사용자 2026-11-07 "카드에 올리면 나오는 레이어 없애고, 뉴스도 버튼으로, hover 는 버튼에만") */}
        {renderCard ? renderCard(sym)
          : <QuoteCard code={code} name={NAME.get(sym) ?? sym} px={q && q.price > 0 ? q : undefined} reg={q?.reg} dim={dimOf?.(sym)} className="w-full h-[84px]" />}
        {kr && nN > 0 && (   /* 뉴스만 — 공시는 카드 아래 공시 꼬리표 버튼이 따로 있다(사용자 2026-11-07) */
          // 공시·뉴스 창 버튼 — 카드 안 오른쪽 위(위 가장자리는 가격 책갈피·수주 꼬리표, 아래는 공시 종류 꼬리표라 겹쳤다, 사용자 2026-11-07). 숫자 = 뉴스+공시. 올리거나 누르면 창
          <button type="button" onMouseEnter={openPeek} onMouseLeave={dropPeek} onClick={openPeek}
                  className={`absolute top-[14px] right-1 z-30 px-1 rounded border text-[9.5px] font-bold leading-tight ${peek?.code === code ? "border-amber-400 bg-amber-100 text-amber-800" : "border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100"}`}>
            뉴스 {nN}
          </button>
        )}
        {/* '📑수주 날짜' 꼬리표는 뺐다 — 카드 위 가격 책갈피를 가렸고, 카드 아래 '계약' 공시 꼬리표와 같은 내용(사용자 2026-11-11 "화면 가리는데") */}
      </div>
    );
  };
  // 카드의 공시·뉴스 개수를 누르면 그 종목 공시·뉴스를 떠 있는 창으로. ✕·바깥 누르기·Esc 로 닫는다
  const [peek, setPeek] = useState<{ code: string; name: string; x: number; y: number; left: boolean } | null>(null);
  // 마우스를 올리면 뜨고(사용자 2026-11-03), 꼬리표·창에서 벗어나면 잠깐 뒤 닫는다(창으로 옮겨 가 링크를 누를 수 있게)
  const closeT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepPeek = () => { if (closeT.current) { clearTimeout(closeT.current); closeT.current = null; } };
  const dropPeek = () => { keepPeek(); closeT.current = setTimeout(() => setPeek(null), 250); };
  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPeek(null); };
    const onScroll = (e: Event) => { if (e.target === document || e.target === document.documentElement) setPeek(null); };   // 페이지 스크롤만(창 안 스크롤은 그대로)
    // 바깥을 누르면 닫기(창·꼬리표 안은 제외)
    const onDown = (e: MouseEvent) => { if (!(e.target as Element | null)?.closest?.("[data-sobu-peek]")) setPeek(null); };
    window.addEventListener("keydown", onKey); window.addEventListener("scroll", onScroll, true); window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("scroll", onScroll, true); window.removeEventListener("mousedown", onDown); };
  }, [peek]);
  const ndt = (dt: string) => `${+dt.slice(4, 6)}/${+dt.slice(6, 8)} ${dt.slice(8, 10)}:${dt.slice(10, 12)}`;
  // 카드 폭 = 지수 탭 카드와 같게(사용자 2026-11-03 "지수(업종) 카드 넓이가 더 넓은데") — 지수 탭 카드 = (그룹 폭 − 56)/8,
  //   업종 페이지는 왼쪽 세로 탭(116+8)만큼 좁아 +124. 칸이 4개면 칸 테두리·여백 때문에 다 못 들어가 그만큼만 줄인다(지수 탭 짝 줄과 같은 규칙).
  //   넓은 화면(xl)에서만 — 그보다 좁으면 예전처럼 칸을 화면에 나눠 채운다.
  const nb = boxes.length;
  // 칸마다 열 수 — 한 줄 8장(지수 탭과 같은 눈금)을 칸에 나눈다. 기본 2열, 남는 열은 종목이 많은 칸부터(사용자 2026-11-03 "이런 경우 브랜드를 4개씩").
  //   종목 수보다 많은 열은 주지 않는다.
  const TOTAL = Math.max(8, nb * 2);
  const nOf = (b: (typeof boxes)[number]) => (show.ov ? b.lead.length : 0) + (show.kr ? b.kr.length : 0) + (show.etf ? b.etf.length : 0);
  const cols = boxes.map(b => Math.min(2, Math.max(1, nOf(b))));
  for (let left = TOTAL - cols.reduce((a, c) => a + c, 0); left > 0; left--) {
    // 열 하나 늘렸을 때 줄 수가 가장 많이 주는(= 지금 줄 수가 가장 많은) 칸에
    let best = -1, bestRows = 1;
    boxes.forEach((b, i) => { const r = Math.ceil(nOf(b) / cols[i]); if (cols[i] < nOf(b) && r > bestRows) { best = i; bestRows = r; } });
    if (best < 0) break;
    cols[best]++;
  }
  const T = cols.reduce((a, c) => a + c, 0);
  // 칸 테두리 2 + 안쪽 여백 16, 칸 안 카드 사이 8, 칸 사이 8 — 이만큼 빼고 T 장으로 나눈다(지수 탭 카드 폭을 넘지는 않게)
  const chrome = nb * 18 + nb * 14 + (T - nb) * 8 + (nb - 1) * 8;   // + 해외·국내 블럭 테두리 2·안쪽 여백 12
  const band = !!renderCard && !headersOnly && !table;   // 국내·해외 블럭을 칸끼리 같은 줄로(넓은 화면)
  // ETF 줄도 등락률 높은 순(흐린 것은 뒤로)(사용자 2026-12-01 "아래 ETF 도 정렬")
  const etfS = (show.etf ? [...etfRest] : []).sort((x, y) => (Number(!!dimS?.(x)) - Number(!!dimS?.(y))) || ((quote(y)?.pct ?? -Infinity) - (quote(x)?.pct ?? -Infinity)));
  const cw = renderCard ? `min(calc((100cqw + 68px) / 8), calc((100cqw - ${chrome}px) / ${T}))` : undefined;
  return (
    <div className="space-y-2 [container-type:inline-size]" style={cw ? ({ "--cw": cw } as import("react").CSSProperties) : undefined}>
    <div className={table ? "columns-1 md:columns-2 xl:columns-3 gap-2" /* 표는 3단 — 4판이면 종목명이 안 보였고, 줄 격자면 짧은 판 밑이 비었다 → 단마다 아래로 바로 붙인다(사용자 2026-12-05) */ : band ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-none xl:grid-flow-col xl:auto-cols-max xl:[grid-template-rows:auto_auto_auto] gap-2" : renderCard ? "grid grid-cols-1 md:grid-cols-2 xl:flex xl:items-start gap-2" : `grid grid-cols-1 md:grid-cols-2 ${boxes.length === 3 ? "xl:grid-cols-3" : "xl:grid-cols-4"} gap-2`}>   {/* 칸 수만큼 화면을 나눈다(3단계 업종은 3등분) */}
      {boxes.map((b, bi) => {
        // 평균·▲▼ 은 흐린 종목(장 안 열림·체결 없음 — 값이 지난 정규장) 빼고(사용자 2026-11-03). 다 흐리면(장 마감 뒤) 전부로
        // 해외 평균 — 이 칸의 해외 대장주(미국·일본)(사용자 2026-11-05 "국내·해외 평균 둘 다")
        //   미국이 장 밖이면 정규장 등락(reg)으로 평균, 꼬리표 = 프리·애프터(정규장 종가 대비) — 국내와 같은 꼴(사용자 2026-11-05)
        const ovQ = b.lead.filter(isOverseasTicker).map(s => quote(s));
        const ovPs = ovQ.map(q => q?.reg?.pct ?? q?.pct).filter((v): v is number => v != null && Number.isFinite(v));
        const ovAvg = ovPs.length ? ovPs.reduce((a, v) => a + v, 0) / ovPs.length : null;
        const ovEx = ovQ.flatMap(q => q?.reg && q.reg.price > 0 && q.price > 0 ? [(q.price / q.reg.price - 1) * 100] : []).filter(v => Math.abs(v) >= 0.005);   // 0 = 값 없음
        const ovAft = ovEx.length ? ovEx.reduce((a, v) => a + v, 0) / ovEx.length : null;
        // 종목마다 (정규, 장외) 쌍 — 통합 평균·고른 기준 ▲▼ 용
        const pairOf = (q: ReturnType<typeof quote>, r: number | null | undefined) => { if (r == null || !Number.isFinite(r)) return []; const a = q?.reg && q.reg.price > 0 && q.price > 0 ? (q.price / q.reg.price - 1) * 100 : null; return [{ r, a: a != null && Number.isFinite(a) && Math.abs(a) >= 0.005 ? a : null }]; };
        const ovPairs = ovQ.flatMap(q => pairOf(q, q?.reg?.pct ?? q?.pct));
        const sumOf = (ps: { r: number; a: number | null }[]) => (ps.length ? ps.reduce((t, x) => t + pickPct(x.r, x.a, "sum"), 0) / ps.length : null);
        const udOf = (ps: { r: number; a: number | null }[], v: PctView) => { const m = ps.map(x => pickPct(x.r, x.a, v)); return [m.filter(x => x > 0).length, m.filter(x => x < 0).length] as const; };
        const live = b.kr.filter(s => !dimS?.(s));
        // 흐린 종목(장 안 열림·체결 멈춤)은 통계에서 뺀다 — 다 흐리면 지금 % 대신 정규장 등락률로만(아래 rps), 그것도 없으면 '—'
        //   (사용자 2026-11-10 "흐린 것도 포함해서 % 통계 내는 것 같아" — 자정 넘어 애프터 값이 섞여 삼성전자 −1.01% 가 평균에 들어갔다)
        const ps = live.map(s => quote(s)?.pct).filter((v): v is number => v != null && Number.isFinite(v));
        const avg = ps.length ? ps.reduce((a, v) => a + v, 0) / ps.length : null;
        const up = ps.filter(v => v > 0).length;
        // 정규장 마감 뒤(NXT 애프터) 평균 — 정규장 종가 대비 지금 값(카드 오른쪽 위 빨강·파랑 꼬리표의 평균, 사용자 2026-11-05)
        const as = b.kr.map(s => { const q = quote(s); return q?.reg && q.reg.price > 0 && q.price > 0 ? (q.price / q.reg.price - 1) * 100 : null; }).filter((v): v is number => v != null && Number.isFinite(v) && Math.abs(v) >= 0.005);
        const aft = as.length ? as.reduce((a, v) => a + v, 0) / as.length : null;
        // 마감 뒤엔 평균을 정규장 등락률로(애프터는 옆 꼬리표) — "정규장%(애프터%)"(사용자 2026-11-05)
        const rps = b.kr.map(s => quote(s)?.reg?.pct).filter((v): v is number => v != null && Number.isFinite(v));
        const useReg = (aft != null || !live.length) && rps.length > 0;   // 마감 뒤 또는 다 흐리면 정규장 등락률
        const avgShown = useReg ? rps.reduce((a, v) => a + v, 0) / rps.length : avg;
        const upShown = useReg ? rps.filter(v => v > 0).length : up;
        const nShown = useReg ? rps.length : ps.length;
        const krPairs = useReg ? b.kr.flatMap(s => { const q = quote(s); return pairOf(q, q?.reg?.pct); }) : [];
        const krSum = aft != null ? sumOf(krPairs) : null, ovSum = ovAft != null ? sumOf(ovPairs) : null;
        const krBig = avgShown == null ? null : pickPct(avgShown, aft, view), ovBig = ovAvg == null ? null : pickPct(ovAvg, ovAft, view);
        // 칸 안 카드 순서 — 장외 값이 있으면 고른 기준(정규·장외·통합)으로, 없으면 지금 %(사용자 2026-11-30 "각 폴더 내에서도")
        const keyOf = (sym: string, ov: boolean) => { const q = quote(sym); const pr = pairOf(q, ov ? (q?.reg?.pct ?? q?.pct) : q?.reg?.pct)[0]; return pr && pr.a != null ? pickPct(pr.r, pr.a, view) : (q?.pct ?? -Infinity); };
        const krUd = aft != null && krPairs.length ? udOf(krPairs, view) : null;   // 장외 값이 있으면 고른 기준으로 ▲▼
        // 칸 수급 — 국내 종목 외국인·기관(금융투자 제외) 누적 순매수 합(억원). 크롤러 기준일(전 거래일)까지
        const fsum = (w: "5" | "20", k: "fo" | "in") => b.kr.reduce((a, s) => a + (flowBy.get(s.slice(0, 6))?.w[w]?.[k] ?? 0), 0);
        const hasFlow = b.kr.some(s => flowBy.has(s.slice(0, 6)));
        // 칸 순서 = 정의한 순서 그대로(등락률로 정렬하지 않음) — 시세마다 칸이 자리를 바꿔 너무 움직였다
        //   (사용자 2026-12-07 "하위 섹션은 정렬하지 않도록 — 메모리/디자인하우스 같은"). 칸 안 카드 정렬은 그대로.
        return { el: (
          <div key={b.label} className={`relative rounded-lg border border-gray-200 bg-gray-50/50 pg-row p-2 ${table ? "break-inside-avoid mb-2" : ""} ${renderCard ? "min-w-0" : ""} ${band ? "xl:grid xl:row-span-3 xl:[grid-template-rows:subgrid] xl:gap-y-0" : ""}`}>
            {/* 칸 체크 = 메뉴(업종 탭)만 노랑 — 칸 바탕은 그대로(이 기기만, 사용자 2026-12-23 "메모리, 파운드리, 팹리스 별로" · "배경은 메뉴만") */}
            <input type="checkbox" checked={marks.has(b.mk)} onChange={() => toggleSobuMark(b.mk)} title="체크하면 메뉴(업종 탭)에서 이 칸을 노랗게 표시"
                   className="absolute top-1 right-1 z-10 w-3.5 h-3.5 accent-yellow-500 cursor-pointer" />
            <div className="flex items-center gap-2 mb-1.5">
              {/* 칸 이름 + 그 아래 📈 비교(사용자 2026-11-17 "비교 버튼을 종목명 아래로") */}
              <div className="shrink-0 flex flex-col items-start gap-0.5">
                {/* 칸 이름을 누르면 왼쪽 탭도 그 하위 칸으로(나눠 보기, 사용자 2026-12-19) — lib 이벤트로 useSectorTab 이 받는다 */}
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("sobu-pick-sub", { detail: b.first }))}
                        title="이 칸을 왼쪽 탭에서 고르기(나눠 보기)" className="font-bold text-gray-800 text-left hover:text-indigo-700 hover:underline">{boxRank.has(b.first) && <span className="mr-1 px-1 rounded bg-gray-200 text-gray-500 font-normal text-[10px] tabular-nums align-middle">{boxRank.get(b.first)}</span>}{b.label}</button>
                {/* 이 칸 종목들 등락률을 한 그래프로(사용자 2026-11-10 "소부장의 기판에 있는 종목들 일괄 비교") */}
                <button type="button" title={`${b.label} 종목들의 등락률을 한 그래프로 비교 — 일봉·주봉·월봉, 검색으로 더 추가`}
                        onClick={() => openCompare(`${b.label} 등락률 비교`, [...b.lead, ...b.kr].map(s => ({ ticker: compareTicker(s), name: NAME.get(s) ?? s })))}
                        className="px-1.5 py-0 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100">📈 비교</button>
              </div>
              {/* 국내 · 해외 두 줄, 같은 위치에 같은 꼴(사용자 2026-11-05 "해외 한 줄 내려 국내와 동일한 위치로") */}
              <div className="flex flex-col gap-0.5 min-w-0">
                {avgShown != null && (
                  <div className={`flex items-end gap-2 whitespace-nowrap ${mkt === "US" ? "order-2" : ""}`}>   {/* 정규 % 는 현재 % 위에 작게(사용자 2026-11-17). 해외 단추면 해외 줄이 위(블럭 순서와 같게, 2026-12-01) */}
                    <span className="text-sm font-bold inline-flex items-end gap-1"
                          title={live.length && live.length < b.kr.length ? `국내 종목 평균 등락률(동일가중) — 흐린 ${b.kr.length - live.length}종목 제외` : "국내 종목 평균 등락률(동일가중)"}>
                      <span className={krBig! > 0 ? "text-rose-600" : krBig! < 0 ? "text-blue-600" : "text-gray-600"}>국내</span>
                      <RegAftValue avg={avgShown} aft={aft} n={as.length} sum={krSum} view={view} stacked alignEnd />
                    </span>
                    {krUd ? <span className="text-[11px] text-gray-500">▲{krUd[0]} · ▼{krUd[1]}</span> : nShown > 0 && <span className="text-[11px] text-gray-500">▲{upShown} · ▼{nShown - upShown}</span>}
                  </div>
                )}
                {ovAvg != null && (
                  <div className="flex items-end gap-2 whitespace-nowrap">
                    <span className="text-sm font-bold inline-flex items-end gap-1"
                          title={`해외 대장주(노란 블럭, 미국은 장 밖이면 정규장 등락 + 꼬리표 = 프리·애프터, 일본은 지금 장중) ${ovPs.length}종목 평균`}>
                      <span className={ovBig! > 0 ? "text-rose-600" : ovBig! < 0 ? "text-blue-600" : "text-gray-600"}>해외</span>
                      <RegAftValue avg={ovAvg} aft={ovAft} n={ovEx.length} sum={ovSum} view={view} stacked alignEnd />
                    </span>
                    {ovPs.length > 0 && (() => { const [u, d] = ovAft != null ? udOf(ovPairs, view) : [ovPs.filter(v => v > 0).length, ovPs.filter(v => v < 0).length]; return <span className="text-[11px] text-gray-500">▲{u} · ▼{d}</span>; })()}
                  </div>
                )}
              </div>
            </div>
            {false && hasFlow && !headersOnly && (   /* 5일·20일 수급 줄은 뺐다(사용자 2026-11-17 "아래 5일 20일 삭제") — 되살리려면 false 만 지운다 */
              <div className="flex flex-col text-[11px] tabular-nums leading-4 -mt-1 mb-1.5"   /* 5일·20일 늘 두 줄 — 숫자 길이에 따라 칸마다 줄 수가 달라 높이가 어긋났다(사용자 2026-11-02) */
                   title={`국내 종목 누적 순매수 합 — 기관은 금융투자 제외(ETF·차익거래가 섞여 방향이 흐려진다). ${flows.data?.meta.asOf ?? ""} 기준`}>
                {(["5", "20"] as const).map(w => (
                  <span key={w} className="whitespace-nowrap truncate"><span className="text-gray-400 inline-block w-7">{w}일</span>
                    외국인 <b className={tone(fsum(w, "fo"))}>{eok(fsum(w, "fo"))}</b>{" · "}
                    기관 <b className={tone(fsum(w, "in"))}>{eok(fsum(w, "in"))}</b>
                  </span>
                ))}
              </div>
            )}
            {!headersOnly && (() => {
              // 해외·국내를 블럭으로 나눈다 — 카드마다 두르던 해외 테두리 대신 블럭 테두리·색(고른 쪽 = 노란 배경, 다른 쪽 = 흰 배경 — 사용자 2026-12-01 "국내 기준이면 국내 배경이 노란색").
              //   해외/국내 단추가 국내면 국내 블럭이 위, 해외면 해외 블럭이 위(사용자 2026-12-01)
              const gridCls = `grid grid-cols-2 ${renderCard ? "gap-x-2 gap-y-4 xl:[grid-template-columns:repeat(var(--cols),var(--cw))]" : "gap-1.5"}`;
              const gridSt = renderCard ? ({ "--cols": cols[bi] } as import("react").CSSProperties) : undefined;
              /* 해외 대장주도 등락률 높은 순(흐린 것은 뒤로) — 고정이라 순서가 뒤죽박죽이었다(사용자 2026-11-12 "정렬 ?") */
              const ov = (show.ov ? [...b.lead] : []).sort((x, y) => (Number(!!dimS?.(x)) - Number(!!dimS?.(y))) || keyOf(y, true) - keyOf(x, true));
              /* 국내 종목은 오늘 등락률 높은 순(사용자 2026-11-02), 흐린 종목은 아래로(2026-11-03), 거래대금 급증 종목은 맨 앞(2026-11-03) */
              // 이 칸 ETF 도 국내 블럭 안에 같이(사용자 2026-12-17 "ETF 따로 분리하지말고 국내칸에") — 정렬도 같이, 칸 평균·▲▼ 은 종목만
              const kr = [...(show.kr ? b.kr : []), ...(show.etf ? b.etf : [])].sort((x, y) => (period === "day" ? (hotOf?.(y) ?? 0) - (hotOf?.(x) ?? 0) : 0) || (Number(!!dimS?.(x)) - Number(!!dimS?.(y))) || keyOf(y, false) - keyOf(x, false));
              const block = (syms: string[], lead: boolean) => syms.length > 0 && (
                <div key={lead ? "ov" : "kr"} className={`p-1.5 ${renderCard ? "pt-3" : ""} rounded-xl border pg-mktgroup ${(lead ? mkt === "US" : mkt !== "US") ? "bg-yellow-50 border-white" : "bg-white border-white"}`}
                     title={lead ? "해외 대장주(미국은 간밤, 일본은 지금 장중)" : "국내 종목"}>
                  <div className={gridCls} style={gridSt}>{syms.map(s => card(s))}</div>
                </div>
              );
              if (table) return <SobuTable groups={mkt === "US" ? [ov, kr] : [kr, ov]} quote={quote} view={view} dimOf={dimOf} sparkOf={sparkOf} krPx={krPxMap} />;
              const parts = mkt === "US" ? [block(ov, true), block(kr, false)] : [block(kr, false), block(ov, true)];
              // 넓은 화면은 칸끼리 같은 줄에 — 국내 블럭끼리·해외 블럭끼리 위 선을 맞춘다(사용자 2026-12-01 "국내·해외·ETF 3개를 같은 라인으로").
              //   칸 박스가 바깥 격자의 줄(subgrid)을 나눠 쓴다 — 블럭이 없는 칸도 빈 자리를 둬 줄이 밀리지 않게
              if (band) return <>{parts.map((x, i) => <div key={i} className={i ? (x && parts[0] ? "mt-1.5 pt-1.5 border-t border-dashed border-gray-300" : "") : "pt-1.5"}>{x || null}</div>)}</>;   {/* 국내·해외 사이 점선(사용자 2026-12-01) */}
              const shown = parts.filter(Boolean);
              return <div className={`space-y-1.5 ${renderCard ? "pt-1.5" : ""}`}>{shown.map((x, i) => <Fragment key={i}>{i > 0 && <div className="border-t border-dashed border-gray-300" />}{x}</Fragment>)}</div>;
            })()}
          </div>
        ) };
      }).map(x => x.el)}
      {/* 표 모드 ETF — 칸 판과 같은 폭으로 단 안 맨 뒤(사용자 2026-12-05 "ETF도 동일한 규칙으로") */}
      {table && etfS.length > 0 && (
        <div className="rounded-lg border border-violet-200 bg-white pg-row p-2 break-inside-avoid mb-2">
          <div className="mb-1 text-[12px] font-bold text-violet-700">ETF <span className="font-normal text-gray-400">· 등락률 순</span></div>
          <SobuTable groups={[etfS]} quote={quote} view={view} dimOf={dimOf} sparkOf={sparkOf} krPx={krPxMap} />
        </div>
      )}
    </div>
    {/* ETF 줄은 칸들 아래로(사용자 2026-12-01 "ETF들을 아래로 내리자") */}
    {!table && !headersOnly && etfS.length > 0 && renderCard && (
      // ETF 는 종목 칸들과 따로 한 블럭(사용자 2026-12-01 "ETF는 전체 블럭을 종목과 나누자") — 등락률 순, 카드 폭은 종목 카드와 같게
      <div className="rounded-lg border border-violet-200 bg-white pg-row p-2">
        <div className="mb-1 text-[12px] font-bold text-violet-700">ETF <span className="font-normal text-gray-400">· 등락률 순</span></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-4 pt-1.5 xl:flex xl:flex-wrap">
          {etfS.map(sym => <div key={sym} className="relative xl:w-[var(--cw)]">{renderCard(sym)}</div>)}
        </div>
      </div>
    )}
    {!table && !headersOnly && etfS.length > 0 && !renderCard && (
      // ETF 카드 크기를 아래 종목 카드와 같게(사용자 2026-11-03 "ETF 카드만 크기가 달라") — 칸 수×2 열 격자, 칸 안쪽 여백만큼 양옆을 띄운다
      <div className={`grid grid-cols-2 sm:grid-cols-4 ${boxes.length === 3 ? "xl:grid-cols-6" : "xl:grid-cols-8"} gap-x-3.5 gap-y-1.5 p-2 pt-3 rounded-lg border border-violet-200 bg-white pg-row`}>
        {etfS.map(sym => { const q = quote(sym); return (
          <div key={sym} className="relative rounded-lg ring-1 ring-violet-300">
            <span className="absolute -top-1.5 left-1 z-10 px-1 rounded bg-violet-600 text-white text-[9px] font-bold leading-tight">ETF</span>
            <QuoteCard code={sym.slice(0, 6)} name={NAME.get(sym) ?? sym} px={q && q.price > 0 ? q : undefined} reg={q?.reg} dim={dimOf?.(sym)} className="w-full h-[84px]" />
          </div>
        ); })}
      </div>
    )}
    {peek && (() => {
      const ds: typeof disc.data & object = [];   // 창은 뉴스만(공시는 카드 아래 꼬리표 버튼) — 사용자 2026-11-07
      // 버튼 숫자와 같은 기준 — 공시 5거래일 + 뉴스 최근 2일(사용자 2026-11-07 "숫자 3 이면 내용도 3개만")
      const since2d = new Date(Date.now() + 9 * 3600_000 - 2 * 86400_000).toISOString().replace(/\D/g, "").slice(0, 12);
      const ns = news.filter(n => n.code === peek.code && n.dt >= since2d).slice(0, 10);
      if (!ds.length && !ns.length) return null;   // 공시·뉴스 둘 다 없으면 창을 띄우지 않는다(사용자 2026-11-02 "없는 건 표시하지 말자")
      const top = Math.max(8, Math.min(peek.y, window.innerHeight - 380));
      return (
        <>
        <div data-sobu-peek className="fixed z-[60] w-[330px] max-h-[370px] overflow-y-auto rounded-lg border border-gray-300 bg-white shadow-xl p-2 text-[11px] pg-card"
             style={{ top, ...(peek.left ? { right: window.innerWidth - peek.x } : { left: peek.x }) }}
             onMouseEnter={keepPeek} onMouseLeave={dropPeek}>
          <div className="flex items-center mb-1">
            <button onClick={() => openStockInfo(peek.code, peek.name)} className="font-bold text-[12px] text-gray-800 hover:underline" title="종목정보 창">{peek.name}</button>
            <button onClick={() => setPeek(null)} className="ml-auto px-1 text-gray-400 hover:text-gray-700" title="닫기 (Esc)">✕</button>
          </div>
          {ds.length > 0 && <div className="font-bold text-violet-800">📑 공시 <span className="font-normal text-gray-400">5거래일 {ds.length}건</span></div>}
          {ds.map(r => {
            const c = r.cat === "계약" ? info.get(r.rcpNo) : null;
            return (
              <button key={r.rcpNo} onClick={() => openExternal(r.url)} title={r.title} className="flex items-baseline gap-1 w-full text-left leading-[18px] hover:bg-violet-50 rounded min-w-0">
                <span className="text-gray-400 tabular-nums shrink-0">{md(r.date)} {r.time}</span>
                <span className={`shrink-0 px-0.5 rounded text-[9.5px] font-bold ${DISC_CAT_TONE[r.cat].tag}`}>{r.cat}</span>
                <span className="truncate text-gray-700">
                  {c?.amountEok != null ? <b className="text-violet-800">{Math.round(c.amountEok).toLocaleString()}억{c.ratio != null ? `(${c.ratio}%)` : ""} </b> : null}
                  {c?.name ?? r.title.replace(/\s+/g, " ")}
                </span>
              </button>
            );
          })}
          {ns.length > 0 && <div className="font-bold text-sky-800 pt-1">📰 뉴스 <span className="font-normal text-gray-400">최근 2일 {ns.length}건</span></div>}
          {ns.map(n => (
            <button key={n.id} onClick={() => openExternal(n.url)} title={`${n.title} — ${n.press}`} className="flex items-baseline gap-1 w-full text-left leading-[18px] hover:bg-sky-50 rounded min-w-0">
              <span className="text-gray-400 tabular-nums shrink-0">{ndt(n.dt)}</span>
              <span className="truncate text-gray-700">{n.title}</span>
            </button>
          ))}
        </div>
        </>
      );
    })()}
    </div>
  );
}


// ─── 표 보기(사용자 2026-12-05 "업종별도 카드/표") — 칸마다 한 판. 고른 쪽(해외/국내) 줄이 위, 사이 점선.
//   국내 줄은 관심종목 표와 같은 칸(표 모드일 때만 따로 받는 토스 시세), 해외 줄은 거래량 없이 1일봉 자리에 24시간 작은 선.
//   큰 % = 위 단추(정규·장외·통합)로 고른 값(카드 큰 % 와 같은 규칙), 장 밖이면 아래에 (정규 · 장외) 작게.
const pctTone = (v: number | null | undefined) => v == null || Math.abs(v) < 0.005 ? "text-gray-600" : v > 0 ? "text-rose-600" : "text-blue-600";
const sgn = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
function fmtSobuPx(sym: string, v: number): string {
  if (/\.(KS|KQ)$/.test(sym)) return Math.round(v).toLocaleString();
  if (/\.T$/.test(sym)) return `¥${Math.round(v).toLocaleString()}`;
  return `$${v.toFixed(2)}`;
}
function SobuTable({ groups, quote, view, dimOf, sparkOf, krPx }: {
  groups: string[][]; krPx: Map<string, Price>;
  quote: (sym: string) => { price: number; pct: number; reg?: { price: number; pct: number } } | undefined;
  view: PctView; dimOf?: (sym: string) => boolean; sparkOf?: (sym: string) => number[] | undefined;
}) {
  const open = (sym: string) => {
    const name = NAME.get(sym) ?? sym;
    if (/\.(KS|KQ)$/.test(sym)) openStockInfo(sym.slice(0, 6), name);
    else if (canAnyStockInfo(sym)) openAnyStockInfo(sym, name);
  };
  const row = (sym: string) => {
    const q = quote(sym);
    const ov = isOverseasTicker(sym);
    const r = ov ? (q?.reg?.pct ?? q?.pct) : q?.reg?.pct;
    const a = q?.reg && q.reg.price > 0 && q.price > 0 ? (q.price / q.reg.price - 1) * 100 : null;
    const hasExt = r != null && Number.isFinite(r) && a != null && Number.isFinite(a) && Math.abs(a) >= 0.005;
    const big = hasExt ? pickPct(r!, a, view) : q?.pct;
    const sp = sparkOf?.(sym);
    const kp = /\.(KS|KQ)$/.test(sym) ? krPx.get(sym.slice(0, 6)) : undefined;
    const diff = kp ? dayChangeDiff(kp) : q && q.price > 0 && Number.isFinite(q.pct) ? q.price - q.price / (1 + q.pct / 100) : null;
    const newHigh = !!kp && !!kp.high52w && (kp.high ?? kp.price) >= kp.high52w;
    const vol = kp ? (kp.volume || (kp.price === kp.base ? kp.lastVolume ?? 0 : 0)) : 0;
    return (
      <tr key={sym} className={`border-b border-gray-100 hover:bg-amber-50/60 whitespace-nowrap ${dimOf?.(sym) ? "opacity-60" : ""}`}>
        <td className="px-0.5 text-center">{newHigh && <span className="inline-block px-0.5 rounded-sm bg-rose-600 text-white text-[9px] font-bold leading-[13px]" title={`52주 최고가 ${Math.round(kp!.high52w!).toLocaleString()} 넘음`}>신</span>}</td>
        <td className="px-1 w-full max-w-0">
          <button type="button" onClick={() => open(sym)} title={`${NAME.get(sym) ?? sym} — 종목정보`}
                  className={`block w-full text-left truncate hover:underline ${pctTone(big)}`}>{NAME.get(sym) ?? sym}</button>
        </td>
        <td className={`px-1 text-right font-bold ${pctTone(big)}`}>{q && q.price > 0 ? fmtSobuPx(sym, q.price) : "—"}</td>
        <td className={`px-1 ${pctTone(big)}`}>{diff != null && Math.abs(diff) > 1e-9 ? <span className="flex justify-between gap-1"><span>{diff > 0 ? "▲" : "▼"}</span><span>{/\.(KS|KQ|T)$/.test(sym) ? Math.round(Math.abs(diff)).toLocaleString() : Math.abs(diff).toFixed(2)}</span></span> : ""}</td>
        <td className="px-1 text-right">
          <div className={`font-bold ${pctTone(big)}`}>{big == null ? "" : `${sgn(big)}%`}</div>
          {/* 정규장 밖이면 정규·장외 둘 다 이름 붙여(사용자 2026-12-05 "등락률에 정규장/장외 다 넣자"), 정규장 중엔 뺀다("현재 정규장일 때는 빼야지")
              — 장외 값(a)은 정규장 종가(reg)가 따로 있을 때만 생긴다 = 정규장 밖 */}
          {r != null && Number.isFinite(r) && a != null && Number.isFinite(a) && <div className="text-[9.5px] text-gray-400 leading-none whitespace-nowrap" title="정규 · 장외"><span className={pctTone(r)}>{sgn(r)}</span> · <span className={pctTone(a)}>{sgn(a)}</span></div>}
        </td>
        <td className="px-1 text-right text-gray-600">{fmtVol(vol, true)}</td>
        <td className="px-1 w-[36px]">{kp ? <DayCandle p={kp} /> : sp && sp.length > 1 && <Sparkline data={sp} width={44} height={14} strokeWidth={1} />}</td>
      </tr>
    );
  };
  const gs = groups.filter(g => g.length > 0);
  return (
    <table className="w-full text-[12px] tabular-nums leading-tight">
      <thead className="text-gray-500 text-[10.5px] whitespace-nowrap">
        <tr className="border-b border-gray-200">
          <th className="w-4 px-0.5 font-normal" title="오늘 52주 최고가를 넘었으면 '신'(국내)">신</th>
          <th className="text-left px-1 font-normal w-full">종목명</th>
          <th className="text-right px-1 font-normal">현재가</th>
          <th className="text-right px-1 font-normal">대비</th>
          <th className="text-right px-1 font-normal" title="위 단추(정규·장외·통합)로 고른 등락률 — 장 밖이면 아래 작게 (정규 · 장외)">등락률</th>
          <th className="text-right px-1 font-normal" title="국내만 — 해외는 이 화면 시세에 거래량이 없다">거래량</th>
          <th className="px-1 font-normal" title="국내 = 오늘 봉(가운데 선 = 어제 종가) · 해외 = 24시간 선">1일봉</th>
        </tr>
      </thead>
      {gs.map((g, i) => (
        <tbody key={i} className={i ? "border-t-2 border-dashed border-gray-300" : ""}>{g.map(row)}</tbody>
      ))}
    </table>
  );
}
