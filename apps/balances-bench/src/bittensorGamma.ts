import "./common/polyfills"

import {
  type FetchBalanceResults,
  getGammaBorrowed,
  getGammaDeposits,
  getRawTotalPlanck,
  SubGammaBalanceModule,
} from "@talismn/balances"
import type { ChainConnectorDotStub } from "@talismn/chain-connectors"
import { fetchBestMetadata } from "@talismn/sapi"

import { connectFinney, FINNEY_RPC } from "./gammaAccounts"
import { log } from "./log"

const NETWORK_ID = "bittensor"
/** funds SN51 deposits on its own key and on the two borrowers' keys */
const LENDER = "5CcU6DRpocLUWYJHuNLjB4gGyHJrkWuruQD5XFbRYffCfSAP"
const BORROWERS = [
  "5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C",
  "5Cou1EAFXrBYm74AQwE5N6zYWK1ZHrkPdDVYdeKWfKJrrNyD",
]
/** 15 accounts, none with a daily cap above zero: 4 fund gamma, 2 borrow it, 9 hold none */
const COLDKEYS = [
  "5Fo2v1deBHBzANPFNHf9rCYfGcgSLy8PbPJUg4vwqCN1wzG3",
  /** funds a paused deposit */
  "5CLWmDjLwkDtLQ86y9aiwfzrUCrtnnSWS9oEXianj2jMDCAo",
  /** funds an SN117 API key that is linked to another coldkey */
  "5CcGQCrAR5ktztYHRcj5izk5jmxSVdxbTdTxAva428iC83Qp",
  LENDER,
  ...BORROWERS,
  "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
  "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty",
  "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y",
  "5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy",
  "5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw",
  "5CiPPseXPECbkjWCa6MnjNokrgYjMqmKndv2rSnekmSK2DjL",
  "5C62Ck4UrFPiBtoCmeSrgF7x9yv9mn38446dhCpsi2mLHiFT",
  "5C7LYpP2ZH3tpKbvVvwiVe54AapxErdPBbvkYhe6y9ZBkqWt",
  "5CBHb3LfgN2Shc25gnSHwpvNCPZMe6QAaFR77C5nkVvkAK1o",
]
/** funds deposits with a daily cap above zero, whose refill polls the block number. Added by GAMMA_CAPPED=1. */
const CAPPED_COLDKEY = "5DbyUgRHKtebU6QwbyNpYHiUqLDAZ9xHo12A84U9ER228JDM"
/** a refill poll first ticks 30 s after the subscription starts */
const FIRST_SNAPSHOT_MS = 29_000
const QUIET_MS = 60_000
const GAMMA_RUNTIME_CALL = "state_call GammaRuntimeApi_"

const countRequests = (connector: ChainConnectorDotStub) => {
  const counts: Record<string, number> = {}
  let gammaRuntimeCalls = 0
  const count = (method: string, params: unknown[]) => {
    const key = method === "state_call" ? `state_call ${params[0]}` : method
    counts[key] = (counts[key] ?? 0) + 1
    if (key.startsWith(GAMMA_RUNTIME_CALL)) gammaRuntimeCalls++
  }
  const send = connector.send.bind(connector)
  connector.send = ((networkId: string, method: string, params: unknown[], ...rest: unknown[]) => {
    count(method, params)
    return send(networkId, method, params, ...(rest as []))
  }) as typeof connector.send
  const subscribe = connector.subscribe.bind(connector)
  connector.subscribe = ((networkId, method, responseMethod, params, callback, timeout) => {
    count(method, [])
    return subscribe(
      networkId,
      method,
      responseMethod,
      params,
      (error, result) => {
        count(`${responseMethod} push`, [])
        callback(error, result)
      },
      timeout
    )
  }) as typeof connector.subscribe
  return {
    takeRequests: () => {
      const taken = { ...counts }
      for (const key of Object.keys(counts)) delete counts[key]
      return taken
    },
    gammaRuntimeCalls: () => gammaRuntimeCalls,
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const printBalances = ({ success, errors }: FetchBalanceResults) => {
  log.log(`balances ${success.length}, errors ${errors.length}`)
  for (const balance of success) {
    const deposits = getGammaDeposits(balance)
    const lent = deposits
      .filter(({ ownership }) => ownership === "lent")
      .reduce((total, { balance }) => total + balance, 0n)
    log.log(
      `  ${balance.address} ${balance.tokenId} total ${getRawTotalPlanck(balance)} lent ${lent}`
    )
    for (const { hotkey, balance: amount, spendable, dailySpendCap, status, ownership } of deposits)
      log.log(
        `    ${hotkey} balance ${amount} spendable ${spendable} cap ${dailySpendCap} ${status} ${ownership}`
      )
    const held = balance.values?.find(({ label }) => label === "free")
    if (held) log.log(`    held ${held.amount}`)
    const borrowed = getGammaBorrowed(balance)
    if (borrowed)
      log.log(
        `    borrowed from ${borrowed.lender} balance ${borrowed.balance} spendable ${borrowed.spendable} cap ${borrowed.dailySpendCap} ${borrowed.status}`
      )
  }
  for (const { tokenId, address, error } of errors)
    log.log(`  error ${address} ${tokenId}: ${error.message}`)
}

const main = async () => {
  const connector = connectFinney(FINNEY_RPC)
  const { takeRequests, gammaRuntimeCalls } = countRequests(connector)
  try {
    const { specVersion } = await connector.send<{ specVersion: number }>(
      NETWORK_ID,
      "state_getRuntimeVersion",
      []
    )
    const metadataRpc = await fetchBestMetadata(
      (method, params) => connector.send(NETWORK_ID, method, params),
      false
    )
    takeRequests()

    const miniMetadata = SubGammaBalanceModule.getMiniMetadata({
      networkId: NETWORK_ID,
      specVersion,
      metadataRpc,
    })
    log.log(
      `spec ${specVersion}: metadata ${(metadataRpc.length - 2) / 2} bytes, mini-metadata ${miniMetadata.data ? (miniMetadata.data.length - 2) / 2 : null} bytes`
    )

    const tokensStart = performance.now()
    const tokens = await SubGammaBalanceModule.fetchTokens({
      networkId: NETWORK_ID,
      connector,
      miniMetadata,
      tokens: [],
      cache: {},
    })
    log.log(
      `fetchTokens: ${tokens.length} tokens in ${Math.round(performance.now() - tokensStart)} ms, requests`,
      takeRequests()
    )
    for (const token of tokens) log.log(`  ${token.id} ${token.symbol} "${token.name}"`)

    const coldkeys = process.env.GAMMA_CAPPED ? [...COLDKEYS, CAPPED_COLDKEY] : COLDKEYS
    const tokensWithAddresses = tokens.map((token) => [token, coldkeys] as [typeof token, string[]])
    const balances = await SubGammaBalanceModule.fetchBalances({
      networkId: NETWORK_ID,
      tokensWithAddresses,
      connector,
      miniMetadata,
    })
    log.log(`fetchBalances for ${coldkeys.length} coldkeys, requests`, takeRequests())
    printBalances(balances)

    const start = performance.now()
    const emits: FetchBalanceResults[] = []
    const subscription = SubGammaBalanceModule.subscribeBalances({
      networkId: NETWORK_ID,
      tokensWithAddresses,
      connector,
      miniMetadata,
    }).subscribe((results) => {
      emits.push(results)
      log.log(`emit at ${Math.round(performance.now() - start)} ms`)
    })
    await sleep(FIRST_SNAPSHOT_MS)
    log.log(
      `subscribeBalances for ${coldkeys.length} coldkeys, first ${FIRST_SNAPSHOT_MS} ms: ${emits.length} emits, requests`,
      takeRequests()
    )
    await sleep(QUIET_MS)
    subscription.unsubscribe()
    log.log(
      `subscribeBalances, following ${QUIET_MS} ms: ${emits.length} emits in all, requests`,
      takeRequests()
    )
    log.log(`${GAMMA_RUNTIME_CALL}* requests in all: ${gammaRuntimeCalls()}`)
    if (gammaRuntimeCalls()) throw new Error("the gamma module sent gamma runtime calls")
    const last = emits.at(-1)
    if (last) {
      const operators = [LENDER, ...BORROWERS]
      printBalances({
        success: last.success.filter(({ address }) => operators.includes(address)),
        errors: last.errors.filter(({ address }) => operators.includes(address)),
      })
    }

    try {
      SubGammaBalanceModule.getTransferCallData({
        from: COLDKEYS[0],
        to: COLDKEYS[1],
        value: "1",
        token: tokens[0],
        metadataRpc,
        type: "keep-alive",
        connector,
      })
      log.log("getTransferCallData returned call data")
    } catch (error) {
      log.log(`getTransferCallData threw: ${error instanceof Error ? error.message : error}`)
    }
  } finally {
    connector.destroy()
  }
}

if (require.main === module)
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      log.error(error)
      process.exit(1)
    })
