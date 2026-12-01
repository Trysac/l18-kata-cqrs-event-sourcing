// Replay viewer build (ADR-0018): a static site with relative assets, so it loads from any
// sub-path (GitHub Pages), and a size budget that fails the build above 1.5 MB.
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const BUDGET_BYTES = 1_500_000;
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

function budget(): Plugin {
  return {
    name: "l18-size-budget",
    apply: "build",
    generateBundle(_options, bundle) {
      let total = 0;
      for (const out of Object.values(bundle))
        total +=
          out.type === "chunk"
            ? Buffer.byteLength(out.code)
            : typeof out.source === "string"
              ? Buffer.byteLength(out.source)
              : out.source.byteLength;
      if (total > BUDGET_BYTES)
        this.error(`replay viewer is ${total} bytes, over the ${BUDGET_BYTES}-byte budget`);
    },
  };
}

export default defineConfig({
  root: at("./"),
  base: "./",
  publicDir: false,
  resolve: {
    alias: [
      { find: /^#domain\/(.*)$/, replacement: at("../../packages/domain/src/$1") },
      { find: /^#eventstore\/(.*)$/, replacement: at("../../packages/eventstore/src/$1") },
      { find: /^#projections\/(.*)$/, replacement: at("../../packages/projections/src/$1") },
      { find: /^#application\/(.*)$/, replacement: at("../../packages/application/src/$1") },
    ],
  },
  build: {
    outDir: at("./dist"),
    emptyOutDir: true,
    target: "es2024",
    reportCompressedSize: false,
    // one chunk by design: the seed ships inside it; the budget plugin is the real limit
    chunkSizeWarningLimit: BUDGET_BYTES / 1000,
  },
  server: { fs: { allow: [at("../../")] } },
  preview: { host: "127.0.0.1", port: 21820, strictPort: true },
  plugins: [budget()],
});
