import { describe, expect, it, vi } from "vite-plus/test";

import { ComponentFrameHost, SeenRunIds } from "../host";
import { COMPONENT_PROTOCOL } from "../protocol";
import { COMPONENT_SDK_TYPES } from "../sdk-types";
import { componentViewport } from "../viewport";

const settings = { fields: { duration: 6 }, size: { width: 1920, height: 1080 }, audio: true };

describe("ComponentFrameHost", () => {
  it("holds a stream event like a call and sends it after the settings", () => {
    const sent: unknown[] = [];
    const host = new ComponentFrameHost();
    host.attach({ postMessage: (message: unknown) => sent.push(message) });
    host.setSettings(settings);
    host.event("tts", { audioUrl: "https://widgets.test/tts/audio/1" });
    host.receive({ protocol: COMPONENT_PROTOCOL, type: "ready" });

    expect(sent).toEqual([
      { protocol: COMPONENT_PROTOCOL, type: "init", ...settings },
      {
        protocol: COMPONENT_PROTOCOL,
        type: "event",
        name: "tts",
        data: { audioUrl: "https://widgets.test/tts/audio/1" },
      },
    ]);
  });

  it("holds calls until ready, then sends the settings and the calls in order", () => {
    const sent: unknown[] = [];
    const onReady = vi.fn();
    const host = new ComponentFrameHost({ onReady });
    host.attach({ postMessage: (message: unknown) => sent.push(message) });
    host.setSettings(settings);
    host.invoke("tip", { viewer: "a" }, "r1");
    host.invoke("tip", { viewer: "b" }, "r2");

    expect(sent).toEqual([]);
    host.receive({ protocol: COMPONENT_PROTOCOL, type: "ready" });

    expect(sent).toEqual([
      { protocol: COMPONENT_PROTOCOL, type: "init", ...settings },
      {
        protocol: COMPONENT_PROTOCOL,
        type: "invoke",
        method: "tip",
        params: { viewer: "a" },
        runId: "r1",
      },
      {
        protocol: COMPONENT_PROTOCOL,
        type: "invoke",
        method: "tip",
        params: { viewer: "b" },
        runId: "r2",
      },
    ]);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it("recognises only its own iframe and starts unready on a new document", () => {
    const frame = { postMessage: vi.fn() };
    const host = new ComponentFrameHost();
    host.attach(frame);
    host.receive({ protocol: COMPONENT_PROTOCOL, type: "ready" });
    host.attach(frame);
    host.invoke("tip", {}, "r");

    expect(host.isFrom(frame)).toBe(true);
    expect(host.isFrom({})).toBe(false);
    expect(frame.postMessage).not.toHaveBeenCalled();
  });

  it("passes on results, failures and log lines, and ignores other protocols", () => {
    const listener = { onDone: vi.fn(), onError: vi.fn(), onLog: vi.fn() };
    const host = new ComponentFrameHost(listener);

    host.receive({ protocol: COMPONENT_PROTOCOL, type: "done", runId: "a" });
    host.receive({ protocol: COMPONENT_PROTOCOL, type: "error", runId: "r", message: "boom" });
    host.receive({ protocol: COMPONENT_PROTOCOL, type: "log", level: "warn", message: "careful" });
    host.receive({ protocol: "other", type: "error", runId: "x", message: "ignored" });

    expect(listener.onDone).toHaveBeenCalledWith("a");
    expect(listener.onError).toHaveBeenCalledExactlyOnceWith("r", "boom");
    expect(listener.onLog).toHaveBeenCalledWith("warn", "careful");
  });
});

describe("ComponentFrameHost playback", () => {
  it("passes a playback report and drops one it cannot use", () => {
    const listener = { onPlayback: vi.fn() };
    const host = new ComponentFrameHost(listener);
    const send = (message: Record<string, unknown>) =>
      host.receive({ protocol: COMPONENT_PROTOCOL, type: "playback", ...message });

    send({ event: "tts", id: "m1", state: "started", durationMs: 1500.4 });
    send({ event: "tts", id: "m1", state: "ended", durationMs: -1 });
    send({ event: "tts", id: "", state: "ended" });
    send({ event: "", id: "m1", state: "started" });
    send({ event: "tts", id: "m1", state: "paused" });
    send({ event: "tts", id: "x".repeat(201), state: "started" });

    expect(listener.onPlayback.mock.calls).toEqual([
      [{ event: "tts", id: "m1", state: "started", durationMs: 1500 }],
      [{ event: "tts", id: "m1", state: "ended" }],
    ]);
  });
});

describe("ComponentFrameHost level", () => {
  it("passes a level report, clamped, and drops one it cannot use", () => {
    const listener = { onLevel: vi.fn() };
    const host = new ComponentFrameHost(listener);
    const send = (message: Record<string, unknown>) =>
      host.receive({ protocol: COMPONENT_PROTOCOL, type: "level", ...message });

    send({ event: "tts", peak: [0.4, 1.5], rms: [0.2, -1] });
    send({ event: "", peak: [0, 0], rms: [0, 0] });
    send({ event: "tts", peak: [0.4], rms: [0.2, 0.2] });
    send({ event: "tts", peak: [0.4, Number.NaN], rms: [0.2, 0.2] });

    expect(listener.onLevel.mock.calls).toEqual([
      [{ event: "tts", peak: [0.4, 1], rms: [0.2, 0] }],
    ]);
  });
});

describe("SeenRunIds", () => {
  it("passes a run id once and forgets the oldest beyond its capacity", () => {
    const seen = new SeenRunIds(2);

    expect(seen.add("a")).toBe(true);
    expect(seen.add("a")).toBe(false);
    seen.add("b");
    seen.add("c");
    expect(seen.add("a")).toBe(true);
  });
});

describe("componentViewport", () => {
  it("keeps a short side of 1080 design pixels", () => {
    expect(componentViewport({ width: 1920, height: 1080 })).toEqual({
      scale: 1,
      width: 1920,
      height: 1080,
    });
    expect(componentViewport({ width: 1080, height: 1920 })).toEqual({
      scale: 1,
      width: 1080,
      height: 1920,
    });
    expect(componentViewport({ width: 3840, height: 2160 })).toEqual({
      scale: 2,
      width: 1920,
      height: 1080,
    });
    expect(componentViewport({ width: 1280, height: 720 }).width).toBe(1920);
  });
});

describe("COMPONENT_SDK_TYPES", () => {
  it("declares every member a method's context has", () => {
    for (const member of [
      "defineWidget",
      "defineComponent",
      "fields:",
      "size:",
      "audio:",
      "asset(",
      "queue<",
    ]) {
      expect(COMPONENT_SDK_TYPES).toContain(member);
    }
  });
});
