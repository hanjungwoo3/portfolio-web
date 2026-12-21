// 부호 붙인 금액(원) — 원 단위로 반올림한다. 소수점 주식(토스 연동 미국 주식 0.000855주)이 섞이면
//   금액에 소수점이 붙어 합계·손익 표가 칸을 넘쳤다(2026-10-26). 쓰는 곳은 전부 원 금액·정수 수량이다.
export function formatSigned(n: number): string {
  const v = Math.round(n);
  if (v === 0) return "0";
  return v > 0 ? `+${v.toLocaleString()}` : v.toLocaleString();
}

export function signColor(n: number): string {
  if (n > 0) return "text-rose-600";
  if (n < 0) return "text-blue-600";
  return "text-gray-500";
}

export function signBg(n: number): string {
  if (n > 0) return "bg-rose-50";
  if (n < 0) return "bg-blue-50";
  return "bg-gray-50";
}

export function formatVolume(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(1)}억`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)}만`;
  return n.toLocaleString();
}

// ─────────── KST 시각 (사용자 timezone 무관) ───────────
// UTC + 9시간 한 ms 를 Date 로 만들고, getUTC* 메서드로 KST 시각 추출.
// 주의: getHours/getDay (로컬) 는 사용 X — 사용자 OS 시간대에 영향받아 어긋남.

export function nowKst(): Date {
  return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

// "YYYY-MM-DD" KST 날짜 문자열
export function nowKstDateStr(): string {
  return nowKst().toISOString().slice(0, 10);
}

// buy_date 가 오늘(KST)인지 — 'YYYY-MM-DD' / 'YYYYMMDD'(임포트 데이터) 양쪽 형식 허용.
// 형식 불일치로 "오늘 매수"가 안 잡혀 손익이 어제종가 기준으로 잡히던 문제 방지.
export function isTodayKst(dateStr?: string): boolean {
  if (!dateStr) return false;
  return dateStr.replace(/\D/g, "") === nowKstDateStr().replace(/-/g, "");
}

// 표시용 일변동 — 거래일엔 전일종가(base) 기준. 비거래일(자정 롤오버로 base 가 현재가로 리셋→변동 0)이면
//  마지막 거래일 종가(prevClose) 기준으로 '어제%/금액'을 계속 유지. 새 거래일 시작 시 자동 전환.
export function dayChangeDiff(p?: { price: number; base: number; prevClose?: number }): number {
  if (!p) return 0;
  const d = p.price - p.base;
  return d !== 0 ? d : p.price - (p.prevClose ?? p.price);
}
export function dayChangePct(p?: { price: number; base: number; prevClose?: number }): number | undefined {
  if (!p) return undefined;
  const d = p.price - p.base;
  if (d !== 0) return p.base > 0 ? (d / p.base) * 100 : undefined;
  return p.prevClose && p.prevClose > 0 ? ((p.price - p.prevClose) / p.prevClose) * 100 : undefined;
}

// 보유분의 '어제 기준' 평가합 — 오늘 손익(= 현재평가 − 이 값) 계산용.
//  · todayShares 있음(거래로그로 주입): 기존분=전일 종가 + 오늘분=매입원가 로 분리 합산.
//  · todayShares 없음: '오늘 산 수량'을 알 수 없으므로 buy_date 가 오늘이어도 전량 오늘매수로 보지 않고
//    (그러면 오늘 손익=전체 손익이 됨) 보유 전량을 전일 종가 기준으로 → 오늘 = 그날 시장 변동분.
//  비거래일(base=0)엔 현재가.
export function holdingYesterdayBaseSum(
  stock: { shares: number; avg_price: number; buy_date?: string; todayShares?: number; todayCost?: number },
  price: { price: number; base: number },
): number {
  const baseUnit = price.base > 0 ? price.base : price.price;
  if (stock.todayShares != null) {
    const oldShares = stock.shares - stock.todayShares;
    return baseUnit * oldShares + (stock.todayCost ?? 0);
  }
  return baseUnit * stock.shares;
}

// 보유분의 '전일 종가 기준' 평가합 — **오늘 산 분도 어제부터 들고 있었다고** 보는 값.
//   holdingYesterdayBaseSum 과 짝이다. 둘의 차이가 '오늘 산 것을 어떻게 볼 것인가' 다:
//     · holdingYesterdayBaseSum : 오늘분은 **내 체결가** 기준 → "내가 오늘 번 돈"
//     · 이 함수                  : 오늘분도 **전일 종가** 기준 → "시장이 오늘 움직인 폭"
//   장중에 사면 두 값이 갈린다. 어느 하나가 맞는 게 아니라 묻는 질문이 다르다.
export function holdingMarketBaseSum(
  stock: { shares: number },
  price: { price: number; base: number },
): number {
  const baseUnit = price.base > 0 ? price.base : price.price;
  return baseUnit * stock.shares;
}

// KST 시(0~23)
export function nowKstHour(): number {
  return nowKst().getUTCHours();
}

// 자정 ~ 프리마켓 시작(08:00 KST) 전: Toss 가 어제 데이터 반환 → "어제의 어제보다" 표시
export function isEarlyMorningKst(): boolean {
  return nowKstHour() < 8;
}

// ─────────── 시장 시간 판정 (데스크톱 v1/v2 동일 로직) ───────────

// 심볼 → 시장 분류
export type Market = "KR" | "KR_NIGHT" | "US" | "US_INDEX" | "JP" | "TW" | "HK" | "CN" | "OTHER";

export function marketOfSymbol(symbol: string): Market {
  if (!symbol) return "OTHER";
  // 6자리 숫자 (한국 주식/ETF)
  if (/^[\dA-Za-z]{6}$/.test(symbol)) return "KR";
  if (symbol.endsWith(".KS")
      || symbol === "^KS11"
      || symbol === "^KS200"
      || symbol === "^KQ11"
      || symbol === "^KQ100"
      || symbol === "VKOSPI") return "KR";
  // 아시아 — 도쿄(.T)·대만(.TW) 본주와 지수. 한국과 같은 시간대라 흐림도 그 시장 시간으로.
  if (symbol === "^N225" || symbol.endsWith(".T")) return "JP";
  if (symbol === "^TWII" || symbol.endsWith(".TW")) return "TW";
  // 홍콩(항셍)·중국 본토(상해종합 000001.SS) — '000001' 이 숫자 6자리라도 .SS 가 붙어 위 한국 판정엔 안 걸린다
  if (symbol === "^HSI" || symbol === "^HSCE" || symbol.endsWith(".HK")) return "HK";
  if (symbol.endsWith(".SS") || symbol.endsWith(".SZ")) return "CN";
  // 환율/선물/암호화폐/지수 — 24h
  if (symbol.includes("=") || symbol === "DX-Y.NYB" || symbol.includes("-")) return "OTHER";
  // VIX / 미국 국채금리 — Yahoo 가 확장시간(04:00-20:00 ET)까지 갱신 → US 분류
  //   ^VIX = 변동성지수, ^TNX/^FVX/^TYX/^IRX = 미 국채 만기별 yield
  if (symbol === "^VIX" || symbol === "^TNX" || symbol === "^FVX"
      || symbol === "^TYX" || symbol === "^IRX" || symbol === "^US2Y" || symbol === "^TIPS10") return "US";
  // 한국 야간선물 (yasun.gg) — 18:00~05:00 KST 거래 시간만 활성, 그 외 흐림.
  if (symbol === "^KS200N" || symbol === "^KQ150N") return "KR_NIGHT";
  // 한국 국고채 금리(토스 KR1BENCH*) — 미국이 아니라 **한국 장** 시간에 움직인다.
  //   이게 없으면 ^ 로 시작한다는 이유로 US_INDEX 가 돼 미국장 기준으로 흐려진다.
  if (symbol === "^KR2Y" || symbol === "^KR10Y" || symbol === "^KR30Y") return "KR";
  // ^ 로 시작 = 미국 정규장 지수 (^GSPC, ^IXIC, ^DJI, ^SOX 등 — 정규장만)
  if (symbol.startsWith("^")) return "US_INDEX";
  return "US";
}

// 미국 국채 yield — 토스(2Y) / Yahoo(10Y) 등 출처가 섞여 흐림·마감 책갈피가 종목마다 달라지는
// 문제를 막기 위해 24h 지표처럼 취급(흐림·마감 책갈피 제외). 2Y/10Y 표현 통일용.
export function isUsRateSymbol(symbol: string): boolean {
  return symbol === "^US2Y" || symbol === "^TNX" || symbol === "^FVX"
      || symbol === "^TYX" || symbol === "^IRX" || symbol === "^TIPS10";
}

// 특정 IANA timezone 의 현재 시각 (Intl 사용 — DST 자동 처리)
// ⚠️ 성능 — 화면 한 번 그릴 때 카드마다 흐림·장 구간을 묻느라 수천 번 불린다. toLocaleString(옵션) 은 부를 때마다
//   Intl.DateTimeFormat 을 새로 만들어 매우 비싸다(실측: 업종 탭 전환 1~1.6초 중 대부분, 2026-11-13 "너무 무거워 졌어").
//   → 시간대별 포매터를 한 번만 만들고, 결과는 같은 초 안에서 재사용한다(분 단위 판정이라 1초 캐시로 충분).
const TZ_FMT = new Map<string, Intl.DateTimeFormat>();
const TZ_NOW = new Map<string, { sec: number; v: { hour: number; minute: number; weekday: number } }>();
const DAY_MAP: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function nowInTz(tz: string): { hour: number; minute: number; weekday: number } {
  const sec = Math.floor(Date.now() / 1000);
  const hit = TZ_NOW.get(tz);
  if (hit && hit.sec === sec) return hit.v;
  let f = TZ_FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }); TZ_FMT.set(tz, f); }
  let hour = 0, minute = 0, weekday = 0;
  for (const p of f.formatToParts(new Date(sec * 1000))) {
    if (p.type === "hour") hour = Number(p.value) % 24;   // "24" 자정 표기 → 0
    else if (p.type === "minute") minute = Number(p.value);
    else if (p.type === "weekday") weekday = DAY_MAP[p.value] ?? 0;
  }
  const v = { hour, minute, weekday };
  TZ_NOW.set(tz, { sec, v });
  return v;
}

// NYSE/NASDAQ 정규장 휴장일 (ET 날짜, YYYY-MM-DD). 조기폐장(반일)은 제외 — 정규시간만 단축.
const US_MARKET_HOLIDAYS = new Set<string>([
  // 2025
  "2025-01-01", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26",
  "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25",
  // 2026
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
  "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  // 2027
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
  "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);
/** 그 날(ET 날짜)이 미국 정규장 휴장일인가 — 만기일 계산(lib/calendarEvents)용 */
export const isUsMarketHoliday = (ymd: string) => US_MARKET_HOLIDAYS.has(ymd);
// 특정 timezone 의 현재 날짜 "YYYY-MM-DD" (en-CA = ISO 형식)
const DATE_FMT = new Map<string, Intl.DateTimeFormat>();   // 포매터는 한 번만(nowInTz 와 같은 이유)
function dateFmt(tz: string): Intl.DateTimeFormat {
  let f = DATE_FMT.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }); DATE_FMT.set(tz, f); }
  return f;
}
const DATE_NOW = new Map<string, { sec: number; v: string }>();
function dateStrInTz(tz: string): string {
  const sec = Math.floor(Date.now() / 1000);
  const hit = DATE_NOW.get(tz);
  if (hit && hit.sec === sec) return hit.v;
  const v = dateFmt(tz).format(new Date(sec * 1000));
  DATE_NOW.set(tz, { sec, v });
  return v;
}

// 시장 정규장 시간 여부 — 흐림(dim) 판정용. 정규장 지나면 흐림(시간외 현재가는 그대로 표시).
// - KR: 09:00-15:30 KST 정규장
// - US(개별종목): 04:00-16:00 ET (프리마켓+정규장) — 프리마켓 실시간 거래라 흐림 제외.
//   (애프터마켓 16:00~ 은 흐림 유지. 지수와 달리 종목은 프리마켓 가격이 들어옴)
// - US_INDEX(지수 ^SOX/^GSPC 등): 09:30-16:00 ET 정규장만 — 프리마켓엔 지수 갱신 안 됨
// - JP: 08:30-15:30 JST
// - OTHER: 항상 열림 (환율/선물/암호화폐 등 24h — 흐림 없음)
// ─── 국내 장 시간표(분, KST) — 토스 trading-info 가 그날 시간을 준다(수능·연초 개장일엔 1시간 늦게 등)
//   (사용자 2026-11-19 "수능이라 국장 오픈 시간이 바뀐 거 같은데" → "API 시간표로 바꾸자"). lib/krSchedule 가 받아 넣는다.
//   받기 전·실패하면 평소 시간. 장 열림·NXT 프리는 정규장 시작이 밀린 만큼 같이 민다(토스가 프리 시간을 따로 주지 않는다).
export interface KrSchedule { regStart: number; regEnd: number; closingEnd: number; afterEnd: number; holiday: boolean; date: string; openStart?: number; afterStart?: number }   // openStart = 장 열림(동시호가) 시작, afterStart = 애프터 시작
const KR_NORMAL: Omit<KrSchedule, "date"> = { regStart: 9 * 60, regEnd: 15 * 60 + 30, closingEnd: 16 * 60, afterEnd: 20 * 60, holiday: false, openStart: 8 * 60 + 30, afterStart: 16 * 60 };
let krSched: KrSchedule | null = null;
/** 오늘(KST) 시간표 — 다른 날 것이면 평소 시간 */
export function krSchedule(): Omit<KrSchedule, "date"> {
  return krSched && krSched.date === nowKstDateStr() ? krSched : KR_NORMAL;
}
export function setKrSchedule(s: KrSchedule | null): void {
  krSched = s;
  try { window.dispatchEvent(new Event("kr-schedule")); } catch { /* 창 없음(테스트) */ }   // 시간표 표시가 바로 다시 그리게
}
/** 오늘 시간표를 토스에서 받았나(못 받았으면 평소 시간으로 추정 중) */
export function krScheduleLoaded(): boolean { return !!krSched && krSched.date === nowKstDateStr(); }
/** 정규장 시작이 평소보다 몇 분 밀렸나(프리·장 열림을 같이 민다) */
const krShift = () => krSchedule().regStart - KR_NORMAL.regStart;
export const krRegStart = () => krSchedule().regStart;
export const krRegEnd = () => krSchedule().regEnd;
export const krClosingEnd = () => krSchedule().closingEnd;   // 시간외(종가) 끝 = ETF·ETN 최종 마감
export const krAfterEnd = () => krSchedule().afterEnd;
const krPreStart = () => 8 * 60 + krShift();                // NXT 프리마켓 시작(평소 08:00)
const krPreEnd = () => 8 * 60 + 50 + krShift();             // 평소 08:50
const krIsHoliday = () => krSchedule().holiday;

export function isMarketOpen(market: Market): boolean {
  const TZ_MAP: Record<Market, string | null> = {
    KR: "Asia/Seoul", KR_NIGHT: "Asia/Seoul", US: "America/New_York",
    US_INDEX: "America/New_York", JP: "Asia/Tokyo", TW: "Asia/Taipei",
    HK: "Asia/Hong_Kong", CN: "Asia/Shanghai", OTHER: null,
  };
  const tz = TZ_MAP[market];
  if (!tz) return true;
  const t = nowInTz(tz);
  // 미국 정규장 휴장일 (메모리얼데이 등) — 평일이어도 휴장
  if ((market === "US" || market === "US_INDEX")
      && US_MARKET_HOLIDAYS.has(dateStrInTz(tz))) return false;
  const hhmm = t.hour * 60 + t.minute;
  // 한국 선물 — 주간(월~금 09:00~15:45) + 야간(월~금 18:00~24:00) + 다음날 새벽(화~토 00:00~05:00).
  //   일요일·월 새벽은 휴장. 토 05:00 이후~일요일 전체 흐림. 주간/야간 모두 거래중이면 흐림 제외.
  if (market === "KR_NIGHT") {
    const daySession   = t.weekday >= 1 && t.weekday <= 5 && !krIsHoliday() && hhmm >= krRegStart() && hhmm < krRegEnd() + 15;  // 월~금 09:00~15:45(시간표 따라 밀림)
    const nightStart   = t.weekday >= 1 && t.weekday <= 5 && hhmm >= 18 * 60;   // 월~금 18:00+
    const earlyMorning = t.weekday >= 2 && t.weekday <= 6 && hhmm < 5 * 60;      // 화~토 00:00~04:59
    return daySession || nightStart || earlyMorning;
  }
  if (t.weekday === 0 || t.weekday === 6) return false;
  switch (market) {
    // 정규장 기준 — 정규시간 지나면 흐림(현재가는 시간외도 그대로 표시).
    // 선물·환율·암호화폐(OTHER)는 24h 라 흐림 없음(default true).
    case "KR":      return !krIsHoliday() && krRegStart() <= hhmm && hhmm < krRegEnd();   // 토스 시간표(수능 등 늦춰진 날)
    // 개별 종목(MU/NVDA 등) — 프리마켓(04:00)~정규장 마감(16:00). 프리마켓은 실시간 거래 → 흐림 제외.
    case "US":      return 4*60       <= hhmm && hhmm < 16*60;
    // 지수(^SOX/^GSPC 등) — 프리마켓엔 갱신 안 됨 → 정규장(09:30-16:00)만 live.
    case "US_INDEX":return 9*60 + 30  <= hhmm && hhmm < 16*60;
    case "JP":      return 8*60 + 30  <= hhmm && hhmm < 15*60 + 30;
    case "TW":      return 9*60       <= hhmm && hhmm < 13*60 + 30;   // 대만 09:00-13:30
    // 홍콩 09:30-16:00 · 중국 본토 09:30-15:00 (현지 시각). 점심 휴장(홍콩 12-13시·본토 11:30-13시)은 일본처럼 열림으로 둔다.
    //   휴장일(홍콩 중양절 등)은 시계로 못 잡는다 — 야후 regularMarketTime 정체(isQuoteStale 90분)가 흐린다.
    case "HK":      return 9*60 + 30  <= hhmm && hhmm < 16*60;
    case "CN":      return 9*60 + 30  <= hhmm && hhmm < 15*60;
    default:        return true;
  }
}

// 심볼 기준 sleeping
// 24h 로 분류한 시장(OTHER)도 **주말엔 멈춘다**. isMarketOpen("OTHER") 은 tz 가 없어
//   늘 true 를 돌려주므로, 외환·선물이 금요일 마감 뒤에도 밝게 남아 '멈춘 값' 인 줄 모른다(실측).
//   외환·선물 주간: 일 17:00 ET 개장 ~ 금 17:00 ET 마감. 암호화폐만 진짜 24/7 이다.
export function isCryptoSymbol(symbol: string): boolean {
  return /-USD$/.test(symbol) || symbol.startsWith("BTC");
}
export function isFxFuturesWeekendClosed(symbol: string): boolean {
  if (isCryptoSymbol(symbol)) return false;
  const t = nowInTz("America/New_York");
  const hhmm = t.hour * 60 + t.minute;
  if (t.weekday === 6) return true;                       // 토요일 종일
  if (t.weekday === 5 && hhmm >= 17 * 60) return true;    // 금 17:00 ET 이후
  if (t.weekday === 0 && hhmm < 17 * 60) return true;     // 일 17:00 ET 이전
  return false;
}

export function isSymbolSleeping(symbol: string): boolean {
  return !isMarketOpen(marketOfSymbol(symbol));
}

// 표시용 등락률(%) — 대시보드 카드 본문 mainPct(showPct)와 동일 규칙:
//   어제 종가 대비 정규장+시간외 누적, 개장 전·마감 보합이면 마지막 정규장 %로 폴백. 값 없으면 null.
//   PC/모바일 지수 대시보드에서 카드 표시·정렬(예: 한국 섹터 ETF % 정렬) 공용.
export type SortQuote = { marketState?: string | null; postPrice?: number | null; price?: number | null; prevClose?: number | null; regularPct?: number | null };
export function displayPctOf(symbol: string, q: SortQuote | undefined): number | null {
  if (!q) return null;
  const offHours = q.marketState != null && ["PRE", "POST", "POSTPOST", "PREPRE", "CLOSED"].includes(q.marketState);
  const effPrice = offHours && q.postPrice ? q.postPrice : q.price;
  const effBase = q.prevClose;
  const pct = (q.marketState === "REGULAR" && q.regularPct != null)
    ? q.regularPct
    : (effPrice != null && effBase != null && effBase > 0 ? ((effPrice - effBase) / effBase) * 100 : null);
  const liveFlat = pct == null || Math.abs(pct) < 0.005;
  return (isSymbolSleeping(symbol) && liveFlat && q.regularPct != null && Math.abs(q.regularPct) >= 0.005)
    ? q.regularPct : pct;
}

// 데이터 갱신 정체 판정 — 마지막 실측 체결(freshTime)이 STALE_MIN 분 이상 지났으면 '멈춤'(흐림 대상).
//   미국 종목/ETF·지수선물은 24h 거래(isUsExtendedTradingOpen 시각창)로 밝게 유지되지만,
//   그 안에서도 '진짜 멈춘' 종목(VIX = 정규장 후 갱신중단, 데이터 끊김 등)을 이 정체 판정이 잡아 흐림.
//   freshTime 출처: 토스 tradeDateTime(체결 있을 때만 전진 — 실측 신뢰) / Yahoo max(regular·post·preTime).
//   freshTime 없으면 false → 시각창 로직 폴백(무회귀).
//   90분: 새벽 저유동성 종목(예 PAVE 30분+ 간격)의 '드문 체결'을 오판하지 않으면서,
//         수시간째 멈춘 VIX·주말 등 진짜 마감은 확실히 흐림.
const QUOTE_STALE_MIN = 90;
// 시간외(08:00~08:50, 15:30~20:00) 체결 정체 임계.
//   처음엔 'KRX 시간외 단일가 10분 주기' 를 우려해 12분으로 잡았는데, 실측해 보니
//   시간외도 **초 단위 연속 체결**이었다(2026-09-14 16:10: 대우건설 16:10:29,
//   RF머트리얼즈 16:10:37, SK하이닉스 16:10:39). 단일가 주기가 아니다.
//   반면 ETF 는 16:00 에 일제히 멈춘다(KODEX200 15:59:58, TIGER200 15:58:37,
//   레버리지 15:59:32, 인버스 15:56:48, 반도체 15:59:34) — 증권사에서도 주문 예약만 된다.
//   그래서 6분이면 충분하다. 거래 뜸한 종목이 잘못 흐려지면 이 값을 올린다.
const EXTENDED_STALE_MIN = 6;
export function isQuoteStale(freshTime?: number): boolean {
  if (freshTime == null || !Number.isFinite(freshTime)) return false;
  return Date.now() / 1000 - freshTime > QUOTE_STALE_MIN * 60;
}

// 미국 종목/ETF 24시간 거래(토스 Blue Ocean ATS — 프리/정규/애프터/오버나잇) 열림 여부 — 시간 기반.
//   거래창 = 일요일 20:00 ET ~ 금요일 20:00 ET (그 사이 24h 연속). 주말 갭만 휴장.
//   ※ 실측 확인: 새벽(ET 01:40)에도 토스 close 가 실시간 변동(SPY 741.46→741.44, EWY 193.6→193.5).
//     tradeDateTime 은 체결 있을 때만 전진(SMH 무체결 시 멈춤) = 진짜 24h 거래. 그래서 24h 로 판정.
//   진짜 멈추는 종목(VIX 등)·주말은 isQuoteStale 정체 판정 + 주말 갭으로 흐림.
export function isUsExtendedTradingOpen(): boolean {
  const t = nowInTz("America/New_York");
  const hhmm = t.hour * 60 + t.minute;
  const wd = t.weekday;                              // 0=일 ~ 6=토
  if (wd === 6) return false;                        // 토요일 종일 휴장
  if (wd === 0 && hhmm < 20 * 60) return false;      // 일요일 20:00 ET 개장 전
  if (wd === 5 && hhmm >= 20 * 60) return false;     // 금요일 20:00 ET 폐장 후
  return true;
}

// 미국 애프터마켓(포스트장) 거래중 여부 — 평일 16:00~20:00 ET.
//   이 구간엔 토스 close(정규 종가)가 고정되고 체결은 afterMarketClose* 로만 들어옴 → 메인 가격을 애프터값으로.
//   (정규장·프리마켓은 close 가 live, 오버나잇 20:00+ Blue Ocean 도 close 가 live → 그땐 close 사용)
export function isUsAfterMarketOpen(): boolean {
  const t = nowInTz("America/New_York");
  if (t.weekday === 0 || t.weekday === 6) return false;
  if (US_MARKET_HOLIDAYS.has(dateStrInTz("America/New_York"))) return false;
  const hhmm = t.hour * 60 + t.minute;
  return 16 * 60 <= hhmm && hhmm < 20 * 60;
}

// 미국 오버나잇(20:00~다음날 04:00 ET) — 애프터가 끝나고 다음 거래일 프리마켓 전. 토스는 이 구간부터
//   기준가(base)를 '오늘 정규장 종가' 로 바꾸지만, 화면은 다음 프리마켓 전까지 '어제 종가 대비' 를 유지한다.
export function isUsOvernightNow(): boolean {
  const t = nowInTz("America/New_York");
  const hhmm = t.hour * 60 + t.minute;
  return hhmm >= 20 * 60 || hhmm < 4 * 60;
}

// yasun.gg 한국 선물 — 현재 표시 데이터가 '야간 세션' 소속인지.
//   세션 개장 시각 기준으로 소유권 전환: 야간(18:00 개장)은 다음날 주간 개장(09:00) 전까지,
//   주간(09:00 개장)은 야간 개장(18:00) 전까지. → 마감 대기 구간도 직전 세션 라벨 유지.
//   (예: 05:00~09:00 = 야간 마감 후 주간 대기 → '야간'. 15:45~18:00 = 주간 마감 후 야간 대기 → '주간')
export function isKrNightSession(): boolean {
  const t = nowInTz("Asia/Seoul");
  const hhmm = t.hour * 60 + t.minute;
  return hhmm >= 18 * 60 || hhmm < 9 * 60;
}
// yasun 한국 선물 — 현재 '실제 거래중'(주간 09:00~15:45 / 야간 18:00~05:00)인지.
//   그 외(개장 대기·마감) 구간은 흐림 처리 대상. KR_NIGHT 의 정규장 판정과 동일.
export function isKrFuturesTradingNow(): boolean {
  return isMarketOpen("KR_NIGHT");
}
// KR 선물 가상심볼(^KS200N/^KQ150N) → 현재 세션 반영 표시명 (주간/야간선물)
export function krFuturesName(symbol: string): string {
  const base = symbol === "^KS200N" ? "코스피200" : symbol === "^KQ150N" ? "코스닥150" : symbol;
  return `${base}(선물)`;   // 주간/야간은 빼고 '이름(선물)' 꼴(사용자 2026-11-19 "선물들 (선물)로") — 어느 세션인지는 부제(krFuturesDesc)의 거래시간이 말해 준다
}
// KR 선물 카드 부제 — 현재 세션 거래시간 안내
export function krFuturesDesc(): string {
  // 주간 시간은 토스 시간표를 따른다(수능 날 10:00~16:45 등) — 선물은 현물 정규장보다 15분 늦게 끝난다
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return isKrNightSession() ? "yasun.gg · 18:00~05:00 KST" : `yasun.gg · ${hm(krRegStart())}~${hm(krRegEnd() + 15)} KST`;
}

// ISO 시각 → KST "HH:MM" (24시간). 잘못된 값이면 "".
const KST_HHMM_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });
export function fmtKstHHMM(iso?: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return KST_HHMM_FMT.format(new Date(ms));
}

// 유닉스 초(unix sec) → "3일 3시간전 갱신" 상대시간 — 잠자는 지수 카드 마지막 거래 표시용
export function fmtAgo(sec?: number, suffix = "갱신"): string {
  if (!sec || !Number.isFinite(sec)) return "";
  const diffMin = Math.floor((Date.now() - sec * 1000) / 60000);
  if (diffMin < 60) return "";   // 1시간 미만(최근 갱신)은 표시 안 함
  const hr = Math.floor(diffMin / 60);
  if (hr < 24) return `${hr}시간전 ${suffix}`;
  const day = Math.floor(hr / 24);
  const remHr = hr % 24;
  return remHr > 0 ? `${day}일 ${remHr}시간전 ${suffix}` : `${day}일전 ${suffix}`;
}

// 보유 종목 단일가 "마감 시간" 라벨 — 실제 단일가 종료 시각.
// tradingEnd 가 미래면 그 값(NXT 20:00), 이미 지났으면(KRX 정규장 15:30) 시간외 단일가 종료 18:00.
export function krCloseTimeLabel(tradingEnd?: string): string {
  if (tradingEnd) {
    const ms = Date.parse(tradingEnd);
    if (Number.isFinite(ms) && ms > Date.now()) return fmtKstHHMM(tradingEnd);
  }
  return "18:00";
}

// 한국 정규장(15:30)이 오늘 이미 끝났나 — 평일 15:30~24:00 KST. 이 시간엔 NXT 애프터(~20:00)가 열려 있어
//   카드가 흐려지지 않지만, 토스 meta close 는 이미 **오늘 정규장 종가**다(2026-10-19 18:52 실측: 하이닉스
//   meta 1,293,000 = 네이버 KRX 종가 / details 1,294,000 = NXT). 마감 책갈피를 이 시간에도 띄우는 근거.
//   ⚠️ 08:00~09:00 NXT 프리장엔 meta close 가 프리장 가격으로 바뀐다 — 그 시간은 여기서 제외된다.
export function isKrAfterRegularClose(): boolean {
  const t = nowInTz("Asia/Seoul");
  return t.weekday >= 1 && t.weekday <= 5 && t.hour * 60 + t.minute >= krRegEnd();
}
/** 국내 '정규장 뒤' 구간을 다음 장 전까지 늘린 것 — 평일 15:30~ · 다음 평일 08:00(NXT 프리) 전 · 주말 내내.
 *  업종 평균의 애프터 꼬리표용(사용자 2026-11-07 "프리/애프터는 안 나오는데" — 자정·주말이면 금요일 애프터가 사라졌다). 휴장일은 따지지 않는다 */
export function isKrAfterWindow(): boolean {
  const t = nowInTz("Asia/Seoul"), m = t.hour * 60 + t.minute;
  if (t.weekday === 0 || t.weekday === 6) return true;
  return krIsHoliday() || m >= krRegEnd() || m < krPreStart();
}

/** 프리장(평일 08:00~09:00) 동안 오늘 아직 체결이 없는 국내 종목 — 업종 순위 평균에서 뺀다.
 *  카드 % 가 어제 애프터 값 그대로라 순위를 어제 기준으로 끌고 간다(사용자 2026-12-22 "8시에 프리마켓에 안 열린 종목은 순위에서 제외").
 *  💤 흐림 설정과 상관없이 판정한다. freshSec = 토스 tradeDateTime(마지막 체결 시각, 초) */
export function krPreNoTradeYet(sym: string, freshSec?: number | null): boolean {
  if (!/\.(KS|KQ)$/.test(sym)) return false;
  const t = nowInTz("Asia/Seoul"), m = t.hour * 60 + t.minute;
  if (t.weekday === 0 || t.weekday === 6 || krIsHoliday()) return false;
  if (m < krPreStart() || m >= krRegStart()) return false;
  const preStartSec = Math.floor(Date.now() / 1000) - (m - krPreStart() + 1) * 60;   // 오늘 프리장 시작(분 단위라 1분 여유 — 그 전엔 어차피 체결이 없다)
  return !freshSec || freshSec < preStartSec;
}

// 단일가 세션 종류 — 09:00 이전이면 프리장(장전 동시호가/단일가),
// 그 외(주로 15:30~18:00) 시간외 단일가. 카드 라벨 분기용.
export function krSinglePriceSession(): "PRE" | "POST" {
  const t = nowInTz("Asia/Seoul");
  return t.hour * 60 + t.minute < krRegStart() ? "PRE" : "POST";
}

// 보유 종목 흐림(마감) 판정 — 토스 tradingEnd/단일가 신호 기반 (10분 체결 휴리스틱 불필요).
// 열림: 단일가 세션 중(singlePrice) / tradingEnd 이전(정규·NXT 접속매매).
// 마감: tradingEnd 지났고 단일가도 아님(다음 세션 전까지). 08:00 이전/20:00 이후/주말 안전망.
export function isKrHoldingClosed(
  tradingEnd?: string, nextTradingStart?: string, singlePrice?: boolean,
  // 마지막 체결 시각(unix sec). 15:30 이후 '실제로 거래되고 있는가' 의 유일한 신호다.
  lastTradeSec?: number,
  // ETF·ETN 인가. 이들은 애프터마켓에 아예 참여하지 않는다(확인됨) — 정규장이 끝나면
  //   바로 주문 예약만 된다. 체결 정체를 기다리지 않고 즉시 마감으로 본다.
  noAfterHours?: boolean,
): boolean {
  if (krSessionPhase() === "CLOSED") return true;   // 안전망
  if (singlePrice) return false;                     // 시간외 단일가 진행 중 → 열림
  // ★ 15:30 이후에는 '체결이 멈췄는가' 로 본다.
  //   왜 tradingEnd 가 아닌가 — 정규장 기준 고정값이라 세션 전환(NXT 애프터 → KRX 시간외)을
  //     못 따라간다. RF머트리얼즈는 tradingEnd 가 15:30 인데 16:07 에도 계속 체결됐다.
  //   왜 suspended 플래그가 아닌가 — 토스가 세션 종료에 이 값을 쓰지 않는다.
  //     실측(16:07): 거래 중인 기가비스·RF머트리얼즈도, 15:59 에 멈춘 KODEX 반도체도
  //     모두 krx/nxtTradingSuspended = false 였다. 구분이 안 된다.
  //   남는 확실한 신호가 마지막 체결 시각이다:
  //     기가비스 16:06:55 · RF머트리얼즈 16:06:58 (거래 중)
  //     KODEX 반도체 15:59:34 · KODEX WTI 15:45:23 (멈춤 — 주문 예약만 가능)
  //   임계값은 EXTENDED_STALE_MIN 분.
  // ETF·ETN — 정규장 종료(15:30) 즉시 마감. 프리마켓(08:00~08:50)은 이 규칙에서 뺀다
  //   (애프터 미참여가 확인된 것이고 프리는 따로 확인하지 않았다 — 그쪽은 정체 판정에 맡긴다).
  if (noAfterHours && isKrAfterHoursWindow()) return true;
  if (krSessionPhase() === "EXTENDED" && lastTradeSec != null) {
    return Date.now() / 1000 - lastTradeSec > EXTENDED_STALE_MIN * 60;
  }
  if (tradingEnd) {
    const end = Date.parse(tradingEnd);
    if (Number.isFinite(end) && Date.now() >= end) {
      const start = nextTradingStart ? Date.parse(nextTradingStart) : NaN;
      // tradingEnd 지났고 다음 세션 시작 전 → 마감
      if (!(Number.isFinite(start) && Date.now() >= start)) return true;
    }
  }
  return false;
}

// 종목별 "실제 매매 마감 시각"(시간외 포함). 정규장 마감(15:30)이 아니라
//   "더 이상 사거나 팔 수 없는" 최종 시각 기준.
//   토스 trading-info 국내 스케줄: 장열림 08:30–09:00 · 정규장 09:00–15:30 ·
//   시간외거래 15:30–16:00 · **애프터마켓 16:00–20:00** → 주식의 최종 마감은 20:00.
//   ETF·ETN 만 애프터마켓에 참여하지 않아 16:00 에 끝난다.
//
// ⚠️ 예전엔 토스 stock-prices 의 exchange 필드로 갈랐다(integrated=20:00 / krx=18:00). **틀렸다.**
//   실측 2026-09-29 18:11 KST — exchange=krx 인 카카오·대한항공·RF머트리얼즈·와이씨가 전부
//   18:11:0x 에 체결 중이었다(tradeDateTime). krx 는 '18시 마감' 이 아니라 호가 소스 구분이고,
//   그 종목들의 tradingEnd 도 15:30 으로 고정이라 애프터마켓을 애초에 못 담는다.
//   같은 시각 KODEX 200 만 15:59:57 에 멈춰 있었다 → 갈림길은 거래소가 아니라 ETF·ETN 여부다.
//   (18:00 은 KRX 시간외 단일가 종료 시각이라 이제 국내 스케줄 어디에도 없다)
export function krFinalCloseHHMM(noAfterHours?: boolean): string {
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return hm(noAfterHours ? krClosingEnd() : krAfterEnd());   // 토스 시간표(평소 16:00 / 20:00)
}

// 최종 매매 마감까지 남은 분(KST). withinMin 이내일 때만 숫자, 아니면 null → "임박" 강조용.
//   - 휴장일 오탐 방지: tradingEnd 가 오늘(KST 거래일)일 때만 동작.
//     휴장일엔 tradingEnd 가 직전 거래일이라 날짜 불일치 → null.
//   - 주말도 null.
export function krCloseImminentMin(
  noAfterHours?: boolean, tradingEnd?: string, withinMin = 30,
): number | null {
  if (!tradingEnd) return null;
  const endMs = Date.parse(tradingEnd);
  if (!Number.isFinite(endMs)) return null;
  const t = nowInTz("Asia/Seoul");
  if (t.weekday === 0 || t.weekday === 6) return null;
  // tradingEnd 의 KST 날짜가 오늘이어야 — 휴장일/미거래 종목 제외
  const endDate = dateFmt("Asia/Seoul").format(new Date(endMs));
  if (endDate !== dateStrInTz("Asia/Seoul")) return null;
  const closeMin = noAfterHours ? krClosingEnd() : krAfterEnd();   // krFinalCloseHHMM 과 같은 규칙(토스 시간표)
  const remain = closeMin - (t.hour * 60 + t.minute);
  if (remain <= 0 || remain > withinMin) return null;
  return remain;
}

// KST 08:00 ~ 08:59 — 한국 프리장 동시호가 시간 (정규장 09:00 직전).
// 이 시점부터 새 거래일 — "어제보다" 가격은 0 으로 초기화 (전일 종가 기준 차이 의미 없음).
// Toss API 의 base 가 09:00 이후에야 새 거래일 종가로 갱신되므로 우리가 강제 처리.
export function isKrPreOpen(): boolean {
  const t = nowInTz("Asia/Seoul");
  if (t.weekday === 0 || t.weekday === 6) return false;
  const m = t.hour * 60 + t.minute;
  return krPreStart() <= m && m < krRegStart();
}

// 한국 장 세션 phase — 데스크톱 v1/v2 kr_session_phase 동일
export type KrPhase = "REGULAR" | "EXTENDED" | "CLOSED";

// 한국 거래일 구간 (KST):
//   08:00~08:50  프리마켓        EXTENDED
//   09:00~15:30  정규장          REGULAR
//   15:30~16:00  종가 고정가      EXTENDED
//   16:00~20:00  애프터장        EXTENDED
//   그 외·주말                   CLOSED
// ★ 15:30 이 '장 마감' 이 아니다 — 20:00 까지는 사고팔 수 있다.
//   화면에서 '국내 시장이 열려 있는가' 를 물을 때는 isMarketOpen("KR")(정규장 09:00~15:30)이
//   아니라 이 함수를 써야 한다. 정규장만 보면 15:30 에 국내 카드가 접히거나 아래로 밀린다.
/** 정규장 종료 후 시간외 구간(평일 15:30~20:00 KST). 프리마켓은 포함하지 않는다. */
export function isKrAfterHoursWindow(): boolean {
  const t = nowInTz("Asia/Seoul");
  if (t.weekday === 0 || t.weekday === 6) return false;
  const m = t.hour * 60 + t.minute;
  return !krIsHoliday() && krRegEnd() <= m && m < krAfterEnd();
}

export function krSessionPhase(): KrPhase {
  const t = nowInTz("Asia/Seoul");
  if (t.weekday === 0 || t.weekday === 6) return "CLOSED";
  const m = t.hour * 60 + t.minute;
  if (krIsHoliday()) return "CLOSED";   // 평일 휴장일(토스 isHoliday)
  if (krRegStart() <= m && m < krRegEnd()) return "REGULAR";
  if ((krPreStart() <= m && m < krPreEnd())
      || (krRegEnd() <= m && m < krAfterEnd())) return "EXTENDED";
  return "CLOSED";
}

// 한국·미국 시장이 하나라도 활동 중인지 — 폴링 throttle 판정용.
//   KR: 프리장~시간외(08:00–20:00 KST, krSessionPhase) 중이면 활동.
//   US: 프리마켓~애프터마켓(04:00–20:00 ET) 평일·비휴장일이면 활동.
// 둘 다 아니면(주말/휴장/심야 ECN 시간대) 비활동 → 폴링 늦춤.
export function isAnyMarketActive(): boolean {
  if (krSessionPhase() !== "CLOSED") return true;
  const t = nowInTz("America/New_York");
  if (t.weekday === 0 || t.weekday === 6) return false;
  if (US_MARKET_HOLIDAYS.has(dateStrInTz("America/New_York"))) return false;
  const m = t.hour * 60 + t.minute;
  return 4 * 60 <= m && m < 20 * 60;
}

// 종목명 prefix 로 ETF 판단 — 한국 ETF 발행사 브랜드 매칭.
// 예: "KODEX 200", "TIGER 반도체", "K-방산", "ACE 미국S&P500"
//
// 브랜드 뒤에는 반드시 공백(또는 문자열 끝)이 와야 한다. \b 를 쓰면 안 되는데,
// JS 의 \b 는 ASCII 기준이라 "HK" 와 "이노엔" 사이도 단어 경계로 쳐서
// HK이노엔(제약사) 같은 일반 종목이 ETF 로 잡힌다. 반대로 "마이티 200TR" 은
// 한글·공백 양쪽 다 \w 가 아니라 경계가 없어 매칭에 실패했다.
// 네이버 ETF 전체 목록(1,160종)에서 브랜드 뒤에 공백 없이 한글이 붙는 이름은 0건이라
// 이 규칙이 안전하다.
const ETF_BRANDS = [
  "KODEX", "TIGER", "ACE", "KBSTAR", "PLUS", "HANARO", "ARIRANG", "SOL",
  "KOSEF", "RISE", "FOCUS", "SMART", "TIMEFOLIO", "KIWOOM", "WON", "ITF",
  "HK", "WOORI", "TIME", "1Q", "KoAct", "IBK", "BNK", "UNICORN", "MIDAS",
  "DAISHIN343", "TREX", "TRUSTON", "DS", "KCGI",
  "마이티", "에셋플러스", "파워", "아이엠에셋", "더제이",
];
// 긴 브랜드 먼저 — "TIME" 이 "TIMEFOLIO" 를 가로채지 않도록(둘 다 뒤에 공백 요구라
// 실제로는 충돌하지 않지만, 순서를 고정해 두면 브랜드 추가 시 실수를 막는다).
const ETF_BRAND_RE = new RegExp(
  `^(?:${[...ETF_BRANDS].sort((a, b) => b.length - a.length)
    .map(b => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=\\s|$)`,
  "i",
);
/** ETF + ETN. ETN 은 브랜드가 제각각이라(삼성·신한·QV…) 이름의 "ETN" 토큰으로 잡는다
 *  — 한국거래소 규정상 ETN 은 상품명에 ETN 을 반드시 넣는다. */
export function isEtfOrEtnByName(name: string | undefined | null): boolean {
  if (!name) return false;
  return isEtfByName(name) || /\bETN\b/i.test(name);
}

export function isEtfByName(name: string | undefined | null): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (/^K-/i.test(trimmed)) return true;   // K-방산, K-로봇 — 하이픈으로 이어붙는 형식
  return ETF_BRAND_RE.test(trimmed);
}

// ETF 패시브/액티브 구분 — 한국 금융위 규정상 액티브 ETF는 상품명에 "액티브" 필수 표기.
//   따라서 종목명만으로 100% 판별 가능(API 불필요). 추적오차(chaseErrorRate)가 큰 게 정상.
// 반환: true=액티브, false=패시브, null=ETF 아님.
export function etfActiveType(name: string | undefined | null): boolean | null {
  if (!isEtfByName(name)) return null;
  return /액티브/.test(name!.trim());
}

// 보유 종목 sleeping 판정 (KR) — 데스크톱 v2 동일.
// REGULAR: 항상 활성 / CLOSED: 항상 휴면 /
// EXTENDED: 마지막 체결 후 10분 경과 시 휴면.
export function isHoldingSleeping(tradeDtIso?: string): boolean {
  const phase = krSessionPhase();
  if (phase === "REGULAR") return false;
  if (phase === "CLOSED") return true;
  // EXTENDED
  if (!tradeDtIso) return true;
  const tradeMs = new Date(tradeDtIso).getTime();
  if (!Number.isFinite(tradeMs)) return true;
  const minutesSince = (Date.now() - tradeMs) / 60_000;
  return minutesSince >= 10;
}

/** ISO 체결시각 → unix sec. 흐림 판정용 (없으면 undefined → 판정이 tradingEnd 로 폴백). */
export function tradeSecOf(isoOrDt?: string): number | undefined {
  if (!isoOrDt) return undefined;
  const ms = Date.parse(isoOrDt);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}
