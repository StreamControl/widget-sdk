import { defineConfig } from "vite-plus";

const generated = ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/package-lock.json"];

export default defineConfig({
  // Used when this repository stands alone; inside the StreamControl monorepo its root config lints
  // and formats these files with the same rules.
  lint: {
    plugins: ["typescript", "unicorn", "oxc"],
    jsPlugins: [{ name: "@stylistic", specifier: "@stylistic/eslint-plugin" }],
    env: { browser: true, node: true },
    ignorePatterns: generated,
    options: { typeAware: false, typeCheck: false },
    rules: {
      "@stylistic/padding-line-between-statements": [
        "error",
        { blankLine: "always", prev: "multiline-block-like", next: "*" },
      ],
    },
  },
  fmt: {
    singleQuote: false,
    jsxSingleQuote: false,
    semi: true,
    tabWidth: 2,
    printWidth: 100,
    trailingComma: "all",
    endOfLine: "lf",
    proseWrap: "preserve",
    sortImports: true,
    sortPackageJson: false,
    ignorePatterns: generated,
  },
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.ts"],
  },
  // The published package: the library and the server helper, with their declarations. The runtime a
  // widget's frame loads (dist/component-sdk.js) is written from the library by scripts/write-runtime.mjs.
  pack: {
    entry: ["src/index.ts", "src/server.ts"],
    format: "esm",
    platform: "node",
    target: "es2017",
    // .js and .d.ts: the package is "type": "module".
    fixedExtension: false,
    dts: true,
    clean: true,
  },
});
