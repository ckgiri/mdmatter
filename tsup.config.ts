import { defineConfig, type Options } from "tsup";
import type { Plugin } from "esbuild";

// "mdmatter/fs" imports the main entry as the package itself, so both entries
// share one copy of the code (and of MdmatterError) at run time.
const mainAsPackage: Plugin = {
  name: "main-as-package",
  setup(build) {
    build.onResolve({ filter: /^\.\/index\.js$/ }, () => ({ path: "mdmatter", external: true }));
  },
};

const shared: Options = {
  dts: true,
  target: "es2022",
  clean: false,
};

export default defineConfig([
  { ...shared, entry: { index: "src/index.ts" }, format: ["esm"], platform: "neutral" },
  {
    ...shared,
    entry: { index: "src/index.ts" },
    format: ["cjs"],
    platform: "neutral",
    // require("mdmatter") returns the matter function itself, as with gray-matter,
    // with the named exports (and "default") as its properties.
    footer: { js: "module.exports = Object.assign(module.exports.default, module.exports);" },
  },
  { ...shared, entry: { fs: "src/fs.ts" }, format: ["esm", "cjs"], platform: "node", esbuildPlugins: [mainAsPackage] },
]);
