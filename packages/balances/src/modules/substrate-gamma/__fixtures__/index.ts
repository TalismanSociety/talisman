import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

const fixture = (name: string) => gunzipSync(readFileSync(path.join(import.meta.dirname, name)))

export const fixtureHex = (name: string) => `0x${fixture(name).toString("hex")}` as const

export const fixtureJson = <T>(name: string) => JSON.parse(fixture(name).toString("utf8")) as T

export type StorageChangeSet = { block: string; changes: [string, string | null][] }

/** Answers `state_queryStorageAt` from the `Owner` values recorded for these coldkeys' deposits. */
export const recordedOwners = (coldkeys: string[]) => {
  const values = new Map(
    coldkeys.flatMap(
      (coldkey) => fixtureJson<StorageChangeSet[]>(`497.${coldkey}.owners.json.gz`)[0].changes
    )
  )
  return (keys: string[], at: string): StorageChangeSet[] => [
    {
      block: at,
      changes: keys.map((key) => {
        const value = values.get(key)
        if (value === undefined) throw new Error(`no recorded Owner value for ${key}`)
        return [key, value]
      }),
    },
  ]
}
