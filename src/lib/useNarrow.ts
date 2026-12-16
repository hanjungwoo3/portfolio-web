// 휴대폰 폭(<640px, tailwind sm 아래) 여부 — 화면 돌리면 따라 바뀐다. 모바일만 간소하게 그릴 때 한 벌로 쓴다.
import { useEffect, useState } from "react";

const Q = "(max-width: 639px)";

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(Q).matches);
  useEffect(() => {
    const mq = window.matchMedia(Q);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}
