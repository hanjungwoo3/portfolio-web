// 서버 수집본 — ETF 랭킹·종목찾기(눌림목)·실적 일정·히트맵을 크롤러(portfolio-etf-index scripts/live.js)가 10분마다 받아 둔다
//   (사용자 요청 2026-10-29 "ETF 랭킹, 종목찾기(눌림목), 실적 일정, 히트맵까지 다 하자").
//   웹은 프록시 대신 이 파일을 읽는다 — 사용자 수와 상관없이 원본 호출은 서버 한 곳. 앱(직결)은 지금처럼 직접 받는다(더 최신, 프록시 비용 없음).
//   raw CDN 은 5분 캐시라 실제 나이는 최대 ~15분 — 화면에 서버 갱신 시각을 같이 보여준다.
import { isDirectApp } from "./nativeProxy";

const LIVE = "https://raw.githubusercontent.com/hanjungwoo3/portfolio-etf-index/live/data/live";

/** 서버 수집본을 먼저 쓰는가 — 웹(브라우저·모바일 웹)은 예, 앱은 직접 받는다. */
export function preferServer(): boolean {
  return !isDirectApp();
}

/** live/<name>.json — 실패·형태 불량이면 null(호출측이 직접 조회로 폴백할지 정한다).
 *  판 이름(v/<name>.<fetchedAt>.json)으로 받는다 — raw CDN 은 ?t= 를 무시하고 압축본을 40분씩 묵혔다
 *  (사용자 2026-12-15 "아직 안가져오는데?" — 서버엔 PPI 값이 있는데 브라우저는 40분 전 파일). 판 시각은 index.json(작아서 늘 최신)에서.
 *  ver = 호출측이 이미 아는 판 시각(index.json). 판 파일이 없으면(크롤러 바뀌기 전·지워진 옛 판) 원래 이름으로. */
export async function fetchLive<T extends { fetchedAt: number }>(name: string, ver?: number): Promise<T | null> {
  const get = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) return null;
    const j = await r.json() as T;
    return typeof j?.fetchedAt === "number" ? j : null;
  };
  try {
    const v = ver ?? (await indexShared())?.[name];
    if (typeof v === "number") {
      const j = await get(`${LIVE}/v/${name}.${v}.json`).catch(() => null);
      if (j) return j;
    }
    return await get(`${LIVE}/${name}.json?t=${v ?? Math.floor(Date.now() / 120_000)}`);
  } catch { return null; }
}

// 한꺼번에 여러 파일을 받을 때 index.json 을 한 번만(5초)
let idxMemo: { at: number; p: Promise<Record<string, number> | null> } | null = null;
function indexShared(): Promise<Record<string, number> | null> {
  if (!idxMemo || Date.now() - idxMemo.at > 5_000) idxMemo = { at: Date.now(), p: fetchLiveIndex() };
  return idxMemo.p;
}

/** live/index.json — { 이름: 서버 갱신 시각 } 작은 파일. 설정 주기(5초 등)마다 이것만 보고 시각이 바뀐 것만 전체를 받는다
 *  (사용자 제안 2026-10-29 "5초마다 시간만 가져오고 시간이 바뀌면 가져오던지"). 매번 새 주소라 CDN 캐시를 건너뛴다. */
export async function fetchLiveIndex(): Promise<Record<string, number> | null> {
  try {
    const r = await fetch(`${LIVE}/index.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json() as Record<string, number>;
    return j && typeof j === "object" ? j : null;
  } catch { return null; }
}

/** "10:42" — KST 시:분. 날이 다르면 "10/28 15:40". */
export function fmtServerStamp(ms: number): string {
  const k = new Date(ms + 9 * 3600_000).toISOString();
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  return k.slice(0, 10) === today ? k.slice(11, 16) : `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${k.slice(11, 16)}`;
}
