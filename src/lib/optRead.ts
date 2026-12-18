// 옵션 표 풀이(숫자 규칙, AI 아님) — 국내 종목·코스피200·미국 옵션 칸 공용(사용자 2026-12-18 "옵션 해석에 이런 내용을 추가 · 다 같이 진행")
//   ① 쌓인 미결제 방향 vs 오늘 들어온 돈 방향 ② 저항·지지 덩어리가 오래된 것인지(오늘 증감) ③ 오늘 가장 붐빈 행사가
//   ④ 규모(명목 금액) ⑤ 만기까지 남은 날 — 모두 표에 이미 있는 값만 쓴다(새 조회 없음). 산 쪽·판 쪽은 출처가 없어 해석은 두 갈래로 적는다
export interface OptReadRow { k: number; cOi: number; pOi: number; cChg?: number; pChg?: number; cVol?: number; pVol?: number }
export interface OptReadIn {
  rows: OptReadRow[];             // 표에 보이는 행사가(현재가 근처)
  px?: number;
  callWall?: number | null; putWall?: number | null; maxPain?: number | null;
  expiry?: string;                // YYYY-MM-DD
  size?: { mult: number; unit: "원" | "$"; thin?: boolean };   // thin = 국내 종목 옵션(시장이 작다)
  fmtK?: (k: number) => string;
}
export interface OptReadLine { t: string; c?: string }

const n = (v: number) => Math.round(v).toLocaleString();
const sg = (v: number) => `${v > 0 ? "+" : ""}${n(v)}`;
const kst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const UP = "text-rose-700", DN = "text-blue-700";

export function optRead(p: OptReadIn): OptReadLine[] {
  const { rows, px } = p;
  const K = p.fmtK ?? ((k: number) => k.toLocaleString());
  const out: OptReadLine[] = [];
  if (!rows.length) return out;
  const hasPx = !!px && px > 0;
  const sum = (f: (r: OptReadRow) => number) => rows.reduce((t, r) => t + (f(r) || 0), 0);
  const hasChg = rows.some(r => r.cChg != null || r.pChg != null);
  const hasVol = rows.some(r => (r.cVol ?? 0) > 0 || (r.pVol ?? 0) > 0);

  // ① 쌓인 것(현재가 위 콜 vs 아래 풋) vs 오늘(거래량 풋/콜 · 미결제 증감)
  if (hasPx) {
    const cA = sum(r => (r.k > px! ? r.cOi : 0)), pB = sum(r => (r.k < px! ? r.pOi : 0));
    const stack = cA + pB > 0 ? (pB / Math.max(1, cA) >= 1 ? -1 : 1) : 0;
    const cv = sum(r => r.cVol ?? 0), pv = sum(r => r.pVol ?? 0);
    const cc = sum(r => r.cChg ?? 0), pc = sum(r => r.pChg ?? 0);
    const vpcr = cv > 0 ? pv / cv : null;
    let today = 0;
    if (vpcr != null && cv + pv >= 20) today = vpcr <= 0.8 ? 1 : vpcr >= 1.2 ? -1 : 0;
    else if (hasChg && Math.abs(cc - pc) >= 10) today = cc > pc ? 1 : -1;
    const why = [vpcr != null ? `풋/콜 거래 ${vpcr.toFixed(2)}` : "", hasChg ? `미결제 증감 콜 ${sg(cc)} · 풋 ${sg(pc)}` : ""].filter(Boolean).join(" · ");
    const side = (d: number) => (d > 0 ? "콜(상승) 쪽" : "풋(하락) 쪽");
    if (stack && today && stack !== today) out.push({ t: `쌓인 것 vs 오늘 — 쌓인 건 ${side(stack)}인데 오늘 새로 들어온 돈은 ${side(today)}${why ? ` (${why})` : ""} → 분위기가 바뀌는지 볼 때`, c: today > 0 ? UP : DN });
    else if (stack && today) out.push({ t: `쌓인 것 vs 오늘 — 둘 다 ${side(today)}${why ? ` (${why})` : ""} → 같은 방향으로 굳어지는 중`, c: today > 0 ? UP : DN });
    else if (stack && (hasVol || hasChg)) out.push({ t: `쌓인 것 vs 오늘 — 쌓인 건 ${side(stack)}, 오늘 거래는 한쪽으로 안 쏠림${why ? ` (${why})` : ""}` });
  }

  // ② 저항·지지 덩어리 — 오늘 증감이 거의 없으면 예전부터 깔아 둔 물량(보험·헤지일 가능성)
  if (hasChg) {
    const age = (oi: number, chg: number) => (oi <= 0 ? "" : Math.abs(chg) <= Math.max(3, oi * 0.03) ? "오늘 거의 그대로 → 예전부터 깔아 둔 물량(보험·헤지일 가능성, 추정)"
      : chg >= oi * 0.15 ? "오늘 새로 크게 쌓임" : chg < 0 ? "오늘 줄어듦(정리 중)" : "오늘 조금 늘어남");
    const parts: string[] = [];
    const w = (k: number | null | undefined, call: boolean) => {
      const r = k != null ? rows.find(x => x.k === k) : undefined;
      if (!r) return;
      const oi = call ? r.cOi : r.pOi, chg = (call ? r.cChg : r.pChg) ?? 0, a = age(oi, chg);
      if (a) parts.push(`${call ? "저항" : "지지"} ${K(r.k)} ${call ? "콜" : "풋"} ${n(oi)}(오늘 ${sg(chg)}) ${a}`);
    };
    w(p.putWall, false); w(p.callWall, true);
    if (parts.length) out.push({ t: `덩어리 — ${parts.join(" · ")}` });
  }

  // ③ 오늘 가장 붐빈 행사가 — 미결제가 가장 많이 늘어난 곳(증감이 없으면 거래량)
  {
    type C = { r: OptReadRow; call: boolean; s: number };
    const cands: C[] = rows.flatMap(r => [{ r, call: true, s: hasChg ? (r.cChg ?? 0) : (r.cVol ?? 0) }, { r, call: false, s: hasChg ? (r.pChg ?? 0) : (r.pVol ?? 0) }]);
    const top = cands.reduce<C | null>((b, x) => (x.s > 0 && (!b || x.s > b.s) ? x : b), null);
    if (top && (hasChg || hasVol)) {
      const { r, call } = top;
      const vol = call ? r.cVol : r.pVol, chg = call ? r.cChg : r.pChg;
      const nums = [chg != null ? `미결제 ${sg(chg)}` : "", vol ? `거래 ${n(vol)}` : ""].filter(Boolean).join(" · ");
      const otm = !hasPx ? true : call ? r.k >= px! : r.k <= px!;
      const read = !otm ? "이미 돈이 되는 쪽 — 차익 정리나 헤지 조정일 가능성"
        : call ? "오른다에 건 매수 또는 보유자가 위를 판 것(커버드콜) — 표로는 구분 불가"
        : "하락 보험 매수 또는 '여기까진 안 빠진다'에 건 풋 매도 — 표로는 구분 불가";
      out.push({ t: `오늘 붐빈 곳 — ${K(r.k)} ${call ? "콜" : "풋"} ${nums} → ${read}`, c: otm ? (call ? UP : DN) : undefined });
    }
  }

  // ④ 규모 — 표에 보이는 미결제 × 1계약 수량 × 현재가
  if (p.size && hasPx) {
    const v = sum(r => r.cOi + r.pOi) * p.size.mult * px!;
    const txt = p.size.unit === "$"
      ? (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${Math.round(v / 1e6).toLocaleString()}M`)
      : (v >= 1e12 ? `${(v / 1e12).toFixed(1)}조 원` : `${Math.round(v / 1e8).toLocaleString()}억 원`);
    out.push({ t: `규모 — 표의 미결제 합 약 ${txt}${p.size.thin ? " → 주식 하루 거래대금에 비하면 작아 주가를 붙잡거나 끌 힘은 약함(추정)" : ""}` });
  }

  // ⑤ 만기까지 남은 날 — 맥스페인 끌림은 만기가 가까울수록
  if (p.expiry) {
    const d = Math.round((Date.parse(`${p.expiry}T00:00:00Z`) - Date.parse(`${kst()}T00:00:00Z`)) / 86400_000);
    const mp = p.maxPain != null ? `맥스페인 ${K(p.maxPain)}` : "맥스페인";
    if (d <= 0) out.push({ t: `만기 — 오늘 만기 → ${mp} 근처로 붙는지 볼 때 · 끝나면 묶였던 힘이 풀려 움직임이 커질 수 있음`, c: "text-amber-700" });
    else if (d <= 5) out.push({ t: `만기 — ${d}일 남음(만기 주간) → ${mp} 근처로 붙는지 볼 때`, c: "text-amber-700" });
    else out.push({ t: `만기 — ${d}일 남음 → 아직 멀어 ${mp}이 끌어당기는 힘은 약함` });
  }
  return out;
}
