// 설정 창 탭 — 종류별로 나눈다(사용자 요청 2026-10-27: "설정에 탭을 넣고 종류별로 분리").
// 2026-12-19 정리(사용자 "설정이 너무 산만하고 분류가 애매"): 5탭 → 3탭.
//   화면·그룹 = 옛 일반 + 그룹 폴더 / 백업 = 옛 동기화(드라이브·파일) / 연결 = 옛 증권사 연결 + 프록시·앱(외부 연동 전부).
// 목록은 여기 한 벌 — PC 설정(SettingsDialog)·모바일 설정(MobileSimpleView)이 같은 배열을 쓴다.
// 마지막에 열었던 탭을 기억해 다음에 그 탭으로 연다(옛 탭 이름은 새 탭으로 옮겨 연다).
export type SettingsTabKey = "general" | "sync" | "connect" | "review";

export const SETTINGS_TABS: { key: SettingsTabKey; label: string; short: string }[] = [
  { key: "general", label: "🖥️ 화면·그룹", short: "🖥️ 화면·그룹" },
  { key: "sync",    label: "💾 백업",      short: "💾 백업" },
  { key: "connect", label: "🔌 연결",      short: "🔌 연결" },
  { key: "review",  label: "💬 사용후기",  short: "💬 사용후기" },   // 한 줄 후기 + 카카오페이 후원(사용자 2026-12-19)
];

/** 옛 탭 이름 → 새 탭(기억해 둔 마지막 탭이 사라진 이름일 때). */
const LEGACY_TAB: Record<string, SettingsTabKey> = { folders: "general", broker: "connect", proxy: "connect" };

const KEY = "portfolio_settings_tab";

export function getLastSettingsTab(): SettingsTabKey {
  try {
    const v = localStorage.getItem(KEY) ?? "";
    if (SETTINGS_TABS.some(t => t.key === v)) return v as SettingsTabKey;
    return LEGACY_TAB[v] ?? "general";
  } catch { return "general"; }
}
export function setLastSettingsTab(tab: SettingsTabKey): void {
  try { localStorage.setItem(KEY, tab); } catch { /* noop */ }
}
