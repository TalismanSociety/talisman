// Copyright 2019-2021 @polkadot/extension authors & contributors
// SPDX-License-Identifier: Apache-2.0

// Adapted from https://github.com/polkadot-js/extension/

import { attachErrorCategory, isErrorCategory } from "@common/analytics/errorCategory"
import { PORT_EXTENSION } from "@common/constants"
import { log } from "@common/log"
import type {
  MessageTypes,
  MessageTypesWithNoSubscriptions,
  MessageTypesWithNullRequest,
  MessageTypesWithSubscriptions,
  OriginTypes,
  RequestTypes,
  ResponseTypes,
  SubscriptionMessageTypes,
  TransportRequestMessage,
  TransportResponseMessage,
  UnsubscribeFn,
} from "@core/types"
import type { Port } from "@core/types/base"

import { ETH_ERROR_EIP1474_INTERNAL_ERROR, WrappedEthProviderRpcError } from "./EthProviderRpcError"

export interface Handler {
  message: string
  resumeWith?: TransportRequestMessage<MessageTypes>
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  resolve: (data?: any) => void
  reject: (error: Error) => void
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  subscriber?: (data: any) => void
}

export type Handlers = Record<string, Handler>

async function wakeupBackground(): Promise<Error | null> {
  try {
    await chrome.runtime.sendMessage({ type: "wakeup" })
    return null
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(String(cause))
  }
}

export default class PortMessageService {
  handlers: Handlers = {}
  idCounter = 0
  origin = "talisman-extension"
  port: Port | undefined = undefined
  private connecting: Promise<Port> | undefined = undefined

  constructor() {
    this.handleResponse = this.handleResponse.bind(this)
    this.sendMessage = this.sendMessage.bind(this)
    this.createPort = this.createPort.bind(this)
  }

  createPort = async (maxAttempts = 5, delayMs = 1000): Promise<Port> => {
    let lastError: Error | null = null

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const error = await wakeupBackground()
      if (error) {
        lastError = error
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        continue
      }

      this.port = chrome.runtime.connect({ name: PORT_EXTENSION })
      this.port.onMessage.addListener(this.handleResponse)
      this.port.onDisconnect.addListener(() => {
        this.port = undefined

        // a disconnected port will never deliver a response, settle the pending requests instead of
        // leaving their callers (and any secret in their scope) hanging forever
        for (const [id, handler] of Object.entries(this.handlers)) {
          if (handler.resumeWith) this.send(id, handler.resumeWith)
          else if (!handler.subscriber)
            this.rejectHandler(
              id,
              attachErrorCategory(new Error("Port disconnected"), "background_disconnected")
            )
        }
      })

      return this.port
    }

    throw attachErrorCategory(
      new Error("Failed to create port after multiple attempts", { cause: lastError }),
      "background_disconnected"
    )
  }

  private rejectHandler(id: string, error: Error) {
    const handler = this.handlers[id]
    if (!handler) return

    delete this.handlers[id]
    handler.reject(error)
  }

  private async ensurePortAndSendMessage<TMessageType extends MessageTypes>(
    message: TransportRequestMessage<TMessageType>
  ): Promise<void> {
    if (!this.port) {
      this.connecting ??= this.createPort().finally(() => {
        this.connecting = undefined
      })
      await this.connecting
    }

    if (this.port) {
      this.port.postMessage(message)
    } else {
      throw new Error("Failed to create port")
    }
  }

  private send<TMessageType extends MessageTypes>(
    id: string,
    message: TransportRequestMessage<TMessageType>
  ) {
    this.ensurePortAndSendMessage(message).catch((cause) =>
      this.rejectHandler(id, cause instanceof Error ? cause : new Error(String(cause)))
    )
  }

  // a generic message sender that creates an event, returning a promise that will
  // resolve once the event is resolved (by the response listener just below this)
  sendMessage<TMessageType extends MessageTypesWithNullRequest>(
    message: TMessageType
  ): Promise<ResponseTypes[TMessageType]>
  sendMessage<TMessageType extends MessageTypesWithNoSubscriptions>(
    message: TMessageType,
    request: RequestTypes[TMessageType]
  ): Promise<ResponseTypes[TMessageType]>

  sendMessage<TMessageType extends MessageTypes>(
    message: TMessageType,
    request?: RequestTypes[TMessageType]
  ): Promise<ResponseTypes[TMessageType]> {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID()

      this.handlers[id] = { message, reject, resolve }
      this.send(id, this.transportMessage(id, message, request))
    })
  }

  private transportMessage<TMessageType extends MessageTypes>(
    id: string,
    message: TMessageType,
    request?: RequestTypes[TMessageType]
  ): TransportRequestMessage<TMessageType> {
    return {
      id,
      message,
      origin: this.origin as OriginTypes,
      request: request || (null as RequestTypes[TMessageType]),
    }
  }

  /**
   * Should be used for internal/private messages only
   */
  subscribe<TMessageType extends MessageTypesWithSubscriptions>(
    message: TMessageType,
    request: RequestTypes[TMessageType],
    subscriber: (data: SubscriptionMessageTypes[TMessageType]) => void,
    { resume = true }: { resume?: boolean } = {}
  ): UnsubscribeFn {
    const id = crypto.randomUUID()
    const transportRequestMessage = this.transportMessage(id, message, request)

    // mock the promise resolve/reject methods
    this.handlers[id] = {
      message,
      reject: (error) => {
        log.error("subscription failed", { message, error })
      },
      resolve: () => {},
      subscriber,
      ...(resume && { resumeWith: transportRequestMessage }),
    }
    this.send(id, transportRequestMessage)

    return () => {
      const handler = this.handlers[id]
      if (handler) delete handler.resumeWith
      // the subscription is dead either way, and a dead port must not turn an unmount into an
      // unhandled rejection
      this.sendMessage("pri(unsubscribe)", { id })
        .catch((cause) => log.debug("failed to unsubscribe", { message, cause }))
        .finally(() => {
          delete this.handlers[id]
        })
    }
  }

  handleResponse<TMessageType extends MessageTypes>(
    data: TransportResponseMessage<TMessageType> & {
      subscription?: string
      code?: number
      rpcData?: unknown
      isEthProviderRpcError?: boolean
      errorCategory?: unknown
    }
  ): void {
    const handler = this.handlers[data.id]
    if (!handler) {
      const { id, error } = data // don't print all properties, this could log sensitive data
      log.error("No handler for message: ", { id, error })

      return
    }

    if (
      process.env.LOG_SUBSCRIPTION_CALLBACKS &&
      "timestamp" in data &&
      typeof data.timestamp === "number"
    ) {
      // this measure the time it takes to transfer the message from background to frontend
      const xferMs = data.timestamp ? Date.now() - data.timestamp : undefined
      log.debug("[sub callback]", {
        message: handler.message,
        data,
        duration: xferMs,
      })
    }

    if (!handler.subscriber) {
      delete this.handlers[data.id]
    }

    // lost 4 hours on this, a warning would have helped :)
    if (typeof data.subscription === "boolean")
      log.warn(
        "PortMessageService.handleResponse : subscription callback will not be called for falsy values, don't use booleans"
      )

    if (data.subscription && handler.subscriber) handler.subscriber(data.subscription)
    else if (data.error) {
      const error = data.isEthProviderRpcError
        ? new WrappedEthProviderRpcError(
            data.error,
            data.code ?? ETH_ERROR_EIP1474_INTERNAL_ERROR,
            data.rpcData
          )
        : new Error(data.error)
      if (isErrorCategory(data.errorCategory)) attachErrorCategory(error, data.errorCategory)
      handler.reject(error)
    } else handler.resolve(data.response)
  }
}
