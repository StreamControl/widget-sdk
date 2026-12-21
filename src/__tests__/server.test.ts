import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vite-plus/test";

import {
  COMPONENT_SDK_VERSION,
  type LatestComponentSdkOptions,
  bundledComponentSdk,
  latestComponentSdk,
  readTarFile,
} from "../server";

const REGISTRY = "https://registry.test";

/** A tar archive of the files, as `npm pack` writes it; a name over 100 characters gets a pax record. */
function tar(files: Record<string, string>): Uint8Array {
  const blocks: Uint8Array[] = [];
  const header = (name: string, size: number, type: string) => {
    const block = new Uint8Array(512);
    const put = (text: string, at: number) => block.set(new TextEncoder().encode(text), at);
    put(name.slice(0, 100), 0);
    put("0000644\0", 100);
    put(`${size.toString(8).padStart(11, "0")}\0`, 124);
    put(type, 156);
    put("ustar\0" + "00", 257);
    put("        ", 148);
    const sum = block.reduce((total, byte) => total + byte, 0);
    put(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    return block;
  };

  const body = (bytes: Uint8Array) => {
    const padded = new Uint8Array(Math.ceil(bytes.length / 512) * 512);
    padded.set(bytes);
    return padded;
  };

  for (const [name, text] of Object.entries(files)) {
    const bytes = new TextEncoder().encode(text);
    if (name.length > 100) {
      const record = ` path=${name}\n`;
      const pax = new TextEncoder().encode(
        `${record.length + String(record.length + 3).length}${record}`,
      );
      blocks.push(header("PaxHeader", pax.length, "x"), body(pax));
    }

    blocks.push(header(name, bytes.length, "0"), body(bytes));
  }

  blocks.push(new Uint8Array(1024));
  const all = new Uint8Array(blocks.reduce((total, block) => total + block.length, 0));
  let offset = 0;
  for (const block of blocks) {
    all.set(block, offset);
    offset += block.length;
  }

  return all;
}

interface Release {
  runtime?: string;
  deprecated?: string;
  integrity?: string;
  tarball?: string;
}

/** A fake registry with the releases, counting what is asked of it. */
function registry(releases: Record<string, Release>) {
  const tarballs = new Map<string, Uint8Array>();
  const versions: Record<string, unknown> = {};
  for (const [version, release] of Object.entries(releases)) {
    const bytes = gzipSync(
      tar({ "package/dist/component-sdk.js": release.runtime ?? `// runtime ${version}` }),
    );
    const url =
      release.tarball ?? `${REGISTRY}/@streamcontrol/component-sdk/-/component-sdk-${version}.tgz`;
    tarballs.set(url, bytes);
    versions[version] = {
      ...(release.deprecated ? { deprecated: release.deprecated } : {}),
      dist: {
        tarball: url,
        integrity:
          release.integrity ?? `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
      },
    };
  }

  const fetch = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url === `${REGISTRY}/@streamcontrol%2fcomponent-sdk`)
      return new Response(JSON.stringify({ versions }), { status: 200 });
    const bytes = tarballs.get(url);
    return bytes
      ? new Response(Buffer.from(bytes), { status: 200 })
      : new Response("", { status: 404 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch };
}

function latest(fake: ReturnType<typeof registry>, options: LatestComponentSdkOptions = {}) {
  return latestComponentSdk({ registry: REGISTRY, fetch: fake.fetch, ...options });
}

const [major, minor] = COMPONENT_SDK_VERSION.split(".").map(Number);
const newer = `${major}.${minor + 1}.0`;
const newest = `${major}.${minor + 2}.0`;

describe("latestComponentSdk", () => {
  it("serves its own copy while nothing newer of its major is published", async () => {
    const fake = registry({ [COMPONENT_SDK_VERSION]: {}, [`${major + 1}.0.0`]: {} });

    await expect(latest(fake)()).resolves.toEqual(bundledComponentSdk());
  });

  it("serves the newest release of its major, from the package's runtime file", async () => {
    const fake = registry({
      [newer]: {},
      [newest]: { runtime: "export const defineComponent = () => {};" },
      [`${major}.${minor + 3}.0-beta.1`]: {},
      [`${major + 1}.0.0`]: {},
    });

    await expect(latest(fake)()).resolves.toEqual({
      version: newest,
      source: "export const defineComponent = () => {};",
    });
  });

  it("leaves out a deprecated release", async () => {
    const fake = registry({ [newer]: {}, [newest]: { deprecated: "broke the chat widget" } });

    await expect(latest(fake)()).resolves.toMatchObject({ version: newer });
  });

  it("refuses a tarball that does not match its integrity, and serves what it had", async () => {
    const onError = vi.fn();
    const fake = registry({ [newer]: { integrity: "sha512-AAAA" } });

    await expect(latest(fake, { onError })()).resolves.toEqual(bundledComponentSdk());
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: `${newer}'s tarball does not match its integrity` }),
    );
  });

  it("refuses a tarball outside the registry", async () => {
    const onError = vi.fn();
    const fake = registry({ [newer]: { tarball: "https://elsewhere.test/sdk.tgz" } });

    await expect(latest(fake, { onError })()).resolves.toEqual(bundledComponentSdk());
    expect(onError).toHaveBeenCalledOnce();
  });

  it("answers from memory between looks and keeps the last release when the registry fails", async () => {
    let time = 0;
    const onError = vi.fn();
    const fake = registry({ [newer]: {} });
    const sdk = latest(fake, { now: () => time, refreshMs: 1000, retryMs: 100, onError });

    await expect(sdk()).resolves.toMatchObject({ version: newer });
    expect(fake.calls).toHaveBeenCalledTimes(2);

    time = 500;
    await sdk();
    expect(fake.calls).toHaveBeenCalledTimes(2);

    time = 1000;
    fake.calls.mockRejectedValueOnce(new Error("offline"));
    await expect(sdk()).resolves.toMatchObject({ version: newer });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());

    // A new look after retryMs finds the same release and does not download it again.
    time = 1100;
    await sdk();
    await vi.waitFor(() => expect(fake.calls).toHaveBeenCalledTimes(4));
    expect(fake.calls.mock.calls.at(-1)?.[0]).toBe(`${REGISTRY}/@streamcontrol%2fcomponent-sdk`);
  });
});

describe("readTarFile", () => {
  it("finds a file by its ustar name or its pax path", () => {
    const long = `package/${"deep/".repeat(25)}file.js`;
    const archive = tar({ "package/a.js": "a", [long]: "long", "package/b.js": "b".repeat(600) });

    expect(readTarFile(archive, "package/a.js")).toBe("a");
    expect(readTarFile(archive, long)).toBe("long");
    expect(readTarFile(archive, "package/b.js")).toBe("b".repeat(600));
    expect(readTarFile(archive, "package/c.js")).toBeNull();
  });
});
