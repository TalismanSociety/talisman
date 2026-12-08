import { classifyError } from "@common/analytics/errorCategory"
import { PORT_EXTENSION } from "@common/constants"
import { log } from "@common/log"
import { assert } from "@talismn/util"

import { observeExtensionMessage } from "../domains/analytics/observeMessage"
import { cleanupEvmErrorMessage, getEvmErrorCause } from "../domains/ethereum/errors"
import type { AnyEthRequest } from "../domains/ethereum/types"
import { RuntimeMismatchError } from "../domains/metadata/runtimeMismatchError"
import type { MessageTypes, TransportRequestMessage } from "../types"
import Extension from "./Extension"
import { extensionStores, tabStores } from "./stores"
import Tabs from "./Tabs"

const extension = new Extension(extensionStores)
const tabs = new Tabs(tabStores)

// dev mode logs shouldn't log content for these messages
const OBFUSCATE_LOG_MESSAGES: MessageTypes[] = [
  "pri(app.authenticate)",
  "pri(app.checkPassword)",
  "pri(app.changePassword)",
  "pri(app.changePassword.subscribe)",
  "pri(accounts.export)",
  "pri(accounts.export.all)",
  "pri(accounts.export.pk)",
  "pri(accounts.add.derive)",
  "pri(accounts.add.keypair)",
  "pri(accounts.create.json)",
  "pri(accounts.address.lookup)",
  "pri(app.onboardCreatePassword)",
  "pri(app.quickUnlock.enroll)",
  "pri(app.quickUnlock.authenticate)",
  "pri(mnemonics.setVerifierCertMnemonic)",
  "pri(mnemonics.unlock)",
  "pri(mnemonics.validateMnemonic)",
]
const OBFUSCATED_PAYLOAD = "#OBFUSCATED#"

// ignore the ones that generate too much spam, making it hard to debug other things
const IGNORED_LOG_MESSAGES: MessageTypes[] = [
  "pub(ping)",
  "pri(keepalive)",
  "pri(keepunlocked)",
  "pri(gandalf.accessToken.get)",
  "pri(analytics.track)",
  "pri(analytics.exception)",
  "pub(talisman.rpc.byGenesisHash.subscribe)",
  "pub(talisman.rpc.byGenesisHash.unsubscribe)",
  "pub(talisman.rpc.byGenesisHash.send)",
]

const formatFrom = (source: string) => {
  if (["extension", "<unknown>"].includes(source)) return source
  if (!source) return source
  try {
    const urlObj = new URL(source)
    return urlObj?.host
  } catch {
    return source
  }
}

const PORT_DISCONNECTED_MESSAGES = [
  "Attempting to use a disconnected port object",
  "Attempt to postMessage on disconnected port",
]

const talismanHandler = <TMessageType extends MessageTypes>(
  data: TransportRequestMessage<TMessageType>,
  port: chrome.runtime.Port,
  extensionPortName = PORT_EXTENSION
): void => {
  const start = performance.now()
  const { id, message, request } = data
  const isExtension = port.name === extensionPortName
  const sender = port.sender as chrome.runtime.MessageSender
  const from = isExtension ? "extension" : sender?.url || "<unknown>"
  const source = `${formatFrom(from)}: ${id}: ${
    message === "pub(eth.request)" ? `${message} ${(request as AnyEthRequest).method}` : message
  }`
  const shouldLog = !OBFUSCATE_LOG_MESSAGES.includes(message)

  if (!IGNORED_LOG_MESSAGES.includes(message))
    log.debug(`[${port.name} REQ] ${source}`, { request: shouldLog ? request : OBFUSCATED_PAYLOAD })

  const safePostMessage = (port: chrome.runtime.Port | undefined, message: unknown): void => {
    // only send message back to port if it's still connected, unfortunately this check is not reliable in all browsers
    if (!port) return

    try {
      port.postMessage(message)
    } catch (e) {
      if (e instanceof Error && PORT_DISCONNECTED_MESSAGES.includes(e.message)) {
        // this means that the user has done something like close the tab
        port.disconnect()
        return
      }
      throw e
    }
  }

  const settleObservation = isExtension ? observeExtensionMessage(message, request) : null

  // handle the request and get a promise as a response
  const promise = isExtension
    ? extension.handle(id, message, request, port)
    : tabs.handle(id, message, request, port, from)

  // resolve the promise and send back the response
  promise
    .then((response): void => {
      settleObservation?.({ ok: true, response })
      if (!IGNORED_LOG_MESSAGES.includes(message)) {
        const duration = `${(performance.now() - start).toFixed(2)}ms`
        log.debug(`[${port.name} RES] ${source}`, {
          request: shouldLog ? request : OBFUSCATED_PAYLOAD,
          response: shouldLog ? response : OBFUSCATED_PAYLOAD,
          duration,
        })
      }
      // between the start and the end of the promise, the user may have closed
      // the tab, in which case port will be undefined
      assert(port, "Port has been disconnected")

      safePostMessage(port, { id, response })

      // heap cleanup
      response = null
    })
    .catch((error) => {
      settleObservation?.({ ok: false, error })
      const duration = `${(performance.now() - start).toFixed(2)}ms`
      log.error(`[${port.name} ERR] ${source}:: ${error.message}`, { error, duration })

      if (error instanceof Error && PORT_DISCONNECTED_MESSAGES.includes(error.message)) {
        // this means that the user has done something like close the tab
        port.disconnect()
        return
      }

      if (["pub(eth.request)", "pri(eth.request)"].includes(message)) {
        const evmError = getEvmErrorCause(error)
        safePostMessage(port, {
          id,
          error: cleanupEvmErrorMessage(
            (message === "pri(eth.request)" && evmError.details) ||
              (evmError.shortMessage ?? evmError.message ?? "Unknown error")
          ),
          code: error.code,
          rpcData: evmError.data, // don't use "data" as property name or viem will interpret it differently
          isEthProviderRpcError: true,
          ...(isExtension && { errorCategory: classifyError(error) }),
        })
      } else {
        safePostMessage(port, {
          id,
          error: error.message,
          ...(isExtension && { errorCategory: classifyError(error) }),
          ...(isExtension &&
            error instanceof RuntimeMismatchError && {
              runtimeSpecVersion: error.runtimeSpecVersion,
            }),
        })
      }
    })
    .finally(() => {
      // heap cleanup
      data.request = null
    })
}

export default talismanHandler
