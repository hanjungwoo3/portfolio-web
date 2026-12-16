// 옵션 행사가 표 안의 기준선 — 미국(UsSemiDashTab OptionBars)·국내(SemiDashTab StrikeBars)가 같은 모양을 쓴다
//   저항 = 현재가 위 콜 최다(빨강 실선) · 지지 = 현재가 아래 풋 최다(파랑 실선) · 맥스페인 = 만기 때 옵션 매수자 손해가 가장 큰 가격(보라 점선)
//   (사용자 2026-12-17 "범위도 선으로", "저항처럼 맥스페인도 표에", "국내 옵션에는 적용 못하나 ? 맥스페인이나 지지선")
const STYLE = {
  res: { text: "text-rose-600", line: "border-t-2 border-rose-500", name: "저항" },
  sup: { text: "text-blue-600", line: "border-t-2 border-blue-500", name: "지지" },
  mp: { text: "text-violet-600", line: "border-t-2 border-dotted border-violet-500", name: "맥스페인" },
} as const;

export function OptLevelLine({ kind, value, arrow = "", unit = "" }: { kind: keyof typeof STYLE; value: number; arrow?: string; unit?: string }) {
  const s = STYLE[kind];
  return (
    <div className={`flex items-center gap-1 h-[11px] text-[9px] font-bold ${s.text}`}>
      <span className={`flex-1 ${s.line}`} />{arrow}{s.name} {unit}{value}<span className={`flex-1 ${s.line}`} />
    </div>
  );
}
