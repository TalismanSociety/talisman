// Shared configuration for runtime translations and i18next-cli extraction.

// English source extraction and runtime fallback when the language list is unavailable.
export const languages: Record<string, string> = { en: "English" }

// use `common` instead of `translation` as the default namespace
export const defaultNamespace = "common"

// natural language keys
export const namespaceSeparator = false
export const keySeparator = false
export const pluralSeparator = "_pluralSeparator_"
