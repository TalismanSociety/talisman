import { describe, expect, it } from "vitest"

import { checkTranslations, translationError } from "./translationChecks"

const text = "Send <Link>{{amount}}</Link> to {{name}}"
const translated = "À {{name}}, envoyer <Link>{{amount}}</Link>"
const base = {
  source: { Old: "Old" },
  catalogues: { en: { Old: "Old" }, fr: { Old: "" } },
}
const updated = (fr: string) => ({
  source: { ...base.source, [text]: text },
  catalogues: {
    en: { ...base.catalogues.en, [text]: text },
    fr: { ...base.catalogues.fr, [text]: fr },
  },
})

describe("wallet translation changes", () => {
  it("preserves link attributes and literal angle-bracket placeholders", () => {
    const en = 'Read <a href="/docs">the guide</a> for <address>'
    const fr = 'Voir <a href="/docs">le guide</a> pour <address>'
    expect(translationError(en, fr)).toBeNull()
    expect(translationError(en, fr.replace("/docs", "/other"))).toBe("incorrect component tags")
    expect(translationError(en, fr.replace("<address>", ""))).toBe("incorrect component tags")
    expect(translationError(en, fr.replace("</a>", ""))).toBe("incorrect component tags")
  })

  it("requires new source text even when no catalogue was edited", () => {
    expect(checkTranslations(base, { ...base, source: updated(translated).source })).toEqual([
      `en: missing or empty translation: ${text}`,
      `fr: missing or empty translation: ${text}`,
    ])
  })

  it("allows existing gaps, reordered values and unchanged product names", () => {
    expect(checkTranslations(base, updated(translated))).toEqual([])
    expect(checkTranslations(base, updated(text))).toEqual([])
  })

  it.each([
    ["  ", "missing or empty translation"],
    [translated.replace("{{amount}}", "{{value}}"), "incorrect placeholders"],
    [translated.replace("{{amount}}", ""), "incorrect placeholders"],
    [translated.replaceAll("Link", "Label"), "incorrect component tags"],
    ["</Link>{{amount}}<Link>{{name}}", "incorrect component tags"],
  ])("rejects a broken translation even on a translation-only edit: %s", (value, error) => {
    expect(checkTranslations(updated(translated), updated(value))).toEqual([
      `fr: ${error}: ${text}`,
    ])
  })

  it("checks a changed default on an existing key", () => {
    expect(checkTranslations(base, { ...base, source: { Old: "New" } })).toContain(
      'en: expected "New" for "Old"'
    )
  })

  it("allows deleting unused text but catches removal of a live translation", () => {
    const removed = { source: {}, catalogues: { en: {}, fr: {} } }
    expect(checkTranslations(base, removed)).toEqual([])
    expect(checkTranslations(base, { ...removed, source: base.source })).not.toEqual([])
  })

  it("requires local plural forms only for changed copy", () => {
    const en = {
      files_pluralSeparator_one: "{{count}} file",
      files_pluralSeparator_other: "{{count}} files",
    }
    const ja = { files_pluralSeparator_other: "{{count}} 件" }
    const catalogues = { en, ja, kr: en, ru: en }
    const before = { source: {}, catalogues: { en: {}, ja: {}, kr: {}, ru: {} } }
    const after = { source: en, catalogues }
    expect(checkTranslations(after, after)).toEqual([])
    expect(checkTranslations(before, after)).toEqual([
      "ru: missing or empty translation: files_pluralSeparator_few",
      "ru: missing or empty translation: files_pluralSeparator_many",
    ])
  })
})
