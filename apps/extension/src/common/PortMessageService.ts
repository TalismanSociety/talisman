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
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  resolve: (data?: any) => void
  reject: (error: Error) => void
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  subscriber?: (data: any) => void
}

export type Handlers = Record<string, Handler>

type LiveSubscription = {
  message: MessageTypesWithSubscriptions
  request: unknown
  handler: Handler
  id: string | undefined
}

async function wakeupBackground(): Promise<Error | null> {
  try {
    await chrome.runtime.sendMessage({ type: "wakeup" })
    return null
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(String(cause))
  }
}

const backgroundDisconnected = (message: string, cause?: unknown) =>
  attachErrorCategory(new Error(message, { cause }), "background_disconnected")

export default class PortMessageService {
  handlers: Handlers = {}
  idCounter = 0
  origin = "talisman-extension"
  port: Port | undefined = undefined
  private connecting: Promise<Port> | undefined = undefined
  private liveSubscriptions = new Set<LiveSubscription>()

  constructor() {
    this.handleResponse = this.handleResponse.bind(this)
    this.sendMessage = this.sendMessage.bind(this)
  }

  private async createPort(maxAttempts = 5, delayMs = 1000): Promise<Port> {
    let lastError: unknown = null

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const wakeupError = await wakeupBackground()
        if (wakeupError) throw wakeupError
        return this.openPort()
      } catch (cause) {
        lastError = cause
        await new Promise((resolve) => setTimeout(resolve, delayMs))
      }
    }

    throw backgroundDisconnected("Failed to create port after multiple attempts", lastError)
  }

  private openPort(): Port {
    const port = chrome.runtime.connect({ name: PORT_EXTENSION })
    port.onMessage.addListener(this.handleResponse)
    port.onDisconnect.addListener(() => {
      this.port = undefined

      // a disconnected port will never deliver a response, settle the pending requests instead of
      // leaving their callers (and any secret in their scope) hanging forever
      for (const [id, handler] of Object.entries(this.handlers)) {
        if (!handler.subscriber) this.rejectHandler(id, backgroundDisconnected("Port disconnected"))
      }

      if (this.liveSubscriptions.size)
        this.connect().catch((cause) => log.debug("failed to resume subscriptions", { cause }))
    })
    this.port = port
    return port
  }

  private connect(): Promise<Port> {
    this.connecting ??= this.createPort()
      .then((port) => {
        for (const subscription of this.liveSubscriptions) this.postSubscription(port, subscription)
        return port
      })
      .finally(() => {
        this.connecting = undefined
      })
    return this.connecting
  }

  private postSubscription(port: Port, subscription: LiveSubscription) {
    if (subscription.id) delete this.handlers[subscription.id]
    subscription.id = crypto.randomUUID()
    this.handlers[subscription.id] = subscription.handler

    try {
      port.postMessage(
        this.transportMessage(
          subscription.id,
          subscription.message,
          subscription.request as RequestTypes[MessageTypesWithSubscriptions]
        )
      )
    } catch (cause) {
      log.debug("failed to post subscription", { message: subscription.message, cause })
    }
  }

  private rejectHandler(id: string, error: Error) {
    const handler = this.handlers[id]
    if (!handler) return

    delete this.handlers[id]
    handler.reject(error)
  }

  private send<TMessageType extends MessageTypes>(
    id: string,
    message: TransportRequestMessage<TMessageType>
  ) {
    const post = async () => (this.port ?? (await this.connect())).postMessage(message)
    post().catch((cause) =>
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
    // mock the promise resolve/reject methods
    const handler: Handler = {
      message,
      reject: (error) => {
        log.error("subscription failed", { message, error })
      },
      resolve: () => {},
      subscriber,
    }

    if (!resume) {
      const id = crypto.randomUUID()
      this.handlers[id] = handler
      this.send(id, this.transportMessage(id, message, request))
      return () => this.unsubscribe(id, message)
    }

    const subscription: LiveSubscription = { message, request, handler, id: undefined }
    this.liveSubscriptions.add(subscription)
    if (this.port) this.postSubscription(this.port, subscription)
    else this.connect().catch((cause) => log.debug("failed to subscribe", { message, cause }))

    return () => {
      this.liveSubscriptions.delete(subscription)
      if (subscription.id) this.unsubscribe(subscription.id, message)
    }
  }

  private unsubscribe(id: string, message: MessageTypes) {
    // the subscription is dead either way, and a dead port must not turn an unmount into an
    // unhandled rejection
    this.sendMessage("pri(unsubscribe)", { id })
      .catch((cause) => log.debug("failed to unsubscribe", { message, cause }))
      .finally(() => {
        delete this.handlers[id]
      })
  }

  handleResponse<TMessageType extends MessageTypes>(
    data: TransportResponseMessage<TMessageType> & {
      subscription?: string
      code?: number
      rpcData?: unknown
      isEthProviderRpcError?: boolean
      errorCategory?: unknown
      runtimeSpecVersion?: unknown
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
      if (typeof data.runtimeSpecVersion === "number")
        Object.assign(error, { runtimeSpecVersion: data.runtimeSpecVersion })
      handler.reject(error)
    } else handler.resolve(data.response)
  }
}
