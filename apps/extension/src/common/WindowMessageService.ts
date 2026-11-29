// Copyright 2019-2021 @polkadot/extension authors & contributors
// SPDX-License-Identifier: Apache-2.0

// Adapted from https://github.com/polkadot-js/extension/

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
} from "@core/types"

import {
  ETH_ERROR_EIP1193_DISCONNECTED,
  ETH_ERROR_EIP1474_INTERNAL_ERROR,
  WrappedEthProviderRpcError,
} from "./EthProviderRpcError"

export interface Handler {
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  resolve: (data?: any) => void
  reject: (error: Error) => void
  // biome-ignore lint/suspicious/noExplicitAny: legacy
  subscriber?: (data: any) => void
}

export type Handlers = Record<string, Handler>

type LiveSubscription = {
  message: MessageTypes
  request: RequestTypes[MessageTypes] | undefined
  handler: Handler
  id: string
  acknowledged: boolean
}

// the background answers any other subscription with an id of its own, which a resumed one would not match
const RESUMABLE_SUBSCRIPTIONS: ReadonlySet<MessageTypes> = new Set<MessageTypesWithSubscriptions>([
  "pub(eth.subscribe)",
  "pub(accounts.subscribe)",
  "pub(solana.provider.subscribe)",
])

export default class WindowMessageService {
  handlers: Handlers = {}
  idCounter = 0
  origin = "talisman-page"
  private liveSubscriptions: LiveSubscription[] = []
  private dropped = new Set<LiveSubscription>()

  constructor() {
    this.handleResponse = this.handleResponse.bind(this)
    this.sendMessage = this.sendMessage.bind(this)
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
  sendMessage<TMessageType extends MessageTypesWithSubscriptions>(
    message: TMessageType,
    request: RequestTypes[TMessageType],
    subscriber: (data: SubscriptionMessageTypes[TMessageType]) => void
  ): Promise<ResponseTypes[TMessageType]>

  sendMessage<TMessageType extends MessageTypes>(
    message: TMessageType,
    request?: RequestTypes[TMessageType],
    subscriber?: (data: unknown) => void
  ): Promise<ResponseTypes[TMessageType]> {
    return new Promise((resolve, reject): void => {
      const handler: Handler = { reject, resolve, subscriber }
      if (this.dropped.size) this.resumeSubscriptions()
      const id = this.post(message, request, handler)
      if (subscriber && RESUMABLE_SUBSCRIPTIONS.has(message))
        this.liveSubscriptions.push({ message, request, handler, id, acknowledged: false })
    })
  }

  private post<TMessageType extends MessageTypes>(
    message: TMessageType,
    request: RequestTypes[TMessageType] | undefined,
    handler: Handler
  ) {
    const id = crypto.randomUUID()
    this.handlers[id] = handler
    const transportRequestMessage: TransportRequestMessage<TMessageType> = {
      id,
      message,
      origin: this.origin as OriginTypes,
      request: request || (null as RequestTypes[TMessageType]),
    }

    window.postMessage(transportRequestMessage, window.location.origin)
    return id
  }

  private resumeSubscriptions() {
    const dropped = [...this.dropped]
    this.dropped.clear()
    for (const subscription of dropped) {
      subscription.id = this.post(subscription.message, subscription.request, subscription.handler)
      subscription.acknowledged = false
    }
  }

  // resuming waits for the page's next request, so that open pages do not wake a stopped background
  handleDisconnect(lost: string[] = Object.keys(this.handlers)) {
    const lostIds = new Set(lost)
    for (const subscription of this.liveSubscriptions) {
      if (!subscription.acknowledged && !lostIds.has(subscription.id)) continue
      delete this.handlers[subscription.id]
      lostIds.delete(subscription.id)
      this.dropped.add(subscription)
    }
    for (const id of lostIds) {
      const handler = this.handlers[id]
      if (!handler) continue
      delete this.handlers[id]
      handler.reject(
        new WrappedEthProviderRpcError(
          "Disconnected from Talisman, please try again",
          ETH_ERROR_EIP1193_DISCONNECTED
        )
      )
    }
  }

  handleResponse<TMessageType extends MessageTypes>(
    data: TransportResponseMessage<TMessageType> & {
      subscription?: string
      code?: number
      rpcData?: unknown
      isEthProviderRpcError?: boolean
    }
  ): void {
    const handler = this.handlers[data.id]
    if (!handler) {
      const { id, error } = data // don't print all properties, this could log sensitive data
      log.error("No handler for message: ", { id, error })

      return
    }

    if (!handler.subscriber) {
      delete this.handlers[data.id]
    } else if (!data.subscription) {
      const subscription = this.liveSubscriptions.find(({ id }) => id === data.id)
      if (subscription) subscription.acknowledged = true
    }

    // lost 4 hours on this, a warning would have helped :)
    if (typeof data.subscription === "boolean")
      log.warn(
        "MessageService.handleResponse : subscription callback will not be called for falsy values, don't use booleans"
      )

    if (data.subscription && handler.subscriber) handler.subscriber(data.subscription)
    else if (data.error) {
      if (data.isEthProviderRpcError) {
        handler.reject(
          new WrappedEthProviderRpcError(
            data.error,
            data.code ?? ETH_ERROR_EIP1474_INTERNAL_ERROR,
            data.rpcData
          )
        )
      } else handler.reject(new Error(data.error))
    } else handler.resolve(data.response)
  }
}
