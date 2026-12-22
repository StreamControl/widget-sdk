import { COMPONENT_PROTOCOL } from "./protocol";

/** Where an app serves the SDK module, on its own origin. */
export const WIDGET_SDK_PATH = "/widget-sdk.js";
/** The address apps served the SDK at before the rename; they keep serving it there. */
export const COMPONENT_SDK_PATH = "/component-sdk.js";
/** The name a widget imports the SDK by. */
export const WIDGET_SDK_SPECIFIER = "@streamcontrol/widget-sdk";
/** The SDK's name before it was renamed: widgets that import it keep working. */
export const COMPONENT_SDK_SPECIFIER = "@streamcontrol/component-sdk";
/** Every name the import map gives the SDK, the current one first. */
export const SDK_SPECIFIERS: readonly string[] = [WIDGET_SDK_SPECIFIER, COMPONENT_SDK_SPECIFIER];

/** The sandbox of a component iframe: scripts only, never `allow-same-origin`. */
export const COMPONENT_FRAME_SANDBOX = "allow-scripts";

// A CSP source must not carry spaces, quotes, commas or semicolons, or it would add directives.
const SAFE_SOURCE = /^https?:\/\/[^\s;,'"]+$/;
// The manifest's network entries, as the API validated them.
const SAFE_DOMAIN = /^[a-z0-9.-]+$/;

// An origin the page adds itself: a scheme, a host and an optional port, nothing that could break the policy.
const SAFE_ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/;

/**
 * A classic script that runs before the component's modules and sends its problems to the page as
 * `log` messages: script and load errors, unhandled rejections, content policy violations and
 * `console.error` / `console.warn`. It works even when a module fails to load, before the SDK exists.
 */
export const COMPONENT_ERROR_BRIDGE = [
  "(function () {",
  `  var protocol = "${COMPONENT_PROTOCOL}";`,
  "  function send(level, message) {",
  '    try { parent.postMessage({ protocol: protocol, type: "log", level: level, message: String(message).slice(0, 2000) }, "*"); } catch (e) {}',
  "  }",
  "  function text(value) {",
  '    if (typeof value === "string") return value;',
  "    try { return JSON.stringify(value); } catch (e) { return String(value); }",
  "  }",
  '  addEventListener("error", function (event) {',
  "    var target = event.target;",
  '    if (target && target !== window && (target.src || target.href)) send("error", "Failed to load " + (target.src || target.href));',
  '    else send("error", (event.message || "Error") + (event.filename ? " (" + event.filename + ":" + event.lineno + ")" : ""));',
  "  }, true);",
  '  addEventListener("unhandledrejection", function (event) {',
  "    var reason = event.reason;",
  '    send("error", "Unhandled rejection: " + (reason && reason.message ? reason.message : text(reason)));',
  "  });",
  '  addEventListener("securitypolicyviolation", function (event) {',
  '    send("error", "Blocked by the content policy: " + event.blockedURI + " (" + event.effectiveDirective + ")");',
  "  });",
  '  ["error", "warn"].forEach(function (level) {',
  "    var original = console[level];",
  "    console[level] = function () {",
  '      send(level, Array.prototype.map.call(arguments, text).join(" "));',
  "      return original.apply(console, arguments);",
  "    };",
  "  });",
  "})();",
].join("\n");

export interface ComponentDocumentOptions {
  /** The component's version folder, ending with `/`. */
  filesBaseUrl: string;
  sdkUrl: string;
  /** Domains from the manifest's `network`. */
  network: readonly string[];
  /**
   * Origins the platform's own media comes from, such as WidgetsApi for TTS audio: the page adds them for
   * a component whose `events` asks for that media.
   */
  mediaOrigins?: readonly string[];
}

/**
 * The Content-Security-Policy of a component's document: scripts only from its own files and the
 * SDK (plus the error bridge and the import map by hash), requests only to its own files and the
 * manifest's domains, and no forms, frames or plugins.
 */
export function buildComponentCsp(
  options: ComponentDocumentOptions,
  scriptHashes: readonly string[],
): string {
  const files = options.filesBaseUrl;
  // The platform's media (TTS audio) is fetched and played like the component's own files.
  const media = [
    files,
    ...(options.mediaOrigins ?? []).filter((origin) => SAFE_ORIGIN.test(origin)),
  ];
  const connect = [
    ...media,
    ...options.network
      .filter((domain) => SAFE_DOMAIN.test(domain))
      .flatMap((domain) => [`https://${domain}`, `wss://${domain}`]),
  ];
  const hashes = scriptHashes.map((hash) => `'sha256-${hash}'`).join(" ");
  return [
    "default-src 'none'",
    `script-src ${files} ${options.sdkUrl} ${hashes}`,
    `style-src ${files} 'unsafe-inline'`,
    `img-src ${files} data: blob:`,
    `media-src ${media.join(" ")} data: blob:`,
    `font-src ${files} data:`,
    `connect-src ${connect.join(" ")}`,
    `base-uri ${files}`,
    "form-action 'none'",
  ].join("; ");
}

/** The base64 SHA-256 of a script's text, as a CSP hash source uses it. */
export async function sha256Base64(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * The `srcdoc` of a component's iframe: its entry page with, first in `<head>`, the CSP, a `<base>`
 * at its version folder (so relative paths load its own files), the error bridge and an import map
 * that resolves the SDK. Null when a URL is not safe to put into the policy.
 */
export async function buildComponentDocument(
  entryHtml: string,
  options: ComponentDocumentOptions,
): Promise<string | null> {
  if (!SAFE_SOURCE.test(options.filesBaseUrl) || !SAFE_SOURCE.test(options.sdkUrl)) return null;

  const importMap = JSON.stringify({
    imports: Object.fromEntries(SDK_SPECIFIERS.map((specifier) => [specifier, options.sdkUrl])),
  });
  const csp = buildComponentCsp(options, [
    await sha256Base64(COMPONENT_ERROR_BRIDGE),
    await sha256Base64(importMap),
  ]);
  const document = new DOMParser().parseFromString(entryHtml, "text/html");

  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = csp;
  const base = document.createElement("base");
  base.href = options.filesBaseUrl;
  const bridge = document.createElement("script");
  bridge.textContent = COMPONENT_ERROR_BRIDGE;
  const map = document.createElement("script");
  map.type = "importmap";
  map.textContent = importMap;
  // The policy must come first: it does not cover what the parser met before it.
  document.head.prepend(policy, base, bridge, map);

  return `<!DOCTYPE html>\n${document.documentElement.outerHTML}`;
}
