import { describe, it, expect, vi, afterEach } from "vitest";
import { krPreNoTradeYet } from "../format";

// 2026-12-22(화) KST — 프리장 08:00~09:00 동안 오늘 체결 없는 국내 종목만 순위에서 뺀다
const at = (iso: string) => { vi.useFakeTimers(); vi.setSystemTime(new Date(iso)); };
const sec = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
afterEach(() => vi.useRealTimers());

describe("krPreNoTradeYet", () => {
  it("08:16 — 어제 20:00 체결이 마지막이면 뺀다", () => { at("2026-12-22T08:16:00+09:00"); expect(krPreNoTradeYet("052710.KS", sec("2026-12-21T19:59:00+09:00"))).toBe(true); });
  it("08:16 — 오늘 08:05 체결이 있으면 넣는다", () => { at("2026-12-22T08:16:00+09:00"); expect(krPreNoTradeYet("052710.KS", sec("2026-12-22T08:05:00+09:00"))).toBe(false); });
  it("08:16 — 체결 시각 모르면 뺀다", () => { at("2026-12-22T08:16:00+09:00"); expect(krPreNoTradeYet("052710.KS", undefined)).toBe(true); });
  it("09:30 정규장 — 판정 안 함", () => { at("2026-12-22T09:30:00+09:00"); expect(krPreNoTradeYet("052710.KS", sec("2026-12-21T19:59:00+09:00"))).toBe(false); });
  it("해외 종목은 상관없음", () => { at("2026-12-22T08:16:00+09:00"); expect(krPreNoTradeYet("NVDA", undefined)).toBe(false); });
});
