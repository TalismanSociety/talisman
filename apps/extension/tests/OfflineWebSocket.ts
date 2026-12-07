const CONNECTING = 0
const OPEN = 1
const CLOSING = 2
const CLOSED = 3
const ABNORMAL_CLOSURE = 1006

export class OfflineWebSocket extends EventTarget implements WebSocket {
  static readonly CONNECTING = CONNECTING
  static readonly OPEN = OPEN
  static readonly CLOSING = CLOSING
  static readonly CLOSED = CLOSED
  readonly CONNECTING = CONNECTING
  readonly OPEN = OPEN
  readonly CLOSING = CLOSING
  readonly CLOSED = CLOSED

  readonly url: string
  readonly protocol = ""
  readonly extensions = ""
  readonly bufferedAmount = 0
  binaryType: BinaryType = "blob"
  readyState: WebSocket["readyState"] = CONNECTING

  onopen: WebSocket["onopen"] = null
  onmessage: WebSocket["onmessage"] = null
  onerror: WebSocket["onerror"] = null
  onclose: WebSocket["onclose"] = null

  constructor(url: string | URL) {
    super()
    this.url = String(url)
    this.addEventListener("error", (event) => this.onerror?.(event))
    this.addEventListener("close", (event) => this.onclose?.(event as CloseEvent))
    setTimeout(() => this.failToConnect())
  }

  send() {
    if (this.readyState === CONNECTING)
      throw new DOMException("WebSocket is still connecting", "InvalidStateError")
  }

  close() {
    if (this.readyState === CONNECTING) this.readyState = CLOSING
  }

  private failToConnect() {
    this.readyState = CLOSED
    this.dispatchEvent(new Event("error"))
    this.dispatchEvent(new CloseEvent("close", { code: ABNORMAL_CLOSURE, wasClean: false }))
  }
}
