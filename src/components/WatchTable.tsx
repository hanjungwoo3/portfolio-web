// 관심종목 표 보기 — HTS 관심종목 창처럼 한 줄 한 종목(사용자 2026-12-04 "관심종목 폴더를 이런 형태로").
//   폴더 전체보기면 폴더 안 그룹마다 표 하나씩 나란히(사용자 "폴더의 서브폴더를 사용하면?"), 그룹 하나면 표 하나.
//   칸: 신(52주 신고가) · 종목명 · 현재가 · 대비 · 등락률 · 거래량 · 1일봉. 값은 카드가 이미 받는 시세 그대로(추가 호출 없음).
//   PC(App)·모바일(MobileSimpleView)이 같은 컴포넌트를 쓴다.
import { useState } from "react";
import type { Price, Stock } from "../types";
import { dayChangeDiff, dayChangePct } from "../lib/format";
import type { WatchPanel } from "../lib/watchTable";
import { canAnyStockInfo, openAnyStockInfo } from "../lib/foreignInfo";
import { openStockInfo } from "../lib/tickPopup";

export function WatchTableToggle({ on, onChange, small }: { on: boolean; onChange: (v: boolean) => void; small?: boolean }) {
  const btn = (v: boolean, label: string) => (
    <button type="button" onClick={() => onChange(v)}
            className={`${small ? "px-1.5 py-0.5 text-[11px]" : "px-2 py-1 text-xs"} font-bold transition ${on === v ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>
      {label}
    </button>
  );
  return (
    <span className="inline-flex shrink-0 whitespace-nowrap rounded border border-gray-300 overflow-hidden" title="카드 / 표(관심종목 창처럼 한 줄 한 종목, 폴더 전체보기면 그룹마다 표)">
      {btn(false, "카드")}{btn(true, "표")}
    </span>
  );
}

// ─── 표 ───
const tone = (v: number | undefined) => v == null || Math.abs(v) < 1e-9 ? "text-gray-700" : v > 0 ? "text-rose-600" : "text-blue-600";
const isUsTicker = (t: string) => /^[A-Za-z][A-Za-z.]{0,4}$/.test(t);

function fmtPrice(t: string, p: Price): string {
  if (isUsTicker(t) && p.priceUsd != null) return `$${p.priceUsd.toFixed(2)}`;
  return Math.round(p.price).toLocaleString();
}
function fmtDiff(t: string, p: Price, d: number): string {
  if (isUsTicker(t) && p.priceUsd != null && p.price > 0) return (Math.abs(d) * p.priceUsd / p.price).toFixed(2);
  return Math.round(Math.abs(d)).toLocaleString();
}
// 모바일(short)은 만 단위 — 41,420,091 처럼 길면 좁은 폰에서 가로 스크롤이 생긴다
function fmtVol(v: number, short?: boolean): string {
  if (!(v > 0)) return "";
  if (short && v >= 1e8) return `${(v / 1e8).toFixed(1)}억`;
  if (short && v >= 1e4) return `${Math.round(v / 1e4)}만`;   // 쉼표 없이(3,143만 이 두 줄로 꺾였다)
  return Math.round(v).toLocaleString();
}

// 1일봉 — 가로로 누운 작은 봉. 가운데 세로선 = 어제 종가, 꼬리 = 저가~고가, 몸통 = 시가~현재가.
//   폭은 어제 종가 ±max(3%, 오늘 움직임) — 작게 움직인 날은 작게 보인다.
function DayCandle({ p }: { p: Price }) {
  // 장 전(자정 뒤)엔 base = 현재가·고저 비움 → 등락률(dayChangePct)처럼 지난 거래일 봉으로: 기준 = 직전 종가, 고저 = lastHigh/lastLow
  const rolled = p.price === p.base;
  const prev = rolled ? p.prevClose : p.base > 0 ? p.base : p.prevClose;
  if (!(prev > 0) || !(p.price > 0)) return null;
  const hi0 = p.high ?? (rolled ? p.lastHigh : undefined), lo0 = p.low ?? (rolled ? p.lastLow : undefined);
  const hi = hi0 && hi0 > 0 ? Math.max(hi0, p.price) : Math.max(p.price, p.open || p.price);
  const lo = lo0 && lo0 > 0 ? Math.min(lo0, p.price) : Math.min(p.price, p.open || p.price);
  const op = p.open > 0 ? p.open : prev;
  const pc = (v: number) => (v / prev - 1) * 100;
  const span = Math.max(3, Math.abs(pc(hi)), Math.abs(pc(lo)));
  const W = 44, H = 12, x = (v: number) => W / 2 + (pc(v) / span) * (W / 2 - 1);
  // HTS 관례 — 몸통·꼬리 색은 시가 대비(양봉 빨강·음봉 파랑), 채움
  const col = p.price > op ? "#e11d48" : p.price < op ? "#2563eb" : "#6b7280";
  const b0 = Math.min(x(op), x(p.price)), b1 = Math.max(x(op), x(p.price));
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
      <line x1={W / 2} y1={0} x2={W / 2} y2={H} stroke="#d1d5db" strokeWidth={1} />
      <line x1={x(lo)} y1={H / 2} x2={x(hi)} y2={H / 2} stroke={col} strokeWidth={1} />
      <rect x={b0} y={2} width={Math.max(1.5, b1 - b0)} height={H - 4} fill={col} stroke={col} strokeWidth={1} />
    </svg>
  );
}

function openInfo(s: Stock) {
  if (canAnyStockInfo(s.ticker)) openAnyStockInfo(s.ticker, s.name);
  else openStockInfo(s.ticker, s.name);
}

function PanelTable({ panel, priceMap, fill }: { panel: WatchPanel; priceMap: Map<string, Price>; fill?: boolean }) {
  const pcts = panel.stocks.map(s => dayChangePct(priceMap.get(s.ticker))).filter((v): v is number => v != null && Number.isFinite(v));
  const avg = pcts.length ? pcts.reduce((a, v) => a + v, 0) / pcts.length : null;
  const up = pcts.filter(v => v > 0).length, dn = pcts.filter(v => v < 0).length;
  return (
    <div className={`rounded-lg border border-gray-300 bg-white overflow-hidden flex flex-col min-w-0 ${fill ? "" : "max-h-[calc(100vh-200px)]"}`}>
      <div className="flex items-baseline gap-2 px-2 py-1 bg-gray-50 border-b border-gray-300 text-[12px] whitespace-nowrap">
        <b className="text-gray-800 truncate">{panel.name}</b>
        <span className="text-gray-400 text-[11px]">{panel.stocks.length}</span>
        {avg != null && <b className={`ml-auto tabular-nums ${tone(avg)}`}>{avg > 0 ? "+" : ""}{avg.toFixed(2)}%</b>}
        {pcts.length > 0 && <span className="text-[11px] text-gray-500 tabular-nums">▲{up} ▼{dn}</span>}
      </div>
      <div className="overflow-auto">
        <table className={`w-full tabular-nums leading-tight ${fill ? "text-[11px] [&_td]:!px-[3px] [&_th]:!px-[3px]" : "text-[12px]"}`}>
          <thead className="sticky top-0 z-10 bg-gray-100 text-gray-500 text-[11px] whitespace-nowrap">
            <tr>
              <th className="w-4 px-0.5 font-normal" title="오늘 52주 최고가를 넘었으면 '신'">신</th>
              <th className="text-left px-1 font-normal w-full">종목명</th>
              <th className="text-right px-1 font-normal">현재가</th>
              <th className="text-right px-1 font-normal">대비</th>
              <th className="text-right px-1 font-normal">등락률</th>
              <th className="text-right px-1 font-normal">거래량</th>
              <th className="px-1 font-normal" title="오늘 시가·고가·저가·현재가 — 가운데 선 = 어제 종가">1일봉</th>
            </tr>
          </thead>
          <tbody>
            {panel.stocks.map(s => {
              const p = priceMap.get(s.ticker);
              const d = p ? dayChangeDiff(p) : 0;
              const pct = dayChangePct(p);
              const c = tone(pct);
              const newHigh = !!p && !!p.high52w && (p.high ?? p.price) >= p.high52w;
              const held = s.shares > 0;
              return (
                <tr key={s.ticker} className="border-b border-gray-100 hover:bg-amber-50/60 whitespace-nowrap">
                  <td className="px-0.5 text-center">{newHigh && <span className="inline-block px-0.5 rounded-sm bg-rose-600 text-white text-[9px] font-bold leading-[13px]" title={`52주 최고가 ${Math.round(p!.high52w!).toLocaleString()} 넘음`}>신</span>}</td>
                  <td className="px-1 w-full max-w-0">
                    <button type="button" onClick={() => openInfo(s)} title={`${s.name} (${s.ticker}) — 종목정보${held ? ` · 보유 ${s.shares.toLocaleString()}주` : ""}`}
                            className={`block w-full text-left truncate hover:underline ${held ? "font-bold text-gray-900" : "text-gray-800"}`}>
                      {s.name || s.ticker}
                    </button>
                  </td>
                  <td className={`px-1 text-right font-bold ${c}`}>{p ? fmtPrice(s.ticker, p) : "—"}</td>
                  <td className={`px-1 whitespace-nowrap ${c}`}>{p && Math.abs(d) > 1e-9 ? <span className="flex justify-between gap-1"><span>{d > 0 ? "▲" : "▼"}</span><span>{fmtDiff(s.ticker, p, d)}</span></span> : ""}</td>
                  <td className={`px-1 text-right ${c}`}>{pct == null ? "" : `${pct > 0 ? "+" : ""}${pct.toFixed(2)}`}</td>
                  <td className="px-1 text-right text-gray-600">{p ? fmtVol(p.volume || (p.price === p.base ? p.lastVolume ?? 0 : 0), fill) : ""}</td>
                  <td className="px-1">{p && <DayCandle p={p} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 판들 — PC 는 화면 폭에 맞춰 나란히(판 최소 440px — 330 이면 거래량·1일봉이 잘려 가로 스크롤(사용자 2026-12-04)), 모바일(stack)은 위아래로 쌓고 판 이름을 눌러 접기 */
export function WatchTableBoard({ panels, priceMap, stack }: { panels: WatchPanel[]; priceMap: Map<string, Price>; stack?: boolean }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  if (stack) {
    return (
      <div className="space-y-2">
        {panels.map(p => (
          <div key={p.name}>
            {panels.length > 1 && (
              <button type="button" onClick={() => setClosed(s => { const n = new Set(s); if (n.has(p.name)) n.delete(p.name); else n.add(p.name); return n; })}
                      className="text-[11px] font-bold text-gray-500 px-0.5 mb-0.5">{closed.has(p.name) ? "▸" : "▾"} {p.name}</button>
            )}
            {!closed.has(p.name) && <PanelTable panel={p} priceMap={priceMap} fill />}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-2 items-start mb-8" style={{ gridTemplateColumns: panels.length > 1 ? "repeat(auto-fill, minmax(440px, 1fr))" : "minmax(0, 720px)" }}>
      {panels.map(p => <PanelTable key={p.name} panel={p} priceMap={priceMap} />)}
    </div>
  );
}
