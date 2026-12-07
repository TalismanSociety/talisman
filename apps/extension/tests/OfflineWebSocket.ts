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
    setTimeout(() => this.failToConnect())
  }

  send() {
    throw new DOMException("WebSocket is not open", "InvalidStateError")
  }

  close() {
    if (this.readyState === CONNECTING) this.readyState = CLOSING
  }

  private failToConnect() {
    this.readyState = CLOSED
    const error = new Event("error")
    this.dispatchEvent(error)
    this.onerror?.call(this, error)
    const close = new CloseEvent("close", { code: ABNORMAL_CLOSURE, wasClean: false })
    this.dispatchEvent(close)
    this.onclose?.call(this, close)
  }
}
