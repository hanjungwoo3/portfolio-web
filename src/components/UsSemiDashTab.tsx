// 💾 반도체 수급(미국) — 마이크론·엔비디아·SK하이닉스 ADR·앤트로픽 실시간 체결 흐름 + 일별 공매도 비중 + 서학개미 보유(사용자 2026-11-21 "반도체수급(미국) 이렇게 별도로").
//   국내 반도체 수급 탭과 달리 미국은 외국인·기관·개인 수급을 공개하지 않는다 — 그래서 '누가'가 아니라 '어떻게 체결되나'(매수·매도 체결)와
//   공매도 거래 비중(FINRA, 하루 늦게)·한국 개인 보유(세이브로)를 본다.
//   체결: 토스 ticks 5초(화면을 켠 동안만 쌓인다, lib/usTickFlow) · 공매도: 크롤러 us-short-volume.json(매일 06:00 KST) · 서학개미: seohak.json
import { OptLevelLine, optTone } from "./OptLevelLine";
import { OptReadBox } from "./OptReadBox";
import { optRead } from "../lib/optRead";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { fetchTossUs5mHours, fetchYahooBatch, fetchTossNewsLink } from "../lib/api";
import { isMarketOpen } from "../lib/format";
import { usSessionLabel, comboPct } from "../lib/avgMarket";
import { SemiChipRow, UsSemiMoreCards } from "./SemiDashTab";
import { useUsTickFlow, etToKst, etNow, US_SEMI_STOCKS, type UsTickFlow } from "../lib/usTickFlow";
import { bigThreshold, wonStep } from "../lib/useTickFlow";
import { useSeohak } from "../lib/seohak";
import { openExternal } from "../lib/toss";
import { ShortRatioBox } from "./ShortRatioBox";
import { openForeignStockInfo, fetchTossForeignOverview, fetchTossCompanyNews } from "../lib/foreignInfo";
import { fetchOptionExpiries, fetchOptionChain, fetchOptionVolumes, nearStrikesDesc, summarizeOptions, type OptionStrike } from "../lib/usOptions";

const STOCKS = US_SEMI_STOCKS;   // 목록은 lib/usTickFlow 한 벌(배경 수집과 같이)

const URL_SHORT = "https://raw.githubusercontent.com/hanjungwoo3/portfolio-etf-index/main/data/us-short-volume.json";
interface ShortFile { meta: { builtAt: string }; days: { date: string; rows: Record<string, [number, number]> }[] }
async function loadShort(): Promise<ShortFile> {
  const r = await fetch(URL_SHORT, { cache: "no-store" });
  if (!r.ok) throw new Error(`us-short HTTP ${r.status}`);
  return await r.json() as ShortFile;
}

// 원 → "12.3억" / "4,560억" / "1.2조"
function won(v: number, sign = false): string {
  const s = sign ? (v > 0 ? "+" : v < 0 ? "−" : "") : v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (a >= 1e12) return `${s}${(a / 1e12).toFixed(2)}조`;
  if (a >= 1e10) return `${s}${Math.round(a / 1e8).toLocaleString()}억`;
  if (a >= 1e8) return `${s}${(a / 1e8).toFixed(1)}억`;
  return `${s}${Math.round(a / 1e4).toLocaleString()}만`;
}
const tone = (v: number) => (v > 0 ? "text-rose-600" : v < 0 ? "text-blue-600" : "text-gray-500");

/** 그래프 시간창·자료 — 반도체 수급(미국) 네 칸과 해외 종목정보 창(한 칸)이 같이 쓴다. series 마지막 = QQQ */
export function useUsDayView(stockCodes: string[]) {
  // 배경 나스닥 — 나스닥100(QQQ), 국내 탭의 배경 코스피처럼(사용자 2026-11-21 "배경에 나스닥 그래프")
  // 그래프 = 기본 최근 1시간, 휠로 확대·축소(15분~48시간), 끌기·가로 휠로 좌우 이동, 두 번 클릭 = 최근 1시간(사용자 2026-11-21 "1시간만 보여주고 확대/축소, 좌우 스크롤")
  //   네 칸이 같이 움직인다. 자료 = 최근 ~6.6시간 1분봉(400봉) + 48시간 5분봉 — 1분봉이 있는 구간은 1분봉으로
  const q1 = (code: string) => ({ queryKey: ["us-semi-1m", code], queryFn: () => fetchTossUs5mHours(code, 7, "min:1"), refetchInterval: 60_000, staleTime: 30_000, retry: 1 });
  const q5 = (code: string) => ({ queryKey: ["us-semi-5m", code], queryFn: () => fetchTossUs5mHours(code, 48, "min:5"), refetchInterval: 300_000, staleTime: 120_000, retry: 1 });
  const codes = [...stockCodes, "US19990310001"];   // 마지막 = QQQ
  const c1 = useQueries({ queries: codes.map(q1) }), c5 = useQueries({ queries: codes.map(q5) });
  const series = codes.map((_, i) => {
    const a1 = c1[i]?.data ?? [], a5 = c5[i]?.data ?? [];
    const cut = a1[0]?.t ?? Infinity;
    return [...a5.filter(p => p.t < cut), ...a1];
  });
  // 오늘 것만 — 토스 거래일(ET 20:00 데이마켓 시작 ~ 다음 날 20:00 애프터 끝) 한 판(사용자 2026-11-24 "미국도 국내처럼 오늘 것만")
  const lastAll = Math.max(0, ...series.map(a => a[a.length - 1]?.t ?? 0));
  const dayStartOf = (t: number) => {
    const e = etNow(t);   // 그 봉의 ET 날짜·분
    const d = e.min >= 20 * 60 ? e.date : new Date(Date.parse(`${e.date}T12:00:00Z`) - 86400_000).toISOString().slice(0, 10);
    return etEpoch(d, "20:00", e.kstDiff);
  };
  const dayStart = (() => {
    if (!lastAll) return 0;
    let d0 = dayStartOf(lastAll);
    // 새 거래일 봉이 몇 개뿐이면(휴장 전날 ET 20:00 경계에 걸린 한두 봉 — 추수감사절 2026-11-26 실제) 그 앞 거래일로(사용자 2026-11-26 "오늘 미국 휴장인데 어제 그래프 나와야")
    const nNew = Math.max(0, ...series.map(a => a.filter(p => p.t >= d0).length));
    if (nNew < 6 && Date.now() - lastAll > 20 * 60_000) {
      const prevT = Math.max(0, ...series.map(a => a.filter(p => p.t < d0).pop()?.t ?? 0));
      if (prevT) d0 = dayStartOf(prevT);
    }
    return d0;
  })();
  // 정규장 열리기 전(데이·프리)엔 전날 정규장 시작(한국 밤 11:30 무렵)부터 — 정규장 종가가 어떻게 나왔는지까지 한 화면(사용자 2026-12-02 "전날 시작(밤 11시 30분)부터")
  //   주말·휴장은 건너 거래가 있던 마지막 평일 09:30(ET). 정규장이 열린 뒤엔 예전처럼 데이마켓 시작부터
  const regOpenBefore = (t0: number) => {
    const e = etNow(t0);
    for (let k = 0; k < 7; k++) {
      const ds = new Date(Date.parse(`${e.date}T12:00:00Z`) - k * 86400_000).toISOString().slice(0, 10);
      const wd = new Date(`${ds}T12:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const at = etEpoch(ds, "09:30", e.kstDiff);
      if (at < t0 && series.some(a => a.some(p => p.t >= at && p.t < at + 390 * 60_000))) return at;
    }
    return 0;
  };
  const preReg = dayStart > 0 && lastAll < dayStart + 810 * 60_000;   // ET 20:00 + 13.5시간 = 다음 날 09:30
  const prevOpen = dayStart ? regOpenBefore(dayStart) : 0;
  // 자료는 늘 전날 정규장 시작부터(왼쪽으로 끌면 어제 정규장까지, 사용자 2026-12-02 "좌우로 이동 가능하면 어제꺼 있어도 괜찮지 않아?")
  //   기본 화면만 — 정규장 전엔 전날 정규장 시작부터, 정규장이 열린 뒤엔 데이마켓 시작부터(너무 납작해지지 않게)
  const dataStart = prevOpen || dayStart;
  const viewStart = (preReg && prevOpen) || dayStart;
  // 가장 최근에 끝난 정규장 끝(ET 16:00) — 그 전 봉의 % 는 자기 전일 종가 대비, 그 뒤는 정규장 종가 대비
  const regEnd = preReg ? (prevOpen ? prevOpen + 390 * 60_000 : 0) : dayStart ? dayStart + 1200 * 60_000 : 0;
  const seriesToday = series.map(a => a.filter(p => p.t >= dataStart));
  // 장 마감 뒤(최근 20분 동안 봉이 없음)엔 기본 화면 = 마지막 거래일 정규장(ET 09:15~16:15) — 빈 '최근 1시간' 대신(사용자 2026-11-21 "장마감 후에는 바로 전날 그래프")
  const nowMs = Date.now();
  const lastT = lastAll;
  const closed = lastT > 0 && nowMs - lastT > 20 * 60_000;
  const kd0 = etNow().kstDiff;
  // 기본 = 2시간(사용자 2026-11-21 "미국·국내 둘 다 기본 2시간") — 장 마감 뒤엔 마지막 봉까지의 2시간
  const endOf = () => (closed ? lastT + 5 * 60_000 : null);
  // 기본 = 오늘 거래일 시작부터 지금(또는 마지막 봉)까지 한 화면, 최대 12시간 — 빈 왼쪽 없이(사용자 2026-11-24 "기본 12시간, 항상 기본은 한 화면에 다 보이게")
  const autoEnd = endOf() ?? nowMs;
  const autoView = { span: Math.min(36 * 3600_000, Math.max(30 * 60_000, viewStart ? autoEnd - viewStart : 12 * 3600_000)), end: endOf() as number | null };
  void kd0;
  // 지난 거래일을 보여 주는 중이면 흐리게 + 날짜(사용자 2026-11-26 "오늘꺼가 아니면 흐리게? 그래프 날짜도")
  const pastDay = dayStart > 0 && dayStart < dayStartOf(nowMs);
  const dayDate = dayStart ? etNow(dayStart + 12 * 3600_000).date : "";   // 정규장 날짜(ET)
  const dayName = dayDate ? `${+dayDate.slice(5, 7)}/${+dayDate.slice(8, 10)}(${"일월화수목금토"[new Date(`${dayDate}T12:00:00Z`).getUTCDay()]})` : "";
  const autoLabel = pastDay ? `${dayName} 거래 한 화면(미국 날짜)` : closed ? `오늘 거래 한 화면(${kstLabel(lastT, true)}까지)` : "오늘 거래 한 화면";
  const [viewS, setView] = useState<{ span: number; end: number | null } | null>(null);   // null = 자동(2시간 — 장중 지금까지 / 장 마감 뒤 마지막 봉까지), end null = 지금을 따라간다
  const view = viewS ?? autoView;
  const vT1 = view.end ?? nowMs, vT0 = vT1 - view.span;
  // 최대 = 오늘 데이터 전체(최대 12시간) — 그보다 넓히면 왼쪽이 비고 그래프가 오른쪽으로 쪼그라들었다(사용자 2026-11-24 "국내는 안 줄어드는데 미국은 계속 줄어들어")
  const MIN_SPAN = 15 * 60_000, MAX_SPAN = Math.min(36 * 3600_000, Math.max(30 * 60_000, dataStart ? autoEnd - dataStart : 12 * 3600_000));
  // 끝은 지금(따라가기)과 오늘 시작+길이 사이 — 어제로 못 넘어간다
  const fixEnd = (end: number, span: number) => (end >= nowMs - 30_000 ? null : Math.max(end, (dataStart || nowMs - MAX_SPAN) + span));
  const zoom = (f: number, frac: number) => setView(v0 => {
    const v = v0 ?? autoView;
    const t1 = v.end ?? Date.now(), t0 = t1 - v.span, at = t0 + frac * v.span;
    const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, v.span * f));
    const n0 = at - frac * span;
    return { span, end: fixEnd(n0 + span, span) };
  });
  const pan = (dfrac: number) => setView(v0 => { const v = v0 ?? autoView; return { span: v.span, end: fixEnd((v.end ?? Date.now()) + dfrac * v.span, v.span) }; });
  const resetView = () => setView(null);
  const spanLabel = view.span >= 3600_000 ? `${+(view.span / 3600_000).toFixed(1)}시간` : `${Math.round(view.span / 60_000)}분`;
  return { seriesToday, vT0, vT1, zoom, pan, resetView, pastDay, dayName, autoLabel, viewS, view, spanLabel, closed, nowMs, regEnd };
}

export function UsSemiDashTab() {
  const kd = etNow().kstDiff;
  return (
    <div className="space-y-1.5 p-1">
      <div className="text-[11.5px] text-gray-600 leading-snug">
        미국은 외국인·기관·개인 수급을 공개하지 않습니다. 대신 <b>체결이 매수 쪽(빨강)으로 많이 붙나 매도 쪽(파랑)으로 붙나</b>,
        <b> 공매도로 보고된 거래 비중</b>, <b>한국 개인(서학개미) 보유</b>를 봅니다. 정규장은 한국 시각 {etToKst("09:30", kd)}~{etToKst("16:00", kd)}.
      </div>
      {/* 국내 탭과 같은 글자 크기(12px) — 바깥이 기본 14px 라 칩·카드 글자가 컸다(사용자 2026-12-02 "폰트가 왜 이래") */}
      <div className="flex flex-col gap-1.5 text-[12px]">
        <SemiChipRow krInstead />
        <UsSemiMoreCards />
      </div>
      <UsFlowGrid stocks={STOCKS} />
      <div className="text-[10.5px] text-gray-400 leading-snug">
        출처: 토스(체결, 5초마다 최근 100건 — 이 화면을 켠 동안만 쌓입니다. 체결이 아주 많은 종목은 그 사이 일부만 받는 표본이라 금액은 실제보다 작고, 비율(체결강도)로 보는 게 맞습니다. 꺼져 있던 시간은 비어 있습니다), FINRA Reg SHO(일별 공매도 거래량, 다음 날 아침 반영),
        예탁결제원 세이브로(서학개미 보관 금액, 직전 영업일). 금액은 토스 원화 환산. 매수·매도 추천이 아니라 지금 상태입니다.
      </div>
    </div>
  );
}

/** 체결 칸 묶음 — 반도체 수급(미국)과 ETF 구성 '수급보기'가 같이 쓴다(사용자 2026-12-15 "ETF 구성 종목들을 넣어서 보고 싶은데").
 *  종목 수가 달라도 되게 칸마다 자기 훅(FlowCell) — 시간창·확대·마우스 시각은 묶음 전체가 같이 움직인다 */
export type FlowStock = { ticker: string; toss: string; name: string; desc: string };
export function UsFlowGrid({ stocks, wide, sortPct }: { stocks: readonly FlowStock[]; wide?: boolean; sortPct?: boolean }) {
  // 등락률 정렬(사용자 2026-12-15) — 칸이 자기 % 를 알려 주면 CSS order 로만 자리를 바꾼다(다시 만들지 않아 쌓인 체결·훅 그대로)
  const [pcts, setPcts] = useState<Record<string, number>>({});
  const onPct = (code: string, v: number | undefined) => setPcts(m => (v == null || m[code] === v ? m : { ...m, [code]: v }));
  const rank = new Map(sortPct ? [...stocks].sort((a, b) => (pcts[b.toss] ?? -1e9) - (pcts[a.toss] ?? -1e9)).map((x, i) => [x.toss, i]) : []);
  const short = useQuery({ queryKey: ["us-short-volume"], queryFn: loadShort, staleTime: 3 * 3600_000, retry: 1 });
  const seohak = useSeohak();
  const { seriesToday, vT0, vT1, zoom, pan, resetView, pastDay, dayName, autoLabel, viewS, view, spanLabel, closed, regEnd } = useUsDayView(stocks.map(s => s.toss));
  const kd = etNow().kstDiff;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-500">
        <b className="text-gray-700">그래프 {viewS ? `${spanLabel}${view.end ? ` · ${kstLabel(vT1, true)}까지` : " · 지금까지"}` : autoLabel}</b>
        {pastDay ? <span className="text-amber-600">오늘 미국 거래 없음(휴장·주말) — 지난 거래일 {dayName} 그래프를 흐리게 보여 줍니다</span>
          : closed && !viewS && <span className="text-amber-600">미국 장 마감 — 마지막 거래일을 보여 줍니다</span>}
        <span>끌기 = 좌우 이동 · 휠·두 손가락 = 확대·축소(지금 기준) · 두 번 클릭 = 오늘 한 화면</span>
        {/* 기간 단추 — 2·12·24·48시간(사용자 2026-11-21), 장 마감 뒤엔 마지막 봉에서 거꾸로 */}
        {viewS && <button type="button" onClick={resetView} className="px-1.5 py-0.5 rounded border border-gray-300 bg-white font-bold text-gray-600 hover:bg-gray-100">오늘 한 화면으로</button>}   {/* 기간 단추는 뺐다(사용자 2026-11-24) */}
      </div>
      {/* 범례 — 칸마다 있던 것을 맨 위 한 번만(사용자 2026-11-21 "공간을 정리하자 4개 종목을 한번에")(사용자 2026-11-21 "그래프 각 선이 뭔지 설명이 없어?") */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-gray-600">
        <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2.5 bg-rose-300/60" /><i className="inline-block w-2 h-2.5 bg-blue-300/60" />가격(그날 전일 종가 위 빨강·아래 파랑)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-4 h-[2px] bg-amber-500" />체결 누적(매수−매도, 자기 눈금)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-1.5 h-2.5 bg-rose-600" /><i className="inline-block w-1.5 h-2.5 bg-blue-600" />매수(위)·매도(아래) 연하게 + 차이만 진하게(제곱근 눈금)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-4 h-[2px] bg-violet-400" />배경 나스닥100(QQQ, 자기 눈금)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-1.5 h-2.5 bg-slate-400/50" />거래량(맨 아래)</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 border-t border-dashed border-indigo-400" />세로선 = 정규장 시작·끝</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 border-t border-dashed border-gray-400" />전일 종가(날마다 가로선)</span>
      </div>
      {/* 한 줄 둘 — 오른쪽에 옵션 행사가별이 들어가 자리가 모자랐다(사용자 2026-12-17 "자리 부족하면 한줄에 그래프 2개만") */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">   {/* grid-cols-1 = minmax(0,1fr) — 없으면 칸이 줄바꿈 안 되는 글자 폭만큼 화면 밖으로(사용자 2026-12-23 "모바일에서 그래프가 화면을 넘어가") */}   {/* 한 줄 셋 — 마이크론·엔비디아·브로드컴 / 하이닉스 ADR·앤트로픽·AMD(사용자 2026-12-12) */}
        {stocks.map((s, i) => (
          <FlowCell key={s.toss} s={s} kd={kd} chartH={wide ? 260 : undefined} order={rank.get(s.toss)} onPct={sortPct ? onPct : undefined}
                      shortDays={short.data?.days.flatMap(d => d.rows[s.ticker] ? [{ date: d.date, sv: d.rows[s.ticker][0], tv: d.rows[s.ticker][1] }] : [])}
                      pastName={pastDay ? dayName : undefined} bg={seriesToday[stocks.length]} price48={seriesToday[i]} regEnd={regEnd} t0={vT0} t1={vT1} onZoom={zoom} onPan={pan} onReset={resetView}
                      hold={seohak?.hold.find(h => h.t === s.ticker)} holdDate={seohak?.meta.holdDate}
                      dayNet={seohak?.day.net.find(h => h.t === s.ticker)?.net ?? seohak?.day.sell.find(h => h.t === s.ticker)?.net} />
        ))}
      </div>
    </>
  );
}
function FlowCell({ s, order, ...rest }: Omit<React.ComponentProps<typeof StockPanel>, "flow"> & { s: FlowStock; order?: number }) {
  const flow = useUsTickFlow(s.toss);
  return <div className="min-w-0" style={order != null ? { order } : undefined}><StockPanel s={s} flow={flow} {...rest} /></div>;
}

/** 종목 하나 — 해외 종목정보 창 ⚡실시간 자리(사용자 2026-11-27 "이 정보를 기반으로 미국 종목도 종목정보 창"). 반도체 수급(미국) 칸과 같은 그림 */
export function UsStockLive({ ticker, toss, name, desc }: { ticker: string; toss: string; name: string; desc?: string }) {
  const flow = useUsTickFlow(toss);
  const short = useQuery({ queryKey: ["us-short-volume"], queryFn: loadShort, staleTime: 3 * 3600_000, retry: 1 });
  const seohak = useSeohak();
  const v = useUsDayView([toss]);
  const kd = etNow().kstDiff;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
        <b className="text-gray-700">그래프 {v.viewS ? `${v.spanLabel}${v.view.end ? ` · ${kstLabel(v.vT1, true)}까지` : " · 지금까지"}` : v.autoLabel}</b>
        {v.pastDay ? <span className="text-amber-600">오늘 미국 거래 없음 — 지난 거래일 {v.dayName}</span> : v.closed && !v.viewS && <span className="text-amber-600">미국 장 마감 — 마지막 거래일</span>}
        <span>끌기 = 좌우 · 휠 = 확대·축소 · 두 번 클릭 = 오늘 한 화면</span>
      </div>
      <StockPanel s={{ ticker, toss, name, desc: desc ?? "" }} inInfo flow={flow} kd={kd}
                  shortDays={short.data?.days.flatMap(d => d.rows[ticker] ? [{ date: d.date, sv: d.rows[ticker][0], tv: d.rows[ticker][1] }] : [])}
                  pastName={v.pastDay ? v.dayName : undefined} bg={v.seriesToday[1]} price48={v.seriesToday[0]} regEnd={v.regEnd} t0={v.vT0} t1={v.vT1} onZoom={v.zoom} onPan={v.pan} onReset={v.resetView}
                  hold={seohak?.hold.find(h => h.t === ticker)} holdDate={seohak?.meta.holdDate}
                  dayNet={seohak?.day.net.find(h => h.t === ticker)?.net ?? seohak?.day.sell.find(h => h.t === ticker)?.net} />
      <div className="text-[10.5px] text-gray-400">체결은 이 창을 켠 동안만 쌓입니다(반도체 수급(미국) 네 종목은 앱이 배경에서도 쌓음). 공매도 비중은 FINRA 자료에 있는 종목만.</div>
    </div>
  );
}

function StockPanel({ onPct, chartH, s, inInfo, flow, kd, pastName, shortDays, hold, holdDate, dayNet, bg, price48, t0, t1, onZoom, onPan, onReset, regEnd }: {
  regEnd?: number; chartH?: number; onPct?: (code: string, v: number | undefined) => void;
  s: { ticker: string; toss: string; name: string; desc: string }; inInfo?: boolean; flow: UsTickFlow; kd: number; pastName?: string; t0: number; t1: number; onZoom: (f: number, frac: number) => void; onPan: (d: number) => void; onReset: () => void; bg?: { t: number; close: number; base?: number }[]; price48?: { t: number; close: number; base?: number; volume?: number }[];
  shortDays?: { date: string; sv: number; tv: number }[];
  hold?: { amt: number; rank: number; prevRank?: number; prevAmt?: number }; holdDate?: string;
  dayNet?: number;
}) {
  const ms = flow.minutes;
  const kd2 = flow.kisDay;
  const buy = ms.reduce((a, m) => a + m.buyAmt, 0), sell = ms.reduce((a, m) => a + m.sellAmt, 0);
  const bv = ms.reduce((a, m) => a + m.buyVol, 0), sv = ms.reduce((a, m) => a + m.sellVol, 0);
  const last5 = ms.filter(m => !m.est).slice(-5), b5 = last5.reduce((a, m) => a + m.buyVol, 0), s5 = last5.reduce((a, m) => a + m.sellVol, 0);
  // 미국 자정이 지나면 오늘 체결 통이 비어 값이 없다 — 마지막 봉 값·기준으로(장 마감 뒤 화면, 사용자 2026-11-21)
  const lastPx = price48?.[price48.length - 1];
  const pxNow = flow.price ?? lastPx?.close, pxBase = flow.base ?? lastPx?.base;
  const pct0 = pxNow && pxBase ? (pxNow / pxBase - 1) * 100 : undefined;
  // 정규장 밖(데이·프리·애프터) — 보유 카드처럼 정규장 종가·등락은 노란 꼬리표, 큰 % 는 통합(전날 정규장 종가 대비)(사용자 2026-12-02 "여기도 정규장/데이 구분")
  const offReg = !isMarketOpen("US_INDEX");
  const yq = useQuery({ queryKey: ["us-reg-close", s.ticker], queryFn: () => fetchYahooBatch([{ symbol: s.ticker, name: s.ticker }]).then(m => m.get(s.ticker) ?? null), enabled: offReg, staleTime: 10 * 60_000, retry: 1 });
  const rq = yq.data, regPx = rq?.regularPrice, regPct = rq?.regularPct;
  const split = offReg && pxNow && regPx && regPx > 0 && regPct != null && Math.abs(pxNow / regPx - 1) < 0.15
    ? { reg: regPct, ext: (pxNow / regPx - 1) * 100, regPx, ses: usSessionLabel() } : null;
  const pct = split ? comboPct(split.reg, split.ext) : pct0;
  useEffect(() => { onPct?.(s.toss, pct); }, [onPct, s.toss, pct]);
  const bigMin = bigThreshold(flow.big);   // 그 이상이 5건 넘게 쌓이는 가장 높은 단계(국내와 같은 규칙)
  const bigs = flow.big.filter(b => b.amt >= bigMin).slice(0, 30);
  return (
    <div className="relative rounded-xl border border-gray-300 bg-white pg-box p-3 pt-4 mt-1.5">
      <span className={`pg-title absolute -top-3 left-3 px-2 py-0.5 rounded-md border border-gray-300 bg-gray-50 font-bold text-gray-700 ${chartH ? "text-[16px]" : "text-sm"}`}>
        <button type="button" className="hover:underline" onClick={() => (inInfo ? openExternal(`https://www.tossinvest.com/stocks/${s.toss}`) : openForeignStockInfo(s.ticker, s.name, s.toss))} title={inInfo ? "토스에서 보기" : "종목정보(요약·실적·일봉)"}>{s.name} <span className="text-gray-400 font-normal">{s.ticker}</span></button>
        {/* 서학개미 — 종목명 옆 한 줄(사용자 2026-11-21 "이건 종목명 옆으로") */}
        <span className="ml-2 text-[10.5px] font-normal text-gray-600" title={`예탁결제원 세이브로 — 보관 ${holdDate ?? ""} 기준, 하루 순매수는 직전 결제일`}>
          🐜 {hold ? <>보관 {hold.rank}위 ${(hold.amt / 1e9).toFixed(2)}B{hold.prevAmt ? <span className={tone(hold.amt - hold.prevAmt)}>({hold.amt >= hold.prevAmt ? "+" : "−"}${(Math.abs(hold.amt - hold.prevAmt) / 1e6).toFixed(0)}M)</span> : null}</> : <span className="text-gray-400">보관 50위 밖</span>}
          {dayNet != null && <> · 하루 <span className={tone(dayNet)}>{dayNet >= 0 ? "+" : "−"}${(Math.abs(dayNet) / 1e6).toFixed(1)}M</span></>}
        </span>
      </span>
      <div className="flex items-baseline gap-2 flex-wrap">
        {pxNow != null && <b className="text-lg tabular-nums">${pxNow.toFixed(2)}</b>}
        {pct != null && <b className={`text-xl tabular-nums ${tone(pct)}`}>{/* 통합 등락률 크게(사용자 2026-12-10) */}{pct >= 0 ? "+" : ""}{pct.toFixed(2)}%</b>}
        {flow.priceKrw ? <span className="text-[11px] text-gray-400 tabular-nums">{Math.round(flow.priceKrw).toLocaleString()}원</span> : null}
        {split && (
          <span className="self-center inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border border-yellow-400/60 bg-yellow-50 text-[11px] leading-tight whitespace-nowrap"
                title={`큰 % = 전날 정규장 종가 대비(정규 + ${split.ses}) · 정규 = 최근 정규장 등락 · ${split.ses} = 정규장 종가 뒤 움직임`}>
            <span className="text-gray-500">마감</span>
            <span className="text-gray-800 tabular-nums">${split.regPx.toFixed(2)}</span>
            <b className={`tabular-nums ${tone(split.reg)}`}>{split.reg >= 0 ? "+" : ""}{split.reg.toFixed(2)}%</b>
            <span className={`px-1 rounded text-white font-bold tabular-nums ${split.ext > 0 ? "bg-rose-500" : split.ext < 0 ? "bg-blue-500" : "bg-gray-400"}`}>{split.ses} {split.ext >= 0 ? "+" : ""}{split.ext.toFixed(2)}%</span>
          </span>
        )}
        <span className="ml-auto text-[11px] text-gray-500 truncate">{s.desc}</span>
      </div>
      {/* 오늘 체결 요약 */}
      <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5">   {/* 한 줄로(사용자 2026-11-21) */}
        {kd2 ? <>
          {/* 한투 당일 누적(앱+한투) — 장 시작부터 전체, 켜기 전 시간도 포함(사용자 2026-11-21) */}
          <Stat label="순매수 체결(오늘 전체)" v={<span className={tone(kd2.buy - kd2.sell)}>{won((kd2.buy - kd2.sell) * (flow.priceKrw ?? 0), true)}</span>} hint="한국투자 당일 누적 — 매수 체결량 − 매도 체결량을 지금 값으로 환산(장 시작부터)" />
          <Stat label="체결강도(오늘 전체)" v={<span className={tone(kd2.vpow - 100)}>{kd2.vpow.toFixed(1)}%</span>} hint="한국투자 당일 체결강도(매수 ÷ 매도 × 100, 장 시작부터) — 100 위면 사는 쪽이 더 적극적" />
        </> : <>
        <Stat label="순매수 체결" v={<span className={tone(buy - sell)}>{won(buy - sell, true)}</span>} hint="매수 쪽 체결 금액 − 매도 쪽 체결 금액(이 화면이 켜진 동안)" />
        <Stat label="체결강도(오늘)" v={sv ? <span className={tone(bv - sv)}>{Math.round((bv / sv) * 100)}%</span> : "—"} hint="매수 체결량 ÷ 매도 체결량 × 100 — 100 위면 사는 쪽이 더 적극적" />
        </>}
        <Stat label="최근 5분" v={s5 ? <span className={tone(b5 - s5)}>{Math.round((b5 / s5) * 100)}%</span> : "—"} hint="최근 5분 체결강도" />
      </div>
      {/* 그래프 왼쪽 · 큰 체결 오른쪽(국내 반도체 수급처럼, 사용자 2026-11-21) — 좁은 화면은 아래로 */}
      {/* 왼쪽 칸 높이 = 오른쪽(옵션 표) 높이 — 큰 체결 목록이 남는 높이를 다 쓴다(사용자 2026-12-17 "큰체결 높이를 크게") */}
      <div className="sm:flex sm:items-stretch sm:gap-2">
        <div className="sm:flex-1 sm:min-w-0 sm:flex sm:flex-col">
          <div className="relative">
            <div className={pastName ? "opacity-45" : undefined}>
              <FlowChart ms={ms} etDate={flow.etDate} kd={kd} price={price48} bg={bg} base={pxBase} T0={t0} T1={t1} onZoom={onZoom} onPan={onPan} onReset={onReset} regRef={split?.regPx} regEnd={regEnd} live={flow.price} h={chartH} />
            </div>
            {pastName && <span className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 rounded bg-white/90 border border-gray-300 px-1.5 py-0.5 text-[11px] font-bold text-gray-600">{pastName} 거래(미국 날짜) — 오늘 아님</span>}
          </div>
          <div className="mt-0.5 text-[10.5px] text-gray-400">
            {flow.error ? <span className="text-rose-500">체결 받기 실패 — {flow.error}</span>
              : flow.since ? <><span className="text-gray-500">가격·나스닥 = 토스 1분·5분봉 · </span>{ms.some(m => m.kis) && <span className="text-emerald-600">한투로 정확히 나눈 분 {ms.filter(m => m.kis).length}개 · </span>}체결은 한국 시각 {etToKst(flow.since.slice(0, 5), kd)}부터 쌓는 중 · 마지막 {etToKst(flow.last!.slice(0, 5), kd)}{flow.gaps ? ` · 빠진 구간 ${flow.gaps}번` : ""}</>
              : "체결을 기다리는 중 — 장이 쉬는 시간엔 쌓이지 않습니다"}
          </div>
          {/* 큰 체결 — 그래프 아래 왼쪽(사용자 2026-12-17 "큰체결을 그래프 아래 왼쪽에") */}
          <div className="mt-1 sm:flex-1 sm:flex sm:flex-col sm:min-h-[90px]">
            <div className="text-[11px] font-bold text-gray-600">큰 체결({wonStep(bigMin)}원 이상)</div>
            {bigs.length ? (
              <div className="mt-0.5 max-h-[96px] sm:max-h-none sm:flex-1 sm:basis-0 sm:min-h-0 content-start overflow-y-auto overscroll-contain [scrollbar-width:thin] text-[11px] tabular-nums grid grid-cols-2 sm:grid-cols-3 gap-x-3">
                {bigs.map((b, i) => (
                  <div key={i} className="flex gap-1.5 whitespace-nowrap">
                    <span className="text-gray-400">{etToKst(b.time.slice(0, 5), kd)}{b.time.slice(5)}</span>
                    <span className={b.side === "BUY" ? "text-rose-600" : "text-blue-600"}>{b.side === "BUY" ? "매수" : "매도"} {won(b.amt)}</span>
                  </div>
                ))}
              </div>
            ) : <div className="text-[10.5px] text-gray-400">아직 없음</div>}
          </div>
          {/* 뉴스 — 큰 체결 아래(사용자 2026-12-21 "그래프 아래에 뉴스") · 종목정보 창과 같은 토스 뉴스(캐시 공유) */}
          <UsNewsList toss={s.toss} />
        </div>
        <div className="mt-1.5 sm:mt-1 sm:w-[270px] sm:shrink-0">
          {/* 오른쪽 = 옵션 행사가별(기본 열림, 사용자 2026-12-17) — 큰 체결은 그래프 아래 왼쪽으로 옮겼다 */}
          <OptionLadder toss={s.toss} price={pxNow} />
          <ShortRatioBox compact days={shortDays?.map(d => ({ date: d.date, ratio: (d.sv / d.tv) * 100 }))} band={5}
                         help={<>그날 체결된 주식 중 '빌려서 판 것(공매도)'으로 보고된 거래량의 비중입니다(FINRA). 시장조성 물량이 섞여 평소에도 30~50%라 값 자체보다 <b>평소(20일 평균)보다 높아졌는지</b>를 봅니다. 높아지면 하락에 거는 매도가 늘었다는 뜻이고, 공매도 '잔고'는 아닙니다. 하루 늦게 반영됩니다.</>} />
        </div>
      </div>
    </div>
  );
}

// 종목 뉴스 몇 줄 — 토스(한국어 번역), 누르면 원문. companyCode 는 개요에서(종목정보 창과 같은 조회 키라 한 번만 부른다)
function UsNewsList({ toss }: { toss: string }) {
  const ovQ = useQuery({ queryKey: ["toss-foreign-overview", toss], queryFn: () => fetchTossForeignOverview(toss), enabled: !!toss, staleTime: 6 * 3600_000, retry: 1 });
  const cc = ovQ.data?.companyCode ?? "";
  const newsQ = useQuery({ queryKey: ["toss-co-news", cc], queryFn: () => fetchTossCompanyNews(cc), enabled: !!cc, staleTime: 5 * 60_000, refetchInterval: 10 * 60_000, retry: 1 });
  const list = newsQ.data ?? [];
  return (
    <div className="mt-1.5">
      <div className="text-[11px] font-bold text-gray-600">📰 뉴스 <span className="font-normal text-gray-400">토스 · 한국어 번역</span></div>
      {list.length ? (
        <div className="mt-0.5 max-h-[110px] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
          {list.map(n => (
            <button key={n.id} type="button" title={n.text.slice(0, 300)}
                    onClick={() => void fetchTossNewsLink(n.id).then(u => openExternal(u ?? `https://www.tossinvest.com/stocks/${toss}/news`))}
                    className="flex w-full items-baseline gap-1.5 text-left text-[11.5px] leading-snug py-0.5 hover:bg-gray-50">
              <span className="shrink-0 text-[10.5px] text-gray-400 tabular-nums">{n.at.slice(5, 16).replace("T", " ")}</span>
              <span className="min-w-0 truncate text-gray-800">{n.title}</span>
              <span className="shrink-0 text-[10px] text-gray-400">{n.source}</span>
            </button>
          ))}
        </div>
      ) : <div className="text-[10.5px] text-gray-400">{newsQ.isLoading || ovQ.isLoading ? "불러오는 중…" : "뉴스 없음"}</div>}
    </div>
  );
}

// 옵션 한 줄 — 가까운 만기의 풋/콜 비율(미결제)·콜벽·풋벽·맥스페인, 누르면 행사가별 막대(사용자 2026-12-17 "풋 콜 정보")
// 만기 선택·행사가별 펼침은 모든 칸 공통(사용자 2026-12-17 "옵션만기, 행사가별 모든 그래프 공통으로") — 한 칸에서 바꾸면 다 같이
let optShared: { pick: string | null } = { pick: null };
const optSubs = new Set<() => void>();
const setOptShared = (p: Partial<typeof optShared>) => { optShared = { ...optShared, ...p }; optSubs.forEach(f => f()); };
const useOptShared = () => useSyncExternalStore(f => { optSubs.add(f); return () => { optSubs.delete(f); }; }, () => optShared);

// 만기 목록·체인 — 옵션 줄과 행사가별 표가 같은 조회(react-query 캐시로 한 번만)
function useUsOption(toss: string, price?: number) {
  const { pick: sharedPick } = useOptShared();
  const setPick = (d: string) => setOptShared({ pick: d });
  const eq = useQuery({ queryKey: ["us-opt-exp", toss], queryFn: () => fetchOptionExpiries(toss), staleTime: 60 * 60_000, retry: 1 });
  // 기본 = 가장 가까운 금요일 만기 — 종목마다 수·월 만기가 있거나 없어 '맨 앞'이면 칸마다 날짜가 달랐다(사용자 2026-12-17 "16일 18일 그래프마다 다른데")
  // 고른 만기가 이 종목엔 없으면(예: 월·수 만기 없는 종목) 그 뒤 가장 가까운 만기로 — 패널마다 날짜가 최대한 같게
  const pick = sharedPick ? (eq.data?.find(x => x.date >= sharedPick)?.date ?? null) : null;
  const date = pick ?? (eq.data?.find(x => new Date(`${x.date}T00:00:00Z`).getUTCDay() === 5) ?? eq.data?.[0])?.date;
  const cq = useQuery({ queryKey: ["us-opt-chain", toss, date], queryFn: () => fetchOptionChain(toss, date!), enabled: !!date, staleTime: 30 * 60_000, refetchInterval: 30 * 60_000, retry: 1 });
  // 표(OptionBars)와 같은 현재가로 위·아래를 가른다 — 예전엔 1달러로 반올림해 $125.7 → $126 이 되어 $126 행사가가 풀이에선 '아래', 표에선 '위'로 갈렸다(사용자 12-17 NVDA: 풀이 위 콜 14.5만 vs 표 15.2만)
  // 센트 단위로만 다시 계산(13개 합 정도라 가볍다)
  const pxR = price ? Math.round(price * 100) / 100 : undefined;
  // 풀이도 표에 보이는 13개 행사가로 센다 — 두 숫자가 같아야 읽힌다(사용자 2026-12-17 "아래풋 12.9만 ? 7.3만 ?")
  const sm = useMemo(() => (cq.data ? summarizeOptions(cq.data, pxR, 0.1, pxR ? nearStrikesDesc(cq.data, pxR) : undefined) : null), [cq.data, pxR]);
  return { eq, date, sm, setPick };
}

// 오른쪽 칸 = 만기 고르기 + 풀이 + 행사가별(사용자 2026-12-17 "숫자 줄은 없어도 될 거 같고 옵션 해석은 오른쪽 그래프 위에") — 숫자는 풀이 문장 안에
function OptionLadder({ toss, price }: { toss: string; price?: number }) {
  const { eq, date, sm, setPick } = useUsOption(toss, price);
  if (eq.isError || (eq.data && !eq.data.length)) return null;   // 옵션 없는 종목·조회 실패는 통째로 뺀다
  const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  return (
    <div className="mt-1.5 border-t border-gray-100 pt-1">
      <div className="flex items-baseline gap-1 text-[11px]">
        <b className="text-gray-600">옵션</b>
        <span className="text-gray-500">만기</span>
        {eq.data ? (
          <select value={date} onChange={e => setPick(e.target.value)} className="text-[11px] font-bold border border-gray-200 rounded px-0.5 bg-white">
            {eq.data.slice(0, 12).map(x => <option key={x.date} value={x.date}>{md(x.date)}</option>)}
          </select>
        ) : <span className="text-gray-400">…</span>}
        {sm?.maxPain != null && <span className="ml-auto text-gray-500" title="만기일에 옵션을 산 쪽 손실이 가장 커지는 가격 — 만기가 가까우면 주가가 이쪽으로 끌리는 경향이 있다고 본다">맥스페인 <b className="text-gray-900">${sm.maxPain}</b></span>}
      </div>
      {sm ? <><OptionVerdict sm={sm} /><OptionBars strikes={sm.strikes} price={price} maxPain={sm.maxPain} pcr={sm.pcr} putWall={sm.putWall} callWall={sm.callWall} expiry={date} /></>
          : <div className="text-[10.5px] text-gray-400">불러오는 중…</div>}
    </div>
  );
}

// 풋/콜 한 줄 풀이 — 어느 쪽이 우세한지(상방/하방)와 만기까지 가격대(사용자 2026-12-17 "설명 간단하게 · 현재 우세한게 뭔지 상방/하방")
//   기준: 풋/콜(미결제) 0.7 미만 = 콜 우세(상방), 0.7~1 = 약간 상방, 1~1.3 = 약간 하방, 1.3 이상 = 풋 우세(하방)
function OptionVerdict({ sm }: { sm: ReturnType<typeof summarizeOptions> }) {
  if (sm.pcr == null) return null;
  const r = sm.pcr;
  // 비율 = 현재가 아래 풋 ÷ 위 콜(usOptions.summarizeOptions) — 0.9~1.1 은 팽팽
  const sp = sm.split;
  const man = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(1)}만` : v.toLocaleString());
  // 단순하게(사용자 2026-12-17 "풀이를 단순하게") — 한 줄: 꼬리표 + 위 콜 : 아래 풋 (범위·맥스페인은 표 안 선으로)
  const { tag, tagCls: cls } = optTone(r);
  return (
    <div className="mt-0.5 text-[11px] leading-snug text-gray-600 space-y-0.5">
      <div>
        <span className={`mr-1 px-1.5 py-px rounded font-bold ${cls}`}>{tag}</span>
        {sp ? <>위 콜 <b className="text-rose-600">{man(sp.callAbove)}</b> : 아래 풋 <b className="text-blue-600">{man(sp.putBelow)}</b></> : <>풋/콜 <b>{r.toFixed(2)}</b></>}
      </div>
      {/* 범위·맥스페인 줄은 표의 선(저항·지지·맥스페인)과 겹쳐 뺐다(사용자 2026-12-17 "이건 삭제해도 되지 않아 ?") */}
    </div>
  );
}

// 행사가별 — 국내 옵션 칸과 같은 꼴(사용자 2026-12-17 "국내 처럼 못해 ?"): 현재가 근처 13개, 왼쪽 풋·오른쪽 콜, 진한 막대 = 미결제(쌓인 계약), 회색 = 오늘 거래량(따로 눈금)
//   국내의 '어제 대비 미결제 증감'은 토스 미국 옵션 응답에 없어 미결제 자체로 그린다. 거래량 = 26계약 묶음 1콜, 5분마다
function OptionBars({ strikes, price, maxPain, pcr, putWall, callWall, expiry }: { strikes: OptionStrike[]; price?: number; maxPain: number | null; pcr?: number | null; putWall?: number | null; callWall?: number | null; expiry?: string }) {
  const rows = nearStrikesDesc(strikes, price ?? maxPain ?? undefined);
  const codes = rows.flatMap(r => [r.cg, r.pg]).filter((x): x is string => !!x);
  const [help, setHelp] = useState(false);
  const vq = useQuery({ queryKey: ["us-opt-vol", codes.join(",")], queryFn: () => fetchOptionVolumes(codes), enabled: codes.length > 0, staleTime: 4 * 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  if (rows.length < 2) return <div className="text-[11px] text-gray-400 py-1">현재가 근처에 행사가가 없습니다</div>;
  const vol = (g?: string) => (g ? vq.data?.get(g) : undefined);
  const tot = rows.reduce((t, r) => ({ p: t.p + r.p, c: t.c + r.c, pv: t.pv + (vol(r.pg) ?? 0), cv: t.cv + (vol(r.cg) ?? 0) }), { p: 0, c: 0, pv: 0, cv: 0 });
  // 현재가 위·아래 합(이 13개) — 방향을 읽는 쪽 = 위 콜·아래 풋, 이미 돈 되는 쪽(위 풋·아래 콜)은 옅게(사용자 2026-12-17 "풋 미결제 총액도 상 하로 나눠서")
  const hasPx = !!price && price > 0;
  const up = (r: OptionStrike) => hasPx && r.k > price!;
  const sideSum = (f: (r: OptionStrike) => number, above: boolean) => rows.filter(r => up(r) === above).reduce((t, r) => t + f(r), 0);
  const kk = (v: number) => (v >= 10000 ? `${(v / 10000).toFixed(1)}만` : v.toLocaleString());
  const max = Math.max(1, ...rows.flatMap(r => [r.c, r.p]));
  const vmax = Math.max(1, ...rows.flatMap(r => [vol(r.cg) ?? 0, vol(r.pg) ?? 0]));
  const w = (v: number) => `${Math.max(v / max * 100, v ? 2 : 0)}%`;
  const vw = (v?: number) => `${Math.max(0, (v ?? 0) / vmax * 100)}%`;
  const kf = (v?: number) => (!v ? "" : v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`);
  const pxAfter = price && price > 0 ? rows.findIndex(r => r.k < price) : -1;
  const vpcr = tot.cv > 0 ? tot.pv / tot.cv : null;
  const hasRange = putWall != null && callWall != null && putWall < callWall;
  // 맥스페인 선(사용자 2026-12-17 "저항처럼 맥스페인도 표에") — 표 13개 안이면 그 행 위, 밖이면 표 맨 위·맨 아래에 ↑/↓ 로
  const mpLine = (where: string) => <OptLevelLine kind="mp" value={maxPain!} arrow={where} unit="$" />;
  const mpAbove = maxPain != null && rows.length > 0 && maxPain > rows[0].k;
  const mpBelow = maxPain != null && rows.length > 0 && maxPain < rows[rows.length - 1].k;
  return (
    <div className="mt-1 text-[10px] tabular-nums">
      {vpcr != null && <div className="mb-0.5 text-[11px]"><span className="text-gray-500">풋/콜 거래량(오늘·이 13개)</span> <b className={vpcr >= 1 ? "text-blue-600" : "text-rose-600"}>{vpcr.toFixed(2)}</b>
        <span className="text-gray-400"> · 풋 {tot.pv.toLocaleString()} · 콜 {tot.cv.toLocaleString()}계약</span></div>}
      {/* 풀이(사용자 2026-12-18 "다 같이 진행") — 토스엔 어제 대비 증감이 없어 '덩어리 나이'는 빠지고, 붐빈 곳은 거래량으로 */}
      <OptReadBox lines={optRead({ rows: rows.map(r => ({ k: r.k, cOi: r.c, pOi: r.p, cVol: vol(r.cg), pVol: vol(r.pg) })), px: price, callWall, putWall, maxPain, expiry,
        size: { mult: 100, unit: "$" }, fmtK: k => `$${k % 1 ? k.toFixed(1) : k}` })} />
      <div className="grid grid-cols-[3.6em_1fr_3.6em_1fr_3.6em] text-gray-400 mb-0.5">
        <span className="col-span-2 text-gray-600 font-bold">◀ 풋 미결제 <span className="text-blue-600">({tot.p.toLocaleString()})</span></span>
        <span className="text-center">행사가</span>
        <span className="col-span-2 text-right text-gray-600 font-bold">콜 미결제 <span className="text-rose-600">({tot.c.toLocaleString()})</span> ▶</span>
      </div>
      {hasPx && (
        <div className="grid grid-cols-[1fr_auto_1fr] gap-x-1 mb-0.5 text-[10px] leading-tight">
          <span className="text-left">위 <span className="text-blue-400">{kk(sideSum(r => r.p, true))}</span> · 아래 <b className="text-blue-600">{kk(sideSum(r => r.p, false))}</b></span>
          <span className="text-gray-400">현재가 기준</span>
          <span className="text-right">위 <b className="text-rose-600">{kk(sideSum(r => r.c, true))}</b> · 아래 <span className="text-rose-400">{kk(sideSum(r => r.c, false))}</span></span>
        </div>
      )}
      <div className={`rounded px-0.5 ${pcr != null ? optTone(pcr).box : ""}`}>
      {mpAbove && mpLine("↑ ")}
      {rows.map((r, i) => (
        <div key={r.k}>
          {r.k === maxPain && mpLine("")}
          {/* 범위 선(사용자 2026-12-17 "범위도 선으로 표시") — 저항 = 위 콜 최다 행 위, 지지 = 아래 풋 최다 행 아래 */}
          {hasRange && r.k === callWall && <OptLevelLine kind="res" value={callWall!} unit="$" />}
          {i === pxAfter && <div className="flex items-center gap-1 h-[11px] text-[9px] text-amber-600"><span className="flex-1 border-t border-dashed border-amber-500" />현재 ${price!.toFixed(1)}<span className="flex-1 border-t border-dashed border-amber-500" /></div>}
          <div className={`grid grid-cols-[3.6em_1fr_3.6em_1fr_3.6em] items-center h-[13px] ${r.k === maxPain ? "bg-gray-100" : ""}`}
               title={`$${r.k} — 콜 미결제 ${r.c.toLocaleString()} · 오늘 거래 ${(vol(r.cg) ?? 0).toLocaleString()} / 풋 미결제 ${r.p.toLocaleString()} · 오늘 거래 ${(vol(r.pg) ?? 0).toLocaleString()}${r.k === maxPain ? " · 맥스페인" : ""}`}>
            <span className="text-left text-blue-600">{r.p ? r.p.toLocaleString() : ""}</span>
            <div className="relative h-[9px]">
              <div className="absolute right-0 h-full rounded-l-sm bg-gray-200" style={{ width: vw(vol(r.pg)) }} />
              {vol(r.pg) ? <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[8px] leading-none text-gray-400">{kf(vol(r.pg))}</span> : null}
              <div className={`absolute right-0 top-[2px] h-[5px] rounded-l-sm bg-blue-500 ${up(r) ? "opacity-35" : ""}`} style={{ width: w(r.p) }} />
            </div>
            <span className={`text-center ${r.k === maxPain ? "font-bold text-gray-900" : "text-gray-700"}`}>{r.k % 1 ? r.k.toFixed(1) : r.k}</span>
            <div className="relative h-[9px]">
              <div className="absolute left-0 h-full rounded-r-sm bg-gray-200" style={{ width: vw(vol(r.cg)) }} />
              {vol(r.cg) ? <span className="absolute right-0 top-1/2 -translate-y-1/2 text-[8px] leading-none text-gray-400">{kf(vol(r.cg))}</span> : null}
              <div className={`absolute left-0 top-[2px] h-[5px] rounded-r-sm bg-rose-500 ${hasPx && !up(r) ? "opacity-35" : ""}`} style={{ width: w(r.c) }} />
            </div>
            <span className="text-right text-rose-600">{r.c ? r.c.toLocaleString() : ""}</span>
          </div>
          {hasRange && r.k === putWall && <OptLevelLine kind="sup" value={putWall!} unit="$" />}
        </div>
      ))}
      {mpBelow && mpLine("↓ ")}
      </div>
      {/* 범례는 숨기고 눌러야 보이게(사용자 2026-12-17 "설명은 삭제 · 숨기고 클릭하면 보이게") */}
      <button type="button" onClick={() => setHelp(v => !v)} className="mt-0.5 text-[10px] text-gray-400 hover:text-blue-600">{help ? "▾ 보는 법 닫기" : "▸ 보는 법"}</button>
      {help && <div className="text-gray-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-blue-500 rounded-sm" />풋 미결제</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-rose-500 rounded-sm" />콜 미결제</span>
        <span className="inline-flex items-center gap-1"><i className="inline-block w-3 h-2 bg-gray-200 rounded-sm" />회색 막대·작은 숫자 = 오늘 거래량(따로 눈금)</span>
        <span>· 옅은 막대 = 이미 돈이 되는 쪽(현재가 위 풋·아래 콜) — 방향은 위 콜 vs 아래 풋으로 읽는다 · 보라 점선 = 맥스페인(표 밖이면 ↑↓) · 빨강 선 = 저항(위 콜 최다) · 파랑 선 = 지지(아래 풋 최다) · 표 테두리·배경 = 판정 · 어제 대비 증감은 토스에 없어 미결제 자체</span>
      </div>}
    </div>
  );
}

function Stat({ label, v, hint }: { label: string; v: React.ReactNode; hint: string }) {
  return (
    <span title={hint} className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-[11px] text-gray-500">{label}</span>
      <b className="text-[13px] tabular-nums">{v}</b>
    </span>
  );
}

// 48시간 그래프(사용자 2026-11-21 "그래프를 48시간으로 고정") — 가로축 = 지금부터 48시간 전까지(실제 시각).
//   가격·배경 나스닥 = 토스 5분봉 48시간 · 매수·매도 막대·체결 누적 = 이 기기가 쌓은 오늘 체결(15분씩 묶어 막대) · 세로선 = 날마다 장 구간(ET 04:00·09:30·16:00·20:00)
//   글자(현재가·최고·최저·체결 누적)는 국내 반도체 수급과 같은 꼴 — svg 가 가로로 늘어나므로 HTML 로 얹는다
// 막대 묶음 = 보이는 길이에 맞춰(2시간 이하 1분, 6시간 2분, 12시간 5분, 24시간 10분, 그 이상 15분)
const binOf = (h: number) => (h <= 2 ? 1 : h <= 6 ? 2 : h <= 12 ? 5 : h <= 24 ? 10 : 15) * 60_000;
/** ET 날짜 + "HH:MM" → 시각(ms). kstDiff = KST − ET(분) */
const etEpoch = (date: string, t: string, kstDiff: number) =>
  Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5)) - (540 - kstDiff) * 60_000;
const kstLabel = (ms: number, withDay = false) => { const d = new Date(ms + 9 * 3600_000); const hm = d.toISOString().slice(11, 16); return withDay ? `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hm}` : hm; };

// 마우스 시각 공유 — 미국 칸들이 같은 시간 축(useUsDayView)이라 시각 하나로 모두 세로선·말풍선
let hovNow: number | null = null;
const hovSubs = new Set<(t: number | null) => void>();
function setHovT(t: number | null) { hovNow = t; hovSubs.forEach(f => f(t)); }
function useHovT() {
  const [t, setT] = useState(hovNow);
  useEffect(() => { hovSubs.add(setT); return () => { hovSubs.delete(setT); }; }, []);
  return t;
}

function FlowChart({ h = 250, ms, etDate, kd, price, bg, base, T0, T1, onZoom, onPan, onReset, regRef, regEnd, live }: {
  ms: { t: string; buyAmt: number; sellAmt: number; close: number; est?: boolean }[]; etDate: string; kd: number;
  price?: { t: number; close: number; base?: number; volume?: number }[]; bg?: { t: number; close: number; base?: number }[]; base?: number;
  h?: number;   // 그래프 높이(기본 250, ETF 수급보기 380)
  T0: number; T1: number; onZoom: (f: number, frac: number) => void; onPan: (d: number) => void; onReset: () => void; regRef?: number; regEnd?: number; live?: number;   // 정규장 밖 — 최고·최저·현재가 % 를 최근 정규장 종가 대비로(노란 꼬리표 데이·프리·애프터와 같은 기준, 사용자 2026-12-02 "1로")
}) {
  const BIN = binOf((T1 - T0) / 3600_000);
  // 휠 = 확대·축소(마우스 자리 기준), 가로 휠·shift+휠 = 좌우, 끌기 = 좌우 — React onWheel 은 passive 라 직접 등록(페이지 스크롤을 막아야)
  const boxRef = useRef<HTMLDivElement>(null);
  // 오른쪽 글자 자리(PR) = 화면 px 로 약 105px — 칸이 좁아지면(한 줄 둘·옵션 칸) 현재가 이름표가 칸 밖으로 넘쳤다(사용자 2026-12-17 "현재가 부분 폭이 좁아")
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const PR = boxW > 0 ? Math.min(220, Math.max(92, Math.ceil((105 * 600) / boxW))) : 92;
  const prR = useRef(PR); prR.current = PR;
  const zr = useRef({ onZoom, onPan }); zr.current = { onZoom, onPan };
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const on = (e: WheelEvent) => {
      const r = el.getBoundingClientRect(); if (!r.width) return;
      e.preventDefault();
      const plotW = r.width * ((600 - prR.current - 8) / 600);
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) zr.current.onPan((e.deltaX || e.deltaY) / plotW);
      else zr.current.onZoom(Math.exp(e.deltaY * 0.0008), 1);   // 오른쪽 끝(지금 가격) 기준 확대·축소 — 국내와 같게(사용자 2026-11-24 "국내는 현재가격 기준, 국내 기준으로 다 맞추자")   // 마우스 자리 기준 확대·축소 — 국내처럼(사용자 2026-11-24 "미국도 국내처럼"). 끝에 붙어 있으면 계속 지금을 따라간다
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  });   // 매번 다시 단다 — 자료가 오기 전(빈 칸)과 뒤(그래프)의 상자가 다르다
  const drag = useRef<number | null>(null);
  // 마우스를 올린 시각 — 칸 넷이 같이 움직인다(시각 공유, 국내 반도체 수급처럼, 사용자 2026-12-02 "마우스 오버시 시간이 안 나와" · "모든 그래프 같이 움직이게")
  const hovT = useHovT();
  const pinchD = useRef(0);   // 두 손가락 거리
  const boxProps = {
    ref: boxRef,
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { drag.current = e.clientX; (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId); },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (drag.current == null) {
        if (e.pointerType === "mouse") { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); if (r.width) setHovT(T0 + (((e.clientX - r.left) / r.width) * 600 - 4) / (600 - PR - 8) * (T1 - T0)); }
        return;
      }
      const w = (e.currentTarget as HTMLDivElement).getBoundingClientRect().width * ((600 - PR - 8) / 600);
      const dx = e.clientX - drag.current; drag.current = e.clientX;
      if (w) onPan(-dx / w);   // 끌기 = 좌우 이동 — 국내처럼(사용자 2026-11-24, 예전 2026-11-21 오른쪽 끝 고정 확대에서 바꿈)
    },
    onPointerUp: () => { drag.current = null; },
    onPointerLeave: () => setHovT(null),
    onDoubleClick: onReset,
    "data-noswipe": true,   // 모바일: 그래프 위 손짓은 탭 넘기기 말고 그래프만(사용자 2026-11-24)
    // 두 손가락 = 오른쪽 끝 고정 확대·축소(사용자 2026-11-24 "모바일에서 확대/축소가 안 돼")
    onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => { if (e.touches.length === 2) { pinchD.current = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); drag.current = null; } },
    onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 2 || !pinchD.current) return;
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const f = pinchD.current / d;
      if (Math.abs(f - 1) < 0.04) return;
      pinchD.current = d; onZoom(f, 1);
    },
    onTouchEnd: () => { pinchD.current = 0; },
  };
  const W = 600, H = 250, mid = 150, top = 8;   // 세로를 늘렸다(사용자 2026-11-21 "새로로 조금 더") 190 → 250   // PR = 오른쪽 끝 글자 자리(viewBox px)
  const uid = useId().replace(/:/g, "");   // clipPath id — 칸이 넷이라 겹치지 않게
  const real = ms.filter(m => !m.est).map(m => ({ ...m, at: etEpoch(etDate, m.t, kd) }));
  // 가격 = 5분봉 + 끝에 지금 체결가(5분봉은 진행 중인 봉이 늦다)
  const pts: { t: number; close: number; base?: number; volume?: number }[] = [...(price ?? [])];
  const lastReal = real[real.length - 1];
  if (lastReal && (!pts.length || lastReal.at > pts[pts.length - 1].t)) pts.push({ t: lastReal.at, close: lastReal.close, base: pts[pts.length - 1]?.base ?? base });
  if (pts.length < 2) return <div {...boxProps} style={{ height: h }} className="mt-1 rounded-md border border-dashed border-gray-200 flex items-center justify-center text-[11px] text-gray-400">가격을 받는 중…</div>;
  const x = (t: number) => ((t - T0) / (T1 - T0)) * (W - PR - 8) + 4;
  const inR = <T extends { t: number }>(a: T[]) => a.filter(p => p.t >= T0 && p.t <= T1);
  const P = inR(pts);
  if (P.length < 2) return <div {...boxProps} style={{ height: h }} className="mt-1 rounded-md border border-dashed border-gray-200 flex items-center justify-center text-[11px] text-gray-400 cursor-grab select-none">이 구간엔 거래가 없습니다 — 끌어서 옮기거나 두 번 클릭(처음 화면)</div>;
  const prices = P.map(p => p.close);
  // 종목 가격은 날마다 자기 기준가(그 전 정규장 종가) 위 빨강·아래 파랑(사용자 2026-11-21 "나스닥은 선으로만, 종목에 색상") — 봉의 base 가 바뀌는 곳에서 나눈다
  const pGroups: { base: number; from: number; pts: typeof P }[] = [];
  for (const p of P) {
    const g = pGroups[pGroups.length - 1];
    if (p.base && (!g || g.base !== p.base)) pGroups.push({ base: p.base, from: p.t, pts: [p] });
    else if (g) g.pts.push(p);
  }
  // 봉의 기준가는 토스가 ET 20:00(데이마켓 시작)에 바꾼다 — 전일 종가 점선·색칠은 정규 끝(ET 16:00) 세로선에서 나눈다
  //   (애프터는 방금 끝난 정규장 종가 대비, 사용자 2026-12-09 "전일종가 가로 점선은 어제 정규끝 세로 선까지")
  for (let gi = 1; gi < pGroups.length; gi++) {
    const g = pGroups[gi], prev = pGroups[gi - 1];
    let cut = 0;
    for (let d = 0; d < 5 && !cut; d++) {
      const ds = new Date(Date.parse(`${etNow(g.from).date}T12:00:00Z`) - d * 86400_000).toISOString().slice(0, 10);
      const wd = new Date(`${ds}T12:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const at = etEpoch(ds, "16:00", kd);
      if (at <= g.from) cut = at;
    }
    if (!cut || cut <= prev.from) continue;
    const k = prev.pts.findIndex(p => p.t > cut);
    if (k < 0) continue;
    g.pts = [...prev.pts.slice(k), ...g.pts];
    prev.pts = prev.pts.slice(0, k + 1);   // 정규 끝 봉까지 — 선이 끊기지 않게 경계 봉은 양쪽에
    g.from = cut;
  }
  // 애프터 중(ET 16:00~20:00)엔 토스가 아직 기준가를 안 바꿔 다음 구간이 없다 — 정규장 종가(regRef)로 새 구간을 직접 만든다(사용자 2026-12-10 "정규끝나고 가로선 없어")
  {
    const g = pGroups[pGroups.length - 1];
    if (g && regRef && regEnd && g.base !== regRef && g.from < regEnd) {
      const k = g.pts.findIndex(p => p.t > regEnd);
      if (k >= 0) { pGroups.push({ base: regRef, from: regEnd, pts: g.pts.slice(k) }); g.pts = g.pts.slice(0, k + 1); }
    }
  }
  // 기준가(전일 종가)는 가까울 때만 눈금에 넣는다 — 1시간처럼 좁게 보면 멀리 있는 전일 종가에 눌려 가격선이 납작해졌다(사용자 2026-11-21 확대 화면)
  const rawR = (Math.max(...prices) - Math.min(...prices)) || Math.max(...prices) * 0.002;
  const nearBase = (b: number) => b >= Math.min(...prices) - rawR * 1.5 && b <= Math.max(...prices) + rawR * 1.5;
  const pVals = [...prices, ...pGroups.map(g => g.base).filter(nearBase)];
  const pMin = Math.min(...pVals), pMax = Math.max(...pVals), pr = pMax - pMin || 1;
  const py = (p: number) => top + 10 + (1 - (p - pMin) / pr) * (mid - top - 24);
  // 선은 40분 넘게 빈 곳(주말·쉬는 시간)에서 끊는다
  const segs = (a: { t: number }[], yf: (i: number) => number) => {
    const out: string[] = []; let cur: string[] = [];
    a.forEach((p, i) => { if (i && p.t - a[i - 1].t > 40 * 60_000) { if (cur.length > 1) out.push(cur.join(" ")); cur = []; } cur.push(`${x(p.t)},${yf(i)}`); });
    if (cur.length > 1) out.push(cur.join(" "));
    return out;
  };
  // 막대 — 15분씩 묶음
  const bins = new Map<number, { buy: number; sell: number }>();
  for (const m of real) { if (m.at < T0 - BIN || m.at > T1) continue; const k = Math.floor(m.at / BIN) * BIN; const b = bins.get(k) ?? { buy: 0, sell: 0 }; b.buy += m.buyAmt; b.sell += m.sellAmt; bins.set(k, b); }
  const bw = Math.max(1.2, (BIN / (T1 - T0)) * (W - PR - 8) - 0.5);
  // 막대 높이 기준 = 최근 3시간 중 가장 큰 막대 — 24시간 전체로 맞추면 정규장 막대에 눌려 애프터장(지금) 막대가 0 높이로 안 보였다
  //   (사용자 2026-11-21 "지금 거래가 있는데 그래프가 갱신 안 되는 것 같은데?"). 그보다 큰 예전 막대는 칸 끝에서 자른다
  //   → 다시(사용자 2026-11-21 "상하 차이만 칠해야") — 순매수·순매도(차이)만, 높이는 제곱근 눈금(큰 막대가 넘치지 않고 작은 애프터장 막대도 보이게)
  //   → 매수·매도 각각 연하게 + 차이만 덜 진하게, 위아래 폭은 가운데 띠만(사용자 2026-11-21 "상하 폭을 줄이고, 각각 흐린 그래프 위에 차이만")
  const maxAmt = Math.max(1, ...[...bins.values()].map(b => Math.max(b.buy, b.sell)));
  const BAR_UP = 52, BAR_DN = 52;   // 가운데 선 위·아래 최대 높이(viewBox px) — 그래프 전체를 쓰지 않는다
  const barH = (v: number, room: number) => Math.sqrt(Math.min(1, Math.max(0, v) / maxAmt)) * room;
  // 체결 누적(주황) — 기록이 있는 분만
  let cum = 0; const cumsAll = real.map(m => (cum += m.buyAmt - m.sellAmt));   // 누적은 하루 처음부터, 그리는 건 보이는 구간만
  const vis = real.map((m, i) => ({ at: m.at, c: cumsAll[i] })).filter(p => p.at >= T0 && p.at <= T1);
  const cums = vis.map(p => p.c);
  const cLo = Math.min(0, ...cums), cHi = Math.max(0, ...cums), cR = cHi - cLo || 1;
  const cy = (c: number) => top + 6 + (1 - (c - cLo) / cR) * (H - top - 30);
  // 배경 나스닥100(QQQ) — 자기 눈금, 가로 점선 = 가장 최근 봉의 기준(어제 종가)
  const B = inR(bg ?? []);
  const bBase = [...B].reverse().find(p => p.base)?.base;   // 가장 최근 날 기준(왼쪽 아래 등락률)
  const bVals = B.map(p => p.close);
  const bMin = Math.min(...bVals), bMax = Math.max(...bVals), br = bMax - bMin || 1;
  const by = (c: number) => top + (1 - (c - bMin) / br) * (H - top - 16);
  const bLast = B[B.length - 1], bPct = bLast && bBase ? (bLast.close / bBase - 1) * 100 : undefined;
  // 거래량(5분봉) — 맨 아래 옅은 회색 띠, 24시간 전체(체결을 못 쌓은 시간도 보인다, 사용자 2026-11-21 "거래량도 아래에 넣을까?")
  const VH = 26, vMax = Math.max(1, ...P.map(p => p.volume ?? 0));
  const step = P.length > 1 ? Math.max(60_000, Math.min(...P.slice(1).map((p, i) => p.t - P[i].t))) : 5 * 60_000;   // 봉 간격(1분·5분)
  const vw = Math.max(0.8, (step / (T1 - T0)) * (W - PR - 8) - 0.2);
  // 세로선 — 범위 안 날짜마다 ET 프리 시작·정규 시작·정규 끝·애프터 끝
  const marks: { at: number; label: string }[] = [];
  for (let d = -3; d <= 1; d++) {
    const ds = new Date(Date.parse(`${etDate}T12:00:00Z`) + d * 86400_000).toISOString().slice(0, 10);
    const wd = new Date(`${ds}T12:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    for (const [t, l] of [["09:30", "정규 시작"], ["16:00", "정규 끝"]] as const) {   // 정규장 시작·끝 두 개만(사용자 2026-11-23)   // 이름 다 붙이고 진하게(사용자 2026-11-23 "세로선이 안 보여")
      const at = etEpoch(ds, t, kd);
      if (at > T0 && at < T1) marks.push({ at, label: l });
    }
  }
  const lx = (t: number) => (x(t) / W) * 100, ly = (y: number) => (y / H) * 100;
  // % = 그 시점이 속한 날의 전일 종가 대비(색칠 기준과 같게) — 글자색도 부호대로(사용자 2026-11-21 "최고가 -2.55 인데 빨간색?")
  // 정규장 밖 기준(regRef)은 그 정규장이 끝난 뒤 봉에만 — 앞쪽 정규장 봉은 자기 전일 종가 대비(정규장 등락 그대로)
  const refAt = (t: number, own?: number) => (regRef && (!regEnd || t > regEnd) ? regRef : own ?? base);
  const pc = (p: number, b = base) => (b && b > 0 ? ` ${p >= b ? "+" : ""}${((p / b - 1) * 100).toFixed(2)}%` : "");
  const pcTone = (p: number, b = base) => (b && b > 0 ? (p > b ? "text-rose-600" : p < b ? "text-blue-600" : "text-gray-600") : "text-gray-600");
  // 최고·최저 = 전일 종가 이후(오늘 구간, 지금 기준가가 같은 봉들)만(사용자 2026-11-21 "최고를 전일 종가 이후로")
  //   → 확대·이동이 생겨 '지금 화면에 보이는 구간'의 최고·최저로(사용자 2026-11-21 "최고가가 현재 그래프 상에서 최고가로") — % 는 그 점이 속한 날의 전일 종가 대비 그대로
  const todayP = P;
  const tPr = todayP.map(p => p.close);
  const hi = Math.max(...tPr), lo = Math.min(...tPr), hiP = todayP[tPr.indexOf(hi)], loP = todayP[tPr.indexOf(lo)], lastP = P[P.length - 1];
  // 현재가 글자 = 머리 줄과 같은 실시간 체결가(5분봉 끝값은 늦다, 사용자 2026-12-02 "상단과 현재가가 달라") — 끝 봉이 지금 근처일 때만
  const nowC = live && lastP.t >= Date.now() - 15 * 60_000 ? live : lastP.close;
  const cLast = cums[cums.length - 1] ?? 0;
  let yPrice = ly(py(nowC)), yCum = cums.length ? ly(cy(cLast)) : -99;
  // 현재가(두 줄)·체결(한 줄) 이름표가 겹치지 않게 — 위·아래 끝에 몰려 잘려 붙어도 간격을 지킨다(사용자 2026-12-02 "가격은 겹치지 않게")
  yPrice = Math.max(7, Math.min(92, yPrice)); yCum = Math.max(5, Math.min(94, yCum));
  if (cums.length) {
    const NEED = 15;   // 두 이름표 가운데 사이 최소 간격(그래프 높이 %)
    const priceTop = yPrice <= yCum;
    let a = priceTop ? yPrice : yCum, b = priceTop ? yCum : yPrice;   // a = 위, b = 아래
    if (b - a < NEED) {
      const m = (a + b) / 2; a = m - NEED / 2; b = m + NEED / 2;
      if (a < 6) { a = 6; b = a + NEED; }
      if (b > 93) { b = 93; a = b - NEED; }
    }
    if (priceTop) { yPrice = a; yCum = b; } else { yCum = a; yPrice = b; }
  }
  const lab = "absolute pointer-events-none text-[10px] tabular-nums px-0.5 rounded bg-white/80 whitespace-nowrap";
  return (
    <div {...boxProps} className="relative mt-1 cursor-grab active:cursor-grabbing select-none touch-pan-y">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: h }} preserveAspectRatio="none">
        {/* 배경 나스닥100(QQQ) — 선만(사용자 2026-11-21 "나스닥은 선으로만") */}
        {B.length > 1 && segs(B, i => by(B[i].close)).map((pp, i) => <polyline key={i} fill="none" stroke="#a78bfa" strokeWidth={1.1} opacity={0.75} points={pp} />)}
        {P.map(p => p.volume ? <rect key={`v${p.t}`} x={x(p.t) - vw / 2} y={H - 14 - (p.volume / vMax) * VH} width={vw} height={(p.volume / vMax) * VH} fill="#94a3b8" opacity={0.35} /> : null)}
        <line x1={0} x2={W - PR} y1={mid} y2={mid} stroke="#d1d5db" strokeWidth={0.6} />
        {marks.map(m => <line key={m.at} x1={x(m.at)} x2={x(m.at)} y1={0} y2={H - 14} stroke="#6366f1" strokeDasharray="3 3" strokeWidth={1} opacity={m.label.startsWith("정규") ? 0.8 : 0.5} vectorEffect="non-scaling-stroke" />)}
        {/* 매수(위)·매도(아래) 각각 연하게 + 그 차이(순매수 빨강 위 / 순매도 파랑 아래)만 덜 진하게 — 가운데 띠 안에서만 */}
        {[...bins.entries()].map(([k, b]) => { const cx = x(k + BIN / 2); return (
          <g key={k}>
            <rect x={cx - bw / 2} y={mid - barH(b.buy, BAR_UP)} width={bw} height={barH(b.buy, BAR_UP)} fill="#f43f5e" opacity={0.18} />
            <rect x={cx - bw / 2} y={mid} width={bw} height={barH(b.sell, BAR_DN)} fill="#3b82f6" opacity={0.18} />
            {b.buy >= b.sell
              ? <rect x={cx - bw / 2} y={mid - barH(b.buy - b.sell, BAR_UP)} width={bw} height={barH(b.buy - b.sell, BAR_UP)} fill="#e11d48" opacity={0.55} />
              : <rect x={cx - bw / 2} y={mid} width={bw} height={barH(b.sell - b.buy, BAR_DN)} fill="#2563eb" opacity={0.55} />}
          </g>); })}
        {/* 종목 가격 — 그날 기준가 위 빨강·아래 파랑 면 + 선(일반 지수 카드처럼), 기준가 점선은 그날 구간에만 */}
        {pGroups.length ? pGroups.map((g, gi) => {
          const gx0 = x(g.from) - (gi ? 0 : 2), gx1 = gi < pGroups.length - 1 ? x(pGroups[gi + 1].from) : W - PR, yb = Math.max(top, Math.min(mid + 30, py(g.base)));   // 화면 밖이면 끝에 붙인다(면은 그쪽 색으로 채워진다)
          return <g key={gi}>
            <defs>
              <clipPath id={`${uid}-u${gi}`}><rect x={gx0} y={0} width={Math.max(0, gx1 - gx0)} height={yb} /></clipPath>
              <clipPath id={`${uid}-d${gi}`}><rect x={gx0} y={yb} width={Math.max(0, gx1 - gx0)} height={H - yb} /></clipPath>
            </defs>
            {segs(g.pts, i => py(g.pts[i].close)).map((pp, si) => {
              const xs = pp.split(" "), x0 = xs[0].split(",")[0], x1 = xs[xs.length - 1].split(",")[0];
              const area = `${pp} ${x1},${yb} ${x0},${yb}`;
              return <g key={si}>
                <polygon clipPath={`url(#${uid}-u${gi})`} fill="#f43f5e" opacity={0.16} points={area} />
                <polygon clipPath={`url(#${uid}-d${gi})`} fill="#3b82f6" opacity={0.16} points={area} />
                <polyline clipPath={`url(#${uid}-u${gi})`} fill="none" stroke="#e11d48" strokeWidth={1.4} points={pp} />
                <polyline clipPath={`url(#${uid}-d${gi})`} fill="none" stroke="#2563eb" strokeWidth={1.4} points={pp} />
              </g>;
            })}
            {nearBase(g.base) && <line x1={gx0} x2={gx1} y1={yb} y2={yb} stroke="#9ca3af" strokeDasharray="4 3" strokeWidth={0.9} />}
          </g>;
        }) : segs(P, i => py(P[i].close)).map((pp, i) => <polyline key={i} fill="none" stroke="#475569" strokeWidth={1.3} points={pp} />)}
        {cums.some(c => c !== 0) && <polyline fill="none" stroke="#f59e0b" strokeWidth={1.6} points={vis.map(p => `${x(p.at)},${cy(p.c)}`).join(" ")} />}
      </svg>
      {pGroups.filter((g, gi) => nearBase(g.base) && (gi < pGroups.length - 1 ? lx(pGroups[gi + 1].from) : 85) - lx(g.from) > 12).map((g, gi) => <span key={gi} className="absolute text-[9px] text-gray-500 pointer-events-none whitespace-nowrap" style={{ left: `${Math.max(0.5, lx(g.from))}%`, top: `${ly(py(g.base))}%`, transform: "translateY(-110%)" }}>전일 종가</span>)}
      {B.length > 1 && <span className="absolute left-1.5 bottom-3.5 text-[10px] text-gray-500 pointer-events-none">배경 나스닥100(QQQ){bPct != null ? <b className={bPct >= 0 ? "text-rose-600" : "text-blue-600"}> {bPct >= 0 ? "+" : ""}{bPct.toFixed(2)}%</b> : ""}</span>}
      {marks.map(m => <span key={m.at} className={`absolute bottom-0 text-[9.5px] whitespace-nowrap px-0.5 rounded bg-white/80 pointer-events-none ${m.label.startsWith("정규") ? "text-indigo-600 font-bold" : "text-indigo-400"}`} style={{ left: `${lx(m.at)}%`, transform: "translateX(-50%)" }}>{m.label}</span>)}
      <span className="absolute left-1 bottom-0 text-[9.5px] text-gray-400 pointer-events-none">{kstLabel(T0, true)}</span>
      <span className="absolute bottom-0 text-[9.5px] text-gray-400 pointer-events-none" style={{ left: `${lx(T1)}%`, transform: "translateX(-100%)" }}>{kstLabel(T1)}</span>
      {/* 최고·최저 — 고: 점 위 ▼ 위에 글자, 저: 점 아래 ▲ 아래 글자(국내와 같은 꼴) */}
      {hi > lo && [{ p: hiP, up: true }, { p: loP, up: false }].map(({ p, up }) => {
        const xp = lx(p.t), y = ly(py(p.close));
        const tx = xp < 25 ? "-6px" : xp > 70 ? "calc(-100% + 6px)" : "-50%";
        const col = pcTone(p.close, refAt(p.t, p.base));
        return (
          <span key={up ? "hi" : "lo"}>
            <span className={`absolute pointer-events-none text-[8px] leading-none ${col}`} style={{ left: `${xp}%`, top: `${y}%`, transform: up ? "translate(-50%, -115%)" : "translate(-50%, 15%)" }}>{up ? "▼" : "▲"}</span>
            <span className={`${lab} ${col}`} style={{ left: `${xp}%`, top: `${y}%`, transform: `translate(${tx}, ${up ? "calc(-100% - 9px)" : "9px"})` }}>{up ? "최고" : "최저"} ${p.close.toFixed(2)}{pc(p.close, refAt(p.t, p.base))}</span>
          </span>
        );
      })}
      {/* 현재가 이름표(선 끝) */}
      <span className="absolute pointer-events-none text-[10.5px] font-bold bg-slate-100 text-slate-700 border border-slate-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums"
            style={{ left: `${lx(lastP.t)}%`, top: `${yPrice}%`, transform: "translate(6px, -50%)" }}>
        현재가 ${nowC.toFixed(2)}
        {(() => { const b = regRef ?? base; return pc(nowC, b) && <span className={`block text-right text-[10px] ${b && nowC > b ? "text-rose-600" : b && nowC < b ? "text-blue-600" : ""}`}>{pc(nowC, b).trim()}</span>; })()}
      </span>
      {/* 마우스 자리 — 세로선 + 말풍선(시각 KST · 가격·% · 그 묶음 매수·매도 · 나스닥100) */}
      {hovT != null && drag.current == null && (() => {
        const tAt = hovT;
        if (tAt < T0 || tAt > T1) return null;
        const near = <Q extends { t: number }>(a: Q[]) => a.reduce<Q | undefined>((b, q) => (!b || Math.abs(q.t - tAt) < Math.abs(b.t - tAt) ? q : b), undefined);
        const pp = near(P); if (!pp) return null;
        const bk = Math.floor(tAt / BIN) * BIN, bb = bins.get(bk);
        const qq = near(B);
        const ref = refAt(pp.t, pp.base);
        const xp = lx(tAt), right = xp > 55;
        return (<>
          <span className="absolute pointer-events-none top-0 bottom-0 border-l border-dashed border-gray-500/70" style={{ left: `${xp}%` }} />
          <span className="absolute pointer-events-none z-10 top-1 text-[10.5px] tabular-nums bg-white/95 border border-gray-300 rounded px-1.5 py-0.5 shadow-sm whitespace-nowrap leading-snug"
                style={{ left: `${xp}%`, transform: right ? "translateX(calc(-100% - 6px))" : "translateX(6px)" }}>
            <b className="text-gray-800">{kstLabel(pp.t, true)}</b> <span className="text-gray-400">(ET {new Date(pp.t + (540 - kd) * 60_000).toISOString().slice(11, 16)})</span><br />
            ${pp.close.toFixed(2)}<span className={pcTone(pp.close, ref)}>{pc(pp.close, ref)}</span>
            {bb && (bb.buy > 0 || bb.sell > 0) && <><br /><span className="text-rose-600">매수 {won(bb.buy)}</span> · <span className="text-blue-600">매도 {won(bb.sell)}</span> <span className="text-gray-400">({BIN / 60_000}분)</span></>}
            {qq && bBase ? <><br /><span className="text-violet-600">QQQ {(qq.close / bBase - 1) * 100 >= 0 ? "+" : ""}{((qq.close / bBase - 1) * 100).toFixed(2)}%</span></> : null}
          </span>
        </>);
      })()}
      {/* 체결 누적(주황) 이름표 */}
      {cums.some(c => c !== 0) && (
        <span className="absolute pointer-events-none text-[10.5px] font-bold bg-orange-100 text-orange-700 border border-orange-300 px-1 py-px rounded-sm whitespace-nowrap tabular-nums"
              style={{ left: `${lx(lastP.t)}%`, top: `${yCum}%`, transform: "translate(6px, -50%)" }}>체결 <span className={cLast > 0 ? "text-rose-600" : cLast < 0 ? "text-blue-600" : ""}>{won(cLast, true)}</span></span>
      )}
    </div>
  );
}
