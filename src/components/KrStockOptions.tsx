// 종목정보 창 '옵션' 칸 — 국내 종목 옵션(사용자 2026-12-17 "국내 종목은 이거 못해 ? · 종목별로 종목정보에서 봐도 되는데")
//   코스피200 옵션 칸의 행사가 표(StrikeBars)를 그대로 쓴다. 한투가 행사가마다 따로라 느려서(13개 ≈ 30초) 버튼을 눌러야 시작.
import { useEffect, useMemo, useRef, useState } from "react";
import { useStockOptionList, liveMonths, krOptExpiry, nearRows, fetchKrStockOptChain, krStockOptAvailable, type ChainResult } from "../lib/krStockOptions";
import { StrikeBars, krOptLevels } from "./SemiDashTab";
import { openExtensionOptions } from "../lib/extensionProxy";
import { subscribeKisOptTicks, type KisOptTick } from "../lib/kisWs";
import { optRead } from "../lib/optRead";
import { OptReadBox } from "./OptReadBox";

// 한 번 받은 표는 이 기기에 저장(사용자 2026-12-17 "한번 불러온건 저장 안해 ?") — 창을 열면 저장본을 바로 보이고,
//   10분 넘게 지났으면 뒤에서 새로 받는다. 종목·만기마다 하나(지난 만기는 목록에서 빠져 다시 안 읽힌다)
const FRESH_MS = 10 * 60_000;
const SAVE_PREFIX = "kr_stock_opt:";
type Saved = { at: number; r: ChainResult };
const memo = {
  get(k: string): Saved | undefined { try { const v = localStorage.getItem(SAVE_PREFIX + k); return v ? JSON.parse(v) as Saved : undefined; } catch { return undefined; } },
  set(k: string, v: Saved) { try { localStorage.setItem(SAVE_PREFIX + k, JSON.stringify(v)); } catch { /* 저장 못 해도 화면은 그대로 */ } },
};
const savedLabel = (at: number) => {
  const d = new Date(at + 9 * 3600_000), today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const iso = d.toISOString();
  return iso.slice(0, 10) === today ? iso.slice(11, 16) : `${+iso.slice(5, 7)}/${+iso.slice(8, 10)} ${iso.slice(11, 16)}`;
};

// compact = 종목정보 실시간 줄의 가운데 칸(체결 | 옵션 | 지금 신호) — 옵션은 다 보이게, 아래 수급·큰 체결이 스크롤
export function KrStockOptions({ code, price, compact }: { code: string; price?: number; compact?: boolean }) {
  const { item, isLoading } = useStockOptionList(code);
  const months = useMemo(() => liveMonths(Object.keys(item?.months ?? {})), [item]);
  const [month, setMonth] = useState<string | null>(null);
  const mo = month && months.includes(month) ? month : months[0];
  const rows = useMemo(() => (mo && item ? nearRows(item.months[mo] ?? [], price) : []), [item, mo, price]);
  // 결과는 만기 단위로 기억 — 현재가가 5초마다 바뀌어도(근처 행사가가 한 칸 밀려도) 받은 표를 지우지 않는다
  const key = `${code}:${mo}`;
  const [saved, setSaved] = useState<Saved | null>(() => memo.get(key) ?? null);
  const res = saved?.r ?? null;
  const [prog, setProg] = useState<[number, number] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const stopRef = useRef<{ stop: boolean }>({ stop: false });
  useEffect(() => { setSaved(memo.get(key) ?? null); setErr(null); }, [key]);

  const kisOn = krStockOptAvailable();
  const run = async () => {
    const sig = { stop: false };
    stopRef.current = sig;
    setErr(null); setProg([0, rows.length * 2]);
    try {
      const r = await fetchKrStockOptChain(rows, (d, t) => { if (!sig.stop) setProg([d, t]); }, sig);
      if (sig.stop) return;   // 창을 닫았거나 새로 시작함 — 반쪽 결과는 버린다
      const v = { at: Date.now(), r };
      memo.set(key, v);
      setSaved(v);
    } catch (e) { if (!sig.stop) setErr(e instanceof Error ? e.message : String(e)); }
    finally { if (!sig.stop) setProg(null); }
  };
  // 창을 열면 바로 불러온다(사용자 2026-12-17 "창열면 자동으로 불러오면 안 되 ?") — 만기를 바꿔도. 만기마다 한 번만(같은 창에서 되풀이 X)
  const autoRef = useRef(new Set<string>());
  useEffect(() => {
    const sv = memo.get(key);
    if (!kisOn || !rows.length || !(price && price > 0) || prog || autoRef.current.has(key) || (sv && Date.now() - sv.at < FRESH_MS)) return;   // 현재가가 와야 근처 행사가가 맞다
    autoRef.current.add(key);
    void run();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kisOn, key, rows.length, price && price > 0]);
  // 창 닫으면 남은 조회 그만(개발 모드 이중 실행에서도 다시 시작되게 자동 표시도 지운다)
  useEffect(() => () => { stopRef.current.stop = true; autoRef.current.clear(); setProg(null); }, []);
  // 실시간(웹소켓 H0ZOCNT0, 확장 1.3.5~) — 표에 있는 행사가의 콜·풋을 등록해 체결이 날 때마다 미결제·증감·거래량을 덮어쓴다(사용자 2026-12-17 "웹소켓 ?")
  const [live, setLive] = useState<Map<string, KisOptTick>>(new Map());
  const subKs = res?.strikes.map(x => x.k).join(",") ?? "";
  useEffect(() => {
    setLive(new Map());
    if (!kisOn || !mo || !item || !subKs) return;
    const want = new Set(subKs.split(",").map(Number));
    const codes = (item.months[mo] ?? []).filter(r => want.has(r[0])).flatMap(r => [r[1], r[2]]).filter(Boolean);
    const offs = codes.map(c => subscribeKisOptTicks(c, t => setLive(m => new Map(m).set(t.code, t))));
    return () => offs.forEach(f => f());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kisOn, mo, item, subKs]);
  const shown = useMemo(() => {
    if (!res || !live.size || !mo || !item) return res;
    const byK = new Map((item.months[mo] ?? []).map(r => [r[0], r] as const));
    return { ...res, strikes: res.strikes.map(x => {
      const r = byK.get(x.k), c = r ? live.get(r[1]) : undefined, p = r ? live.get(r[2]) : undefined;
      return { ...x, ...(c ? { callOi: c.oi, callChg: c.oiChg, callVol: c.cumVol } : {}), ...(p ? { putOi: p.oi, putChg: p.oiChg, putVol: p.cumVol } : {}) };
    }) };
  }, [res, live, mo, item]);
  const lastLive = useMemo(() => [...live.values()].reduce((a, t) => (t.time > a ? t.time : a), ""), [live]);
  if (isLoading || !item || !months.length) return null;   // 옵션 없는 종목은 칸 자체를 안 그린다
  const busy = prog != null;
  const lv = shown ? krOptLevels(shown.strikes, price) : null;
  const md = (m: string) => { const d = krOptExpiry(m); return `${+d.slice(5, 7)}/${+d.slice(8, 10)}`; };
  const empty = res && res.strikes.every(s => !s.callOi && !s.putOi && !s.callVol && !s.putVol);
  return (
    <section className={compact ? "pg-card rounded-lg border border-gray-200 bg-white p-2 flex flex-col shrink-0" : "mb-3 p-3 bg-white border border-gray-200 rounded"}>
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className={`font-bold ${compact ? "text-gray-900" : "text-sm text-gray-700"}`}>옵션{compact ? "" : ` · ${item.name}`}</h3>
        <span className="text-[11px] text-gray-500">만기</span>
        <select value={mo} onChange={e => setMonth(e.target.value)} disabled={busy} className="text-[11px] font-bold border border-gray-200 rounded px-0.5 bg-white">
          {months.map(m => <option key={m} value={m}>{md(m)}</option>)}
        </select>
        <span className="text-[10.5px] text-gray-400">{compact ? `한투${saved ? ` · ${savedLabel(saved.at)}` : ""}${lastLive ? ` · 실시간 ${lastLive.slice(0, 5)}` : ""}` : `현재가 근처 행사가 ${rows.length}개 · 한국투자 · 1계약 = ${item.mult}주${saved ? ` · ${savedLabel(saved.at)} 기준` : ""}`}</span>
        {kisOn && (
          <button type="button" onClick={run} disabled={busy}
                  className="ml-auto px-2 py-0.5 text-[11px] font-bold rounded border border-blue-300 text-blue-700 hover:bg-blue-50 disabled:opacity-50">
            {busy ? `불러오는 중 ${prog![0]}/${prog![1]}` : res ? "다시 불러오기" : "옵션 불러오기"}
          </button>
        )}
      </header>
      {!kisOn ? (
        <div className="mt-1 text-[11px] text-gray-500">한국투자 연결이 필요합니다 — 확장 프로그램에 한투 키를 넣고 설정에서 한투 연동을 켜 주세요.</div>
      ) : err && !res ? (
        /잠겨/.test(err)
          ? <button type="button" onClick={() => openExtensionOptions()} className="mt-1 text-[11px] font-bold text-amber-700 hover:underline">🔒 한투 키 잠김 — 잠금 풀기</button>
          : <div className="mt-1 text-[11px] text-rose-600 break-all">한투 조회 실패 — {err}</div>
      ) : !res ? (
        <div className="mt-1 text-[11px] text-gray-400">
          {busy ? "한투는 1초에 한 번씩만 받아 줘서 30초쯤 걸립니다. 창을 닫으면 멈춥니다." : "현재가를 기다리는 중 — 오면 바로 받아 옵니다(약 30초). 조회만 하고 주문은 하지 않습니다."}
        </div>
      ) : empty ? (
        <div className="mt-1 text-[11px] text-gray-500">이 만기는 현재가 근처에 미결제·거래가 하나도 없습니다(국내 종목 옵션은 거래가 적다).</div>
      ) : (
        <>
          {err && <div className="mt-1 text-[10.5px] text-rose-600 break-all">새로 받기 실패 — 저장본을 보여 줍니다 · {err}</div>}
          {res.failed > 0 && <div className="mt-1 text-[10.5px] text-amber-700" title={res.errors.join("\n")}>{res.failed}개 계약은 못 받았습니다 — 빈 칸으로 둡니다</div>}
          {/* 풀이(사용자 2026-12-18 "옵션 해석에 이런 내용을 추가") — 접어 두고 누르면 */}
          <OptReadBox lines={optRead({ rows: shown!.strikes.map(r => ({ k: r.k, cOi: r.callOi, pOi: r.putOi, cChg: r.callChg, pChg: r.putChg, cVol: r.callVol, pVol: r.putVol })),
            px: price, callWall: lv?.callWall, putWall: lv?.putWall, maxPain: lv?.maxPain, expiry: mo ? krOptExpiry(mo) : undefined, size: { mult: item.mult, unit: "원", thin: true } })} />
          <div className="max-w-3xl"><StrikeBars rows={shown!.strikes} px={price} lv={lv} big /></div>
        </>
      )}
    </section>
  );
}
