import { defineConfig } from "vitest/config"

export const workspaceResolve = { conditions: ["@talismn/source"] }

export const packageConfig = defineConfig({
  resolve: workspaceResolve,
  environments: { ssr: { resolve: workspaceResolve } },
  test: {
    environment: "node",
    globals: true,
  },
})
