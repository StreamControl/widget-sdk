// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import manifest from "../../guide-example/manifest.json";
import { COMPONENT_PROTOCOL } from "../protocol";
import { type ComponentHostWindow, installComponentSdk } from "../runtime";

const sdk = vi.hoisted(() => ({ defineComponent: vi.fn() }));
vi.mock("@streamcontrol/component-sdk", () => sdk);

const defaults = Object.fromEntries(
  Object.entries(manifest.fields).flatMap(([name, field]) =>
    "default" in field ? [[name, field.default]] : [],
  ),
);

/** The guide's example as an agent gets it, running on the real SDK runtime. */
async function runExample() {
  document.body.innerHTML = '<div id="card"></div>';
  const messages: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => messages.push(message) };
  let listener: ((event: { source: unknown; data: unknown }) => void) | null = null;
  const host = {
    parent,
    document: { baseURI: "https://cdn.test/components/c/v/index.html" },
    addEventListener: (_type: string, handler: typeof listener) => {
      listener = handler;
    },
  } as unknown as ComponentHostWindow;
  sdk.defineComponent.mockImplementation(installComponentSdk(host).defineComponent);
  vi.resetModules();
  await import("../../guide-example/main.js");
  const send = (data: Record<string, unknown>) =>
    listener?.({ source: parent, data: { protocol: COMPONENT_PROTOCOL, ...data } });

  return { card: document.getElementById("card")!, messages, send };
}

describe("the guide's example", () => {
  beforeEach(() => void vi.useFakeTimers());

  it("takes its look from the settings and greets viewers one after another", async () => {
    const { card, messages, send } = await runExample();
    send({ type: "init", fields: defaults, size: { width: 800, height: 200 }, audio: true });
    expect(card.style.fontSize).toBe("50px");
    expect(card.style.color).toBe("rgb(255, 255, 255)");

    send({ type: "invoke", method: "greet", params: { viewer: "<b>Ann</b>" }, runId: "1" });
    send({ type: "invoke", method: "greet", params: { viewer: "Bob" }, runId: "2" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(card.textContent).toBe("Welcome, <b>Ann</b>!");
    expect(card.children).toHaveLength(0);
    expect(card.classList.contains("visible")).toBe(true);

    await vi.advanceTimersByTimeAsync(5000);
    expect(card.textContent).toBe("Welcome, Bob!");
    expect(messages).toContainEqual(expect.objectContaining({ type: "done", runId: "1" }));
    await vi.advanceTimersByTimeAsync(6000);
    expect(card.classList.contains("visible")).toBe(false);
    expect(messages.filter((message) => message.type === "error")).toEqual([]);
  });
});
