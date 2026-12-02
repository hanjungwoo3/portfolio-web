// 히트맵 팝업(옛 심플 보기) — 현재 탭 종목을 히트맵(기본) 또는 "현재가 박스"(목/고/현재가/저) 카드 그리드로.
// 카드 본체는 SimplePriceCard 가 그린다 — 섹터(업종·테마) 팝업과 같은 컴포넌트다.
// 두 곳이 각자 그리면 같은 숫자가 다르게 보이기 시작한다.
import type { Stock, Price } from "../types";
import { marketOfSymbol, isUsExtendedTradingOpen, isQuoteStale, isKrHoldingClosed, tradeSecOf, isEtfOrEtnByName, dayChangePct, isMarketOpen, isKrAfterRegularClose } from "../lib/format";
import { usSessionLabel, usePctView, useAvgMarket } from "../lib/avgMarket";
import { AvgMarketToggle } from "./ChartRangeToggle";
import { PctViewToggle } from "./SectorSummaryBoard";
import { useQuery } from "@tanstack/react-query";
import { fetchHeatmapForTickers } from "../lib/api";
import { HeatTiles, TileSortToggle, type TileSort } from "./HeatTiles";
import { getDimSleepingEnabled } from "../lib/proxyConfig";
import { useEscClose } from "../lib/useEscClose";
import { useState } from "react";
import { HoldingsHeatmap } from "./HoldingsHeatmap";
import { HEAT_SIZE_OPTS, HEAT_COLOR_OPTS, HEAT_GROUP_OPTS, HEAT_SIGN_OPTS, type HeatSizeBy, type HeatColorBy, type HeatGroupBy, type HeatSign } from "../lib/holdingsHeat";

// 보기 전환(카드 | 히트맵)·히트맵 크기 기준 — 마지막 선택을 기억한다(2026-10-13)
const SIZE_KEY = "simple_heat_size", COLOR_KEY = "simple_heat_color", GROUP_KEY = "simple_heat_group", FAINT_KEY = "simple_heat_hide_faint";
const load = <T extends string>(k: string, ok: readonly T[], d: T): T => { try { const v = localStorage.getItem(k) as T; return ok.includes(v) ? v : d; } catch { return d; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 이번 세션만 */ } };

// 흐림 판정에 필요한 최소 형태만 — StockCard·MobileStockCard 가 각자 KrRegInfo 를
//   로컬 선언해 둬서 가져올 곳이 없다. 여기서도 쓰는 필드만 구조적으로 받는다.
const isKrTk = (tk: string) => /^[\dA-Za-z]{6}$/.test(tk) && /\d/.test(tk);
interface KrRegLite { tradingEnd?: string; nextTradingStart?: string; regularPrice?: number; regularPct?: number; fromYahoo?: boolean }

interface Props {
  isOpen: boolean;
  onClose: () => void;
  title?: string;                                 // 현재 그룹/탭 이름
  stocks: Stock[];
  priceMap: Map<string, Price>;
  chartMap: Map<string, number[]>;
  targetMap?: Map<string, number | undefined>;   // ticker → 컨센서스 목표가
  onOpenValuation?: (ticker: string) => void;    // 📊 기업가치 — 카드 오른쪽 위 책갈피
  // 흐림 판정용 — 기본 종목 카드(StockCard)와 같은 규칙을 쓰려면 거래시간 정보가 필요하다.
  krRegMap?: Map<string, KrRegLite | undefined>;
}

export function SimpleViewModal({
  isOpen, onClose, title, stocks, priceMap, onOpenValuation, krRegMap,
}: Props) {
  useEscClose(isOpen, onClose);
  // 열 때는 늘 타일부터(사용자 2026-11-10 "그룹의 히트맵도 타일 보기를 기본으로", "카드 빼고 타일 넣고") — 히트맵은 전환 버튼으로
  const [view, setView] = useState<"tile" | "heat">("tile");
  // 정규·장외·통합 — 업종 탭 단추와 같은 값(한 곳에서 바꾸면 같이, 사용자 2026-12-02 "여기도 이거 적용")
  const pctView = usePctView();
  const [tileSort, setTileSort] = useState<TileSort>("pct");   // 시총순 | 등락순 — 머리로 올림(해외/국내 단추는 등락순일 때만, 사용자 2026-12-02)
  const mkt = useAvgMarket();   // 해외 먼저(US) | 국내 먼저(KR) — 둘 다 보이고 순서만(사용자 2026-12-02 "해외 먼저 국내 먼저, 전체는 없어도")
  // 타일의 로고·시총 — 히트맵(HoldingsHeatmap)과 같은 조회·같은 캐시 키
  const tickers = [...new Set(stocks.map(s => s.ticker))];
  const tvQ = useQuery({
    queryKey: ["holdings-heat-tv", tickers.join(",")],
    queryFn: () => fetchHeatmapForTickers(tickers),
    enabled: isOpen && tickers.length > 0,
    staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: 1,
  });
  const [sizeBy, setSizeBy] = useState<HeatSizeBy>(() => load(SIZE_KEY, HEAT_SIZE_OPTS.map(o => o.key), "value"));
  const [colorBy, setColorBy] = useState<HeatColorBy>(() => load(COLOR_KEY, HEAT_COLOR_OPTS.map(o => o.key), "d1"));
  const [groupBy, setGroupBy] = useState<HeatGroupBy>(() => load(GROUP_KEY, HEAT_GROUP_OPTS.map(o => o.key), "none"));
  const [sign, setSign] = useState<HeatSign>("all");   // +만 / −만 — 열 때마다 전체부터(걸러 둔 걸 잊고 종목이 사라진 줄 알지 않게)
  // 흐린(거의 보합) 종목 제외 — 기본 켬. 잘게 쪼개진 이름 없는 칸이 사라진다(2026-10-14).
  const [hideFaint, setHideFaint] = useState(() => { try { return localStorage.getItem(FAINT_KEY) !== "0"; } catch { return true; } });
  if (!isOpen) return null;
  const seg = (on: boolean) => `px-2 py-0.5 ${on ? "bg-indigo-600 text-white" : "bg-white text-gray-600 hover:bg-gray-100"}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4"
         onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white shadow-xl w-full max-w-5xl rounded-t-xl sm:rounded-lg
                      max-h-[92vh] flex flex-col overflow-hidden">
        <header className="px-5 py-3 border-b bg-gray-50 flex items-center shrink-0">
          <h2 className="text-lg font-bold">🗺️ 히트맵{title ? ` (${title})` : ""}</h2>
          <span className="ml-3 text-xs text-gray-500">{stocks.length}종목</span>
          <span className="ml-3 inline-flex rounded border border-gray-300 overflow-hidden text-[12px] font-bold">
            <button onClick={() => setView("tile")} className={seg(view === "tile")}>타일</button>
            <button onClick={() => setView("heat")} className={seg(view === "heat")}>히트맵</button>
          </span>
          {/* 해외 먼저 | 국내 먼저 — 업종 탭 해외/국내 단추와 같은 값(한쪽에서 바꾸면 같이, 사용자 2026-12-02 "업종과 동일하게 같이 적용") */}
          {view === "tile" && <span className="ml-3"><TileSortToggle sort={tileSort} onSort={setTileSort} /></span>}
          {view === "tile" && tileSort === "pct" && stocks.some(x => isKrTk(x.ticker)) && stocks.some(x => !isKrTk(x.ticker)) && <AvgMarketToggle className="ml-3" />}
          {view === "tile" && <PctViewToggle className="ml-3" />}
          {view === "heat" && (
            <span className="ml-3 inline-flex items-center gap-1.5 text-[12px] text-gray-600">
              크기
              <select value={sizeBy} onChange={e => { const v = e.target.value as HeatSizeBy; setSizeBy(v); save(SIZE_KEY, v); }}
                      className="border border-gray-300 rounded px-1 py-0.5 bg-white">
                {HEAT_SIZE_OPTS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              색
              <select value={colorBy} onChange={e => { const v = e.target.value as HeatColorBy; setColorBy(v); save(COLOR_KEY, v); }}
                      className="border border-gray-300 rounded px-1 py-0.5 bg-white">
                {HEAT_COLOR_OPTS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              그룹
              <select value={groupBy} onChange={e => { const v = e.target.value as HeatGroupBy; setGroupBy(v); save(GROUP_KEY, v); }}
                      className="border border-gray-300 rounded px-1 py-0.5 bg-white">
                {HEAT_GROUP_OPTS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <span className="inline-flex rounded border border-gray-300 overflow-hidden font-bold" title="색 기준 값이 +인 종목만 / −인 종목만">
                {HEAT_SIGN_OPTS.map(o => (
                  <button key={o.key} onClick={() => setSign(o.key)}
                          className={`px-2 py-0.5 ${sign === o.key
                            ? (o.key === "up" ? "bg-rose-600 text-white" : o.key === "down" ? "bg-blue-600 text-white" : "bg-gray-800 text-white")
                            : "bg-white text-gray-600 hover:bg-gray-100"}`}>{o.label}</button>
                ))}
              </span>
              <label className="inline-flex items-center gap-1 cursor-pointer select-none" title="장이 안 열려 지난 거래일 값에 멈춘(카드에서 흐린) 종목을 뺀다 — 전부 닫혀 있을 땐 그대로 둔다">
                <input type="checkbox" checked={hideFaint}
                       onChange={e => { setHideFaint(e.target.checked); save(FAINT_KEY, e.target.checked ? "1" : "0"); }} />
                흐린 종목 제외
              </label>
            </span>
          )}
          <button onClick={onClose} className="ml-auto text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </header>

        <div className="px-3 py-3 overflow-y-auto">
          {view === "heat" ? (
            <HoldingsHeatmap stocks={stocks} priceMap={priceMap} krRegMap={krRegMap} sizeBy={sizeBy} colorBy={colorBy} groupBy={groupBy} sign={sign} hideFaint={hideFaint}
                             onOpen={onOpenValuation ? (t => { if (/^[\dA-Za-z]{6}$/.test(t)) onOpenValuation(t); }) : undefined} />
          ) : (
            <HeatTiles cols="grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5" view={pctView} leadFirst={mkt === "US"} blocks sort={tileSort}
                       onOpen={onOpenValuation ? (t => { if (t.kr) onOpenValuation(t.code); }) : undefined}
                       tiles={tickers.map(tk => {
                         const st = stocks.find(x => x.ticker === tk)!;
                         const p = priceMap.get(tk);
                         const tv = tvQ.data?.get(tk);
                         const kr = isKrTk(tk);
                         // 흐림 — 기본 카드와 같은 판정(마감이면 흐리게). 설정으로 끌 수 있다.
                         const reg = krRegMap?.get(tk);
                         const sleeping = !p ? true : marketOfSymbol(tk) === "US"
                           ? (!isUsExtendedTradingOpen() || isQuoteStale(p.freshTime))
                           : isKrHoldingClosed(reg?.tradingEnd, reg?.nextTradingStart, p.singlePrice, tradeSecOf(p.trade_dt), isEtfOrEtnByName(st.name));
                         // 정규장 밖이면 정규·장외를 갈라 타일에 셋 다(정규·장외·통합, 통합 크게) — 보유 카드와 같은 값(사용자 2026-12-02)
                         //   미국 = 토스 정규장 종가·등락(usRegClose·usRegPct) / 국내 = 15:30 뒤 야후로 확인된 정규장 종가(NXT 애프터)
                         let split: { reg: number; ext: number; lab: string } | null = null;
                         if (p && p.price > 0) {
                           if (marketOfSymbol(tk) === "US" && !isMarketOpen("US_INDEX") && (p.usRegClose ?? 0) > 0 && p.usRegPct != null)
                             split = { reg: p.usRegPct, ext: (p.price / p.usRegClose! - 1) * 100, lab: usSessionLabel() };
                           else if (kr && reg?.fromYahoo && (reg.regularPrice ?? 0) > 0 && reg.regularPct != null && isKrAfterRegularClose())
                             split = { reg: reg.regularPct, ext: (p.price / reg.regularPrice! - 1) * 100, lab: "애프터" };
                           if (split && !(Math.abs(split.ext) < 15)) split = null;   // 15% 넘게 벌어지면 잘못 붙은 값
                         }
                         // 해외·국내 따로 묶기(오른·내린 막대도 따로) — 국내와 섞여 있을 때만(사용자 2026-12-02 "해외 국내 나누고")
                         const lead = !kr && tickers.some(isKrTk);
                         return { code: tk, name: st.name, lead, pct: split ? split.reg : p ? (dayChangePct(p) ?? null) : null, price: !kr && p?.currency === "KRW" && p.priceUsd != null ? p.priceUsd : p?.price ?? null, kr,   // 해외는 달러 — 토스 원화값에 $ 가 붙어 '$965,598' 로 보였다
                                  ext: split?.ext ?? null, extLabel: split?.lab,
                                  // 거래량 — 국내는 토스 실시간(NXT 포함) 우선, 없으면 TradingView / 해외는 TradingView(정규장, 달러 대금)
                                  vol: (kr && p && p.volume > 0 ? p.volume : tv?.volume) || undefined,
                                  amt: (kr && p && p.volume > 0 && p.price > 0 ? p.volume * p.price : tv?.valueTraded) || undefined,
                                  cap: tv ? (tv.marketCap || tv.aum) : undefined, logoid: tv?.logoid, dim: sleeping && getDimSleepingEnabled() };
                       })} />
          )}
        </div>
      </div>
    </div>
  );
}

export default SimpleViewModal;
