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
      <span className={`flex-1 ${s.line}`} />{arrow}{s.name} {unit}{value.toLocaleString()}<span className={`flex-1 ${s.line}`} />
    </div>
  );
}

// 판정 한 벌 — 풀이 꼬리표와 행사가 표 배경·테두리가 같은 색 — 미국·국내 옵션 칸 공용(사용자 2026-12-17 "표에서 배경색상으로 상방/하방 표시 · 진하면 상방 연하면 약상방")
//   배경은 옅게만(진하면 빨강·파랑 막대가 묻힌다), 세기 차이는 테두리 진하기·굵기로
export function optTone(r: number): { tag: string; tagCls: string; box: string } {
  return r < 0.7 ? { tag: "상방", tagCls: "bg-rose-600 text-white", box: "bg-rose-50 border-2 border-rose-500" }
    : r < 0.9 ? { tag: "약간 상방", tagCls: "bg-rose-100 text-rose-700", box: "bg-rose-50/60 border border-rose-200" }
    : r <= 1.1 ? { tag: "팽팽", tagCls: "bg-gray-200 text-gray-700", box: "border border-gray-200" }
    : r < 1.3 ? { tag: "약간 하방", tagCls: "bg-blue-100 text-blue-700", box: "bg-blue-50/60 border border-blue-200" }
    : { tag: "하방", tagCls: "bg-blue-600 text-white", box: "bg-blue-50 border-2 border-blue-500" };
}

