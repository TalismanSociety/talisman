export const SINGLE_PHRASE_MIGRATION = "0"
export const PJS_KEYRING_MIGRATION = "11"

type AppliedMigrationKey = typeof SINGLE_PHRASE_MIGRATION | typeof PJS_KEYRING_MIGRATION

export const hasAppliedMigration = async (key: AppliedMigrationKey) => {
  const { migrations } = await chrome.storage.local.get("migrations")
  return Boolean((migrations as Record<string, unknown> | undefined)?.[key])
}
