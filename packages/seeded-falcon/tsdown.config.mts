import { defineConfig } from "tsdown"

type SourceMap = { sources: string[]; sourcesContent?: (string | null)[] }
type BundleOutput = { type: string; fileName: string; source?: string | Uint8Array }

// the generated module is the WebAssembly as base64: keep it out of the maps, so it ships once
const omitWasmFromSourceMaps = {
  name: "omit-wasm-from-source-maps",
  generateBundle(_: unknown, bundle: Record<string, BundleOutput>) {
    for (const output of Object.values(bundle)) {
      if (output.type !== "asset" || !output.fileName.endsWith(".map")) continue
      if (typeof output.source !== "string") continue
      const map: SourceMap = JSON.parse(output.source)
      const index = map.sources.findIndex((source) => source.endsWith("/wasm.gen.ts"))
      if (index === -1 || !map.sourcesContent) continue
      map.sourcesContent[index] = null
      output.source = JSON.stringify(map)
    }
  },
}

export default defineConfig({
  entry: ["src/index.ts", "src/index.native.ts"],
  format: ["cjs", "esm"],
  dts: true,
  sourcemap: true,
  target: "es2022",
  plugins: [omitWasmFromSourceMaps],
  outExtensions: ({ format }) =>
    format === "cjs" ? { js: ".js", dts: ".d.ts" } : { js: ".mjs", dts: ".d.mts" },
})
