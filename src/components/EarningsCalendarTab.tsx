// 실적 일정 탭 — 이번 주부터 12주, 발표 있는 날만 세로 타임라인. 날짜·시각은 전부 한국 시간.
//   데이터·한국 시간 변환 규칙은 lib/earnings. 내 관심종목은 노란 배경 + ★ 로 맨 위.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchEarningsCalendar, krImpactOf, type EarningsEvent } from "../lib/earnings";
import { fetchDartDayPreferServer } from "../lib/dartDisclosures";
import { US_PAIRS } from "../lib/usMarketData";
import { openExternal } from "../lib/toss";
import { openGoogleAi, aiNowStamp } from "../lib/googleAi";
import { canAnyStockInfo, openAnyStockInfo } from "../lib/foreignInfo";
import { canStockInfo, openStockInfo } from "../lib/tickPopup";
import { expiryEvents, holidayEvents, fetchEconEvents, econNextPoll, econPending, fmtEconVal, type CalendarEvent } from "../lib/calendarEvents";
import type { ConsensusItem } from "./ConsensusTab";

const WEEKS = 12;   // 다음 분기까지(서버 수집 창 +90일 안 — 주말엔 다음 월요일부터라 +85일까지, 사용자 2026-12-14 "제한 두지 말고 이후 건들도")
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const KRW_PER_USD = 1400;   // 미국·한국을 한 칸에서 시총순으로 섞을 때만 쓰는 대략값

const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const dowOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

function hmLabel(hm: string): string {
  const h = Number(hm.slice(0, 2));
  const part = h < 6 ? "새벽" : h < 12 ? "오전" : h < 18 ? "오후" : "밤";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${part} ${h12}:${hm.slice(3)}`;
}
function timeLabel(e: EarningsEvent): string {
  if (e.kstTime) return hmLabel(e.kstTime);
  return e.session === "pre" ? "장 전" : e.session === "post" ? "장 후" : "";
}

export function EarningsCalendarTab({ items }: {
  items: ConsensusItem[];
  onOpenValuation?: (ticker: string, name?: string) => void;   // 안 쓴다 — 국내도 📊종목정보 창(기업가치 탭)으로 연다
}) {
  const [country, setCountry] = useState<"all" | "US" | "KR">("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [impactOnly, setImpactOnly] = useState(true);   // 🇰🇷 영향 큰 것만 — 기본 켬(사용자 2026-12-14 "영향 큰 것만 디폴트로")
  // 실적·경제지표·만기일 켜고 끄기(사용자 2026-12-14 "옵션/선물 만기일 · CPI 발표일" → 한 타임라인에)
  const [kinds, setKinds] = useState({ earn: true, econ: true, expiry: true });
  // 목록(세로 타임라인)이 기본(사용자 2026-12-14 "실적일정은 목록을 기본으로") — 월간 달력은 전환. 키를 v2 로 바꿔 전에 고른 '달력'도 목록부터
  const [view, setView] = useState<"cal" | "list">(() => { try { return localStorage.getItem("earn_view_v2") === "cal" ? "cal" : "list"; } catch { return "list"; } });
  // 휴대폰 폭은 달력이 안 보여 목록만(사용자 2026-12-16 "모바일에서 실적 달력은 필요 없고") — 고른 값은 그대로 두고 보여줄 때만 목록
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const shownView = narrow ? "list" : view;
  const [monthOff, setMonthOff] = useState(0);   // 0 = 이번 달
  const [openDays, setOpenDays] = useState<Set<string>>(new Set());   // "+N개 더" 펼친 날
  const [evPick, setEvPick] = useState<CalendarEvent | null>(null);     // 지표·만기 누르면 뜨는 작은 창(링크·AI, 사용자 2026-12-14 "금리 결정이나 그런건 링크는?")
  // 마우스를 올리면 같은 창을 그 항목 옆에(사용자 2026-12-15 "마우스 오버와 클릭을 분리하지말고 오버시에 클릭한 레이어 띄워")
  //   올린 채로는 떠 있고, 항목·창 밖으로 나가면 잠깐 뒤 닫힘. 누르면 고정(밖을 누르거나 Esc·✕ 로 닫힘)
  const [evAt, setEvAt] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const [evPinned, setEvPinned] = useState(false);
  const evTimer = useRef<number | null>(null);
  const evKeep = () => { if (evTimer.current) { clearTimeout(evTimer.current); evTimer.current = null; } };
  const evShow = (m: CalendarEvent, el: HTMLElement, pin: boolean) => {
    evKeep();
    const r = el.getBoundingClientRect();
    setEvAt({ left: r.left, top: r.top, bottom: r.bottom });
    setEvPick(m);
    setEvPinned(p => pin || (p && evPick === m));
  };
  const evLeave = () => {
    if (evPinned) return;
    evKeep();
    evTimer.current = window.setTimeout(() => { setEvPick(null); evTimer.current = null; }, 200);
  };
  const evClose = () => { evKeep(); setEvPick(null); setEvPinned(false); };
  // Esc 로 닫기(사용자 2026-12-14 "esc 로 창 안 닫혀") — 캡처 단계에서 받아 뒤쪽 창(종목정보 등)까지 같이 닫히지 않게
  useEffect(() => {
    if (!evPick) return;
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); evClose(); } };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [evPick]);
  const today = kstToday();
  // 이번 주 월요일(한국). 토·일엔 지난 주가 다 끝났으니 다음 주 월요일부터
  const dow = dowOf(today);
  const monday = dow === 0 || dow === 6 ? addDays(today, dow === 0 ? 1 : 2) : addDays(today, -(dow - 1));
  const end = addDays(monday, WEEKS * 7 - 1);

  const watch = useMemo(() => [...new Set(items.map(i => i.ticker))].sort(), [items]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of US_PAIRS) m.set(p.symbol.replace(/\.(KS|KQ)$/, ""), p.name);
    for (const i of items) if (i.name) m.set(i.ticker, i.name);
    return m;
  }, [items]);
  const mine = useMemo(() => new Set(watch), [watch]);
  // 지수·업종 카드에 올린 미국 종목도 시총과 상관없이 받는다 — 서버 수집은 시총 400억$ 이상만이라 코어위브(270억$) 같은 종목이 빠졌다
  //   (사용자 2026-11-10 "코어위브 새벽에 실적 있을 건데"). ★(내 종목) 표시는 관심종목만
  const scanList = useMemo(() => [...new Set([...watch, ...US_PAIRS.map(p => p.symbol).filter(s => /^[A-Z]{1,5}$/.test(s))])].sort(), [watch]);

  const q = useQuery({
    queryKey: ["earnings-calendar", monday, scanList.join(",")],
    queryFn: () => fetchEarningsCalendar(monday, end, names, scanList),
    staleTime: 6 * 3600_000, gcTime: 6 * 3600_000, refetchOnWindowFocus: false, retry: 2,
  });

  // 발표한 것의 공시 링크(사용자 요청 2026-10-29 "발표한건 공시 링크 걸면?").
  //   한국 = 그 날 DART 공시(서버가 10분마다 받아 둔 날짜별 파일 — 추가 호출 0)에서 그 종목의 실적 공시(영업(잠정)실적 등)
  //   미국 = SEC EDGAR 그 회사 최근 공시 목록(실적 발표 보도자료 8-K·외국 기업 6-K 가 맨 위) — 주소만, 호출 없음
  //   한국은 DART 에 실적 공시가 올라왔으면 TradingView 가 '발표함' 으로 바꾸기 전에도 ✓공시(삼성전자 10/29 실측 — 스캐너가 늦다)
  const krDays = useMemo(() => [...new Set((q.data ?? []).filter(e => e.country === "KR" && e.kstDate <= today).map(e => e.kstDate))].sort(), [q.data, today]);
  const dartQ = useQuery({
    queryKey: ["earnings-dart", krDays.join(",")],
    enabled: krDays.length > 0,
    staleTime: 10 * 60_000, refetchOnWindowFocus: false,
    queryFn: async () => {
      const m = new Map<string, string>();
      const days = await Promise.all(krDays.map(d => fetchDartDayPreferServer(d).catch(() => null)));
      for (const day of days) for (const r of day?.rows ?? []) {
        if (!r.code || !/실적/.test(r.title) || /증권발행실적/.test(r.title)) continue;
        const k = `${r.date}:${r.code}`;
        // 같은 날 여러 건이면 '잠정실적' 을 먼저(정정 공시·결산 실적보다 대표)
        if (!m.has(k) || (/잠정\)?실적/.test(r.title) && !/정정/.test(r.title))) m.set(k, r.url);
      }
      return m;
    },
  });
  // 실적이라 국내는 기업가치 탭부터(실적·컨센서스), 미국은 해외 종목정보 창
  const openInfo = (e: EarningsEvent) => e.country === "KR" && canStockInfo(e.code) ? openStockInfo(e.code, e.name, "value") : openAnyStockInfo(e.code, e.name);
  const discUrl = (e: EarningsEvent): string | undefined => e.country === "KR"
    ? dartQ.data?.get(`${e.kstDate}:${e.code}`)
    : e.reported ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(e.code)}&owner=include&count=20` : undefined;
  // 발표 기록(✓공시 링크 + AI 요약) — 목록·달력 같이(사용자 2026-12-15 "목록에는 발표 기록이 있는데 달력에도 넣자")
  //   앱에선 stopPropagation 만 하면 창 전체 링크 가로채기까지 막혀 아무것도 안 열렸다(사용자 2026-11-03 "앱에서 공시 클릭이 안 돼") → 직접 openExternal
  const doneBadges = (e: EarningsEvent, small = false) => {
    const url = discUrl(e);
    if (!url) return e.reported ? <span className="shrink-0 text-[10px] text-emerald-600" title="발표함">✓</span> : null;
    const aiQ = `${aiNowStamp()} 기준. ${e.name}(${e.code}) ${e.kstDate} 실적 발표 — ① 결론 한 줄(어닝 서프라이즈·쇼크·부합) ② 매출·영업이익(미국은 매출·EPS)의 컨센서스 대비 한 줄 ③ 가이던스 한 줄 ④ 발표 뒤 주가 반응 한 줄. 공시: ${url}`;
    return (
      <span className="shrink-0 flex items-center gap-0.5">
        <a href={url} target="_blank" rel="noopener noreferrer"
           onClick={ev => { ev.preventDefault(); ev.stopPropagation(); openExternal(url); }}
           title={e.country === "US" ? "발표함 — SEC 공시 목록(실적 보도자료 8-K/6-K)" : "발표함 — DART 실적 공시 원문"}
           className={`${small ? "text-[9.5px]" : "text-[10px]"} font-bold text-emerald-700 hover:underline`}>{small ? "✓" : "✓공시"}</a>
        <button onClick={ev => { ev.stopPropagation(); openGoogleAi(aiQ); }}
                title="구글 AI에 이 실적 발표 요약 요청"
                className={`px-1 rounded border border-blue-300/70 bg-blue-50 text-blue-700 ${small ? "text-[9px] leading-[12px]" : "text-[9.5px] leading-[14px]"} font-bold hover:bg-blue-100`}>AI</button>
      </span>
    );
  };

  const byDay = useMemo(() => {
    const m = new Map<string, EarningsEvent[]>();
    for (const e of q.data ?? []) {
      if (country !== "all" && e.country !== country) continue;
      if (mineOnly && !mine.has(e.code)) continue;
      if (impactOnly && !krImpactOf(e) && !mine.has(e.code)) continue;
      const arr = m.get(e.kstDate) ?? [];
      arr.push(e);
      m.set(e.kstDate, arr);
    }
    const usd = (e: EarningsEvent) => e.country === "KR" ? e.marketCap / KRW_PER_USD : e.marketCap;
    for (const arr of m.values()) arr.sort((a, b) => Number(mine.has(b.code)) - Number(mine.has(a.code))
      || Number(!!krImpactOf(b)) - Number(!!krImpactOf(a)) || usd(b) - usd(a));   // 내 종목 → 한국 영향 → 시총
    return m;
  }, [q.data, country, mineOnly, impactOnly, mine]);

  // 지표·만기·휴장은 이번 달 1일부터(달력의 지난 날에도 CPI·FOMC 가 보이게 — 서버 수집본은 7일 전부터라 그 앞은 비어 있을 수 있다)
  const evFrom = `${today.slice(0, 8)}01` < monday ? `${today.slice(0, 8)}01` : monday;
  const econQ = useQuery({
    queryKey: ["market-econ", evFrom],
    queryFn: () => fetchEconEvents(evFrom, end),
    staleTime: 3600_000, gcTime: 6 * 3600_000, refetchOnWindowFocus: false, retry: 1,
    // 발표 직후 값이 아직 비었으면 2분마다(서버도 그동안 매번 받는다), 아니면 다음 발표 1분 뒤에 깨운다
    refetchInterval: qq => econNextPoll(qq.state.data ?? []),
  });
  const mktByDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    if (mineOnly) return m;   // 내 종목만 = 실적만
    for (const e of [...(kinds.expiry ? [...expiryEvents(evFrom, end), ...holidayEvents(evFrom, end)] : []), ...(kinds.econ ? econQ.data ?? [] : [])]) {
      if (country !== "all" && (country === "KR" ? e.country !== "KR" : e.country === "KR")) continue;   // 🇺🇸 = 해외(ECB·BOJ 포함)
      if (impactOnly && e.grade === "중") continue;
      const arr = m.get(e.kstDate) ?? [];
      arr.push(e);
      m.set(e.kstDate, arr);
    }
    return m;
  }, [econQ.data, kinds, country, mineOnly, impactOnly, evFrom, end]);
  const earnByDay = kinds.earn ? byDay : new Map<string, EarningsEvent[]>();
  const mktCount = [...mktByDay.values()].reduce((n, a) => n + a.length, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <span className="text-sm font-bold text-gray-800">📅 실적 발표 일정</span>
        <span className="inline-flex rounded border border-gray-300 overflow-hidden text-[12px] font-bold">
          {([["all", "전체"], ["US", "🇺🇸 미국"], ["KR", "🇰🇷 한국"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setCountry(k)}
                    className={`px-2 py-0.5 ${country === k ? "bg-gray-900 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{l}</button>
          ))}
        </span>
        <button onClick={() => setMineOnly(v => !v)}
                className={`px-2 py-0.5 rounded border text-[12px] font-bold
                            ${mineOnly ? "bg-amber-500 text-white border-amber-500" : "bg-white text-amber-700 border-amber-300 hover:bg-amber-50"}`}>
          ★ 내 종목만
        </button>
        <button onClick={() => setImpactOnly(v => !v)}
                title="한국 섹터로 번지는 실적만 — 순환매 미국 대장주(반도체·전공정·전력기기 등) + 빅테크 AI 투자·애플·테슬라·방산 + 한국 시총 20조↑ (내 종목은 항상)"
                className={`px-2 py-0.5 rounded border text-[12px] font-bold
                            ${impactOnly ? "bg-rose-600 text-white border-rose-600" : "bg-white text-rose-700 border-rose-300 hover:bg-rose-50"}`}>
          🇰🇷 영향 큰 것만
        </button>
        {!narrow && <span className="inline-flex rounded border border-gray-300 overflow-hidden text-[12px] font-bold">
          {([["list", "☰ 목록"], ["cal", "📅 달력"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setView(k); try { localStorage.setItem("earn_view_v2", k); } catch { /* 이번만 */ } }}
                    className={`px-2 py-0.5 border-l first:border-l-0 border-gray-300 ${view === k ? "bg-gray-900 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`}>{l}</button>
          ))}
        </span>}
        <span className="inline-flex rounded border border-gray-300 overflow-hidden text-[12px] font-bold">
          {([["earn", "실적"], ["econ", "📊 지표"], ["expiry", "⏳ 만기·휴장"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setKinds(v => ({ ...v, [k]: !v[k] }))}
                    title={k === "econ" ? "CPI·PPI·FOMC·고용·PCE·소매판매·한은 금리·한국 수출 등 — TradingView 경제 캘린더(3~4주 앞까지 잡힘)" : k === "expiry" ? "옵션·선물 만기(국내 둘째 목요일·미국 셋째 금요일, 3·6·9·12월 = 동시만기) + 국내·미국 증시 휴장일" : "실적 발표"}
                    className={`px-2 py-0.5 border-l first:border-l-0 border-gray-300 ${kinds[k] ? "bg-indigo-600 text-white" : "bg-white text-gray-500 hover:bg-gray-100"}`}>{l}</button>
          ))}
        </span>
        {/* 🔄 다시 받기(사용자 2026-12-15 "수동갱신 버튼을 다는건 어때? 시간이 지난경우 조회하도록") —
             발표 시각이 지났는데 값이 비었으면 주황으로 눈에 띄게. 실적·지표 둘 다 다시 */}
        {(() => {
          const waiting = econPending(econQ.data ?? []);
          const busy = q.isFetching || econQ.isFetching;
          return (
            <button onClick={() => { void q.refetch(); void econQ.refetch(); }} disabled={busy}
                    title={waiting ? "발표 시각이 지났는데 아직 값이 없는 지표가 있어요 — 눌러서 다시 받기(2분마다 저절로도 받는다)" : "실적·지표 다시 받기"}
                    className={`px-2 py-0.5 rounded border text-[12px] font-bold ${waiting ? "border-amber-400 bg-amber-50 text-amber-700 hover:bg-amber-100" : "border-gray-300 bg-white text-gray-600 hover:bg-gray-100"} disabled:opacity-50`}>
              <span className={busy ? "inline-block animate-spin" : ""}>🔄</span>{waiting ? " 발표값 받기" : ""}
            </button>
          );
        })()}
        <span className="text-[11px] text-gray-500">
          {q.isLoading ? "불러오는 중…" : q.isError ? "불러오기 실패 — 잠시 뒤 다시" : `실적 ${[...earnByDay.values()].reduce((n, x) => n + x.length, 0)}건${mktCount ? ` · 지표·만기 ${mktCount}` : ""}`}
          {" · 한국 시간 · 미국 시총 400억달러↑ · 한국 시총 3조↑ · 내 관심종목 · 지수·업종 카드 종목"}
        </span>
      </div>

      {/* ─── 월간 달력(글씨 12px — 사용자 2026-12-14 "폰트 조금 크게") — 월~일 7칸, 한 달씩 ◀ ▶. 칸마다 지표·만기·휴장 → 실적(시각순), 8개 넘으면 "+N개 더"로 펼침 ─── */}
      {shownView === "cal" && (() => {
        const CAL_MAX = 8;
        const tKeyE = (e: EarningsEvent) => e.kstTime ?? (e.session === "pre" ? "22:00" : e.session === "post" ? "05:00" : "99:99");
        const maxOff = (Number(end.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(end.slice(5, 7)) - Number(today.slice(5, 7));
        const off = Math.min(monthOff, maxOff);
        const flag = { US: "🇺🇸", KR: "🇰🇷", EU: "🇪🇺", JP: "🇯🇵" } as const;
        // 이번 달 + 아래에 다음 달(사용자 2026-12-14 "아래에 다음달도 같이 보여주는걸로") — ◀ ▶ 는 둘을 같이 넘긴다
        const renderMonth = (o: number, nav: boolean) => {
        const y = Number(today.slice(0, 4)) + Math.floor((Number(today.slice(5, 7)) - 1 + o) / 12);
        const mo = ((Number(today.slice(5, 7)) - 1 + o) % 12) + 1;
        const first = `${y}-${String(mo).padStart(2, "0")}-01`;
        const gridStart = addDays(first, -((dowOf(first) + 6) % 7));   // 그 주 월요일
        const lastDay = addDays(`${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, "0")}-01`, -1);
        const weeks = Math.ceil((Date.parse(`${lastDay}T00:00:00Z`) - Date.parse(`${gridStart}T00:00:00Z`)) / 86400_000 / 7 + 1 / 7);
        const inMonth = (d: string) => d.slice(0, 7) === first.slice(0, 7);
        return (
          <div key={o} className="border border-gray-200 rounded-lg overflow-hidden bg-white">   {/* bg-white — 야간 배경에서 글자가 묻히지 않게 */}
            <div className="flex items-center gap-2 px-2 py-1 bg-gray-50 border-b border-gray-200">
              {nav ? <>
              <button disabled={off <= 0} onClick={() => setMonthOff(Math.max(0, off - 1))}
                      className="px-2 rounded border border-gray-300 bg-white text-[12px] disabled:opacity-30 hover:bg-gray-100">◀</button>
              <span className="text-[14px] font-bold text-gray-800 tabular-nums">{y}년 {mo}월</span>
              <button disabled={off >= maxOff} onClick={() => setMonthOff(Math.min(maxOff, off + 1))}
                      className="px-2 rounded border border-gray-300 bg-white text-[12px] disabled:opacity-30 hover:bg-gray-100">▶</button>
              {off > 0 && <button onClick={() => setMonthOff(0)} className="text-[11px] text-blue-600 hover:underline">이번 달</button>}
              </> : <span className="text-[14px] font-bold text-gray-800 tabular-nums">{y}년 {mo}월</span>}
              {nav && <span className="ml-auto text-[10.5px] text-gray-400">실적은 {end.slice(5).replace("-", "/")}까지 · 지표는 TradingView 에 잡힌 날까지</span>}
            </div>
            {/* 일요일 칸은 뺀다(사용자 2026-12-14 "일요일은 다 비는데 빼도 되지 않아?") — 드물게 일요일 일정이 있으면 토요일 칸에 '일' 표시로 */}
            <div className="grid grid-cols-6 border-b border-gray-200 text-[12px] font-bold text-center">
              {["월", "화", "수", "목", "금", "토·일"].map((w, i) => <div key={w} className={`py-0.5 ${i === 5 ? "text-blue-600" : "text-gray-500"}`}>{w}</div>)}
            </div>
            {Array.from({ length: weeks }, (_, w) => {
              const ws = addDays(gridStart, w * 7);
              return (
                <div key={ws} className="grid grid-cols-6 border-b last:border-b-0 border-gray-200">
                  {Array.from({ length: 6 }, (_, i) => {
                    const d = addDays(ws, i);
                    const sun = addDays(ws, 6);
                    type Item = ({ k: "m"; m: CalendarEvent; t: string } | { k: "e"; e: EarningsEvent; t: string }) & { sun?: boolean };
                    const dayItems = (x: string, sunFlag: boolean): Item[] => !inMonth(x) ? [] : [
                      ...[...(mktByDay.get(x) ?? [])].sort((a, b) => (a.kstTime ?? "").localeCompare(b.kstTime ?? "")).map(m => ({ k: "m" as const, m, t: m.kstTime ?? "", sun: sunFlag })),
                      ...[...(earnByDay.get(x) ?? [])].sort((a, b) => tKeyE(a).localeCompare(tKeyE(b))).map(e => ({ k: "e" as const, e, t: tKeyE(e), sun: sunFlag })),
                    ];
                    const items: Item[] = i === 5 ? [...dayItems(d, false), ...dayItems(sun, true)] : dayItems(d, false);
                    const open = openDays.has(d);
                    const shown = open ? items : items.slice(0, CAL_MAX);
                    const isToday = d === today || (i === 5 && sun === today);
                    return (
                      <div key={d} className={`min-w-0 min-h-[6.5rem] p-1 border-r last:border-r-0 border-gray-100
                                              ${!inMonth(d) ? "bg-gray-50 text-gray-300" : isToday ? "bg-blue-50 ring-2 ring-inset ring-blue-500" : i === 5 ? "bg-gray-50/60" : ""} ${inMonth(d) && d < today ? "opacity-55" : ""}`}>
                        <div className={`flex items-baseline gap-1 text-[13px] font-bold mb-0.5 ${!inMonth(d) ? "" : isToday ? "text-blue-700" : i === 5 ? "text-blue-600" : "text-gray-700"}`}>
                          {/* 오늘 강조(사용자 2026-12-14 "이번주 강조는 빼고 오늘 강조") */}
                          {isToday && inMonth(d)
                            ? <span className="inline-flex items-center justify-center min-w-[1.6rem] h-[1.6rem] px-1 rounded-full bg-blue-600 text-white">{Number(d.slice(8))}</span>
                            : Number(d.slice(8))}
                          {isToday && inMonth(d) && <span className="text-[10px]">오늘</span>}
                          {items.length > 0 && <span className="ml-auto text-[10.5px] font-normal text-gray-400">{items.length}</span>}
                        </div>
                        <ul className="space-y-px">
                          {shown.map(it => {
                            if (it.k === "m") {
                              const m = it.m;
                              return (
                                <li key={`m:${m.title}:${m.kstTime}`}
                                    onMouseEnter={ev => evShow(m, ev.currentTarget, false)} onMouseLeave={evLeave}
                                    onClick={ev => evShow(m, ev.currentTarget, true)}
                                    className={`truncate cursor-pointer hover:brightness-95 rounded px-1 text-[12px] leading-[18px]
                                                ${m.kind === "holiday" ? "bg-gray-200 text-gray-700 font-bold" : m.grade === "최상" ? "bg-indigo-600 text-white font-bold" : m.grade === "상" ? "bg-amber-100 text-amber-900 font-bold" : "bg-gray-100 text-gray-600"}`}>
                                  {it.sun && <span className="mr-0.5 text-red-500">일</span>}{m.kind === "econ" ? "📊" : m.kind === "holiday" ? "🏖️" : "⏳"}{flag[m.country]} {m.kstTime && m.kind !== "holiday" ? `${m.kstTime} ` : ""}{m.title.replace(/^\d+월 /, "").replace(/^(국내|미국) 증시 휴장 — /, "$1 휴장 ")}
                                  {/* 발표 값을 달력에 바로(사용자 2026-12-14 "발표 금리나 물가는 그냥 달력에 표시하자") — 첫 항목, 발표 전엔 예상(흐리게) */}
                                  {(() => {
                                    const r = m.table?.[0];
                                    if (!r || (r.a == null && r.f == null)) return null;
                                    const v = r.a ?? r.f!;
                                    const diff = r.a != null && r.f != null ? r.a - r.f : null;
                                    const lbl = r.label === "값" ? "" : `${r.label} `;
                                    return (
                                      <span className={`block truncate text-[11.5px] ${r.a != null ? "font-extrabold" : "font-normal opacity-80"}`}>
                                        {r.a == null && "예상 "}{lbl}<span className={diff != null && Math.abs(diff) >= 1e-9 ? (diff > 0 ? "text-red-600" : "text-blue-600") : ""}>{fmtEconVal(v, r.unit, r.signed, r.unitName)}</span>
                                        {diff != null && Math.abs(diff) >= 1e-9 && <span className={`ml-1 px-0.5 rounded bg-white ${diff > 0 ? "text-red-600" : "text-blue-600"}`}>{diff > 0 ? "▲상회" : "▼하회"}</span>}
                                        {diff != null && Math.abs(diff) < 1e-9 && <span className="ml-1 opacity-80">부합</span>}
                                      </span>
                                    );
                                  })()}
                                </li>
                              );
                            }
                            const e = it.e, impact = e.country === "US" ? krImpactOf(e) : null, my = e.country === "US" && mine.has(e.code);
                            // 국내 종목은 강조 안 함(사용자 2026-12-14 "국내 종목 강조 제거" — 노란 바탕·★ = 관심종목 표시였다) — 미국만 빨강·노랑
                            return (
                              <li key={`e:${e.country}:${e.code}`} title={`${e.name} (${e.code}) · ${timeLabel(e) || "시각 미정"}${impact ? `\n한국 영향: ${impact}` : ""}`}
                                  className={`flex items-center gap-0.5 rounded px-0.5 text-[12px] leading-[18px] ${my ? "bg-yellow-100" : ""} ${impact ? "font-bold text-rose-700" : "text-gray-700"}`}>
                                {it.sun && <span className="shrink-0 text-red-500">일</span>}
                                {e.logo ? <img src={e.logo} alt="" loading="lazy" className="shrink-0 w-4 h-4 rounded-full bg-white" onError={ev => { (ev.currentTarget as HTMLImageElement).style.display = "none"; }} />
                                        : <span className="shrink-0 text-[10px]">{e.country === "US" ? "🇺🇸" : "🇰🇷"}</span>}
                                {canAnyStockInfo(e.code)
                                  ? <button onClick={() => openInfo(e)} className="truncate text-left hover:text-blue-600 hover:underline">{my && "★"}{e.name}</button>
                                  : <span className="truncate">{my && "★"}{e.name}</span>}
                                {doneBadges(e, true)}
                              </li>
                            );
                          })}
                        </ul>
                        {items.length > CAL_MAX && (
                          <button onClick={() => setOpenDays(p => { const n = new Set(p); if (n.has(d)) n.delete(d); else n.add(d); return n; })}
                                  className="mt-0.5 text-[11.5px] text-blue-600 hover:underline">{open ? "접기" : `+${items.length - CAL_MAX}개 더`}</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
        };
        return <div className="space-y-3">{[off, off + 1].filter(o => o <= maxOff).map((o, i) => renderMonth(o, i === 0))}</div>;
      })()}

      {/* 타임라인 — 발표 있는 날만 세로로(사용자 2026-12-14 "없는 날은 빼자" · "주별로 나누지 말고" · "타임라인처럼 세로로").
          날짜는 그 날 첫 줄에만, 같은 날 안에선 시각순(시각 미정은 뒤). 주말(미국 금요일 장 후 → 한국 토요일 새벽)도 있으면 들어온다 */}
      {shownView === "list" && (() => {
        const days = Array.from({ length: WEEKS * 7 }, (_, d) => addDays(monday, d)).filter(d => (earnByDay.get(d)?.length ?? 0) + (mktByDay.get(d)?.length ?? 0) > 0);
        if (!days.length) return <div className="max-w-3xl border border-gray-200 rounded-lg bg-white px-2 py-1.5 text-[11px] text-gray-400">{q.isLoading ? "불러오는 중…" : "12주 안에 일정 없음"}</div>;
        const weekEnd = addDays(monday, 6);
        const tKey = (e: EarningsEvent) => e.kstTime ?? (e.session === "pre" ? "22:00" : e.session === "post" ? "05:00" : "99:99");
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
            {/* 이번 주는 파란 테두리 블록으로 왼쪽, 나머지는 오른쪽(사용자 2026-12-14 "이번주는 블럭으로 강조" · "이번주를 왼쪽 나머지를 오른쪽")
                — 좁은 화면은 위아래. 주말엔 다음 주가 첫 블록 */}
            {[days.filter(d => d <= weekEnd), days.filter(d => d > weekEnd)].map((group, gi) => group.length > 0 && (
              <div key={gi} className={`min-w-0 rounded-lg overflow-hidden bg-white ${gi === 0 ? "border-2 border-blue-400 shadow-sm" : "border border-gray-200"}`}>   {/* bg-white — 야간 배경에서 글자가 묻히지 않게 */}
                {gi === 0 && <div className="px-2 py-0.5 bg-blue-50 border-b border-blue-200 text-[11.5px] font-bold text-blue-800">{monday > today ? "다음 주" : "이번 주"} · {monday.slice(5).replace("-", "/")} ~ {weekEnd.slice(5).replace("-", "/")}</div>}
                <div className="divide-y divide-gray-100">
            {group.flatMap(d => {
              const isToday = d === today;
              // 실적 + 지표·만기를 한 줄로, 시각순(안정 정렬 — 같은 시각이면 지표·만기 먼저, 실적은 내 종목 → 한국 영향 → 시총)
              const rows: ({ k: "m"; m: CalendarEvent; t: string } | { k: "e"; e: EarningsEvent; t: string })[] = [
                ...(mktByDay.get(d) ?? []).map(m => ({ k: "m" as const, m, t: m.kstTime ?? "99:99" })),
                ...(earnByDay.get(d) ?? []).map(e => ({ k: "e" as const, e, t: tKey(e) })),
              ].sort((a, b) => a.t.localeCompare(b.t));
              // "오늘"처럼 며칠 남았는지(사용자 2026-12-14 "오늘 표시처럼 몇일 전인지 추가")
              const relDay = (x: string) => { const n = Math.round((Date.parse(`${x}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400_000);
                return n === 0 ? "오늘" : n === 1 ? "내일" : n === 2 ? "모레" : n > 0 ? `${n}일 뒤` : `${-n}일 전`; };
              const dateCell = (i: number) => (
                <div className={`w-[4.6rem] shrink-0 self-start pt-0.5 font-bold tabular-nums ${isToday ? "text-blue-700" : "text-gray-800"}`}>
                  {i === 0 && <>{d.slice(5).replace("-", "/")} {DOW[dowOf(d)]}<span className={`block text-[10px] font-normal ${isToday ? "" : "text-gray-500"}`}>{relDay(d)}</span></>}
                </div>
              );
              return rows.map((row, i) => {
                if (row.k === "m") {
                  const m = row.m;
                  return (
                    <div key={`${d}:m:${m.title}:${m.kstTime}`}
                         className={`flex flex-wrap sm:flex-nowrap items-center gap-2 px-2 py-1.5 text-[13px] ${m.kind === "holiday" ? "bg-gray-100" : m.grade === "최상" ? "bg-indigo-50/80" : ""} ${d < today ? "opacity-50" : ""}`}>
                      {dateCell(i)}
                      <div className="w-[4.2rem] shrink-0 self-start pt-0.5 text-[12px] tabular-nums text-gray-500">{m.kstTime ? hmLabel(m.kstTime) : m.kind === "holiday" ? "종일" : "미정"}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-[11px]">{({ US: "🇺🇸", KR: "🇰🇷", EU: "🇪🇺", JP: "🇯🇵" } as const)[m.country]}</span>
                          <span className="shrink-0 text-[12px]">{m.kind === "econ" ? "📊" : m.kind === "holiday" ? "🏖️" : "⏳"}</span>
                          <button onMouseEnter={ev => evShow(m, ev.currentTarget, false)} onMouseLeave={evLeave}
                                  onClick={ev => evShow(m, ev.currentTarget, true)} className={`truncate text-left hover:text-blue-600 hover:underline ${m.grade === "중" ? "text-gray-700" : "font-bold text-gray-900"}`}>{m.title}</button>
                        </div>
                        {/* 목록에도 창과 같은 표(사용자 2026-12-15 "월/목록 화면에도 강조하자 색으로 / 표를 그대로 넣어도 좋고") — 발표 굵게, 예상보다 높으면 빨강·낮으면 파랑 */}
                        {m.table ? !narrow && <div className="pl-[2.2rem]"><EconTable table={m.table} compact /></div>
                                 : m.detail && <div className="text-[11.5px] leading-snug text-gray-500 pl-[2.2rem]">{m.detail}</div>}
                      </div>
                      <span title="중요도 — 지표는 TradingView 중요도와 시장 영향으로 정함"
                            className={`shrink-0 self-start mt-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold border
                                        ${m.grade === "최상" ? "bg-indigo-600 text-white border-indigo-600" : m.grade === "상" ? "text-amber-700 border-amber-400 bg-white" : "text-gray-500 border-gray-300 bg-white"}`}>{m.grade}</span>
                      {/* 휴대폰은 칸이 좁아 표가 찌그러진다 — 그 줄 아래 화면 폭 전체로(사용자 2026-12-16 "목록은 화면에 맞추자") */}
                      {narrow && m.table && <div className="basis-full min-w-0"><EconTable table={m.table} compact /></div>}
                    </div>
                  );
                }
                const e = row.e;
                const my = e.country === "US" && mine.has(e.code);   // 국내 관심종목 노란 바탕·★ 빼기(사용자 2026-12-14)
                const impact = e.country === "US" ? krImpactOf(e) : null;   // 국내 종목은 강조 안 함(사용자 2026-12-14) — '영향 큰 것만' 거르기는 그대로
                const t = timeLabel(e);
                return (
                  <div key={`${d}:${e.country}:${e.code}`}
                       className={`flex items-center gap-2 px-2 py-1.5 text-[13px] ${impact ? "bg-rose-50/70" : my ? "bg-yellow-50" : ""} ${d < today ? "opacity-50" : ""}`}
                       title={`${e.name} (${e.code}) · ${d} ${t || "시각 미정"} (한국 시간)${impact ? `\n한국 영향: ${impact}` : ""}`}>
                    {dateCell(i)}
                    <div className={`w-[4.2rem] shrink-0 text-[12px] tabular-nums ${e.session === "post" ? "text-violet-600" : "text-gray-500"}`}>{t || "미정"}</div>
                    <div className="min-w-0 flex-1 flex items-center gap-1.5">
                      <span className="shrink-0 text-[11px]">{e.country === "US" ? "🇺🇸" : "🇰🇷"}</span>
                      {e.logo && <img src={e.logo} alt="" loading="lazy" className="shrink-0 w-5 h-5 rounded-full bg-white"
                                      onError={ev => { (ev.currentTarget as HTMLImageElement).style.display = "none"; }} />}
                      {/* 이름 = 📊종목정보 창(국내 = 종목정보, 미국 = 해외 종목정보 — 뉴스·컨센서스·공시 포함, 사용자 2026-12-14) */}
                      {canAnyStockInfo(e.code)
                        ? <button onClick={() => openInfo(e)} className={`truncate text-left hover:text-blue-600 hover:underline ${impact || my ? "font-bold text-gray-900" : "text-gray-700"}`}>{my && "★"}{e.name}</button>
                        : <span className={`truncate ${impact || my ? "font-bold text-gray-900" : "text-gray-700"}`}>{my && "★"}{e.name}</span>}
                      {e.country === "US" && <span className="shrink-0 px-1 rounded border border-gray-200 text-[10px] font-mono text-gray-500">{e.code}</span>}
                      {doneBadges(e)}
                    </div>
                    {impact && <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white bg-rose-600">{impact}</span>}
                  </div>
                );
              });
            })}
                </div>
              </div>
            ))}
          </div>
        );
      })()}
      {evPick && (() => {
        const m = evPick;
        const when = `${m.kstDate.slice(5).replace("-", "/")}(${DOW[dowOf(m.kstDate)]}) ${m.kstTime ? hmLabel(m.kstTime) : m.kind === "holiday" ? "종일" : ""}`;
        const aiQ = m.kind === "econ"
          ? `${aiNowStamp()} 기준. ${m.title} (${m.kstDate} 한국 시간 ${m.kstTime ?? ""} 발표) — ① 결과 또는 예상치 한 줄(${m.detail ?? ""}) ② 예상 대비 서프라이즈·쇼크 여부 ③ 금리·달러·나스닥·코스피에 준 영향(또는 줄 영향) 한 줄 ④ 다음 일정에서 볼 점 한 줄.`
          : `${aiNowStamp()} 기준. ${m.title} (${m.kstDate}) — 이번 만기의 특징(미결제약정·프로그램 매매·변동성) 한 줄, 만기 전후 코스피·미국 증시 흐름에서 볼 점 한 줄.`;
        return (
          <>
          {/* 고정(누름)이면 투명 바닥 — 밖을 누르면 닫힘. 마우스만 올린 동안엔 바닥 없음(옆 항목으로 바로 옮겨 갈 수 있게) */}
          {evPinned && <div className="fixed inset-0 z-[79]" onClick={evClose} />}
          {(() => {
            // 항목 바로 아래(공간 없으면 위), 화면 밖으로 안 나가게
            const W = Math.min(448, window.innerWidth - 16), H = 330;
            const at = evAt ?? { left: (window.innerWidth - W) / 2, top: window.innerHeight / 2 - H / 2, bottom: window.innerHeight / 2 - H / 2 };
            const left = Math.max(8, Math.min(at.left, window.innerWidth - W - 8));
            const below = at.bottom + 4 + H <= window.innerHeight;
            const style = below ? { left, top: at.bottom + 4, width: W } : { left, bottom: Math.max(8, window.innerHeight - at.top + 4), width: W };
            return (
            <div role="dialog" aria-label={m.title} style={style} onMouseEnter={evKeep} onMouseLeave={evLeave}
                 className="fixed z-[80] rounded-xl bg-white shadow-xl border border-gray-200 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] text-gray-500">{when} · 한국 시간</div>
                  <div className="text-[16px] font-bold text-gray-900">{({ US: "🇺🇸", KR: "🇰🇷", EU: "🇪🇺", JP: "🇯🇵" } as const)[m.country]} {m.title}</div>
                </div>
                <button onClick={evClose} className="ml-auto text-gray-400 hover:text-gray-700 text-lg leading-none" aria-label="닫기">✕</button>
              </div>
              {/* 값은 세로 표로(사용자 2026-12-14 "정렬을 하고(세로로) 색도 넣고 강조도 하고") — 발표는 굵게, 예상보다 높으면 빨강·낮으면 파랑 */}
              {m.table ? <EconTable table={m.table} /> : m.detail && <div className="text-[13px] text-gray-700 leading-relaxed">{m.detail}</div>}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {m.chartUrl && <button onClick={() => openExternal(m.chartUrl!)} className="px-2 py-1 rounded border border-gray-300 text-[12px] font-bold text-gray-700 hover:bg-gray-50">📈 이력·차트(TradingView)</button>}
                {m.sourceUrl && <button onClick={() => openExternal(m.sourceUrl!)} className="px-2 py-1 rounded border border-gray-300 text-[12px] font-bold text-gray-700 hover:bg-gray-50">🏛️ 공식 발표처</button>}
                {m.kind !== "holiday" && <button onClick={() => openGoogleAi(aiQ)} className="px-2 py-1 rounded border border-blue-300 bg-blue-50 text-[12px] font-bold text-blue-700 hover:bg-blue-100">🔍 AI 요약</button>}
              </div>
              {m.kind === "econ" && !m.chartUrl && <div className="text-[11px] text-gray-400">링크는 서버 수집이 한 번 돈 뒤(1시간 안) 생깁니다.</div>}
            </div>
            );
          })()}
          </>
        );
      })()}
      <div className="text-[11px] text-gray-400 px-1 leading-relaxed">
        출처: TradingView(다음 실적 발표일). 회사가 확정 공지하기 전엔 추정일이라 하루쯤 어긋날 수 있다.
        미국 장 후 발표는 한국 다음 날 새벽, 장 전 발표는 한국 같은 날 밤(서머타임 끝나면 1시간 늦게)이다.
      </div>
    </div>
  );
}

/** 지표 값 표(이전·예상·발표) — 창과 목록이 같이. 발표는 굵게, 예상보다 높으면 빨강·낮으면 파랑 + 상회/하회 */
function EconTable({ table, compact = false }: { table: NonNullable<CalendarEvent["table"]>; compact?: boolean }) {
  const done = table.some(r => r.a != null);
  const py = compact ? "py-0.5" : "py-1.5";
  return (
    <table className={`${compact ? "w-full sm:w-[26rem] max-w-full table-fixed text-[12px]" : "w-full text-[13px]"} tabular-nums border-collapse`}>
      {/* 목록에선 칸 너비 고정 — 표마다 줄이 어긋났다(사용자 2026-12-15 "줄 맞춰") */}
      {compact && <colgroup><col className="w-[30%] sm:w-[7rem]" /><col className="w-[21%] sm:w-[5.5rem]" /><col className="w-[21%] sm:w-[5.5rem]" /><col /></colgroup>}
      <thead>
        <tr className={`${compact ? "text-[10.5px]" : "text-[11px]"} text-gray-500 border-b border-gray-200`}>
          <th className={`text-left font-normal ${compact ? "py-0.5" : "py-1"}`}>항목</th>
          <th className={`text-right font-normal ${compact ? "py-0.5" : "py-1"}`}>이전</th>
          <th className={`text-right font-normal ${compact ? "py-0.5" : "py-1"} text-blue-700`}>예상</th>
          <th className={`text-right ${compact ? "py-0.5" : "py-1"} ${done ? "font-bold text-gray-900" : "font-normal text-gray-400"}`}>발표</th>
        </tr>
      </thead>
      <tbody>
        {table.map(r => {
          const f = (v: number | null) => v == null ? "—" : fmtEconVal(v, r.unit, r.signed, r.unitName);
          const diff = r.a != null && r.f != null ? r.a - r.f : null;
          const tone = diff == null || Math.abs(diff) < 1e-9 ? "text-gray-900" : diff > 0 ? "text-red-600" : "text-blue-600";
          return (
            <tr key={r.label} className="border-b border-gray-100 last:border-b-0">
              <td className={`${py} text-gray-700 font-bold`}>{r.label}</td>
              <td className={`${py} text-right text-gray-500`}>{f(r.prev)}</td>
              <td className={`${py} text-right text-blue-700`}>{f(r.f)}</td>
              <td className={`${py} text-right ${r.a != null ? `${compact ? "text-[13px]" : "text-[15px]"} font-extrabold ${tone}` : "text-gray-300"}`}>
                {f(r.a)}
                {diff != null && <span className={`ml-1 px-1 rounded text-[10px] font-bold align-middle ${Math.abs(diff) < 1e-9 ? "bg-gray-100 text-gray-600" : diff > 0 ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"}`}>
                  {Math.abs(diff) < 1e-9 ? "부합" : diff > 0 ? "상회" : "하회"}</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
