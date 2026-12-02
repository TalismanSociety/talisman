import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

const fixture = (name: string) => gunzipSync(readFileSync(path.join(import.meta.dirname, name)))

export const fixtureHex = (name: string) => `0x${fixture(name).toString("hex")}` as const

export const fixtureJson = <T>(name: string) => JSON.parse(fixture(name).toString("utf8")) as T

export type StorageChangeSet = { block: string; changes: [string, string | null][] }
