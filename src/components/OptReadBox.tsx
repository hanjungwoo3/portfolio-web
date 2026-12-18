// 옵션 풀이 상자 — 국내 종목·미국 옵션 칸(접었다 펴기, 이 기기에 기억) / OptHl = 문장 강조(코스피200 분석과 공용)
import { useState } from "react";
import type { OptReadLine } from "../lib/optRead";

/** 분석 문장 강조(사용자 2026-12-10 "색상으로 강조") — 머리(— 앞) 굵게 · +수 빨강 · −수 파랑 · → 뒤 결론 굵게 */
export function OptHl({ t }: { t: string }) {
  const dash = t.indexOf(" — ");
  const head = dash > 0 && dash < 24 ? t.slice(0, dash) : "";
  const body = head ? t.slice(dash) : t;
  const arrow = body.indexOf("→");
  const parts = arrow >= 0 ? [body.slice(0, arrow), body.slice(arrow)] : [body];
  const nums = (x: string, k: string) => x.split(/([+\-−][\d,]+(?:\.\d+)?)/).map((seg, i) => (
    /^[+\-−][\d,]/.test(seg) ? <b key={`${k}${i}`} className={seg[0] === "+" ? "text-rose-600" : "text-blue-600"}>{seg}</b> : seg
  ));
  return <>{head && <b className="text-gray-900">{head}</b>}{nums(parts[0], "a")}{parts[1] && <b className="text-amber-700">{nums(parts[1], "b")}</b>}</>;
}

const KEY = "opt_read_open";
// 기본은 열림(사용자 2026-12-18 "풀이 기본은 열어 놓자") — 직접 닫은 경우만 닫힌 채로 기억
const readOpen = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };

export function OptReadBox({ lines }: { lines: OptReadLine[] }) {
  const [open, setOpen] = useState(readOpen);
  if (!lines.length) return null;
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* 기억 못 해도 그대로 */ } };
  return (
    <div className="mt-1 text-[10.5px] leading-snug text-gray-700">
      <button type="button" onClick={toggle} className="font-bold text-gray-600 hover:text-gray-900">{open ? "▾" : "▸"} 풀이 {open ? "" : `(${lines.length}줄)`}</button>
      {open && <div className="mt-0.5 space-y-0.5 border-l-2 border-gray-200 pl-1.5">
        {lines.map((x, i) => <div key={i} className={x.c}>· <OptHl t={x.t} /></div>)}
        <div className="text-gray-400">※ 산 쪽·판 쪽은 출처 없음 — 쌓인 위치로 읽은 것, 예측 아님</div>
      </div>}
    </div>
  );
}
