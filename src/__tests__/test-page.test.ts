// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import manifest from "../../guide-example/manifest.json";
import { COMPONENT_PROTOCOL } from "../protocol";
import { type ComponentTest, componentTestPageSource, runComponentTestPage } from "../test-page";

const SDK = "https://app.test/overlays/obs/widget-sdk.js";
const files: Record<string, string> = {
  "manifest.json": JSON.stringify({ ...manifest, network: ["irc-ws.chat.twitch.tv"] }),
  "index.html":
    '<!doctype html><html><head></head><body><script type="module" src="main.js"></script></body></html>',
};

function open(search: string) {
  window.history.replaceState(null, "", `/component/component-test.html${search}`);
  document.documentElement.removeAttribute("data-state");
  document.body.innerHTML =
    '<div id="sizes"></div><div id="methods"></div><div id="stage"></div><div id="log"></div>';
  runComponentTestPage({
    sdkUrl: SDK,
    specifiers: ["@streamcontrol/widget-sdk", "@streamcontrol/component-sdk"],
    protocol: COMPONENT_PROTOCOL,
    setup: ["/* bridge */"],
  });
  return (window as unknown as { componentTest: ComponentTest }).componentTest;
}

async function frameOf() {
  const frame = await vi.waitFor(() => {
    const found = document.querySelector("iframe");
    if (!found) throw new Error("no frame yet");
    return found;
  });
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(((message: never) => {
    sent.push(message);
  }) as never);
  const reply = (data: Record<string, unknown>) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        data: { protocol: COMPONENT_PROTOCOL, ...data },
      }),
    );
  return { frame, sent, reply };
}

describe("the component test page", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) => {
      const text = files[new URL(url).pathname.replace("/component/", "")];
      return new Response(text ?? null, { status: text ? 200 : 404 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs the folder's component with default settings and the call from the address", async () => {
    const test = open("?call=greet&param.viewer=Ann&field.seconds=2&size=400x100");
    const { frame, sent, reply } = await frameOf();
    reply({ type: "ready" });

    expect(sent[0]).toMatchObject({
      type: "init",
      fields: { text: "Welcome, {viewer}!", seconds: 2, color: "#ffffff" },
      size: { width: 400, height: 100 },
      audio: true,
    });
    expect(sent[0].fields).not.toHaveProperty("example");
    expect(sent[1]).toMatchObject({ type: "invoke", method: "greet", params: { viewer: "Ann" } });
    expect(frame.style.width).toBe("400px");
    expect(document.documentElement.dataset.state).toBe("ready");

    reply({ type: "log", level: "error", message: "Boom" });
    reply({ type: "done", runId: sent[1].runId });
    expect(test.log).toEqual(["ready", 'call greet {"viewer":"Ann"}', "error Boom", "done greet"]);
  });

  it("applies the policy of the OBS page with the manifest's domains", async () => {
    open("");
    const { frame } = await frameOf();
    const policy = new DOMParser()
      .parseFromString(frame.srcdoc, "text/html")
      .querySelector("meta")!;

    expect(policy.content).toContain("default-src 'none'");
    expect(policy.content).toContain(`script-src http://localhost:3000/component/ ${SDK} 'nonce-`);
    expect(policy.content).toContain(
      "connect-src http://localhost:3000/component/ https://irc-ws.chat.twitch.tv wss://irc-ws.chat.twitch.tv",
    );
    // The old name keeps working for widgets written before the rename.
    expect(frame.srcdoc).toContain(
      `{"imports":{"@streamcontrol/widget-sdk":"${SDK}","@streamcontrol/component-sdk":"${SDK}"}}`,
    );
  });

  it("lets a script call methods with sample values, change settings and see failures", async () => {
    const test = open("");
    const { sent, reply } = await frameOf();
    reply({ type: "ready" });

    const finished = test.call("greet");
    expect(sent.at(-1)).toMatchObject({ method: "greet", params: { viewer: "Viewer" } });
    reply({ type: "error", runId: sent.at(-1)!.runId, message: "No card" });
    await finished;
    expect(test.log.at(-1)).toBe("error greet: No card");

    test.setFields({ text: "Hi" });
    expect(sent.at(-1)).toMatchObject({ type: "init", fields: { text: "Hi", seconds: 5 } });
  });

  it("explains a missing manifest", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const test = open("");
    await vi.waitFor(() => expect(document.documentElement.dataset.state).toBe("failed"));
    expect(test.log[0]).toContain("manifest.json: HTTP 404");
    expect(test.log[0]).toContain("local web server");
  });

  it("is one self-contained page, and refuses an address that could break out of it", () => {
    const page = componentTestPageSource(SDK)!;
    expect(page).toContain(SDK);
    expect(page.match(/<\/script/g)).toHaveLength(1);
    expect(componentTestPageSource("https://a.test/</script>")).toBeNull();
    expect(componentTestPageSource("https://a.test/'; script-src *")).toBeNull();
  });
});
