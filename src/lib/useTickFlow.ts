// 한국투자 연동(앱)이면 웹소켓 체결을 1초마다 받아 같은 통에 넣는다(lib/kisWs, 사용자 2026-11-02) — 그동안 토스 폴링은 쉰다.
//   웹소켓이 끊기거나 실패하면(kisWsLive false) 토스 5초 폴링이 그대로 이어받는다. 둘 다 누적 거래량(cum)으로 중복을 거른다.
// 종목 실시간 체결 누적 — 토스 ticks(최근 300건 ≈ 수십 초)를 5초마다 받아 **이 화면이 켜진 동안** 1분 단위로 쌓는다.
//   과거 체결을 거슬러 받는 API 가 없다 → **오늘치를 이 브라우저(localStorage)에 저장**해 새로고침·재방문에도 잇는다
//   (사용자 요청 2026-10-21). 날짜(KST)가 바뀌면 버린다. 꺼져 있던 동안은 못 받으니 빈 구간으로 센다.
//   중복 제거: 체결마다 붙는 누적 거래량(cum)이 단조 증가라 마지막 cum 보다 큰 것만 새 체결로 본다.
//   두 번 받는 사이 300건을 넘게 체결되면 빈 구간이 생긴다 → gaps 로 세어 화면에 알린다.
import { useEffect, useState } from "react";
import { fetchTossTicks, fetchTossMinuteLatest, fetchTossMinutePrevDay } from "./api";
import { krRegStart } from "./format";
import { kisWsLive, subscribeKisTicks } from "./kisWs";
import { canCollectHidden, bgInterval } from "./bgWake";
import { tickBox, ingestTicks, onBox, prevBox, BIG_STEPS, type MinuteFlow, type BigTrade } from "./tickStore";
import { backfillTickMinutes, backfillPct } from "./kisTickBackfill";

// 통(1분 매수·매도 누적)은 lib/tickStore — 앱이면 창을 닫아도 대표 종목을 계속 받고(배경 수집), 빈 분은 한투로 거슬러 채운다(사용자 2026-11-10)
export type { MinuteFlow, BigTrade } from "./tickStore";
export { BIG_STEPS } from "./tickStore";
// prevDay = 오늘 1분봉이 없어(주말·장 전) 마지막 거래일 1분봉을 보여 주는 중 — 그 날짜(YYYY-MM-DD)
// prevMs = 오늘 분 앞에 붙일 바로 전 거래일(정규장 시작부터) — 그날 % 기준은 prevMsBase(사용자 2026-12-03 "국내도 어제 시작가부터")
export interface TickFlow { prevMs?: MinuteFlow[]; prevMsDay?: string; prevMsBase?: number; prevDay?: string; prevBase?: number; prevTicks?: boolean; minutes: MinuteFlow[]; big: BigTrade[]; gaps: number; since?: string; last?: string; error?: string; backfilling?: boolean; syncPct?: number | null }

const POLL_MS = 5_000;
const BIG_MIN = BIG_STEPS[BIG_STEPS.length - 1];
/** 보여 줄 큰 체결 기준 — 그 이상이 5건 이상 쌓인 가장 높은 단계(없으면 가장 낮은 단계) */
export function bigThreshold(big: BigTrade[]): number {
  return BIG_STEPS.find(t => big.filter(b => b.amt >= t).length >= 5) ?? BIG_MIN;
}
/** 1억 → "1억", 5천만 → "5천만" */
export const wonStep = (t: number) => (t >= 1e8 ? `${t / 1e8}억` : `${t / 1e7}천만`);
const nowHm = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(11, 16);

export function useTickFlow(code: string, enabled = true): TickFlow {
  const [, setVer] = useState(0);
  useEffect(() => onBox(code, () => setVer(v => v + 1)), [code]);
  const [backfilling, setBackfilling] = useState(false);
  // 실시간 체결이 없는 분은 1분봉(가격·거래량)으로 — 켜기 전·창을 닫았던 구간이 빈칸으로 시작하지 않게(사용자 2026-11-09)
  //   앱(한국투자)이면 그 분들의 매수·매도를 한투로 거슬러 채운다(사용자 2026-11-10)
  const [fill, setFill] = useState<Map<string, MinuteFlow>>(new Map());
  const [prevDay, setPrevDay] = useState<string>();
  const [prevBase, setPrevBase] = useState<number>();
  useEffect(() => {
    if (!enabled || !/^[\dA-Za-z]{6}$/.test(code)) return;
    let alive = true;
    const load = () => fetchTossMinuteLatest(code).then(({ date, base: dBase, bars: cs }) => {
      if (!alive) return;
      const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
      setPrevDay(date && date !== today ? date : undefined); setPrevBase(dBase);
      if (date && date !== today) {   // 지난 거래일 — 1분봉만 보여 주고, 한투로 거슬러 채우지 않는다(오늘 체결이 아니다)
        setFill(new Map(cs.map(c => [c.t, { t: c.t, buyVol: 0, sellVol: 0, buyAmt: 0, sellAmt: 0, close: c.close, vol: c.volume, est: true }])));
        return;
      }
      setFill(new Map(cs.map(c => [c.t, { t: c.t, buyVol: 0, sellVol: 0, buyAmt: 0, sellAmt: 0, close: c.close, vol: c.volume, est: true }])));
      const box = tickBox(code), cur = nowHm();
      const wanted = cs.map(c => c.t).filter(t => t < cur && !box.minutes.has(t));   // 진행 중인 분은 빼고
      if (wanted.length) { setBackfilling(true); void backfillTickMinutes(code, wanted).finally(() => { if (alive) setBackfilling(false); }); }
    }).catch(() => { /* 없으면 지금처럼 빈칸 */ });
    void load();
    const id = setInterval(load, 5 * 60_000);   // 창을 닫았다 다시 연 사이의 빈칸도 메운다
    return () => { alive = false; clearInterval(id); };
  }, [code, enabled]);
  // 오늘 분이 있을 때 — 바로 전 거래일(정규장 시작부터)을 앞에 붙인다. 앱이 그날 쌓은 매수·매도가 있으면 그것, 없는 분은 1분봉(매수·매도 모름)
  const [yd, setYd] = useState<{ date: string; base?: number; ms: MinuteFlow[] }>();
  useEffect(() => {
    if (!enabled || !/^[\dA-Za-z]{6}$/.test(code)) return;
    let alive = true;
    const load = () => fetchTossMinutePrevDay(code).then(({ date, base, bars }) => {
      if (!alive || !date || !bars.length) return;
      const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const from = hm(krRegStart());
      const box = prevBox(code, date);
      const by = new Map<string, MinuteFlow>((box?.minutes ?? []).map(m => [m.t, m]));
      for (const c of bars) if (!by.has(c.t)) by.set(c.t, { t: c.t, buyVol: 0, sellVol: 0, buyAmt: 0, sellAmt: 0, close: c.close, vol: c.volume, est: true });
      setYd({ date, base, ms: [...by.values()].filter(m => m.t >= from).sort((a, b) => a.t.localeCompare(b.t)) });
    }).catch(() => { /* 없으면 오늘만 */ });
    void load();
    const id = setInterval(load, 60 * 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [code, enabled]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const tick = async () => {
      // 웹소켓이 살아 있고 **실제로 체결이 들어오는 중**일 때만 토스는 쉰다(NXT 시간엔 한투 KRX 체결이 조용할 수 있다)
      if ((document.hidden && !canCollectHidden()) || (kisWsLive() && Date.now() - tickBox(code).kisLastAt < 20_000)) return;
      try {
        const ts = await fetchTossTicks(code);
        if (!alive) return;
        setError(undefined);
        ingestTicks(code, ts, "toss");
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    };
    const unsub = subscribeKisTicks(code, ts => { if (alive) { setError(undefined); ingestTicks(code, ts, "kis"); } });
    void tick();
    const stop = bgInterval(() => { void tick(); }, POLL_MS);   // 숨긴 탭은 확장 tick 으로(직결일 때만 실제로 부른다)
    return () => { alive = false; stop(); unsub(); };
  }, [code, enabled]);
  const s = tickBox(code);
  // 실시간·거슬러 채운 분이 있으면 그것, 없는 분만 1분봉으로. 맨 마지막 실시간 분 뒤의 1분봉은 버린다(진행 중인 분을 덮지 않게)
  // 지난 거래일을 보여 주는 중이면 그날 앱이 쌓아 둔 매수·매도·큰 체결도(사용자 2026-11-21 "하루 저장하고 삭제해서?")
  const pv = !s.minutes.size && prevDay ? prevBox(code, prevDay) : null;
  const merged = new Map(pv ? pv.minutes.map(m => [m.t, m] as const) : s.minutes);
  const lastReal = s.last?.slice(0, 5);
  for (const [t, m] of fill) if (!merged.has(t) && (pv || !lastReal || t < lastReal)) merged.set(t, m);
  const withYd = !pv && merged.size > 0 && yd && yd.ms.length ? yd : undefined;
  return { prevMs: withYd?.ms, prevMsDay: withYd?.date, prevMsBase: withYd?.base, prevTicks: !!pv?.minutes.length, prevDay: s.minutes.size ? undefined : prevDay, prevBase: s.minutes.size ? undefined : prevBase, minutes: [...merged.values()].sort((a, b) => a.t.localeCompare(b.t)), big: pv ? pv.big : s.big, gaps: s.gaps, since: s.since, last: s.last, error, backfilling, syncPct: backfillPct(code) };
}

/** 최근 n분의 체결강도(매수 체결량 ÷ 매도 체결량 × 100) */
export function strength(ms: MinuteFlow[], n = ms.length): number | undefined {
  const xs = ms.slice(-n);
  const b = xs.reduce((a, m) => a + m.buyVol, 0), s = xs.reduce((a, m) => a + m.sellVol, 0);
  return s > 0 ? (b / s) * 100 : undefined;
}
/** 최근 n분의 순매수 체결 금액(원) */
export function netAmt(ms: MinuteFlow[], n = ms.length): number {
  return ms.slice(-n).reduce((a, m) => a + m.buyAmt - m.sellAmt, 0);
}
