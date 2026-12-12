import path from "node:path"
import react from "@vitejs/plugin-react"
import { defaultClientConditions } from "vite"
import svgr from "vite-plugin-svgr"
import { configDefaults, defineConfig } from "vitest/config"

import { workspaceResolve } from "../../vitest.shared.mts"

export default defineConfig({
  plugins: [
    react(),
    svgr({
      include: "**/*.svg",
      svgrOptions: { exportType: "named", namedExport: "ReactComponent" },
    }),
  ],
  resolve: {
    conditions: [...workspaceResolve.conditions, ...defaultClientConditions],
    alias: {
      "rxjs/internal/": "rxjs/dist/cjs/internal/",
      "@core": path.resolve(import.meta.dirname, "src/core"),
      "@ui": path.resolve(import.meta.dirname, "src/ui"),
      "@common": path.resolve(import.meta.dirname, "src/common"),
      inject: path.resolve(import.meta.dirname, "src/inject"),
    },
  },
  environments: { ssr: { resolve: workspaceResolve } },
  test: {
    environment: "./tests/vitest-env-jsdom.ts",
    globals: true,
    exclude: [...configDefaults.exclude, "**/.tmp/**"],
    testTimeout: 20_000,
    setupFiles: [
      "fake-indexeddb/auto",
      "./tests/setup.ts",
      "./tests/mocks/index.ts",
      "./tests/core/mocks/index.ts",
    ],
  },
})
