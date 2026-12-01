import type {
  ChainId,
  ChainKey,
  LiFiStep,
  LiFiStepRequest,
  RequestOptions,
  RoutesRequest,
  RoutesResponse,
  TokenExtended,
  TokensRequest,
  TokensResponse,
} from "@lifi/sdk"
import * as lifiSdk from "@lifi/sdk"
import { getGandalfAuthorization } from "@ui/util/gandalfFetch"

export const LIFI_API_URL = "https://lifi.talisman.xyz/v1"

export type LifiApi = {
  getTokens: (
    params?: TokensRequest & { extended?: false },
    options?: RequestOptions
  ) => Promise<TokensResponse>
  getToken: (
    chain: ChainKey | ChainId,
    token: string,
    options?: RequestOptions
  ) => Promise<TokenExtended>
  getRoutes: (params: RoutesRequest, options?: RequestOptions) => Promise<RoutesResponse>
  getStepTransaction: (step: LiFiStepRequest, options?: RequestOptions) => Promise<LiFiStep>
}

// LI.FI v4 replaced the global `createConfig` side-effect with an explicit client
// instance that must be passed to every action function (getTokens/getToken/getRoutes/…).
// The Talisman proxy requires a Gandalf access token on every request. The SDK
// builds `headers` as a plain object and spreads it again when it retries, so the
// interceptor keeps it a plain object.
const lifiClient = lifiSdk.createClient({
  integrator: "talisman",
  apiUrl: LIFI_API_URL,
  requestInterceptor: async (request) => {
    const authorization = await getGandalfAuthorization()
    if (!authorization) return request
    return {
      ...request,
      headers: { ...(request.headers as Record<string, string>), Authorization: authorization },
    }
  },
})

export const defaultLifiApi: LifiApi = {
  getTokens: (params, options) => lifiSdk.getTokens(lifiClient, params, options),
  getToken: (chain, token, options) => lifiSdk.getToken(lifiClient, chain, token, options),
  getRoutes: (params, options) => lifiSdk.getRoutes(lifiClient, params, options),
  getStepTransaction: (step, options) => lifiSdk.getStepTransaction(lifiClient, step, options),
}

// LI.FI may return Solana transactions as base64 or hex-encoded
export const solanaTransactionBytes = (data: string) =>
  data.startsWith("0x")
    ? Buffer.from(data.slice(2), "hex")
    : Uint8Array.from(atob(data), (c) => c.charCodeAt(0))

/**
 * Whether a LI.FI request failed for want of the service rather than for what it asked: no
 * response (the fetch itself or the Gandalf token failed), a rate limit (429) or a server error
 * (5xx). LI.FI answers a request it cannot route with another 4xx, or with no routes.
 */
export const isLifiUnreachableError = (error: unknown): boolean => {
  // read by name, as the SDK's own classes are: SDKError wraps every failed request
  if (!(error instanceof Error) || error.name !== "SDKError") return false
  const cause = error.cause as { name?: unknown; status?: unknown } | undefined
  if (cause?.name !== "HTTPError" || typeof cause.status !== "number") return true
  return cause.status === 429 || cause.status >= 500
}
