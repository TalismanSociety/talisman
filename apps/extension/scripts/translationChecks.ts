import { isDeepStrictEqual } from "node:util"

import { pluralSeparator } from "../src/common/i18nSharedConfig"

type Catalogue = Record<string, string>
type Snapshot = { source: Catalogue; catalogues: Record<string, Catalogue> }

const placeholders = (value: string) =>
  [...value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((match) => match[1]).sort()

const componentMarkers = (value: string) => {
  const stack: string[] = []
  const markers: string[] = []
  for (const [tag, closing, name] of value.matchAll(/<(\/?)([\w-]+)(?:\s+[^<>]*?)?\/?>/g)) {
    if (name === "br") continue
    if (closing) {
      if (stack.pop() !== name) return null
    } else if (!tag.endsWith("/>") && value.includes(`</${name}>`)) stack.push(name)
    markers.push(tag.replace(/\s+\/>$/, "/>"))
  }
  return stack.length ? null : markers.sort()
}

export const translationError = (expected: string, value: string) => {
  if (typeof value !== "string" || !value.trim()) return "missing or empty translation"
  if (!isDeepStrictEqual(placeholders(value), placeholders(expected)))
    return "incorrect placeholders"
  const markers = componentMarkers(value)
  if (!markers || !isDeepStrictEqual(markers, componentMarkers(expected)))
    return "incorrect component tags"
  return null
}

const changed = (before: Catalogue, after: Catalogue) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => before[key] !== after[key]
  )

const pluralForms = (language: string) =>
  language === "kr"
    ? ["one", "other"]
    : new Intl.PluralRules(language).resolvedOptions().pluralCategories

export const checkTranslations = (base: Snapshot, current: Snapshot) => {
  const { source, catalogues } = current
  const { en } = catalogues
  if (!en) return ["Missing language: en"]
  const errors: string[] = []
  const changedCopy = new Set([
    ...changed(base.source, source).filter((key) => Object.hasOwn(source, key)),
    ...changed(base.catalogues.en, en),
  ])

  for (const language of Object.keys(base.catalogues))
    if (!catalogues[language]) errors.push(`Missing language: ${language}`)

  for (const [language, catalogue] of Object.entries(catalogues)) {
    const keys = new Set(changed(base.catalogues[language] ?? {}, catalogue))
    for (const key of changedCopy) {
      if (!Object.hasOwn(source, key) && !Object.hasOwn(en, key)) continue
      const [stem, category] = key.split(pluralSeparator)
      if (category) {
        for (const form of pluralForms(language)) keys.add(stem + pluralSeparator + form)
      } else keys.add(key)
    }

    for (const key of keys) {
      const [stem, category] = key.split(pluralSeparator)
      const fallback = category ? `${stem}${pluralSeparator}other` : key
      const original = source[key] ?? source[fallback]
      const english = en[key] ?? en[fallback]
      const value = catalogue[key]
      if (value === undefined && original === undefined && english === undefined) continue
      const expected = language === "en" ? (original ?? english) : (english ?? original)
      const problem =
        expected === undefined ? "missing English key" : translationError(expected, value)
      if (problem) errors.push(`${language}: ${problem}: ${key}`)
      else if (language === "en" && !category && original !== undefined && value !== original)
        errors.push(`en: expected "${original}" for "${key}"`)
    }
  }
  return errors
}
