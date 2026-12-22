// Writes dist/widget-sdk.js, the module a widget's frame loads as "@streamcontrol/widget-sdk",
// from the built library, then loads it once the way a frame would to prove it runs on its own.
// Run after "vp pack": npm run build does both.
import { readFile, writeFile } from "node:fs/promises";

const { componentSdkModuleSource } = await import("../dist/index.js");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

const source = `// ${packageJson.name} ${packageJson.version} (MIT)\n${componentSdkModuleSource()}`;
const file = new URL("../dist/widget-sdk.js", import.meta.url);
await writeFile(file, source);

// The runtime installs itself on "window" and must use nothing outside its own text.
globalThis.window = {
  parent: { postMessage() {} },
  document: { baseURI: "https://widget.test/index.html" },
  addEventListener() {},
};
const served = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
for (const name of [
  "defineWidget",
  "defineComponent",
  "richTextToHtml",
  "timerMs",
  "formatTimerMs",
]) {
  if (typeof served[name] !== "function") throw new Error(`dist/widget-sdk.js lacks ${name}`);
}

console.log(`Wrote dist/widget-sdk.js (${packageJson.version}, ${source.length} characters)`);
