import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { fetchStorageKeysPaged, queryStorageAt } from "@talismn/sapi"
import { fromHex, getStorageKeyPrefix, parseMetadataRpc, toHex } from "@talismn/scale"

import { connectFinney, FINNEY_ARCHIVE_RPC, fetchMetadataAt } from "./gammaAccounts"
import { log } from "./log"

const FIXTURES_DIR = path.resolve(
  __dirname,
  "../../../packages/balances/src/modules/substrate-gamma/__fixtures__"
)

/**
 * Pinned blocks: a capped deposit's spendable refills every block, so a recording at the live
 * head drifts. Each keeps every deposit of its coldkeys, with the owners of their keys.
 */
const RECORDINGS = [
  {
    block: 9597631,
    coldkeys: [
      "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3",
      /** funds a paused deposit */
      "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo",
    ],
  },
  {
    block: 9606570,
    /** funds an SN117 API key that is linked to another coldkey */
    coldkeys: ["5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"],
  },
  { block: 9639836, coldkeys: [] },
]
/** Uncapped deposits kept beside every capped one: the runtime reports their whole balance */
const UNCAPPED_KEPT = 5
const RUNTIME_CALL_PAUSE_MS = 150

const PALLET = "SubtensorModule"
const RECORDING_FILE = /^gamma\.\d+\.\d+\.json\.gz$/

type Recording = {
  specVersion: number
  now: number
  /** `spendable`: what `GammaRuntimeApi.get_gamma_deposit` reported at `now` */
  deposits: { key: string; value: string; spendable: string }[]
  owners: [string, string | null][]
}
type Fixtures = Map<string, Uint8Array>

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const record = async (
  connector: IChainConnectorDot,
  at: string,
  { block, coldkeys }: (typeof RECORDINGS)[number],
  fixtures: Fixtures
) => {
  const send = (method: string, params: unknown[]) => connector.send("bittensor", method, params)
  const { specVersion } = (await send("state_getRuntimeVersion", [at])) as { specVersion: number }
  const metadataRpc = await fetchMetadataAt(connector, at)
  fixtures.set(`metadata-${specVersion}.scale.gz`, fromHex(metadataRpc))

  const { builder } = parseMetadataRpc(metadataRpc)
  const depositStorage = builder.buildStorage(PALLET, "GammaDeposits")
  const ownerStorage = builder.buildStorage(PALLET, "Owner")
  const call = builder.buildRuntimeCall("GammaRuntimeApi", "get_gamma_deposit")

  const keys = await fetchStorageKeysPaged(send, getStorageKeyPrefix(PALLET, "GammaDeposits"), {
    at,
  })
  const values = await queryStorageAt(send, keys, { at })
  let uncapped = 0
  const kept = keys.flatMap((key) => {
    const value = values.get(key)
    if (!value) return []
    const [netuid, hotkey] = depositStorage.keys.dec(key) as [number, string]
    const { coldkey, daily_spend_cap } = depositStorage.value.dec(value) as {
      coldkey: string
      daily_spend_cap?: unknown
    }
    const named = coldkeys.includes(coldkey) || coldkeys.includes(hotkey)
    if (!named && !daily_spend_cap && uncapped++ >= UNCAPPED_KEPT) return []
    return [{ key, value, netuid, hotkey, funded: coldkeys.includes(coldkey) }]
  })

  const deposits: Recording["deposits"] = []
  for (const { key, value, netuid, hotkey } of kept) {
    const answer = await connector.send<`0x${string}`>("bittensor", "state_call", [
      "GammaRuntimeApi_get_gamma_deposit",
      toHex(call.args.enc([netuid, hotkey])),
      at,
    ])
    const info = call.value.dec(answer) as { spendable: bigint } | undefined
    if (!info) throw new Error(`no runtime deposit for ${netuid} ${hotkey} at ${block}`)
    deposits.push({ key, value, spendable: info.spendable.toString() })
    await sleep(RUNTIME_CALL_PAUSE_MS)
  }

  const ownerKeys = [
    ...new Set(kept.filter(({ funded }) => funded).map(({ hotkey }) => hotkey)),
  ].map((hotkey) => ownerStorage.keys.enc(hotkey))
  const owners = ownerKeys.length ? await queryStorageAt(send, ownerKeys, { at }) : new Map()

  const recording: Recording = { specVersion, now: block, deposits, owners: [...owners] }
  fixtures.set(
    `gamma.${specVersion}.${block}.json.gz`,
    new TextEncoder().encode(JSON.stringify(recording))
  )
  log.log(`spec ${specVersion} block ${block}: kept ${deposits.length} of ${keys.length} deposits`)
}

const recordAll = async (): Promise<Fixtures | null> => {
  const archive = connectFinney(FINNEY_ARCHIVE_RPC)
  try {
    const hashes = await Promise.all(
      RECORDINGS.map(({ block }) =>
        archive.send<string>("bittensor", "chain_getBlockHash", [block])
      )
    ).catch((error) => {
      log.warn(`recorded nothing: ${FINNEY_ARCHIVE_RPC} is unreachable`, error)
      return null
    })
    if (!hashes) return null
    const fixtures: Fixtures = new Map()
    for (const [i, recording] of RECORDINGS.entries())
      await record(archive, hashes[i], recording, fixtures)
    return fixtures
  } finally {
    archive.destroy()
  }
}

const writeFixtures = (fixtures: Fixtures) => {
  for (const [name, bytes] of fixtures) {
    writeFileSync(path.join(FIXTURES_DIR, name), gzipSync(bytes, { level: 9 }))
    log.log("wrote", name)
  }
  for (const name of readdirSync(FIXTURES_DIR))
    if (RECORDING_FILE.test(name) && !fixtures.has(name)) {
      rmSync(path.join(FIXTURES_DIR, name))
      log.log("removed", name)
    }
}

const main = async () => {
  const fixtures = await recordAll()
  if (!fixtures) return
  mkdirSync(FIXTURES_DIR, { recursive: true })
  writeFixtures(fixtures)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    log.error(error)
    process.exit(1)
  })
