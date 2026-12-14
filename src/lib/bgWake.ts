// 숨긴 탭에서도 수집 — 사용자 2026-12-14 "크롬에서 앱처럼 화면이 꺼져 있을 때 수집할 수는 없어?" → "탭 켜져 있을 때 수집하는거 작업하자".
//   · 크롬은 숨긴 탭(다른 탭·최소화·모니터 꺼짐)의 타이머를 5분 뒤부터 1분에 한 번으로 늦춘다.
//   · 확장(1.3.2~)이 5초마다 보내는 tick 메시지는 늦춰지지 않는다 → bgInterval 이 tick 때 '할 때가 지났으면' 바로 돌린다.
//   · 직결(앱·확장)일 때만 숨긴 탭에서도 부른다 — 공용 프록시로는 사용자 수만큼 늘어나 버티지 못한다(예전 규칙 그대로).
//   ⚠️ 맥이 잠자기에 들어가면 무엇도 돌지 않는다(앱도 같았다).
import { isDirectApp } from "./nativeProxy";
import { isExtensionProxyReady, onExtensionTick } from "./extensionProxy";

/** 숨긴 탭에서도 받아도 되는가 — 앱이거나 확장 직결 */
export const canCollectHidden = (): boolean => isDirectApp() || isExtensionProxyReady();

/** setInterval 대신 — 평소엔 그대로, 숨긴 탭에선 확장 tick 으로 제때(ms 가 지났을 때만) 돈다. 돌려준 함수로 멈춘다 */
export function bgInterval(fn: () => void, ms: number): () => void {
  let last = Date.now();
  const run = () => { last = Date.now(); fn(); };
  const id = setInterval(run, ms);
  // 보이는 탭은 setInterval 이 제때 돈다 — tick 은 숨긴 탭에서만(겹쳐 두 번 돌지 않게)
  const off = onExtensionTick(() => { if (document.hidden && Date.now() - last >= ms - 250) run(); });
  return () => { clearInterval(id); off(); };
}
