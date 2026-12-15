import { describe, it, expect } from "vitest";
import { econPending, econNextPoll, type CalendarEvent } from "../calendarEvents";

const ev = (time: string, a: number | null): CalendarEvent => ({
  kind: "econ", country: "US", kstDate: "2026-12-15", kstTime: time, grade: "상", title: "PPI",
  table: [{ label: "전월", unit: "%", unitName: "", signed: true, a, prev: 0.3, f: -0.2 }],
} as CalendarEvent);
const at = (hm: string) => Date.parse(`2026-12-15T${hm}:00+09:00`);

describe("발표 직후 값 기다리기", () => {
  it("발표 시각이 지났고 값이 비었으면 기다린다", () => {
    expect(econPending([ev("22:30", null)], at("22:35"))).toBe(true);
  });
  it("발표 전·값이 채워짐·3시간 지남은 안 기다린다", () => {
    expect(econPending([ev("22:30", null)], at("22:00"))).toBe(false);
    expect(econPending([ev("22:30", 0.1)], at("22:35"))).toBe(false);
    expect(econPending([ev("18:00", null)], at("22:35"))).toBe(false);
  });
});

describe("다음에 깨울 시각", () => {
  it("발표 전이면 발표 1분 뒤에 깨운다 — 페이지를 발표 전에 열어 둬도 놓치지 않게", () => {
    expect(econNextPoll([ev("22:30", null)], at("22:10"))).toBe(21 * 60_000);
  });
  it("기다리는 중이면 2분, 멀면 최대 1시간, 다 채워졌으면 멈춤", () => {
    expect(econNextPoll([ev("22:30", null)], at("22:35"))).toBe(120_000);
    expect(econNextPoll([ev("22:30", null)], at("09:00"))).toBe(3600_000);
    expect(econNextPoll([ev("22:30", 0.1)], at("22:35"))).toBe(false);
  });
});
