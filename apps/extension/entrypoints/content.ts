// WXT Content Script Entry Point
// Handles communication between injected page script and extension background

import { PORT_CONTENT } from "@common/constants"
import type { PjsWindowMessage as Message } from "@core/types/pjsInterop"
import { browser } from "wxt/browser"
import { defineContentScript } from "wxt/utils/define-content-script"

// file:// matching is not supported by WXT's dev mode hot reload (MatchPattern class)
// This causes harmless errors in dev console, so we exclude file:// in dev mode
// In production, file:// pages are fully supported
const matches =
  import.meta.env.MODE === "development"
    ? ["http://*/*", "https://*/*"]
    : ["file://*/*", "http://*/*", "https://*/*"]

export default defineContentScript({
  matches,
  runAt: "document_start",
  allFrames: true,

  main() {
    class PortManager {
      port: chrome.runtime.Port | undefined = undefined
      unanswered = new Set<string>()

      constructor() {
        this.handleResponse = this.handleResponse.bind(this)
        this.createPort = this.createPort.bind(this)

        // all messages from the page, pass them to the extension
        window.addEventListener("message", ({ data, source }: Message): void => {
          // listener will also fire on messages from extension to the page
          // only allow messages from our window, by the inject
          if (source !== window || data.origin !== "talisman-page") {
            return
          }

          if (!this.port) {
            this.createPort()
          }
          this.unanswered.add(data.id)
          this.port?.postMessage(data)
        })
      }

      createPort() {
        this.port = chrome.runtime.connect({ name: PORT_CONTENT })
        this.port.onMessage.addListener(this.handleResponse)
        const handleDisconnect = () => {
          this.port?.onMessage.removeListener(this.handleResponse)
          this.port?.onDisconnect.removeListener(handleDisconnect)
          this.port = undefined
          const lost = [...this.unanswered]
          this.unanswered.clear()
          this.handleResponse({ disconnected: true, lost })
        }
        this.port.onDisconnect.addListener(handleDisconnect)
      }

      // biome-ignore lint/suspicious/noExplicitAny: message data from port can be any shape
      handleResponse = (data: any) => {
        if (!data.subscription) this.unanswered.delete(data.id)
        window.postMessage({ ...data, origin: "talisman-content" }, window.location.toString())
      }
    }

    new PortManager()

    // inject script that will run in page context
    const script = document.createElement("script")
    script.src = browser.runtime.getURL("/page.js")

    // inject before head element so that it executes before everything else
    const parent = document?.head || document?.documentElement
    parent?.insertBefore(script, parent.children[0])
    parent?.removeChild(script)
  },
})
