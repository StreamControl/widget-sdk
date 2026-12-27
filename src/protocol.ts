import type { ComponentTimerState } from "./timer";

/**
 * Messages between the OBS page and a component's sandboxed iframe. They travel through
 * `postMessage` only; the iframe has an opaque origin, so both sides check `event.source` instead of
 * the origin, and every message carries {@link COMPONENT_PROTOCOL}.
 */
export const COMPONENT_PROTOCOL = "streamcontrol.component/1";

/** Size of the area a component draws in, in design pixels (1920x1080 on a horizontal overlay). */
export interface ComponentSize {
  width: number;
  height: number;
}

/** A plain field, a parameter or a bound value; a `color` field is a `#rrggbb` string. */
export type ComponentValue = string | number | boolean;

/** One record of a `list` field: a value for each field the manifest gives the record. */
export type ComponentListItem = Record<string, ComponentValue>;

/** A field's value: plain, or the records of a `list` in the streamer's order. */
export type ComponentFieldValue = ComponentValue | ComponentListItem[];

/** Page -> component: the streamer's settings and the drawing area. Sent after `ready` and on every change. */
export interface ComponentInitMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "init";
  fields: Record<string, ComponentFieldValue>;
  size: ComponentSize;
  /** False on an OBS page that must stay silent; the component should then play no sound. */
  audio: boolean;
  /** The element's server-kept timer, when the manifest asks for one. */
  timer?: ComponentTimerState | null;
}

/** Page -> component: call a method. A repeated `runId` is ignored. */
export interface ComponentInvokeMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "invoke";
  method: string;
  params: Record<string, ComponentValue>;
  runId: string;
}

/**
 * Page -> component: something happened on the stream that the manifest's `events` names, such as a
 * `tts` message to play. The page sends it only to components that name it.
 */
export interface ComponentEventMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "event";
  name: string;
  data: Record<string, unknown>;
}

/**
 * Page -> component: say where the component has drawn. Only the editor's library asks, to zoom a
 * small card's preview to a component that draws in a corner of the overlay.
 */
export interface ComponentMeasureMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "measure";
}

/** Component -> page: the component has defined its methods and can take calls. */
export interface ComponentReadyMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "ready";
}

/** Component -> page: a call finished. */
export interface ComponentDoneMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "done";
  runId: string;
}

/** Component -> page: a call failed, or the method does not exist. */
export interface ComponentErrorMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "error";
  runId: string;
  message: string;
}

/** A rectangle in the component's design pixels. */
export interface ComponentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Component -> page: the answer to `measure`; null while nothing is drawn. */
export interface ComponentBoundsMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "bounds";
  bounds: ComponentBounds | null;
}

/** Whether a component began or finished playing a stream event. */
export type ComponentPlaybackState = "started" | "ended";

/**
 * Component -> page: the component began or finished playing a stream event, such as a TTS message.
 * The page tells StreamControl, which then knows what plays on stream.
 */
export interface ComponentPlaybackMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "playback";
  /** The event's name, such as `tts`. */
  event: string;
  /** The `id` the event came with. */
  id: string;
  state: ComponentPlaybackState;
  /** How long it plays, in milliseconds, when the component knows it. */
  durationMs?: number;
}

/**
 * Component -> page: how loud the audio of a stream event plays right now, measured after its own
 * volume (`ctx.meterAudio`). Linear amplitude, 0 to 1, for the left and right channels. Sent about 20
 * times a second while it plays, and once with zeros when it stops. The OBS page shows it on the OBS
 * plugin's level meters.
 */
export interface ComponentLevelMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "level";
  /** The event's name, such as `tts`. */
  event: string;
  peak: [number, number];
  rms: [number, number];
}

export type ComponentLogLevel = "error" | "warn";

/**
 * Component -> page: a problem the page should show, such as a script error, a blocked request or a
 * `console.error`. The error bridge the page puts in front of the component sends these.
 */
export interface ComponentLogMessage {
  protocol: typeof COMPONENT_PROTOCOL;
  type: "log";
  level: ComponentLogLevel;
  message: string;
}

export type PageToComponentMessage =
  | ComponentInitMessage
  | ComponentInvokeMessage
  | ComponentEventMessage
  | ComponentMeasureMessage;
export type ComponentToPageMessage =
  | ComponentReadyMessage
  | ComponentDoneMessage
  | ComponentErrorMessage
  | ComponentBoundsMessage
  | ComponentLogMessage
  | ComponentPlaybackMessage
  | ComponentLevelMessage;

/** True if the value is a message of this protocol with a string `type`. */
export function isComponentMessage(value: unknown): value is { protocol: string; type: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { protocol?: unknown }).protocol === COMPONENT_PROTOCOL &&
    typeof (value as { type?: unknown }).type === "string"
  );
}
