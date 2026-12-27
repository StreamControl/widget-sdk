/**
 * The SDK's public API as a declaration file, for editors without a package resolver (the Monaco
 * editor in the Admin app). Keep it in step with `types.ts` and `runtime.ts`; a test checks that every
 * context member is declared.
 */
export const COMPONENT_SDK_TYPES = `declare module "@streamcontrol/widget-sdk" {
  /** A plain field, a parameter or a bound value; a color field is a "#rrggbb" string. */
  export type ComponentValue = string | number | boolean;

  /** One record of a list field: a value for each field the manifest gives the record. */
  export type ComponentListItem = Record<string, ComponentValue>;

  /** A field's value: plain, or the records of a list in the streamer's order. */
  export type ComponentFieldValue = ComponentValue | ComponentListItem[];

  /** Size of the area a component draws in, in design pixels. */
  export interface ComponentSize {
    width: number;
    height: number;
  }

  /** How ctx.queue runs a task. */
  export interface ComponentQueueOptions {
    /** Tasks of the same key share one queue. Default "default". */
    key?: string;
    /** How many tasks of the queue run at once; the rest wait. Default 1. */
    concurrency?: number;
  }

  /** What ctx.reportPlayback tells the page. */
  export interface ComponentPlaybackReport {
    /** The event's name, such as "tts". */
    event: string;
    /** The id the event came with. */
    id: string;
    /** "started" when it begins to play, "ended" when it has finished or failed. */
    state: "started" | "ended";
    /** How long it plays, in milliseconds, when known; send it with "started". */
    durationMs?: number;
  }

  /** What a method receives next to its parameters. */
  export interface ComponentContext {
    /** The streamer's values for the manifest's fields, defaults included. */
    fields: Record<string, ComponentFieldValue>;
    /**
     * The drawing area. Background component: 1920x1080 on a horizontal overlay, 1080x1920 on a
     * vertical one. Source component: the size of its element on the canvas.
     */
    size: ComponentSize;
    /** False when this OBS page must stay silent: play no sound then. */
    audio: boolean;
    /**
     * The element's timer as the server keeps it, when the manifest declares "timer"; null otherwise.
     * Redraw it every second with formatTimerMs(timerMs(ctx.timer), ctx.timer.displayFormat):
     * onChange runs when the editor or a donation changes it, not as time passes.
     */
    timer: ComponentTimerState | null;
    /** The URL of one of the component's own files, such as ctx.asset("tip.png"). */
    asset(path: string): string;
    /** Runs the task when its queue has room: one at a time, or a few stacked. */
    queue<T>(task: () => T | Promise<T>, options?: ComponentQueueOptions): Promise<T>;
    /**
     * Tells the page that the component began or finished playing a stream event, such as a "tts"
     * message, so StreamControl knows what plays on stream. Call it only for what really plays.
     */
    reportPlayback(report: ComponentPlaybackReport): void;
    /**
     * Lets StreamControl show how loud this audio plays, such as a "tts" message on the OBS plugin's
     * level meters. Set audio.crossOrigin = "anonymous" before it loads, and play it from a server
     * that allows CORS (the platform's TTS audio does); without that it is not measured and plays as
     * before. Its sound keeps going to the speakers.
     */
    meterAudio(audio: HTMLMediaElement, event: string): void;
  }

  /** A method a reward or a button field can call. The page hears "done" when the returned promise settles. */
  export type ComponentMethod = (
    params: Record<string, ComponentValue>,
    ctx: ComponentContext,
  ) => void | Promise<void>;

  export interface ComponentOptions {
    /**
     * Runs when the component gets its settings and again whenever the streamer changes a field or
     * the drawing area changes size. A source component draws itself here.
     */
    onChange?: (ctx: ComponentContext) => void;
    /**
     * Runs for each stream event the manifest's "events" names, such as "tts" with { audioUrl, volume,
     * voice, text, requestedBy }. Play nothing while ctx.audio is false.
     */
    onEvent?: (name: string, data: Record<string, unknown>, ctx: ComponentContext) => void;
  }

  /** A widget element's timer as the server keeps it. */
  export interface ComponentTimerState {
    mode: "countdown" | "stopwatch";
    initialDurationMs: number;
    /** A countdown may go below zero. */
    goNegative: boolean;
    isRunning: boolean;
    /** When it last started, ISO 8601; null while stopped. */
    startedAt?: string | null;
    pausedElapsedMs: number;
    /** "ss", "mm:ss", "hh:mm:ss" or "dd:hh:mm:ss", each optionally with ".ms". */
    displayFormat: string;
    /** Set when donations extend the timer: what a minute costs. */
    pricePerMinute?: number | null;
  }

  /** The time a timer shows now, in ms: what is left of a countdown, or the time run of a stopwatch. */
  export function timerMs(timer: ComponentTimerState, now?: number): number;

  /** A time as the overlay's timers show it, in one of their formats. */
  export function formatTimerMs(ms: number, format: string): string;

  /** The values of the tokens a rich text shows. */
  export interface RichTextTokens {
    /** A timer's time, such as "01:23:45". */
    timer?: string;
    /** A counter's value. */
    counter?: number | string;
  }

  /**
   * The HTML of a richText field, drawn like the OBS page draws a text source, with the tokens filled
   * in. Set it as an element's innerHTML; invalid JSON gives "".
   */
  export function richTextToHtml(json: string, tokens?: RichTextTokens): string;

  /** Declares the widget's methods. Call it once, when the widget has loaded. */
  export function defineWidget(
    definition: Record<string, ComponentMethod>,
    options?: ComponentOptions,
  ): void;

  /** defineWidget under its name from before the SDK was renamed. */
  export const defineComponent: typeof defineWidget;
}

/** The SDK's name before it was renamed: widgets that import it keep working. */
declare module "@streamcontrol/component-sdk" {
  export * from "@streamcontrol/widget-sdk";
}
`;
