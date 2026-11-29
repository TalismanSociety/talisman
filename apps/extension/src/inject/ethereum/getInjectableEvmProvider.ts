import {
  ETH_ERROR_EIP1193_USER_REJECTED,
  ETH_ERROR_EIP1474_INTERNAL_ERROR,
  EthProviderRpcError,
  type WrappedEthProviderRpcError,
} from "@common/EthProviderRpcError"
import { log } from "@common/log"
import type { EthProviderMessage } from "@core/domains/ethereum/types"
import type { SendRequest } from "@core/types"
import { EventEmitter } from "inject/shared/EventEmitter"

interface RequestArguments {
  readonly method: string
  readonly params?: readonly unknown[] | object
}

interface JsonRpcRequest {
  id: string | undefined
  jsonrpc: "2.0"
  method: string
  params?: Array<unknown>
}

interface JsonRpcResponse {
  id: string | undefined
  jsonrpc: "2.0"
  method: string
  result?: unknown
  error?: Error
}

type JsonRpcCallback = (error: Error | null, response: JsonRpcResponse | null) => unknown

export const getInjectableEvmProvider = (sendRequest: SendRequest) => {
  const eventEmitter = new EventEmitter()

  const state = {
    initialized: false,
  }

  // return a provider object with methods that aren't bound to the instance
  // prevents errors on dapps which unbind methods of the object (ex: orbiter.finance)
  // makes it hard to type, but we don't need to as we don't consume it ourselves
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  const provider: any = {
    isTalisman: true,
    isMetaMask: true, // dapps use this to determine if wallet supports adding custom networks and tokens

    // MM's quick access properties
    networkVersion: null,
    chainId: null,
    selectedAddress: null,

    // MM's internal state object.
    // We need to mimic it because web3onboard uses it (ex: https://de.fi => "Enter App" button)
    _state: {
      accounts: [],
      initialized: false,
      isConnected: false,
      isPermanentlyDisconnected: false,
      isUnlocked: true,
    },

    // Event Emitter (EIP 1993)
    on: eventEmitter.on.bind(eventEmitter),
    off: eventEmitter.off.bind(eventEmitter),
    addListener: eventEmitter.addListener.bind(eventEmitter), // not standard but breaks https://app.pac.finance/ if missing
    removeListener: eventEmitter.removeListener.bind(eventEmitter),
    removeAllListeners: eventEmitter.removeAllListeners.bind(eventEmitter),
  }

  const isConnected = () => {
    return state.initialized
  }

  // a subscription resumed after the background restarts announces the connection again,
  // with the chain it may have switched to meanwhile
  const asDappEvent = (message: EthProviderMessage): EthProviderMessage =>
    message.type === "connect" && provider._state.isConnected
      ? { type: "chainChanged", data: (message.data as { chainId: string }).chainId }
      : message

  const restatesDappState = ({ type, data }: EthProviderMessage) =>
    provider._state.isConnected &&
    ((type === "chainChanged" && data === provider.chainId) ||
      (type === "accountsChanged" && String(data) === String(provider._state.accounts)))

  const initialize = async () => {
    const [resChainId, resAccounts] = await Promise.all([
      sendRequest("pub(eth.request)", { method: "eth_chainId" }),
      sendRequest("pub(eth.request)", { method: "eth_accounts" }),
    ])

    const chainId = resChainId as string
    provider.chainId = chainId
    provider.networkVersion = parseInt(chainId, 16).toString()

    const accounts = (resAccounts as unknown as string[]) ?? []
    provider.selectedAddress = accounts?.[0] ?? null
    provider._state.accounts = [...accounts]

    // this subscribes to backend's provider events (https://eips.ethereum.org/EIPS/eip-1193)
    await sendRequest("pub(eth.subscribe)", null, (message) => {
      log.debug("pub(eth.subscribe) callback : %s", message.type, message)

      const result = asDappEvent(message)
      if (restatesDappState(result)) return

      switch (result.type) {
        // EIP1193
        case "connect":
        case "disconnect":
        case "chainChanged":
        case "accountsChanged": {
          if (result.type === "connect") {
            provider._state.isConnected = true
            provider.chainId = (result.data as { chainId: string }).chainId
            provider.networkVersion = parseInt(provider.chainId, 16).toString()
          }

          if (result.type === "disconnect") {
            provider._state.isConnected = false
          }

          // keep provider properties in sync
          if (result.type === "chainChanged") {
            provider.chainId = result.data as string
            provider.networkVersion = parseInt(provider.chainId, 16).toString()
          }

          if (result.type === "accountsChanged") {
            const accounts = (result.data as string[]) ?? []
            provider.selectedAddress = accounts[0] ?? null
            provider._state.accounts = [...accounts]
          }

          // broadcast event to dapp
          eventEmitter.emit(result.type, result.data)
          break
        }

        // UNKNOWN
        default:
          // biome-ignore lint/suspicious/noConsole: legacy
          console.warn("Unknown ETH subscription message type : %s", result.type, result)
          break
      }
    })

    state.initialized = true
    provider._state.initialized = true
  }

  const waitReady = initialize()
  waitReady.catch((cause) => log.debug("failed to initialise the provider", { cause }))

  const request = async (args: RequestArguments): Promise<unknown> => {
    try {
      await waitReady

      const result = await sendRequest("pub(eth.request)", args)
      return result
    } catch (err) {
      const { code, message, rpcData } = err as WrappedEthProviderRpcError

      // popup closed case, untyped because thrown by window manager
      if (message === "Cancelled")
        throw new EthProviderRpcError("User Rejected Request", ETH_ERROR_EIP1193_USER_REJECTED)

      // the port layer stamps -32603 on codeless internal errors, so that code may carry
      // machinery text rather than a message meant for the dapp - treat it as untyped
      if (typeof code === "number" && code !== ETH_ERROR_EIP1474_INTERNAL_ERROR) {
        if (code > 0) {
          // standard wallet error (user rejected, etc.)
          throw err
        }

        // EIP-1474 error: relay the code and message so dapps can tell a deliberate
        // refusal (e.g. wrong network) from an unrelated failure
        throw new EthProviderRpcError(message, code, rpcData)
      }

      throw new EthProviderRpcError(
        "Internal JSON-RPC error.",
        ETH_ERROR_EIP1474_INTERNAL_ERROR,
        rpcData
      )
    }
  }

  // biome-ignore lint/suspicious/noExplicitAny: legacy
  const send = (methodOrPayload: any, paramsOrCallback: any) => {
    if (typeof methodOrPayload === "string")
      return request({
        method: methodOrPayload,
        params: paramsOrCallback,
      })
    else {
      return request(methodOrPayload).then(paramsOrCallback)
    }
  }

  const sendAsync = async (payload: JsonRpcRequest, callback: JsonRpcCallback) => {
    const { method, params, ...rest } = payload
    try {
      const result = await request({ method, params })
      callback(null, { ...rest, method, result })
    } catch (err) {
      const error = err as Error
      log.error("ERROR sendAsync", error)
      callback(error, { ...rest, method, error })
    }
  }

  const enable = () => {
    // some frameworks such as web3modal requires this method to exist
    return request({ method: "eth_requestAccounts" })
  }

  provider.isConnected = isConnected
  provider.request = request
  provider.send = send
  provider.sendAsync = sendAsync
  provider.enable = enable

  return new Proxy(provider, {
    // prevent old web3 library version from removing sendAsync function
    // ex : https://polygonscan.com/
    deleteProperty: () => true,
  })
}
