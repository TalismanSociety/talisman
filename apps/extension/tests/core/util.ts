import type { ExtensionHandler } from "@core/libs/Handler"
import type { MessageTypes, RequestType, ResponseType } from "@core/types"

export const getMessageSenderFn =
  (extension: ExtensionHandler, port: chrome.runtime.Port = {} as chrome.runtime.Port) =>
  <M extends MessageTypes>(
    messageType: M,
    request: RequestType<M> = null,
    id = crypto.randomUUID()
  ): Promise<ResponseType<M>> =>
    extension.handle(id, messageType, request, port)
