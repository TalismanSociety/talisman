import { describe, expect, test } from "vitest"

import { migrateFromPjsKeyring } from "../../domains/keyring/migrations/migrateFromPjsKeyring"
import { migrateSeedStoreToMultiple } from "../../domains/mnemonics/migrations"
import { PJS_KEYRING_MIGRATION, SINGLE_PHRASE_MIGRATION } from "./appliedMigrations"
import { migrations } from "./migrations"

describe("applied migration keys", () => {
  test("name the migrations at their released positions", () => {
    expect(migrations[Number(SINGLE_PHRASE_MIGRATION)]).toBe(migrateSeedStoreToMultiple)
    expect(migrations[Number(PJS_KEYRING_MIGRATION)]).toBe(migrateFromPjsKeyring)
  })
})
