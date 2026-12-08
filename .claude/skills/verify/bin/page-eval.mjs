#!/usr/bin/env node
import { cdpPort } from "./cdp-port.mjs"

const [urlPart, expression] = process.argv.slice(2)
if (!urlPart || !expression) {
  process.stderr.write(
    'usage: page-eval.mjs "<text in the page URL>" "<async JS expression evaluated in that page>"\n'
  )
  process.exit(2)
}

const port = cdpPort()
const targets = await fetch(`http://localhost:${port}/json/list`)
  .then((res) => res.json())
  .catch(() => {
    process.stderr.write(`no browser answers CDP on :${port}\n`)
    process.exit(1)
  })
const target = targets.find((t) => t.type === "page" && t.url.includes(urlPart))
if (!target) {
  process.stderr.write(`no page whose URL contains "${urlPart}"\n`)
  process.exit(1)
}

const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve)
  socket.addEventListener("error", reject)
})
socket.send(
  JSON.stringify({
    id: 1,
    method: "Runtime.evaluate",
    params: {
      expression: `(async () => (${expression}))()`,
      awaitPromise: true,
      returnByValue: true,
    },
  })
)
const { result, error } = await new Promise((resolve) =>
  socket.addEventListener("message", (message) => {
    const data = JSON.parse(message.data)
    if (data.id === 1) resolve(data)
  })
)
socket.close()
if (error) {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
}
if (result.exceptionDetails) {
  process.stderr.write(
    `${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}\n`
  )
  process.exit(1)
}
process.stdout.write(`${JSON.stringify(result.result.value, null, 2)}\n`)
