/**
 * A widget element's timer as the server keeps it (the overlay's timer source data): the editor starts,
 * stops and adjusts it, and donations add time when it has a price per minute.
 */
export interface ComponentTimerState {
  mode: "countdown" | "stopwatch";
  initialDurationMs: number;
  /** A countdown may go below zero. */
  goNegative: boolean;
  isRunning: boolean;
  /** When the timer last started, ISO 8601; null while stopped. */
  startedAt?: string | null;
  /** The time run before the last start. */
  pausedElapsedMs: number;
  /** `ss`, `mm:ss`, `hh:mm:ss`, `dd:hh:mm:ss`, each optionally with `.ms`. */
  displayFormat: string;
  /** Set when donations extend the timer: what a minute costs. */
  pricePerMinute?: number | null;
}

/**
 * The time a timer shows now, in milliseconds: what is left of a countdown (below zero only when it may
 * go negative), or the time run of a stopwatch.
 *
 * Keep this function self-contained: the SDK serves its source text inside the widget's iframe.
 */
export function timerMs(timer: ComponentTimerState, now: number = Date.now()): number {
  const started = timer.isRunning && timer.startedAt ? new Date(timer.startedAt).getTime() : NaN;
  const elapsed =
    (timer.pausedElapsedMs || 0) + (Number.isFinite(started) ? Math.max(0, now - started) : 0);
  if (timer.mode === "stopwatch") return elapsed;
  const left = (timer.initialDurationMs || 0) - elapsed;
  return timer.goNegative ? left : Math.max(0, left);
}

/**
 * A time as the overlay's timers show it, in one of their formats (`mm:ss` when the format is unknown).
 *
 * Keep this function self-contained: the SDK serves its source text inside the widget's iframe.
 */
export function formatTimerMs(ms: number, format: string): string {
  const sign = ms < 0 ? "-" : "";
  const totalMs = Math.floor(Math.abs(ms));
  const milliseconds = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const totalHours = Math.floor(totalMinutes / 60);
  const hours = totalHours % 24;
  const days = Math.floor(totalHours / 24);
  const p2 = (n: number) => String(n).padStart(2, "0");
  const p3 = (n: number) => String(n).padStart(3, "0");

  switch (format) {
    case "ss":
      return `${sign}${totalSeconds}`;
    case "mm:ss.ms":
      return `${sign}${p2(totalMinutes)}:${p2(seconds)}.${p3(milliseconds)}`;
    case "hh:mm:ss":
      return `${sign}${p2(totalHours)}:${p2(minutes)}:${p2(seconds)}`;
    case "hh:mm:ss.ms":
      return `${sign}${p2(totalHours)}:${p2(minutes)}:${p2(seconds)}.${p3(milliseconds)}`;
    case "dd:hh:mm:ss":
      return `${sign}${days}d ${p2(hours)}:${p2(minutes)}:${p2(seconds)}`;
    case "dd:hh:mm:ss.ms":
      return `${sign}${days}d ${p2(hours)}:${p2(minutes)}:${p2(seconds)}.${p3(milliseconds)}`;
    default:
      return `${sign}${p2(totalMinutes)}:${p2(seconds)}`;
  }
}
