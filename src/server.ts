import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import packageJson from "../package.json";
import { componentSdkModuleSource } from "./runtime";

/**
 * For the server that serves `@streamcontrol/component-sdk` to widget frames: the newest published
 * runtime of this major version, so a release reaches every widget without a deploy. Node only.
 */

/** The npm package the runtime is published in. */
export const COMPONENT_SDK_PACKAGE = "@streamcontrol/component-sdk";
/** This copy's version. */
export const COMPONENT_SDK_VERSION: string = packageJson.version;
/** Where the published package keeps the module a widget's frame loads. */
export const COMPONENT_SDK_RUNTIME_FILE = "dist/component-sdk.js";

/** The module text a widget's frame loads as `@streamcontrol/component-sdk`, and its version. */
export interface ServedComponentSdk {
  version: string;
  source: string;
}

export interface LatestComponentSdkOptions {
  /** Default `https://registry.npmjs.org`. */
  registry?: string;
  /** How long a found version is served before the registry is asked again. Default 5 minutes. */
  refreshMs?: number;
  /** How soon to ask again after the registry failed. Default 1 minute. */
  retryMs?: number;
  /** How long one request may take. Default 5 seconds. */
  timeoutMs?: number;
  /** Told why the registry could not be used; the previous version is served meanwhile. */
  onError?: (error: unknown) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

/** This copy of the runtime, the one that ships with the server. */
export function bundledComponentSdk(): ServedComponentSdk {
  return { version: COMPONENT_SDK_VERSION, source: componentSdkModuleSource() };
}

interface Version {
  text: string;
  parts: [number, number, number];
}

interface PackageVersion {
  deprecated?: string;
  dist?: { tarball?: string; integrity?: string };
}

/**
 * Returns a function that gives the runtime to serve: the newest published release of this copy's
 * major version that is not deprecated, or this copy when it is newer or the registry cannot be
 * reached. The first call waits for the registry (at most `timeoutMs` per request); later calls answer
 * at once and look for a newer release in the background every `refreshMs`.
 *
 * Deprecating a release (`npm deprecate`) takes it out of service: servers go back to the newest one
 * before it at their next look.
 */
export function latestComponentSdk(
  options: LatestComponentSdkOptions = {},
): () => Promise<ServedComponentSdk> {
  const registry = (options.registry ?? "https://registry.npmjs.org").replace(/\/+$/, "");
  const refreshMs = options.refreshMs ?? 5 * 60_000;
  const retryMs = options.retryMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const request = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const bundled = bundledComponentSdk();
  const own = parseVersion(bundled.version);
  if (!own) throw new Error(`Unexpected SDK version ${bundled.version}`);

  let served = bundled;
  let nextLookAt = 0;
  let looking: Promise<void> | null = null;
  let looked = false;

  const get = async (url: string, accept: string) => {
    const response = await request(url, {
      headers: { accept },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response;
  };

  const find = async (): Promise<ServedComponentSdk> => {
    const metadata = (await (
      await get(
        `${registry}/${COMPONENT_SDK_PACKAGE.replace("/", "%2f")}`,
        "application/vnd.npm.install-v1+json",
      )
    ).json()) as { versions?: Record<string, PackageVersion> };
    let newest: { version: Version; data: PackageVersion } | null = null;
    for (const [text, data] of Object.entries(metadata.versions ?? {})) {
      const version = parseVersion(text);
      if (!version || version.parts[0] !== own.parts[0] || data.deprecated) continue;
      if (!newest || compareVersions(version, newest.version) > 0) newest = { version, data };
    }

    if (!newest || compareVersions(newest.version, own) <= 0) return bundled;
    if (served.version === newest.version.text) return served;

    const { tarball, integrity } = newest.data.dist ?? {};
    if (!tarball || !integrity?.startsWith("sha512-"))
      throw new Error(`${newest.version.text} has no tarball with a sha512 integrity`);
    if (new URL(tarball).origin !== new URL(registry).origin)
      throw new Error(`${newest.version.text}'s tarball is not on ${registry}`);

    const bytes = new Uint8Array(
      await (await get(tarball, "application/octet-stream")).arrayBuffer(),
    );
    const digest = createHash("sha512").update(bytes).digest("base64");
    if (`sha512-${digest}` !== integrity)
      throw new Error(`${newest.version.text}'s tarball does not match its integrity`);

    const source = readTarFile(gunzipSync(bytes), `package/${COMPONENT_SDK_RUNTIME_FILE}`);
    if (source === null)
      throw new Error(`${newest.version.text} has no ${COMPONENT_SDK_RUNTIME_FILE}`);
    return { version: newest.version.text, source };
  };

  const look = () => {
    looking ??= find()
      .then(
        (found) => {
          served = found;
          nextLookAt = now() + refreshMs;
        },
        (error: unknown) => {
          nextLookAt = now() + retryMs;
          options.onError?.(error);
        },
      )
      .finally(() => {
        looked = true;
        looking = null;
      });
    return looking;
  };

  return async () => {
    if (!looked) await look();
    else if (now() >= nextLookAt) void look();
    return served;
  };
}

function parseVersion(text: string): Version | null {
  // Releases only: a pre-release (1.2.0-beta.1) is never served.
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  return match ? { text, parts: [Number(match[1]), Number(match[2]), Number(match[3])] } : null;
}

function compareVersions(a: Version, b: Version): number {
  for (let index = 0; index < 3; index++) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index] - b.parts[index];
  }

  return 0;
}

/** The text of one regular file in a tar archive, or null. Reads ustar names and pax `path` records. */
export function readTarFile(tar: Uint8Array, path: string): string | null {
  const decoder = new TextDecoder();
  const text = (bytes: Uint8Array) => decoder.decode(bytes).replace(/\0[\s\S]*$/, "");
  let longName: string | null = null;
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const size = parseInt(text(header.subarray(124, 136)).trim() || "0", 8);
    const type = text(header.subarray(156, 157));
    const prefix = text(header.subarray(345, 500));
    const own = text(header.subarray(0, 100));
    const name = longName ?? (prefix ? `${prefix}/${own}` : own);
    longName = null;
    const body = tar.subarray(offset + 512, offset + 512 + size);
    if (type === "x") {
      longName = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(decoder.decode(body))?.[1] ?? null;
    } else if ((type === "0" || type === "") && name === path) {
      return decoder.decode(body);
    }

    offset += 512 + Math.ceil(size / 512) * 512;
  }

  return null;
}
