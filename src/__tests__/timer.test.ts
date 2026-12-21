import { describe, expect, it } from "vite-plus/test";

import { type ComponentTimerState, formatTimerMs, timerMs } from "../timer";
import { servedExport } from "./served-export";

const now = Date.parse("2026-12-20T12:00:00Z");
const countdown: ComponentTimerState = {
  mode: "countdown",
  initialDurationMs: 600_000,
  goNegative: false,
  isRunning: true,
  startedAt: "2026-12-20T11:59:00Z",
  pausedElapsedMs: 30_000,
  displayFormat: "hh:mm:ss",
};

describe("timerMs", () => {
  it("counts down from the duration by the time run before and since the start", () => {
    expect(timerMs(countdown, now)).toBe(600_000 - 30_000 - 60_000);
    expect(timerMs({ ...countdown, isRunning: false, startedAt: null }, now)).toBe(570_000);
  });

  it("stops at zero unless the countdown may go negative, and a stopwatch counts up", () => {
    const over = { ...countdown, initialDurationMs: 60_000 };
    expect(timerMs(over, now)).toBe(0);
    expect(timerMs({ ...over, goNegative: true }, now)).toBe(-30_000);
    expect(timerMs({ ...countdown, mode: "stopwatch" }, now)).toBe(90_000);
  });
});

describe("formatTimerMs", () => {
  it("formats like the overlay's timers", () => {
    expect(formatTimerMs(3_723_004, "hh:mm:ss")).toBe("01:02:03");
    expect(formatTimerMs(-61_000, "mm:ss")).toBe("-01:01");
    expect(formatTimerMs(90_061_000, "dd:hh:mm:ss")).toBe("1d 01:01:01");
    expect(formatTimerMs(5_000, "unknown")).toBe("00:05");
  });

  it("runs alone, as the SDK serves it inside the widget's frame", () => {
    const servedTimerMs = servedExport<typeof timerMs>("timerMs");
    const servedFormat = servedExport<typeof formatTimerMs>("formatTimerMs");

    expect(servedFormat(servedTimerMs(countdown, now), "hh:mm:ss")).toBe("00:08:30");
  });
});
