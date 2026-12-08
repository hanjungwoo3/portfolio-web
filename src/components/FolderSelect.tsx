// 폴더 하위 그룹 고르기 — 본문 왼쪽 위 선택 상자(사용자 2026-12-08 "하위 sub 를 본문 top 으로, 왼쪽 상단에 selectbox 처럼").
//   폴더 탭은 누르면 바로 전체보기(모바일에서 두 번 눌러야 하던 것). 여기서 전체보기 ↔ 그룹을 바꾸고, 고른 그룹의 ⚙️ 이름변경·🗑 삭제.
//   PC(Tabs)·모바일(MobileSimpleView) 한 벌.
import { Settings } from "lucide-react";
import { FolderIcon } from "./FolderIcon";
import { FOLDER_ALL_LABEL } from "../lib/groupFolders";
import { isLinkedGroup } from "../lib/linkedGroups";

export function FolderSelect({ folder, members, allKey, active, countOf, onPick, onRename, onDelete, small }: {
  folder: string; members: string[]; allKey: string; active: string;
  countOf: (key: string) => number;
  onPick: (key: string) => void;
  onRename?: (g: string) => void;
  onDelete?: (g: string) => void;
  small?: boolean;
}) {
  const sel = members.includes(active) ? active : allKey;
  const n = (k: string) => { const c = countOf(k); return c > 0 ? ` (${c})` : ""; };
  const isGroup = sel !== allKey;
  return (
    <div className={`flex items-center gap-1.5 whitespace-nowrap ${small ? "text-[11px]" : "text-sm"}`}>
      <FolderIcon folder={folder} />
      <span className="text-gray-500">{folder} ›</span>
      <select value={sel} onChange={e => onPick(e.target.value)}
              className={`rounded-md border border-blue-300 bg-blue-50 text-blue-800 font-bold focus:outline-none focus:ring-1 focus:ring-blue-400 ${small ? "py-0.5 pl-1.5 pr-1 text-[12px]" : "py-1 pl-2 pr-1 text-sm"}`}>
        <option value={allKey}>{FOLDER_ALL_LABEL}{n(allKey)}</option>
        {members.map(g => <option key={g} value={g}>{g}{n(g)}</option>)}
      </select>
      {isGroup && onRename && (
        <button type="button" title="그룹명 변경" onClick={() => onRename(sel)} className="inline-flex items-center px-1 text-slate-400 hover:text-slate-800">
          <Settings size={small ? 13 : 14} strokeWidth={2.2} />
        </button>
      )}
      {isGroup && onDelete && !isLinkedGroup(sel) && (   /* 증권사 연동 그룹은 삭제 없음(연동 해제로) */
        <button type="button" title="그룹 삭제" onClick={() => onDelete(sel)} className="px-1 text-slate-400 hover:text-rose-600">🗑</button>
      )}
    </div>
  );
}
