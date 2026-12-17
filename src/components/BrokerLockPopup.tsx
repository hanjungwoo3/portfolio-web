// 🔒 증권사 키 잠김 알림(사용자 2026-12-17 "키가 잠긴 경우 팝업으로 알려주는건 어때 ?")
//   확장(1.3.x)에 키는 있는데 공통 비밀번호로 잠겨 있으면 한투 외국인 옵션·실시간 수급 등이 조용히 오류만 낸다 → 작은 팝업 + [잠금 풀기](확장 설정 열기)
//   웹은 '잠김 여부'만 받는다(키 자체는 본 적 없음). 켤 때·확장 연결 때·창 복귀·1분마다 다시 확인 → 풀리면 저절로 닫힘. [나중에] = 30분 동안 안 띄움
//   role="dialog" — 새 버전 자동 적용이 팝업 떠 있는 동안 기다린다(project_web_auto_update)
import { useEffect, useState } from "react";
import { brokerStatus, type BrokerId } from "../lib/broker";
import { extensionHasBroker, openExtensionOptions, useExtensionProxyVersion } from "../lib/extensionProxy";

const NAME: Record<BrokerId, string> = { kis: "한국투자", toss: "토스" };
const DISMISS_KEY = "broker-lock-dismissed";
// [나중에] 는 30분만 — 탭 내내 막으면 나중에 다시 잠겼을 때 못 봤다(사용자 2026-12-17 "팝업은 ?")
const SNOOZE_MS = 30 * 60_000;
const snoozed = () => { try { return Date.now() < Number(sessionStorage.getItem(DISMISS_KEY) || 0); } catch { return false; } };

async function lockedBrokers(): Promise<BrokerId[]> {
  const out: BrokerId[] = [];
  for (const b of ["kis", "toss"] as BrokerId[]) {
    if (!extensionHasBroker(b)) continue;
    try { if ((await brokerStatus(b)).locked) out.push(b); } catch { /* 확장 응답 없음 = 모름 → 안 띄움 */ }
  }
  return out;
}

export function BrokerLockPopup() {
  const ver = useExtensionProxyVersion();
  const [locked, setLocked] = useState<BrokerId[]>([]);
  const [dismissed, setDismissed] = useState(snoozed);
  useEffect(() => {
    if (!dismissed) return;
    const t = setInterval(() => { if (!snoozed()) setDismissed(false); }, 60_000);
    return () => clearInterval(t);
  }, [dismissed]);
  useEffect(() => {
    if (!ver || dismissed) return;
    let alive = true;
    const check = () => { void lockedBrokers().then(l => { if (alive) setLocked(l); }); };
    check();
    const t = setInterval(check, 60_000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    window.addEventListener("broker-locked", onFocus);   // 한투 호출이 '잠김'을 만나면 바로 다시 확인
    return () => { alive = false; clearInterval(t); window.removeEventListener("focus", onFocus); window.removeEventListener("broker-locked", onFocus); };
  }, [ver, dismissed]);
  if (!ver || dismissed || !locked.length) return null;
  const names = locked.map(b => NAME[b]).join("·");
  const later = () => { setDismissed(true); try { sessionStorage.setItem(DISMISS_KEY, String(Date.now() + SNOOZE_MS)); } catch { /* 저장 못 해도 이 화면에선 닫힘 */ } };
  return (
    <div role="dialog" aria-label="증권사 키 잠김"
         className="fixed z-[210] bottom-14 sm:bottom-3 right-3 left-3 sm:left-auto sm:w-[340px] rounded-lg border border-amber-300 bg-amber-50 shadow-lg p-3 text-sm">
      <div className="font-bold text-amber-900">🔒 {names} 키가 잠겨 있습니다</div>
      <div className="mt-1 text-[12px] leading-snug text-amber-800">
        {locked.includes("kis") ? "한투 외국인 옵션·실시간 수급 등을 못 받고 있습니다. " : ""}
        {locked.includes("toss") ? "토스 계좌 연동을 못 하고 있습니다. " : ""}
        확장 설정에서 공통 비밀번호로 잠금을 풀어 주세요.
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={later} className="px-2.5 py-1 rounded text-[12px] text-amber-800 hover:bg-amber-100">나중에</button>
        <button type="button" onClick={() => openExtensionOptions()} className="px-2.5 py-1 rounded text-[12px] font-bold text-white bg-amber-600 hover:bg-amber-700">잠금 풀기</button>
      </div>
    </div>
  );
}
