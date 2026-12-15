// 실적 타임라인용 일정 — 옵션·선물 만기일(규칙 계산, 휴장 반영·미국 포함) + 경제지표(TradingView 경제 캘린더, 서버 수집본 live/econ.json).
//   (지수 차트 마커용 국내 만기·금통위·FOMC 고정표는 lib/marketEvents — 별개)
//   실적 타임라인에 섞는다(사용자 2026-12-14 "국내/미국 옵션/선물 만기일 · CPI 발표일 같은건?" → "진행").
//   날짜·시각은 전부 한국 시간.
import { fetchLive } from "./liveServer";
import { isUsMarketHoliday } from "./format";

export type CalendarGrade = "최상" | "상" | "중";
export interface CalendarEvent {
  kind: "expiry" | "econ" | "holiday";
  country: "US" | "KR" | "EU" | "JP";
  kstDate: string;          // YYYY-MM-DD
  kstTime: string | null;   // "22:30"
  title: string;
  detail?: string;
  grade: CalendarGrade;
  /** 항목별 값(지표 창 표) — 숫자 그대로, 보여 줄 때 fmtEconVal 로 */
  table?: { label: string; unit: string; unitName?: string; signed: boolean; a: number | null; prev: number | null; f: number | null }[];
  chartUrl?: string;    // TradingView 지표 이력 페이지(kr.tradingview.com/symbols/ECONOMICS-…)
  sourceUrl?: string;   // 공식 발표처(bls.gov·ecb.europa.eu 등)
}

const ymdUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => ymdUtc(Date.parse(`${ymd}T00:00:00Z`) + n * 86400_000);
const dowOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

// 한국 증시 휴장일(평일만) — 만기일이 겹치면 앞 거래일로 당긴다. 토스 trading-info 는 오늘 휴장 여부만 줘서 앞날은 표로.
//   2027 은 공휴일·대체공휴일로 적은 추정(KRX 공지가 나오면 확인). 연말 휴장(12/31) 포함
const KR_MARKET_HOLIDAYS = new Map<string, string>([
  ["2026-12-25", "성탄절"], ["2026-12-31", "연말 휴장"],
  ["2027-01-01", "새해"], ["2027-02-08", "설 연휴"], ["2027-02-09", "설 대체공휴일"], ["2027-03-01", "삼일절"],
  ["2027-05-05", "어린이날"], ["2027-05-13", "부처님오신날"], ["2027-08-16", "광복절 대체공휴일"],
  ["2027-09-14", "추석 연휴"], ["2027-09-15", "추석"], ["2027-09-16", "추석 연휴"], ["2027-10-04", "개천절 대체공휴일"],
  ["2027-10-11", "한글날 대체공휴일"], ["2027-12-27", "성탄절 대체공휴일"], ["2027-12-31", "연말 휴장"],
]);
const krOpenDay = (d: string) => dowOf(d) !== 0 && dowOf(d) !== 6 && !KR_MARKET_HOLIDAYS.has(d);
const usOpenDay = (d: string) => dowOf(d) !== 0 && dowOf(d) !== 6 && !isUsMarketHoliday(d);

/** 그 달 n 번째 요일(dow 0=일) */
function nthWeekday(y: number, m: number, dow: number, n: number): string {
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  return addDays(first, ((dow - dowOf(first) + 7) % 7) + (n - 1) * 7);
}
/** 미국 동부와 UTC 의 시차(시간) — 서머타임 4(EDT), 아니면 5(EST) */
function etOffsetHours(ymd: string): number {
  const h = Number(new Date(`${ymd}T12:00:00Z`).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }));
  return 12 - h;
}

/** 옵션·선물 만기일 — 국내 매달 둘째 목요일(3·6·9·12월 = 선물 동시만기), 미국 매달 셋째 금요일(3·6·9·12월 = 쿼드러플 위칭).
 *  휴장이면 앞 거래일. 미국은 금요일 장 마감 = 한국 토요일 새벽이라 그 날짜에 둔다(실적의 '장 후 → 다음 날 새벽'과 같은 규칙).
 *  국내 주간 옵션(월·목)은 매주라 넣지 않는다. */
export function expiryEvents(fromYmd: string, toYmd: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const y0 = Number(fromYmd.slice(0, 4)), m0 = Number(fromYmd.slice(5, 7));
  for (let i = 0; i < 6; i++) {
    const y = y0 + Math.floor((m0 - 1 + i) / 12), m = ((m0 - 1 + i) % 12) + 1;
    const quarter = m % 3 === 0;
    let kr = nthWeekday(y, m, 4, 2);
    while (!krOpenDay(kr)) kr = addDays(kr, -1);
    out.push({
      kind: "expiry", country: "KR", kstDate: kr, kstTime: "15:20", grade: quarter ? "최상" : "상",
      title: quarter ? "국내 선물·옵션 동시만기" : "국내 옵션 만기",
      detail: quarter ? "코스피200 선물·옵션이 같은 날 끝남 — 장 마감 무렵 프로그램 매매로 출렁이기 쉽다" : "코스피200 월물 옵션 — 둘째 목요일",
    });
    let us = nthWeekday(y, m, 5, 3);
    while (!usOpenDay(us)) us = addDays(us, -1);
    const kstHour = 16 + etOffsetHours(us) + 9 - 24;   // 16:00 ET 마감 → 한국 다음 날 새벽 5·6시
    out.push({
      kind: "expiry", country: "US", kstDate: addDays(us, 1), kstTime: `${String(kstHour).padStart(2, "0")}:00`, grade: quarter ? "최상" : "상",
      title: quarter ? "미국 쿼드러플 위칭" : "미국 옵션 만기",
      detail: `${us.slice(5).replace("-", "/")}(${dowOf(us) === 5 ? "금" : "목"}) 장 마감 — ${quarter ? "주가지수 선물·옵션, 개별주 선물·옵션이 한꺼번에 끝남(거래량 폭증)" : "월물 옵션 — 셋째 금요일"}`,
    });
  }
  return out.filter(e => e.kstDate >= fromYmd && e.kstDate <= toYmd);
}

/** 미국 휴장일 이름 — 날짜 표(format.ts US_MARKET_HOLIDAYS)에서 달·요일로 */
function usHolidayName(d: string): string {
  const m = Number(d.slice(5, 7)), day = Number(d.slice(8, 10)), w = dowOf(d);
  if (m === 1) return day <= 2 ? "새해" : "마틴 루터 킹 데이";
  if (m === 2) return "대통령의 날";
  if (m === 3 || m === 4) return "성금요일";
  if (m === 5) return "메모리얼 데이";
  if (m === 6) return "준틴스";
  if (m === 7) return "독립기념일";
  if (m === 9) return "노동절";
  if (m === 11) return "추수감사절";
  if (m === 12) return "성탄절";
  void w;
  return "휴장";
}
/** 증시 휴장일 — 국내(표, 사용자 2026-12-14 "국내 휴장일도 안 보여") + 미국(format.ts 표). 평일만 */
export function holidayEvents(fromYmd: string, toYmd: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (let d = fromYmd; d <= toYmd; d = addDays(d, 1)) {
    if (dowOf(d) === 0 || dowOf(d) === 6) continue;
    const kr = KR_MARKET_HOLIDAYS.get(d);
    if (kr) out.push({ kind: "holiday", country: "KR", kstDate: d, kstTime: null, grade: "상", title: `국내 증시 휴장 — ${kr}`, detail: "코스피·코스닥·NXT 모두 쉼" });
    if (isUsMarketHoliday(d)) out.push({ kind: "holiday", country: "US", kstDate: d, kstTime: null, grade: "상", title: `미국 증시 휴장 — ${usHolidayName(d)}`, detail: "한국 시간 그날 밤 미국 정규장 없음" });
  }
  return out;
}

// ─── 경제지표 — 고를 지표와 한글 이름·중요도. parts 의 첫 항목이 있는 시각이 그 일정의 시각, 같은 시각의 나머지를 덧붙인다 ───
type Pick = { c: "US" | "KR" | "EU" | "JP"; name: string; grade: CalendarGrade; parts: [label: string, title: string | RegExp, unit?: string][] };
export const ECON_PICK: Pick[] = [
  { c: "US", name: "미국 CPI(소비자물가)", grade: "최상", parts: [["전월", "Inflation Rate MoM"], ["전년", "Inflation Rate YoY"], ["근원 전월", "Core Inflation Rate MoM"]] },
  { c: "US", name: "FOMC 금리 결정", grade: "최상", parts: [["금리", "Interest Rate"]] },
  { c: "US", name: "미국 고용(비농업)", grade: "최상", parts: [["일자리", "Non Farm Payrolls", "천 명"], ["실업률", "Unemployment Rate"]] },
  { c: "US", name: "미국 PPI(생산자물가)", grade: "상", parts: [["전월", "PPI MoM"], ["근원 전월", "Core PPI MoM"]] },
  { c: "US", name: "미국 PCE(근원)", grade: "상", parts: [["전월", "Core PCE Price Index MoM"], ["전년", "Core PCE Price Index YoY"]] },
  { c: "US", name: "FOMC 의사록", grade: "상", parts: [["", "FOMC Minutes"]] },
  { c: "US", name: "미국 소매판매", grade: "상", parts: [["전월", "Retail Sales MoM"]] },
  { c: "US", name: "미국 GDP", grade: "중", parts: [["전기 대비 연율", /^GDP Growth Rate QoQ( Adv| Second Est| Final)?$/]] },
  { c: "US", name: "미국 ISM 제조업", grade: "중", parts: [["", "ISM Manufacturing PMI"]] },
  { c: "US", name: "미국 ISM 서비스업", grade: "중", parts: [["", "ISM Services PMI"]] },
  { c: "US", name: "미국 JOLTs 구인", grade: "중", parts: [["구인", "JOLTs Job Openings", "백만 건"]] },
  { c: "US", name: "미시간 소비심리(예비)", grade: "중", parts: [["", "Michigan Consumer Sentiment Prel"]] },
  { c: "US", name: "미국 신규 실업수당 청구", grade: "중", parts: [["청구", "Initial Jobless Claims", "천 건"]] },
  { c: "US", name: "미국 수입물가", grade: "중", parts: [["전월", "Import Prices MoM"]] },
  // 유럽·일본 중앙은행(사용자 2026-12-14 사진 "ECB 금리 결정 … 이건 못 가져와?") — 서버 수집이 EU·JP 는 금리만 담는다
  { c: "EU", name: "ECB 금리 결정", grade: "상", parts: [["예금금리", "Deposit Facility Rate"], ["기준금리", "ECB Interest Rate Decision"]] },
  { c: "JP", name: "일본은행(BOJ) 금리 결정", grade: "상", parts: [["금리", "Interest Rate"]] },
  { c: "KR", name: "한은 금리 결정", grade: "최상", parts: [["금리", "Interest Rate"]] },
  { c: "KR", name: "한국 수출", grade: "상", parts: [["전년", "Exports YoY"]] },
  { c: "KR", name: "한국 소비자물가", grade: "중", parts: [["전년", "Inflation Rate YoY"]] },
];

/** live/econ.json 행 = [날짜ISO, 나라, 제목, 중요도, 실제, 이전, 예상, 단위, 기간, 티커, 출처] — 티커·출처는 2026-12-14 추가(없을 수 있다) */
type EconRow = [string, string, string, number, number | null, number | null, number | null, string, string, string?, string?];

/** 지표 값 글자 — 변화율(signed)만 +/−, 수준(금리·지수·건수)은 그대로 */
export function fmtEconVal(v: number, unit: string, signed: boolean, unitName?: string): string {
  const n = Math.abs(v) >= 100 ? v.toFixed(0) : String(Math.round(v * 100) / 100);
  return `${signed && v > 0 ? "+" : ""}${n}${unit === "%" ? "%" : ""}${unitName ? ` ${unitName}` : ""}`;
}
const num = (v: number, unit: string) => {
  const s = Math.abs(v) >= 100 ? v.toFixed(0) : String(Math.round(v * 100) / 100);
  return unit === "%" ? `${v > 0 ? "+" : ""}${s}%` : s;
};
const KO_MONTH = (period: string) => { const m = /^([A-Z][a-z]{2})/.exec(period); const i = m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]) : -1; return i >= 0 ? `${i + 1}월` : /^Q\d/.test(period) ? `${period.slice(1, 2)}분기` : ""; };

export function econEvents(rows: EconRow[], fromYmd: string, toYmd: string): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const hit = (t: string | RegExp, title: string) => typeof t === "string" ? t === title : t.test(title);
  const used = new Set<string>();
  for (const p of ECON_PICK) {
    for (const r of rows) {
      if (r[1] !== p.c || !hit(p.parts[0][1], r[2])) continue;
      const k = `${p.name}|${r[0]}`;
      if (used.has(k)) continue;
      used.add(k);
      const ms = Date.parse(r[0]);
      if (!Number.isFinite(ms)) continue;
      const kst = new Date(ms + 9 * 3600_000).toISOString();
      const kstDate = kst.slice(0, 10);
      if (kstDate < fromYmd || kstDate > toYmd) continue;
      // 사진(사용자 2026-12-14)처럼 "이전 전월 +0.3% · 전년 +6.5% · 예상 전월 +0.2%" — 발표 뒤엔 "발표 전월 … · 예상 …"
      const table: NonNullable<CalendarEvent["table"]> = [];
      const got = p.parts.flatMap(([label, t, unitName]) => {
        const x = rows.find(z => z[0] === r[0] && z[1] === p.c && hit(t, z[2]));
        if (!x) return [];
        const [, , , , a, prev, f, unit] = x;
        const signed = /전월|전년|연율/.test(label);   // 변화율만 +/− — 금리·지수·건수는 수준
        const u = (v: number) => `${label ? `${label} ` : ""}${signed ? num(v, unit) : `${Math.abs(v) >= 100 ? v.toFixed(0) : Math.round(v * 100) / 100}${unit === "%" ? "%" : ""}`}${unitName ? ` ${unitName}` : ""}`;
        table.push({ label: label || "값", unit, unitName, signed, a, prev, f });
        return [{ a: a != null ? u(a) : null, prev: prev != null ? u(prev) : null, f: f != null ? u(f) : null }];
      });
      const done = got.some(g => g.a);
      const seg = (k: "a" | "prev" | "f") => got.map(g => g[k]).filter(Boolean).join(" · ");
      const bits = [done ? `발표 ${seg("a")}` : seg("prev") ? `이전 ${seg("prev")}` : "", seg("f") ? `예상 ${seg("f")}` : ""].filter(Boolean);
      const mon = KO_MONTH(r[8]);
      out.push({
        kind: "econ", country: p.c, kstDate, kstTime: kst.slice(11, 16), grade: p.grade,
        title: `${mon && !/금리|의사록|청구/.test(p.name) ? `${mon} ` : ""}${p.name}`,
        detail: bits.join(" · ") || undefined,
        table: table.length ? table : undefined,
        chartUrl: r[9] ? `https://kr.tradingview.com/symbols/${r[9].replace(":", "-")}/` : undefined,
        sourceUrl: r[10] || undefined,
      });
    }
  }
  return out;
}

/** 발표 시각이 지났는데(3시간 안) 값이 아직 빈 지표가 있나 — 있으면 화면이 2분마다 다시 받는다
 *  (사용자 2026-12-15 "자동 갱신이야?" — 서버도 같은 조건에서 매번 받는다, portfolio-etf-index scripts/live.js) */
export function econPending(evs: CalendarEvent[], now = Date.now()): boolean {
  return evs.some(e => {
    if (e.kind !== "econ" || !e.kstTime || !e.table?.length || e.table.some(t => t.a != null)) return false;
    const t = Date.parse(`${e.kstDate}T${e.kstTime}:00+09:00`);
    return t <= now && now - t < 3 * 3600_000;
  });
}

/** 다음에 다시 받을 때까지(ms) — 기다리는 값이 있으면 2분, 없으면 다음 발표 1분 뒤(최대 1시간), 아무것도 없으면 false.
 *  ⚠️ react-query 는 refetchInterval 함수를 '받을 때'만 다시 계산한다 — 발표 전에 false 를 주면 발표 시각이 와도 영영 안 깨어났다
 *  (사용자 2026-12-15 22:48 "아직 안가져오는데?" — 서버엔 PPI 값이 있었다) → 다음 발표 시각에 맞춰 깨운다. */
export function econNextPoll(evs: CalendarEvent[], now = Date.now()): number | false {
  if (econPending(evs, now)) return 120_000;
  let next = Infinity;
  for (const e of evs) {
    if (e.kind !== "econ" || !e.kstTime || !e.table?.length || e.table.some(t => t.a != null)) continue;
    const t = Date.parse(`${e.kstDate}T${e.kstTime}:00+09:00`);
    if (t > now && t < next) next = t;
  }
  return next === Infinity ? false : Math.min(3600_000, Math.max(60_000, next - now + 60_000));
}

/** 서버 수집본에서 경제지표 일정(없으면 빈 배열 — 만기일·실적은 그대로) */
export async function fetchEconEvents(fromYmd: string, toYmd: string): Promise<CalendarEvent[]> {
  const live = await fetchLive<{ fetchedAt: number; rows: EconRow[] }>("econ");
  return live && Array.isArray(live.rows) ? econEvents(live.rows, fromYmd, toYmd) : [];
}
