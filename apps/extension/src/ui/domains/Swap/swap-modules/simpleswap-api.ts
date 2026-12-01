import { log } from "@common/log"
import BigNumber from "bignumber.js"

/**
 * Talisman's proxy of the SimpleSwap v1 API, which adds the API key. It uses the discounted key
 * when either currency is in `swaps.simpleswapDiscountedCurrencies`, the same rule
 * `isSimpleSwapDiscountedRoute` applies to the Talisman fee shown in quotes.
 */
const API_URL = "https://simpleswap.talisman.xyz"

type SimpleSwapCurrency = {
  name: string
  network: string
  symbol: string
  precision: number | null
  contract_address: string | null
  extra_id: string
  has_extra_id: boolean
  address_explorer: string
  confirmations_from: string
  image: string
  isFiat: boolean
}

export type Exchange = {
  id: string
  type: string
  timestamp: string
  updated_at: string
  valid_until: null
  currency_from: string
  currency_to: string
  amount_from: string
  expected_amount: string
  amount_to: string
  address_from: string
  address_to: string
  user_refund_address: string | null
  tx_from: null
  tx_to: null
  status: "waiting" | "confirming" | "exchanging" | "sending" | "finished" | "failed"
  redirect_url: null
  currencies: Record<
    string,
    {
      name: string
      symbol: string
      network: string
      image: string
      warnings_from: string[]
      warnings_to: string[]
      validation_address: string
      address_explorer: string
      tx_explorer: string
      confirmations_from: string
      contract_address: string | null
      isFiat: boolean
    }
  >
  trace_id: string
  code?: number
  description?: string
  error?: string
}

type Range = { min: BigNumber }

export const createSimpleSwapApi = ({
  proxyFetch,
}: {
  /** a fetch that carries the Gandalf token the proxy requires */
  proxyFetch: typeof globalThis.fetch
}) => {
  return {
    getAllCurrencies: async (): Promise<SimpleSwapCurrency[]> => {
      const allCurrenciesRes = await proxyFetch(`${API_URL}/get_all_currencies`)
      return await allCurrenciesRes.json()
    },
    getEstimate: async (props: {
      currencyFrom: string
      currencyTo: string
      amount: string
      fixed: boolean
    }): Promise<
      string | { code: number; error: string; description: string; trace_id: string } | null
    > => {
      try {
        const search = new URLSearchParams({
          fixed: `${props.fixed}`,
          currency_from: props.currencyFrom,
          currency_to: props.currencyTo,
          amount: props.amount,
        })
        const allCurrenciesRes = await proxyFetch(`${API_URL}/get_estimated?${search.toString()}`)
        return await allCurrenciesRes.json()
      } catch (cause) {
        log.error(new Error("Failed to fetch all simpleswap currencies", { cause }))
        return null
      }
    },
    getPairs: async (props: {
      symbol: string
      fixed: boolean
    }): Promise<
      string[] | { code: number; error: string; description: string; trace_id: string } | null
    > => {
      try {
        const search = new URLSearchParams({
          fixed: `${props.fixed}`,
          symbol: props.symbol,
        })
        const allPairs = await proxyFetch(`${API_URL}/get_pairs?${search.toString()}`)
        return await allPairs.json()
      } catch (cause) {
        log.error(new Error("Failed to fetch simpleswap pairs", { cause }))
        return null
      }
    },
    createExchange: async (props: {
      fixed: boolean
      currency_from: string
      currency_to: string
      amount: number
      address_to: string
      extra_id_to?: string
      user_refund_address: string | null
      user_refund_extra_id: string | null
    }): Promise<Exchange> => {
      // the proxy reads the currency pair from this JSON body to pick the API key
      const exchange = await proxyFetch(`${API_URL}/create_exchange`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(props),
      })

      return exchange.json()
    },
    getExchange: async (id: string): Promise<Exchange> => {
      const search = new URLSearchParams({ id })
      const exchange = await proxyFetch(`${API_URL}/get_exchange?${search.toString()}`)
      return exchange.json()
    },
    getRange: async (props: {
      currency_from: string
      currency_to: string
    }): Promise<Range | undefined> => {
      const search = new URLSearchParams({
        fixed: "false",
        ...props,
      })
      const json:
        | { min?: string; trace_id?: string }
        | { code?: number; error?: string; description?: string; trace_id?: string } = await (
        await proxyFetch(`${API_URL}/get_ranges?${search.toString()}`)
      ).json()

      if ("error" in json) throw new Error(json.error)
      if (!("min" in json)) return

      if (typeof json.min !== "string") return

      return { min: BigNumber(json.min) }
    },
  }
}
