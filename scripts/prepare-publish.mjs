// Points package.json at the build before "npm publish". In the repository the exports name the
// TypeScript source, which the StreamControl apps compile themselves; the published package carries
// dist/ instead. Run after "npm run build", in the release workflow only.
import { access, readFile, writeFile } from "node:fs/promises";

const file = new URL("../package.json", import.meta.url);
const packageJson = JSON.parse(await readFile(file, "utf8"));
packageJson.exports = {
  ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
  "./server": { types: "./dist/server.d.ts", default: "./dist/server.js" },
  "./component-sdk.js": "./dist/component-sdk.js",
  "./package.json": "./package.json",
};
packageJson.types = "./dist/index.d.ts";
for (const target of Object.values(packageJson.exports).flatMap((entry) =>
  typeof entry === "string" ? [entry] : Object.values(entry),
)) {
  await access(new URL(`../${target}`, import.meta.url));
}

await writeFile(file, `${JSON.stringify(packageJson, null, 2)}\n`);
console.log("package.json now points at dist/");
