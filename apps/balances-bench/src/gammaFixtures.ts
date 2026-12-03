import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"
import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { fromHex, parseMetadataRpc, toHex } from "@talismn/scale"

import { connectFinney, FINNEY_ARCHIVE_RPC, fetchMetadataAt } from "./gammaAccounts"
import { log } from "./log"

const FIXTURES_DIR = path.resolve(
  __dirname,
  "../../../packages/balances/src/modules/substrate-gamma/__fixtures__"
)

/** Pinned blocks: a capped deposit's spendable refills every block, so a recording at the live head drifts and its statuses change. */
const SPECS = [
  {
    spec: 497,
    block: 9597631,
    coldkeys: [
      "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3",
      "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo",
    ],
    recordOwners: true,
  },
  {
    spec: 497,
    block: 9618293,
    /** funds an SN117 API key that is linked to another coldkey */
    coldkeys: ["5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp"],
    recordOwners: true,
  },
]

const RUNTIME_API = "GammaRuntimeApi"
const METHOD = "get_gamma_deposits_for_coldkey"
const PALLET = "SubtensorModule"
const OWNER = "Owner"

const metadataName = (spec: number) => `metadata-${spec}.scale.gz`
const responseName = (spec: number, coldkey: string) => `${spec}.${coldkey}.bin.gz`
const ownersName = (spec: number, coldkey: string) => `${spec}.${coldkey}.owners.json.gz`
const RESPONSE_FILE = /^\d+\.\w+\.(bin|owners\.json)\.gz$/
const EXPECTED = new Set(
  SPECS.flatMap(({ spec, coldkeys, recordOwners }) => [
    metadataName(spec),
    ...coldkeys.flatMap((coldkey) => [
      responseName(spec, coldkey),
      ...(recordOwners ? [ownersName(spec, coldkey)] : []),
    ]),
  ])
)

type Fixtures = Map<string, Uint8Array>

const record = async (
  connector: IChainConnectorDot,
  at: string,
  { spec, coldkeys, recordOwners }: (typeof SPECS)[number],
  fixtures: Fixtures
) => {
  const { specVersion } = await connector.send<{ specVersion: number }>(
    "bittensor",
    "state_getRuntimeVersion",
    [at]
  )
  if (specVersion !== spec) throw new Error(`expected spec ${spec} at ${at}, got ${specVersion}`)

  const metadataRpc = await fetchMetadataAt(connector, at)
  fixtures.set(metadataName(spec), fromHex(metadataRpc))

  const { builder } = parseMetadataRpc(metadataRpc)
  const call = builder.buildRuntimeCall(RUNTIME_API, METHOD)
  const ownerStorage = builder.buildStorage(PALLET, OWNER)
  for (const coldkey of coldkeys) {
    const response = await connector.send<`0x${string}`>("bittensor", "state_call", [
      `${RUNTIME_API}_${METHOD}`,
      toHex(call.args.enc([coldkey])),
      at,
    ])
    fixtures.set(responseName(spec, coldkey), fromHex(response))
    if (!recordOwners) continue

    const deposits = call.value.dec(response) as { hotkey: string; deposit: { balance: bigint } }[]
    const ownerKeys = deposits
      .filter(({ deposit }) => deposit.balance > 0n)
      .map(({ hotkey }) => ownerStorage.keys.enc(hotkey))
    const changeSets = await connector.send("bittensor", "state_queryStorageAt", [ownerKeys, at])
    fixtures.set(ownersName(spec, coldkey), new TextEncoder().encode(JSON.stringify(changeSets)))
  }
}

const recordAll = async (): Promise<Fixtures | null> => {
  const archive = connectFinney(FINNEY_ARCHIVE_RPC)
  try {
    const hashes = await Promise.all(
      SPECS.map(({ block }) => archive.send<string>("bittensor", "chain_getBlockHash", [block]))
    ).catch((error) => {
      log.warn(`recorded nothing: ${FINNEY_ARCHIVE_RPC} is unreachable`, error)
      return null
    })
    if (!hashes) return null
    const fixtures: Fixtures = new Map()
    for (const [i, spec] of SPECS.entries()) {
      log.log(`recording spec ${spec.spec} at block ${spec.block} from ${FINNEY_ARCHIVE_RPC}`)
      await record(archive, hashes[i], spec, fixtures)
    }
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
    if (RESPONSE_FILE.test(name) && !EXPECTED.has(name)) {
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
