import {
  COMPONENT_PROTOCOL,
  type ComponentBounds,
  type ComponentEventMessage,
  type ComponentFieldValue,
  type ComponentInitMessage,
  type ComponentInvokeMessage,
  type ComponentLogLevel,
  type ComponentMeasureMessage,
  type ComponentSize,
  type ComponentValue,
  isComponentMessage,
} from "./protocol";
import type { ComponentTimerState } from "./timer";
import type { ComponentPlaybackReport } from "./types";

/** Calls held for a component that is still loading; older ones are dropped beyond this. */
const MAX_WAITING_CALLS = 50;

export interface ComponentMessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export interface ComponentFrameSettings {
  fields: Record<string, ComponentFieldValue>;
  size: ComponentSize;
  audio: boolean;
  /** The element's server-kept timer; a component without one gets none. */
  timer?: ComponentTimerState | null;
}

/** What the page hears from a component iframe besides `ready`. */
export interface ComponentFrameListener {
  onDone?(runId: string): void;
  onError?(runId: string, message: string): void;
  onLog?(level: ComponentLogLevel, message: string): void;
  onReady?(): void;
  /** The answer to {@link ComponentFrameHost.measure}; null while the component draws nothing. */
  onBounds?(bounds: ComponentBounds | null): void;
  /** The component began or finished playing a stream event, such as a TTS message. */
  onPlayback?(report: ComponentPlaybackReport): void;
}

/** The longest event name and id a playback report may carry. */
const MAX_PLAYBACK_EVENT_LENGTH = 64;
const MAX_PLAYBACK_ID_LENGTH = 200;

/** A playback report from the iframe, or null when it is not a usable one. */
const readPlayback = (message: Record<string, unknown>): ComponentPlaybackReport | null => {
  const { event, id, state, durationMs } = message;
  if (typeof event !== "string" || !event || event.length > MAX_PLAYBACK_EVENT_LENGTH) return null;
  if (typeof id !== "string" || !id || id.length > MAX_PLAYBACK_ID_LENGTH) return null;
  if (state !== "started" && state !== "ended") return null;
  const report: ComponentPlaybackReport = { event, id, state };
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0)
    report.durationMs = Math.round(durationMs);
  return report;
};

const isBounds = (value: unknown): value is ComponentBounds =>
  typeof value === "object" &&
  value !== null &&
  (["x", "y", "width", "height"] as const).every((key) =>
    Number.isFinite((value as Record<string, unknown>)[key]),
  );

/**
 * The page's side of one component iframe. Calls wait until the component reports `ready`, then the
 * page sends its settings (`init`) and the waiting calls in order. The iframe has an opaque origin, so
 * messages go to `*` and replies are matched by their source window, never by origin.
 */
export class ComponentFrameHost {
  private target: ComponentMessageTarget | null = null;
  private ready = false;
  private settings: ComponentFrameSettings | null = null;
  private waiting: (ComponentInvokeMessage | ComponentEventMessage)[] = [];

  constructor(private readonly listener: ComponentFrameListener = {}) {}

  /** The iframe's window, or null when it is gone. A new document starts unready. */
  attach(target: ComponentMessageTarget | null) {
    this.target = target;
    this.ready = false;
  }

  isFrom(source: unknown): boolean {
    return this.target !== null && source === this.target;
  }

  /** A message from the iframe. */
  receive(data: unknown) {
    if (!isComponentMessage(data)) return;
    const message = data as unknown as Record<string, unknown>;
    switch (data.type) {
      case "ready": {
        this.ready = true;
        this.sendSettings();
        const waiting = this.waiting;
        this.waiting = [];
        waiting.forEach((call) => this.post(call));
        this.listener.onReady?.();
        break;
      }

      case "done":
        this.listener.onDone?.(String(message.runId ?? ""));
        break;
      case "bounds":
        this.listener.onBounds?.(isBounds(message.bounds) ? message.bounds : null);
        break;
      case "error":
        this.listener.onError?.(String(message.runId ?? ""), String(message.message ?? ""));
        break;
      case "log":
        this.listener.onLog?.(
          message.level === "warn" ? "warn" : "error",
          String(message.message ?? ""),
        );
        break;
      case "playback": {
        const report = readPlayback(message);
        if (report) this.listener.onPlayback?.(report);
        break;
      }
    }
  }

  setSettings(settings: ComponentFrameSettings) {
    this.settings = settings;
    if (this.ready) this.sendSettings();
  }

  invoke(method: string, params: Record<string, ComponentValue>, runId: string) {
    const call: ComponentInvokeMessage = {
      protocol: COMPONENT_PROTOCOL,
      type: "invoke",
      method,
      params,
      runId,
    };
    if (this.ready) {
      this.post(call);
      return;
    }

    this.waiting.push(call);
    if (this.waiting.length > MAX_WAITING_CALLS) this.waiting.shift();
  }

  /** Passes a stream event the component's manifest names; it waits, like a call, until the component is ready. */
  event(name: string, data: Record<string, unknown>) {
    const message: ComponentEventMessage = {
      protocol: COMPONENT_PROTOCOL,
      type: "event",
      name,
      data,
    };
    if (this.ready) {
      this.post(message);
      return;
    }

    this.waiting.push(message);
    if (this.waiting.length > MAX_WAITING_CALLS) this.waiting.shift();
  }

  /** Asks where the component has drawn; does nothing until it is ready. */
  measure() {
    if (!this.ready) return;
    const message: ComponentMeasureMessage = { protocol: COMPONENT_PROTOCOL, type: "measure" };
    this.post(message);
  }

  private sendSettings() {
    if (!this.settings) return;
    const init: ComponentInitMessage = {
      protocol: COMPONENT_PROTOCOL,
      type: "init",
      ...this.settings,
    };
    this.post(init);
  }

  private post(message: unknown) {
    this.target?.postMessage(message, "*");
  }
}

/** Run ids already passed on; a repeat is dropped, as for reward sounds. */
export class SeenRunIds {
  private readonly order: string[] = [];
  private readonly seen = new Set<string>();

  constructor(private readonly capacity = 500) {}

  /** True the first time a run id is seen. */
  add(runId: string): boolean {
    if (this.seen.has(runId)) return false;
    this.seen.add(runId);
    this.order.push(runId);
    if (this.order.length > this.capacity) this.seen.delete(this.order.shift()!);
    return true;
  }
}
