import { COMPONENT_ERROR_BRIDGE, SDK_SPECIFIERS } from "./frame";
import { COMPONENT_PROTOCOL } from "./protocol";

/** The name the page is saved under next to a widget's files. */
export const WIDGET_TEST_PAGE_NAME = "widget-test.html";
/** The page's name before the rename. */
export const COMPONENT_TEST_PAGE_NAME = "component-test.html";

export interface ComponentTestPageOptions {
  /** The absolute URL of the SDK module; the page runs on the author's computer. */
  sdkUrl: string;
  /** The names the component may import the SDK by. */
  specifiers: readonly string[];
  protocol: string;
  /** Scripts that run in the component before its own. */
  setup: readonly string[];
}

/** What the page offers to a script that drives it, as `window.componentTest`. */
export interface ComponentTest {
  /** Everything that happened, oldest first: `ready`, `done greet`, `error ...`, `warn ...`. */
  log: string[];
  /** Calls a method; parameters left out get sample values. Resolves when the method is done. */
  call(method: string, params?: Record<string, unknown>): Promise<void>;
  /** Changes settings, as the streamer would. */
  setFields(fields: Record<string, unknown>): void;
  setSize(width: number, height: number): void;
}

/**
 * The script of the test page: it runs the component in the page's folder on the real SDK, with default
 * settings and a button per method. Unlike the OBS page it does not sandbox the component, because
 * browsers do not let a sandboxed frame load files from `localhost`; {@link TEST_LIMITS} takes away what
 * the sandbox would.
 *
 * Keep this function self-contained, like `installComponentSdk`: {@link componentTestPageSource} puts its
 * source text into the page.
 */
export function runComponentTestPage(options: ComponentTestPageOptions): void {
  interface Param {
    type?: string;
    bind?: string;
  }
  interface Field {
    type: string;
    default?: unknown;
    fields?: Record<string, Field>;
  }
  interface Manifest {
    placement?: string;
    entry: string;
    network?: string[];
    methods?: Record<string, { params?: Record<string, Param> }>;
    fields?: Record<string, Field>;
  }

  const query = new URLSearchParams(location.search);
  const folder = new URL(".", location.href).href;
  const root = document.documentElement;
  const log: string[] = [];
  const running: Record<string, { method: string; resolve: () => void }> = {};
  const waiting: (() => void)[] = [];
  let runs = 0;
  let isReady = false;
  let manifest: Manifest = { entry: "index.html" };
  let fields: Record<string, unknown> = {};
  let size = { width: 800, height: 200 };
  let frame: HTMLIFrameElement | null = null;

  const write = (text: string) => {
    log.push(text);
    const line = document.createElement("div");
    line.textContent = text;
    if (/^(error|warn)/.test(text)) line.className = "problem";
    document.getElementById("log")?.append(line);
  };

  const fail = (text: string) => {
    write("error " + text);
    root.dataset.state = "failed";
  };

  const send = (message: Record<string, unknown>) => {
    const target = frame ? frame.contentWindow : null;
    if (target) target.postMessage(Object.assign({ protocol: options.protocol }, message), "*");
  };

  const sendSettings = () => {
    if (isReady)
      send({ type: "init", fields: fields, size: size, audio: query.get("audio") !== "0" });
  };

  // "5" is a number for a number field and text for a text one; a list comes as JSON.
  const parse = (text: string, type: string | undefined): unknown => {
    if (type === "number") return Number(text);
    if (type === "boolean") return text === "true" || text === "1";
    if (type === "list") return JSON.parse(text) as unknown;
    return text;
  };

  const withDefaults = (shape: Record<string, Field> | undefined, own: Record<string, unknown>) => {
    const values: Record<string, unknown> = {};
    Object.entries(shape || {}).forEach(([name, field]) => {
      if (field.type === "button") return;
      const value = own[name] !== undefined ? own[name] : field.default;
      if (field.type === "list")
        values[name] = (Array.isArray(value) ? (value as Record<string, unknown>[]) : []).map(
          (item) => withDefaults(field.fields, item),
        );
      else if (value !== undefined) values[name] = value;
    });
    return values;
  };

  const sample = (param: Param): unknown => {
    if (param.bind === "viewer.name") return "Viewer";
    if (param.bind === "viewer.input") return "Hello!";
    if (param.bind === "streamer.name") return "Streamer";
    if (param.bind === "reward.cost") return 100;
    return param.type === "number" ? 1 : param.type === "boolean" ? true : "Text";
  };

  const call = (method: string, own?: Record<string, unknown>) =>
    new Promise<void>((resolve) => {
      const params: Record<string, unknown> = {};
      const definition = (manifest.methods || {})[method];
      if (!definition) write("warn " + method + " is not in manifest.json");
      Object.entries((definition && definition.params) || {}).forEach(([name, param]) => {
        params[name] = sample(param);
      });
      Object.assign(params, own);
      runs += 1;
      const runId = String(runs);
      running[runId] = { method: method, resolve: resolve };
      const start = () => {
        write("call " + method + " " + JSON.stringify(params));
        send({ type: "invoke", method: method, params: params, runId: runId });
      };

      if (isReady) start();
      else waiting.push(start);
    });

  const applySize = () => {
    if (frame) {
      frame.style.width = size.width + "px";
      frame.style.height = size.height + "px";
    }

    sendSettings();
  };

  // The policy of the OBS page, so that what it blocks is blocked here too.
  const buildDocument = (html: string) => {
    const page = new DOMParser().parseFromString(html, "text/html");
    const nonce = Math.random().toString(36).slice(2);
    const connect = [folder].concat(
      ...(manifest.network || []).map((domain) => ["https://" + domain, "wss://" + domain]),
    );
    const policy = page.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = [
      "default-src 'none'",
      "script-src " + folder + " " + options.sdkUrl + " 'nonce-" + nonce + "'",
      "style-src " + folder + " 'unsafe-inline'",
      "img-src " + folder + " data: blob:",
      "media-src " + folder + " data: blob:",
      "font-src " + folder + " data:",
      "connect-src " + connect.join(" "),
      "base-uri " + folder,
      "form-action 'none'",
    ].join("; ");
    const base = page.createElement("base");
    base.href = folder;
    const scripts = options.setup.map((text) => {
      const script = page.createElement("script");
      script.nonce = nonce;
      script.setAttribute("nonce", nonce);
      script.textContent = text;
      return script;
    });
    const map = page.createElement("script");
    map.type = "importmap";
    map.setAttribute("nonce", nonce);
    const imports: Record<string, string> = {};
    options.specifiers.forEach((specifier) => {
      imports[specifier] = options.sdkUrl;
    });
    map.textContent = JSON.stringify({ imports: imports });
    page.head.prepend(policy, base, ...scripts, map);
    return "<!DOCTYPE html>\n" + page.documentElement.outerHTML;
  };

  const addButton = (parent: string, text: string, run: () => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", run);
    document.getElementById(parent)?.append(button);
  };

  const read = async (path: string) => {
    const response = await fetch(new URL(path, folder).href, { cache: "no-store" });
    if (!response.ok) throw new Error(path + ": HTTP " + response.status);
    return response.text();
  };

  window.addEventListener("message", (event) => {
    if (!frame || event.source !== frame.contentWindow) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || data.protocol !== options.protocol) return;

    if (data.type === "ready") {
      isReady = true;
      root.dataset.state = "ready";
      write("ready");
      sendSettings();
      waiting.splice(0).forEach((start) => start());
    } else if (data.type === "log") {
      write((data.level === "warn" ? "warn " : "error ") + String(data.message));
    } else if (data.type === "done" || data.type === "error") {
      const run = running[String(data.runId)];
      if (!run) return;
      delete running[String(data.runId)];
      write(
        data.type === "done"
          ? "done " + run.method
          : "error " + run.method + ": " + String(data.message),
      );
      run.resolve();
    }
  });

  const api: ComponentTest = {
    log: log,
    call: call,
    setFields(own) {
      fields = withDefaults(manifest.fields, Object.assign({}, fields, own));
      sendSettings();
    },
    setSize(width, height) {
      size = { width: width, height: height };
      applySize();
    },
  };
  (window as unknown as { componentTest: ComponentTest }).componentTest = api;

  const start = async () => {
    root.dataset.state = "loading";
    if (query.has("clean")) root.classList.add("clean");
    manifest = JSON.parse(await read("manifest.json")) as Manifest;
    const own: Record<string, unknown> = {};
    query.forEach((value, key) => {
      if (!key.startsWith("field.")) return;
      const name = key.slice("field.".length);
      own[name] = parse(value, manifest.fields?.[name]?.type);
    });
    fields = withDefaults(manifest.fields, own);
    const sizes =
      manifest.placement === "background"
        ? ["1920x1080", "1080x1920"]
        : ["800x200", "600x600", "300x800"];
    const [width, height] = (query.get("size") || sizes[0]).split("x").map(Number);
    size = { width: width, height: height };
    sizes.forEach((text) => {
      const [w, h] = text.split("x").map(Number);
      addButton("sizes", text, () => api.setSize(w, h));
    });
    Object.keys(manifest.methods || {}).forEach((method) =>
      addButton("methods", method, () => void call(method)),
    );

    frame = document.createElement("iframe");
    frame.title = "Component";
    frame.srcdoc = buildDocument(await read(manifest.entry));
    document.getElementById("stage")?.append(frame);
    applySize();
    setTimeout(() => {
      if (!isReady)
        fail(
          "The component did not get ready in 5 s. Check that its script loads and calls defineComponent.",
        );
    }, 5000);

    const params: Record<string, unknown> = {};
    const method = query.get("call");
    query.forEach((value, key) => {
      if (!key.startsWith("param.") || !method) return;
      const name = key.slice("param.".length);
      params[name] = parse(value, manifest.methods?.[method]?.params?.[name]?.type);
    });
    if (method) await call(method, params);
  };

  start().catch((reason: unknown) =>
    fail(
      (reason instanceof Error ? reason.message : String(reason)) +
        ". The page must be in the component's folder and opened through a local web server, not as a file.",
    ),
  );
}

/** Takes away what the sandbox of the OBS page and the preview does not give a component. */
export const TEST_LIMITS = [
  '["localStorage", "sessionStorage", "indexedDB", "caches"].forEach(function (name) {',
  "  Object.defineProperty(window, name, {",
  '    get: function () { throw new DOMException("A component has no " + name + " on stream", "SecurityError"); },',
  "  });",
  "});",
  'Object.defineProperty(document, "cookie", {',
  '  get: function () { throw new DOMException("A component has no cookies on stream", "SecurityError"); },',
  "});",
  'window.open = window.alert = window.confirm = window.prompt = function () { console.error("Popups and dialogs do not work in a component"); return null; };',
].join("\n");

/**
 * A page an author saves next to a component's files to try it on their own computer, before or without
 * uploading it: {@link runComponentTestPage} with the SDK of this installation. Null when the URL is not
 * safe to put into a policy.
 */
export function componentTestPageSource(sdkUrl: string): string | null {
  if (!/^https?:\/\/[^\s;,'"<>\\]+$/.test(sdkUrl)) return null;
  const options: ComponentTestPageOptions = {
    sdkUrl,
    specifiers: SDK_SPECIFIERS,
    protocol: COMPONENT_PROTOCOL,
    setup: [COMPONENT_ERROR_BRIDGE, TEST_LIMITS],
  };
  // "</script" inside the JSON would end the page's script.
  const json = JSON.stringify(options).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Widget test</title>
    <style>
      body { margin: 16px; background: #1b1c22; color: #ddd; font: 14px system-ui, sans-serif; }
      button { margin: 0 8px 8px 0; padding: 6px 12px; }
      iframe { display: block; border: 0; background: repeating-conic-gradient(#3a3b44 0 25%, #2e2f37 0 50%) 0 0 / 32px 32px; }
      #log { margin-top: 12px; font-family: monospace; white-space: pre-wrap; }
      .problem { color: #ff8a80; }
      .clean body { margin: 0; background: transparent; }
      .clean iframe { background: none; }
      .clean :is(#sizes, #methods, #log) { display: none; }
    </style>
  </head>
  <body>
    <div id="sizes"></div>
    <div id="methods"></div>
    <div id="stage"></div>
    <div id="log"></div>
    <script>
(${runComponentTestPage.toString()})(${json});
    </script>
  </body>
</html>
`;
}
