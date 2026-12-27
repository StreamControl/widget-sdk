import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { COMPONENT_PROTOCOL } from "../protocol";
import {
  componentSdkModuleSource,
  installComponentSdk,
  type ComponentHostWindow,
} from "../runtime";
import type { ComponentContext } from "../types";

function fakeHost() {
  const sent: Record<string, unknown>[] = [];
  const parent = {
    postMessage: (message: unknown) => sent.push(message as Record<string, unknown>),
  };
  let listener: ((event: { source: unknown; data: unknown }) => void) | null = null;
  const host: ComponentHostWindow = {
    parent,
    document: { baseURI: "https://cdn.test/components/c/v/index.html" },
    addEventListener: (_type, handler) => {
      listener = handler;
    },
  };
  const receive = (data: Record<string, unknown>, source: unknown = parent) =>
    listener?.({ source, data: { protocol: COMPONENT_PROTOCOL, ...data } });
  return { host, sent, receive };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("installComponentSdk", () => {
  it("reports ready and runs an invoke with the context", async () => {
    const { host, sent, receive } = fakeHost();
    const calls: { params: unknown; ctx: ComponentContext }[] = [];
    installComponentSdk(host).defineComponent({
      tip: (params, ctx) => {
        calls.push({ params, ctx });
      },
    });

    receive({
      type: "init",
      fields: { duration: 9 },
      size: { width: 1080, height: 1920 },
      audio: false,
    });
    receive({ type: "invoke", method: "tip", params: { viewer: "a" }, runId: "r1" });
    await flush();

    expect(sent[0]).toEqual({ type: "ready", protocol: COMPONENT_PROTOCOL });
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ viewer: "a" });
    expect(calls[0].ctx.fields).toEqual({ duration: 9 });
    expect(calls[0].ctx.size).toEqual({ width: 1080, height: 1920 });
    expect(calls[0].ctx.audio).toBe(false);
    expect(calls[0].ctx.asset("sounds/tip.mp3")).toBe(
      "https://cdn.test/components/c/v/sounds/tip.mp3",
    );
    expect(sent).toContainEqual({ type: "done", runId: "r1", protocol: COMPONENT_PROTOCOL });
  });

  it("calls onChange with the settings, again on every change, and reports its errors", () => {
    const { host, sent, receive } = fakeHost();
    const seen: unknown[] = [];
    installComponentSdk(host).defineComponent(
      {},
      {
        onChange: (ctx) => {
          if (ctx.fields.text === "bad") throw new Error("no such font");
          seen.push([ctx.fields.text, ctx.size.width]);
        },
      },
    );
    expect(seen).toEqual([]);

    receive({ type: "init", fields: { text: "a" }, size: { width: 800, height: 200 } });
    receive({ type: "init", fields: { text: "b" }, size: { width: 400, height: 200 } });
    receive({ type: "init", fields: { text: "bad" } });

    expect(seen).toEqual([
      ["a", 800],
      ["b", 400],
    ]);
    expect(sent.at(-1)).toMatchObject({ type: "log", message: "onChange: no such font" });
  });

  it("gives the element's timer to onChange, and null to a component without one", () => {
    const { host, receive } = fakeHost();
    const timers: unknown[] = [];
    installComponentSdk(host).defineComponent(
      {},
      { onChange: (ctx) => void timers.push(ctx.timer) },
    );
    const timer = { mode: "countdown", initialDurationMs: 60_000, isRunning: false };

    receive({ type: "init", fields: {}, timer });
    receive({ type: "init", fields: {} });

    expect(timers).toEqual([timer, null]);
  });

  it("passes a stream event to onEvent with the current settings, and logs its failure", () => {
    const { host, sent, receive } = fakeHost();
    const heard: unknown[] = [];
    installComponentSdk(host).defineComponent(
      {},
      {
        onEvent: (name, data, ctx) => {
          if (data.fail) throw new Error("no audio");
          heard.push([name, data.text, ctx.audio]);
        },
      },
    );

    receive({ type: "init", fields: {}, audio: false });
    receive({ type: "event", name: "tts", data: { text: "hi" } });
    receive({ type: "event", name: "tts", data: { fail: true } });

    expect(heard).toEqual([["tts", "hi", false]]);
    expect(sent.at(-1)).toMatchObject({ type: "log", message: "onEvent: no audio" });
  });

  it("drops a repeated run id and ignores other senders and protocols", async () => {
    const { host, sent, receive } = fakeHost();
    let count = 0;
    installComponentSdk(host).defineComponent({ tip: () => void count++ });

    receive({ type: "invoke", method: "tip", params: {}, runId: "same" });
    receive({ type: "invoke", method: "tip", params: {}, runId: "same" });
    receive({ type: "invoke", method: "tip", params: {}, runId: "other" }, {});
    receive({ type: "invoke", method: "tip", params: {}, runId: "x", protocol: "something-else" });
    await flush();

    expect(count).toBe(1);
    expect(sent.filter((message) => message.type === "done")).toHaveLength(1);
  });

  it("keeps invokes that arrive before defineComponent", async () => {
    const { host, sent, receive } = fakeHost();
    const sdk = installComponentSdk(host);
    let count = 0;

    receive({ type: "invoke", method: "tip", params: {}, runId: "early" });
    sdk.defineComponent({ tip: () => void count++ });
    await flush();

    expect(count).toBe(1);
    expect(sent.map((message) => message.type)).toEqual(["ready", "done"]);
  });

  it("reports an unknown method and a thrown error", async () => {
    const { host, sent, receive } = fakeHost();
    installComponentSdk(host).defineComponent({
      fail: () => {
        throw new Error("boom");
      },
    });

    receive({ type: "invoke", method: "missing", params: {}, runId: "r1" });
    receive({ type: "invoke", method: "fail", params: {}, runId: "r2" });
    await flush();

    expect(sent).toContainEqual({
      type: "error",
      runId: "r1",
      message: "Unknown method: missing",
      protocol: COMPONENT_PROTOCOL,
    });
    expect(sent).toContainEqual({
      type: "error",
      runId: "r2",
      message: "boom",
      protocol: COMPONENT_PROTOCOL,
    });
  });

  it("refuses a second defineComponent", () => {
    const sdk = installComponentSdk(fakeHost().host);
    sdk.defineComponent({});

    expect(() => sdk.defineComponent({})).toThrow("defineComponent was already called");
  });

  it("reports playback of a stream event to the page and drops a report it cannot use", () => {
    const { host, sent, receive } = fakeHost();
    let ctx: ComponentContext | null = null;
    installComponentSdk(host).defineComponent(
      {},
      {
        onEvent: (_name, _data, context) => {
          ctx = context;
        },
      },
    );
    receive({ type: "init", fields: {}, size: { width: 1920, height: 1080 }, audio: true });
    receive({ type: "event", name: "tts", data: { id: "m1" } });

    ctx!.reportPlayback({ event: "tts", id: "m1", state: "started", durationMs: 2345.6 });
    ctx!.reportPlayback({ event: "tts", id: "m1", state: "ended" });
    ctx!.reportPlayback({ event: "tts", id: "", state: "ended" });
    ctx!.reportPlayback({ event: "tts", id: "m1", state: "paused" as "ended" });
    ctx!.reportPlayback({ event: "tts", id: "m1", state: "started", durationMs: Number.NaN });

    const playback = sent.filter((message) => message.type === "playback");
    expect(playback).toEqual([
      {
        type: "playback",
        event: "tts",
        id: "m1",
        state: "started",
        durationMs: 2346,
        protocol: COMPONENT_PROTOCOL,
      },
      { type: "playback", event: "tts", id: "m1", state: "ended", protocol: COMPONENT_PROTOCOL },
      { type: "playback", event: "tts", id: "m1", state: "started", protocol: COMPONENT_PROTOCOL },
    ]);
  });

  describe("meterAudio", () => {
    // Every analyser reads a block of samples at `level`.
    let level = 0;
    class FakeContext {
      state = "running";
      destination = {};
      createMediaElementSource() {
        return { connect: () => undefined, disconnect: () => undefined };
      }
      createGain() {
        return {
          connect: () => undefined,
          channelCount: 2,
          channelCountMode: "max",
          channelInterpretation: "speakers",
        };
      }
      // Like Chromium's: its channel settings are fixed, and changing them throws.
      createChannelSplitter() {
        const fixed = () => {
          throw new DOMException("fixed by the spec", "InvalidStateError");
        };

        return Object.defineProperties(
          { connect: () => undefined },
          {
            channelCount: { get: () => 2, set: fixed },
            channelCountMode: { get: () => "explicit", set: fixed },
            channelInterpretation: { get: () => "discrete", set: fixed },
          },
        );
      }
      createAnalyser() {
        return {
          fftSize: 0,
          getFloatTimeDomainData: (samples: Float32Array) => samples.fill(level),
        };
      }
      resume() {
        return Promise.resolve();
      }
    }

    const setup = () => {
      const { host, sent, receive } = fakeHost();
      host.AudioContext = FakeContext as unknown as new () => AudioContext;
      let ctx: ComponentContext | null = null;
      installComponentSdk(host).defineComponent(
        {},
        {
          onEvent: (_name, _data, context) => {
            ctx = context;
          },
        },
      );
      receive({ type: "init", fields: {}, size: { width: 1920, height: 1080 }, audio: true });
      receive({ type: "event", name: "tts", data: {} });
      const levels = () => sent.filter((message) => message.type === "level");
      return { ctx: ctx!, levels };
    };

    const audio = (crossOrigin: string | null) =>
      Object.assign(new EventTarget(), { crossOrigin }) as unknown as HTMLMediaElement;

    afterEach(() => {
      vi.useRealTimers();
      level = 0;
    });

    it("sends the level of a CORS element while it plays, then zeros once", () => {
      vi.useFakeTimers();
      const { ctx, levels } = setup();
      const element = audio("anonymous");
      ctx.meterAudio(element, "tts");

      level = 0.5;
      vi.advanceTimersByTime(50);
      expect(levels()).toEqual([
        { type: "level", event: "tts", peak: [0.5, 0.5], rms: [0.5, 0.5], protocol: COMPONENT_PROTOCOL },
      ]);

      level = 0;
      vi.advanceTimersByTime(150);
      expect(levels()).toHaveLength(2);
      expect(levels()[1]).toMatchObject({ peak: [0, 0], rms: [0, 0] });

      element.dispatchEvent(new Event("ended"));
      vi.advanceTimersByTime(200);
      expect(levels()).toHaveLength(2);
    });

    it("leaves an element loaded without CORS alone", () => {
      vi.useFakeTimers();
      const { ctx, levels } = setup();
      ctx.meterAudio(audio(null), "tts");
      level = 0.5;
      vi.advanceTimersByTime(200);
      expect(levels()).toEqual([]);
    });
  });

  it("queues tasks up to the concurrency of their key", async () => {
    const { host, receive } = fakeHost();
    let ctx: ComponentContext | null = null;
    installComponentSdk(host).defineComponent({
      capture: (_params, context) => void (ctx = context),
    });
    receive({ type: "invoke", method: "capture", params: {}, runId: "r" });
    await flush();

    const releases: (() => void)[] = [];
    let running = 0;
    let peak = 0;
    const task = () =>
      new Promise<void>((resolve) => {
        running++;
        peak = Math.max(peak, running);
        releases.push(() => {
          running--;
          resolve();
        });
      });
    const done = [1, 2, 3, 4, 5].map(() => ctx!.queue(task, { key: "tips", concurrency: 3 }));
    await flush();

    expect(running).toBe(3);
    while (releases.length > 0) {
      releases.shift()!();
      await flush();
    }

    await Promise.all(done);
    expect(peak).toBe(3);
  });
});

describe("componentSdkModuleSource", () => {
  it("serves a self-contained runtime", async () => {
    const source = componentSdkModuleSource();
    const start = source.indexOf("(") + 1;
    const end = source.indexOf(")(window);");
    // Evaluates the function text alone: it fails if the runtime uses anything outside its body.
    const install = new Function(
      `return (${source.slice(start, end)});`,
    )() as typeof installComponentSdk;
    const { host, sent, receive } = fakeHost();
    let ran = false;

    install(host).defineComponent({ tip: () => void (ran = true) });
    receive({ type: "invoke", method: "tip", params: {}, runId: "r" });
    await flush();

    expect(source).toContain("export const defineComponent = sdk.defineComponent;");
    expect(ran).toBe(true);
    expect(sent.map((message) => message.type)).toEqual(["ready", "done"]);
  });
});
