// @vitest-environment jsdom
import { createHash } from "node:crypto";

import { describe, expect, it } from "vite-plus/test";

import { buildComponentCsp, buildComponentDocument, COMPONENT_ERROR_BRIDGE } from "../frame";

const options = {
  filesBaseUrl: "https://cdn.test/components/c/v/",
  sdkUrl: "https://app.test/component-sdk.js",
  network: ["api.example.com"],
};

const entry = `<!doctype html><html><head><title>Tip</title></head>
<body><div id="root"></div><script type="module" src="main.js"></script></body></html>`;

const sha256 = (text: string) => createHash("sha256").update(text).digest("base64");

describe("buildComponentCsp", () => {
  it("allows scripts only from the component's files and the SDK, and requests only to its domains", () => {
    const csp = buildComponentCsp(options, ["A", "B"]);

    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(
      "script-src https://cdn.test/components/c/v/ https://app.test/component-sdk.js 'sha256-A' 'sha256-B'",
    );
    expect(csp).toContain(
      "connect-src https://cdn.test/components/c/v/ https://api.example.com wss://api.example.com",
    );
    expect(csp).toContain("form-action 'none'");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("lets the platform's media origins play and load, and drops one that could add a directive", () => {
    const csp = buildComponentCsp(
      { ...options, mediaOrigins: ["https://api.widgets.test", "https://x.test; script-src *"] },
      [],
    );

    expect(csp).toContain(
      "media-src https://cdn.test/components/c/v/ https://api.widgets.test data: blob:",
    );
    expect(csp).toContain("connect-src https://cdn.test/components/c/v/ https://api.widgets.test ");
    expect(csp).not.toContain("x.test");
  });

  it("leaves out a domain that could add a directive", () => {
    const csp = buildComponentCsp({ ...options, network: ["evil.com; script-src *"] }, []);

    expect(csp).not.toContain("evil.com");
  });
});

describe("buildComponentDocument", () => {
  it("puts the policy, the base, the error bridge and the import map first in the head", async () => {
    const html = await buildComponentDocument(entry, options);
    const document = new DOMParser().parseFromString(html!, "text/html");
    const [policy, base, bridge, map] = Array.from(document.head.children);

    expect(html!.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(policy.getAttribute("http-equiv")).toBe("Content-Security-Policy");
    expect(base.getAttribute("href")).toBe(options.filesBaseUrl);
    expect(bridge.textContent).toBe(COMPONENT_ERROR_BRIDGE);
    expect(map.getAttribute("type")).toBe("importmap");
    expect(JSON.parse(map.textContent!)).toEqual({
      // The old name keeps working for widgets written before the rename.
      imports: {
        "@streamcontrol/widget-sdk": options.sdkUrl,
        "@streamcontrol/component-sdk": options.sdkUrl,
      },
    });
    expect(document.querySelector('script[type="module"]')?.getAttribute("src")).toBe("main.js");
  });

  it("allows exactly the bridge and the import map among inline scripts", async () => {
    const html = await buildComponentDocument(entry, options);
    const document = new DOMParser().parseFromString(html!, "text/html");
    const map = document.querySelector('script[type="importmap"]')!.textContent!;
    const csp = document.querySelector("meta")!.getAttribute("content")!;

    expect(csp).toContain(`'sha256-${sha256(map)}'`);
    expect(csp).toContain(`'sha256-${sha256(COMPONENT_ERROR_BRIDGE)}'`);
    expect(csp.match(/'sha256-/g)).toHaveLength(2);
  });

  it("refuses a files URL that is not plain http(s)", async () => {
    expect(
      await buildComponentDocument(entry, { ...options, filesBaseUrl: "javascript:alert(1)" }),
    ).toBeNull();
    expect(
      await buildComponentDocument(entry, { ...options, filesBaseUrl: "https://cdn.test/a b;" }),
    ).toBeNull();
  });
});

describe("COMPONENT_ERROR_BRIDGE", () => {
  it("forwards errors, failed loads, rejections and console output to the page", () => {
    const sent: { level: string; message: string }[] = [];
    const listeners: Record<string, (event: Record<string, unknown>) => void> = {};
    const window = {};
    const fakeConsole: Record<string, (...args: unknown[]) => void> = {
      error: () => {},
      warn: () => {},
    };
    const run = new Function(
      "addEventListener",
      "parent",
      "console",
      "window",
      COMPONENT_ERROR_BRIDGE,
    );
    run(
      (type: string, listener: (event: Record<string, unknown>) => void) =>
        (listeners[type] = listener),
      { postMessage: (message: { level: string; message: string }) => sent.push(message) },
      fakeConsole,
      window,
    );

    listeners.error({ target: window, message: "boom", filename: "main.js", lineno: 3 });
    listeners.error({ target: { src: "https://cdn.test/missing.js" } });
    listeners.unhandledrejection({ reason: new Error("lost") });
    listeners.securitypolicyviolation({
      blockedURI: "https://evil.test",
      effectiveDirective: "connect-src",
    });
    fakeConsole.warn("careful", { a: 1 });

    expect(sent).toEqual([
      expect.objectContaining({ level: "error", message: "boom (main.js:3)" }),
      expect.objectContaining({
        level: "error",
        message: "Failed to load https://cdn.test/missing.js",
      }),
      expect.objectContaining({ level: "error", message: "Unhandled rejection: lost" }),
      expect.objectContaining({
        level: "error",
        message: "Blocked by the content policy: https://evil.test (connect-src)",
      }),
      expect.objectContaining({ level: "warn", message: 'careful {"a":1}', type: "log" }),
    ]);
  });
});
