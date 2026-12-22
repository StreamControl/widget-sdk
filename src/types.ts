import type { ComponentFieldValue, ComponentSize, ComponentValue } from "./protocol";
import type { ComponentTimerState } from "./timer";

/** How {@link ComponentContext.queue} runs a task. */
export interface ComponentQueueOptions {
  /** Tasks of the same key share one queue. Default `"default"`. */
  key?: string;
  /** How many tasks of the queue run at once; the rest wait. Default 1. */
  concurrency?: number;
}

/** What a method receives next to its parameters. */
export interface ComponentContext {
  /** The streamer's values for the manifest's fields, defaults included. */
  fields: Record<string, ComponentFieldValue>;
  /**
   * The drawing area. A background component gets design pixels: 1920x1080 on a horizontal overlay,
   * 1080x1920 on a vertical one. A source component gets its element's size on the canvas.
   */
  size: ComponentSize;
  /** False when this OBS page must stay silent. */
  audio: boolean;
  /**
   * The element's timer as the server keeps it, when the manifest declares `timer`; null otherwise. Draw
   * it with `formatTimerMs(timerMs(ctx.timer), ctx.timer.displayFormat)` every second: `onChange` runs
   * when the editor or a donation changes it, not as time passes.
   */
  timer: ComponentTimerState | null;
  /** The URL of one of the component's own files, such as `ctx.asset("tip.png")`. */
  asset(path: string): string;
  /** Runs the task when its queue has room and resolves with its result: one at a time, or a few stacked. */
  queue<T>(task: () => T | Promise<T>, options?: ComponentQueueOptions): Promise<T>;
}

/** A method a reward or a `button` field can call. The page hears `done` when the returned promise settles. */
export type ComponentMethod = (
  params: Record<string, ComponentValue>,
  ctx: ComponentContext,
) => void | Promise<void>;

export type ComponentDefinition = Record<string, ComponentMethod>;

export interface ComponentOptions {
  /**
   * Runs when the component gets its settings and again whenever the streamer changes a field or the
   * drawing area changes size. A source component draws itself here.
   */
  onChange?: (ctx: ComponentContext) => void;
  /**
   * Runs for each stream event the manifest's `events` names, such as `tts` with `{ audioUrl, volume,
   * voice, text, requestedBy }`. Play nothing while `ctx.audio` is false.
   */
  onEvent?: (name: string, data: Record<string, unknown>, ctx: ComponentContext) => void;
}

export interface ComponentSdk {
  /** Declares the component's methods. Call it once, when the component has loaded. */
  defineComponent(definition: ComponentDefinition, options?: ComponentOptions): void;
}

// The widget names of the same types: the SDK was called the component SDK before.
export type WidgetValue = ComponentValue;
export type WidgetContext = ComponentContext;
export type WidgetMethod = ComponentMethod;
export type WidgetDefinition = ComponentDefinition;
export type WidgetOptions = ComponentOptions;
export type WidgetQueueOptions = ComponentQueueOptions;
