import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runExtractor } from "i18next-cli"

import config from "../i18next.config"
import { defaultNamespace } from "../src/common/i18nSharedConfig"
import { checkTranslations } from "./translationChecks"

const snapshot = async (root: string, output: string) => {
  const read = (file: string): Record<string, string> =>
    JSON.parse(readFileSync(join(root, "public/locales", file), "utf8"))
  const languages = Object.keys(read("languages.json"))
  const catalogues = Object.fromEntries(
    languages.map((lang) => [lang, read(`${lang}/common.json`)])
  )
  const { results, hasErrors } = await runExtractor(
    {
      ...config,
      extract: {
        ...config.extract,
        input: [config.extract.input].flat().map((pattern) => join(root, pattern)),
        output: join(output, "{{language}}/{{namespace}}.json"),
      },
    },
    { quiet: true, isDryRun: true }
  )
  const english = results.find((r) => r.locale === "en" && r.namespace === defaultNamespace)
  if (hasErrors || !english || !Object.keys(english.newTranslations).length)
    throw new Error("Failed to extract wallet text")
  return { source: english.newTranslations, catalogues }
}

const main = async () => {
  const base =
    process.env.TRANSLATIONS_BASE ||
    execFileSync("git", ["merge-base", "HEAD", "origin/dev"], { encoding: "utf8" }).trim()
  const directory = mkdtempSync(join(tmpdir(), "wallet-translations-"))
  try {
    const archive = join(directory, "base.tar")
    execFileSync("git", ["archive", "-o", archive, base, "--", "src", "public/locales"])
    execFileSync("tar", ["-xf", archive, "-C", directory])
    const output = join(directory, "output")
    const previous = await snapshot(directory, output)
    const current = await snapshot(process.cwd(), output)
    const errors = checkTranslations(previous, current)
    if (errors.length) {
      process.stderr.write(`${errors.join("\n")}\n`)
      process.exitCode = 1
    } else process.stdout.write(`Wallet translations checked against ${base}\n`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

void main()
