import { richTextToHtml } from "./rich-text";
import { formatTimerMs, timerMs } from "./timer";
import type { ComponentSdk } from "./types";

/** The parts of a window the runtime uses, so tests can pass a fake one. */
export interface ComponentHostWindow {
  parent: { postMessage(message: unknown, targetOrigin: string): void };
  document: { baseURI: string; body?: HTMLElement | null };
  addEventListener(
    type: "message",
    listener: (event: { source: unknown; data: unknown }) => void,
  ): void;
  /** For ctx.meterAudio; without it nothing is measured. */
  AudioContext?: new () => AudioContext;
}

/**
 * Installs the SDK in a component's window and returns `defineComponent`.
 *
 * Keep this function self-contained: it must not use anything from outside its body (imports, module
 * constants, helpers), and must use syntax every OBS browser runs. {@link componentSdkModuleSource}
 * serves its source text as the `@streamcontrol/widget-sdk` module inside the sandboxed iframe,
 * where no bundler resolves imports.
 */
export function installComponentSdk(host: ComponentHostWindow): ComponentSdk {
  const PROTOCOL = "streamcontrol.component/1";
  // Remembered run ids; a repeat of one of these is dropped.
  const MAX_REMEMBERED_RUNS = 500;
  // ctx.meterAudio: how often levels go to the page, and how many elements are measured at once.
  const LEVEL_INTERVAL_MS = 50;
  const MAX_METERED = 16;
  const MAX_LEVEL_EVENT_LENGTH = 64;

  type Value = string | number | boolean;
  type FieldValue = Value | Record<string, Value>[];
  type Method = (params: Record<string, Value>, ctx: unknown) => unknown;
  interface Invoke {
    method: string;
    params: Record<string, Value>;
    runId: string;
  }
  interface QueueItem {
    task: () => unknown;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
  }
  interface Queue {
    running: number;
    concurrency: number;
    waiting: QueueItem[];
  }

  let methods: Record<string, Method> | null = null;
  let onChange: ((ctx: unknown) => void) | null = null;
  let onEvent: ((name: string, data: unknown, ctx: unknown) => void) | null = null;
  let hasSettings = false;
  let pending: Invoke[] = [];
  const seenRuns: string[] = [];
  const queues: Record<string, Queue> = {};
  const state = {
    fields: {} as Record<string, FieldValue>,
    size: { width: 1920, height: 1080 },
    audio: true,
    timer: null as unknown,
  };

  const post = (message: Record<string, unknown>) => {
    message.protocol = PROTOCOL;
    host.parent.postMessage(message, "*");
  };

  const asset = (path: string) => new URL(path, host.document.baseURI).href;

  const pump = (queue: Queue) => {
    while (queue.running < queue.concurrency && queue.waiting.length > 0) {
      const item = queue.waiting.shift() as QueueItem;
      queue.running += 1;
      Promise.resolve()
        .then(() => item.task())
        .then(
          (value) => {
            queue.running -= 1;
            item.resolve(value);
            pump(queue);
          },
          (reason) => {
            queue.running -= 1;
            item.reject(reason);
            pump(queue);
          },
        );
    }
  };

  const queue = (task: () => unknown, options?: { key?: string; concurrency?: number }) => {
    const key = options && options.key ? options.key : "default";
    const concurrency = Math.max(
      1,
      Math.floor(options && options.concurrency ? options.concurrency : 1),
    );
    let target = queues[key];
    if (!target) {
      target = { running: 0, concurrency: concurrency, waiting: [] };
      queues[key] = target;
    }

    target.concurrency = concurrency;
    const owner = target;
    return new Promise((resolve, reject) => {
      owner.waiting.push({ task: task, resolve: resolve, reject: reject });
      pump(owner);
    });
  };

  // A report the page cannot use is dropped here, so a typo never reaches StreamControl.
  const reportPlayback = (report: unknown) => {
    const value = report && typeof report === "object" ? (report as Record<string, unknown>) : null;
    if (
      !value ||
      typeof value.event !== "string" ||
      !value.event ||
      typeof value.id !== "string" ||
      !value.id ||
      (value.state !== "started" && value.state !== "ended")
    )
      return;
    const message: Record<string, unknown> = {
      type: "playback",
      event: value.event,
      id: value.id,
      state: value.state,
    };
    if (typeof value.durationMs === "number" && isFinite(value.durationMs) && value.durationMs >= 0)
      message.durationMs = Math.round(value.durationMs);
    post(message);
  };

  // ctx.meterAudio: one Web Audio graph per measured element, sampled on a timer while any plays.
  interface Metered {
    event: string;
    element: HTMLMediaElement;
    left: AnalyserNode;
    right: AnalyserNode;
    stop: () => void;
  }
  let audioContext: AudioContext | null = null;
  let metered: Metered[] = [];
  let levelTimer: ReturnType<typeof setInterval> | null = null;
  const loudEvents: Record<string, boolean> = {};

  const sideLevel = (analyser: AnalyserNode) => {
    const samples = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
      sum += samples[i] * samples[i];
    }

    return { peak: Math.min(1, peak), power: samples.length ? sum / samples.length : 0 };
  };

  const sampleLevels = () => {
    const levels: Record<string, { peak: number[]; power: number[] }> = {};
    for (let i = 0; i < metered.length; i++) {
      const entry = metered[i];
      const left = sideLevel(entry.left);
      const right = sideLevel(entry.right);
      const level = levels[entry.event] || { peak: [0, 0], power: [0, 0] };
      level.peak = [Math.max(level.peak[0], left.peak), Math.max(level.peak[1], right.peak)];
      level.power = [level.power[0] + left.power, level.power[1] + right.power];
      levels[entry.event] = level;
    }

    const events = Object.keys(levels).concat(Object.keys(loudEvents));
    const sent: Record<string, boolean> = {};
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (sent[event]) continue;
      sent[event] = true;
      const level = levels[event];
      const loud = !!level && (level.peak[0] > 0 || level.peak[1] > 0);
      // While it plays, and once with zeros when it stops.
      if (!loud && !loudEvents[event]) continue;
      if (loud) loudEvents[event] = true;
      else delete loudEvents[event];
      post({
        type: "level",
        event: event,
        peak: level && loud ? level.peak : [0, 0],
        rms:
          level && loud
            ? [Math.min(1, Math.sqrt(level.power[0])), Math.min(1, Math.sqrt(level.power[1]))]
            : [0, 0],
      });
    }

    if (metered.length === 0 && Object.keys(loudEvents).length === 0 && levelTimer !== null) {
      clearInterval(levelTimer);
      levelTimer = null;
    }
  };

  // Measures an element loaded with CORS; anything else is left alone, since Web Audio would play it
  // as silence.
  const meterAudio = (audio: unknown, event: unknown) => {
    const element = audio as HTMLMediaElement | null;
    const Context = host.AudioContext;
    if (!Context || !element || typeof element.addEventListener !== "function") return;
    if (typeof event !== "string" || !event || event.length > MAX_LEVEL_EVENT_LENGTH) return;
    if (element.crossOrigin !== "anonymous") return;
    for (let i = 0; i < metered.length; i++) if (metered[i].element === element) return;
    try {
      if (!audioContext) audioContext = new Context();
      if (audioContext.state === "suspended") audioContext.resume().catch(() => undefined);
      const graph = audioContext;
      const source = graph.createMediaElementSource(element);
      // Web Audio now carries the element's sound: it must still reach the speakers.
      source.connect(graph.destination);
      // A mono file still lights both channels: this gain mixes up to stereo. The splitter's own
      // channel settings are fixed by the Web Audio spec; setting them throws InvalidStateError.
      const upmix = graph.createGain();
      upmix.channelCount = 2;
      upmix.channelCountMode = "explicit";
      upmix.channelInterpretation = "speakers";
      const splitter = graph.createChannelSplitter(2);
      const left = graph.createAnalyser();
      const right = graph.createAnalyser();
      left.fftSize = 1024;
      right.fftSize = 1024;
      source.connect(upmix);
      upmix.connect(splitter);
      splitter.connect(left, 0);
      splitter.connect(right, 1);
      let stopped = false;
      const entry: Metered = {
        event: event,
        element: element,
        left: left,
        right: right,
        // "ended", "emptied" and "error" may all come: it stops once.
        stop: () => {
          if (stopped) return;
          stopped = true;
          metered = metered.filter((other) => other !== entry);
          source.disconnect(upmix);
        },
      };
      metered.push(entry);
      element.addEventListener("ended", entry.stop);
      element.addEventListener("emptied", entry.stop);
      element.addEventListener("error", entry.stop);
      if (metered.length > MAX_METERED) metered[0].stop();
      if (levelTimer === null) levelTimer = setInterval(sampleLevels, LEVEL_INTERVAL_MS);
    } catch (reason) {
      post({
        type: "log",
        level: "warn",
        message: "meterAudio: " + (reason instanceof Error ? reason.message : String(reason)),
      });
    }
  };

  const context = () => ({
    fields: state.fields,
    size: state.size,
    audio: state.audio,
    timer: state.timer,
    asset: asset,
    queue: queue,
    reportPlayback: reportPlayback,
    meterAudio: meterAudio,
  });

  const notifyChange = () => {
    if (!onChange || !hasSettings) return;
    try {
      onChange(context());
    } catch (reason) {
      post({
        type: "log",
        level: "error",
        message: "onChange: " + (reason instanceof Error ? reason.message : String(reason)),
      });
    }
  };

  // Events come after the settings (the page sends init first), so the context is complete.
  const hear = (name: string, data: unknown) => {
    if (!onEvent) return;
    try {
      onEvent(name, data, context());
    } catch (reason) {
      post({
        type: "log",
        level: "error",
        message: "onEvent: " + (reason instanceof Error ? reason.message : String(reason)),
      });
    }
  };

  const run = (invoke: Invoke) => {
    if (seenRuns.indexOf(invoke.runId) >= 0) return;
    seenRuns.push(invoke.runId);
    if (seenRuns.length > MAX_REMEMBERED_RUNS) seenRuns.shift();

    const method = methods ? methods[invoke.method] : undefined;
    if (typeof method !== "function") {
      post({ type: "error", runId: invoke.runId, message: "Unknown method: " + invoke.method });
      return;
    }

    const definition = methods;
    Promise.resolve()
      .then(() => method.call(definition, invoke.params || {}, context()))
      .then(
        () => post({ type: "done", runId: invoke.runId }),
        (reason: unknown) =>
          post({
            type: "error",
            runId: invoke.runId,
            message: reason instanceof Error ? reason.message : String(reason),
          }),
      );
  };

  // The rectangle around everything visible: text, images and boxes with a background or a border.
  const drawnBounds = () => {
    const body = host.document.body;
    const view = body ? body.ownerDocument.defaultView : null;
    if (!body || !view) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    const add = (rect: { left: number; top: number; right: number; bottom: number }) => {
      // Only the part inside the drawing area counts: a component may wait outside it.
      const x1 = Math.max(rect.left, 0);
      const y1 = Math.max(rect.top, 0);
      const x2 = Math.min(rect.right, view.innerWidth);
      const y2 = Math.min(rect.bottom, view.innerHeight);
      if (x2 <= x1 || y2 <= y1) return;
      left = Math.min(left, x1);
      top = Math.min(top, y1);
      right = Math.max(right, x2);
      bottom = Math.max(bottom, y2);
    };

    const clear = /^(transparent|rgba\(.*, 0\))$/;
    const visit = (element: Element) => {
      const style = view.getComputedStyle(element);
      if (style.display === "none" || Number(style.opacity) === 0) return;
      const shown = style.visibility !== "hidden";
      const box =
        /^(img|video|canvas|svg)$/i.test(element.tagName) ||
        !clear.test(style.backgroundColor) ||
        style.backgroundImage !== "none" ||
        parseFloat(style.borderTopWidth) > 0;
      if (shown && box) add(element.getBoundingClientRect());
      for (let node = element.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 1) visit(node as Element);
        else if (shown && node.nodeType === 3 && (node.nodeValue || "").trim()) {
          const range = element.ownerDocument.createRange();
          range.selectNodeContents(node);
          add(range.getBoundingClientRect());
        }
      }
    };

    for (let child = body.firstElementChild; child; child = child.nextElementSibling) visit(child);
    return right > left ? { x: left, y: top, width: right - left, height: bottom - top } : null;
  };

  host.addEventListener("message", (event) => {
    if (event.source !== host.parent) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== "object" || data.protocol !== PROTOCOL) return;

    if (data.type === "init") {
      state.fields = (data.fields as Record<string, FieldValue>) || {};
      if (data.size) state.size = data.size as { width: number; height: number };
      state.audio = data.audio !== false;
      state.timer = data.timer && typeof data.timer === "object" ? data.timer : null;
      hasSettings = true;
      notifyChange();
    } else if (data.type === "event" && typeof data.name === "string") {
      hear(data.name, data.data && typeof data.data === "object" ? data.data : {});
    } else if (data.type === "measure") {
      post({ type: "bounds", bounds: drawnBounds() });
    } else if (
      data.type === "invoke" &&
      typeof data.runId === "string" &&
      typeof data.method === "string"
    ) {
      const invoke = {
        method: data.method,
        params: (data.params as Record<string, Value>) || {},
        runId: data.runId,
      };
      if (methods) run(invoke);
      else pending.push(invoke);
    }
  });

  return {
    defineComponent(definition, options) {
      if (methods) throw new Error("defineComponent was already called");
      methods = definition as unknown as Record<string, Method>;
      onChange = options && options.onChange ? (options.onChange as (ctx: unknown) => void) : null;
      onEvent =
        options && options.onEvent
          ? (options.onEvent as (name: string, data: unknown, ctx: unknown) => void)
          : null;
      post({ type: "ready" });
      notifyChange();
      const waiting = pending;
      pending = [];
      waiting.forEach(run);
    },
  };
}

/**
 * The ES module the OBS page serves as `@streamcontrol/widget-sdk` (and its old name) inside a widget's iframe:
 * {@link installComponentSdk} run once on the iframe's window.
 */
export function componentSdkModuleSource(): string {
  return [
    `const sdk = (${installComponentSdk.toString()})(window);`,
    "export const defineWidget = sdk.defineComponent;",
    "export const defineComponent = sdk.defineComponent;",
    `export const richTextToHtml = (${richTextToHtml.toString()});`,
    `export const timerMs = (${timerMs.toString()});`,
    `export const formatTimerMs = (${formatTimerMs.toString()});`,
    "export default sdk;",
    "",
  ].join("\n");
}
