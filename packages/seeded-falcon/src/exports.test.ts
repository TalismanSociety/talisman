import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)))
const consumerDir = join(packageDir, "../crypto")

const resolveWith = (...conditions: string[]) =>
  relative(
    packageDir,
    execFileSync(
      process.execPath,
      [
        ...conditions.map((condition) => `--conditions=${condition}`),
        "-p",
        'require.resolve("@talismn/seeded-falcon")',
      ],
      { cwd: consumerDir, encoding: "utf8" }
    ).trim()
  )

const localImports = (file: string): string[] => {
  const source = readFileSync(join(packageDir, file), "utf8")
  const imports = [...source.matchAll(/from "(\.\/[^"]+)"/g)].map(
    ([, path]) => `${join(dirname(file), path as string)}.ts`
  )
  return [file, ...imports.flatMap(localImports)]
}

describe("package entries", () => {
  it("shares the installed React Native backend between import and require", () => {
    const packageJson = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"))
    expect(packageJson.exports["."]["react-native"]).toEqual({
      "@talismn/source": "./src/index.native.ts",
      types: "./dist/index.native.d.ts",
      default: packageJson["react-native"],
    })
  })

  it("gives React Native the native entry, which never loads the wasm module", () => {
    expect(resolveWith("react-native", "@talismn/source")).toBe("src/index.native.ts")
    expect(localImports("src/index.native.ts")).not.toContain("src/wasm.gen.ts")
  })

  it("gives every other consumer the wasm entry", () => {
    expect(resolveWith("@talismn/source")).toBe("src/index.ts")
    expect(localImports("src/index.ts")).toContain("src/wasm.gen.ts")
  })
})
