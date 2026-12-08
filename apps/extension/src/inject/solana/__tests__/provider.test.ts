import { describe, expect, it, vi } from "vitest"

import { getSolanaProvider } from "../provider"

type ProviderEvent = { type: string; account?: { address: string } | null }

const ACCOUNT = { address: "8sQ9fW3xYZt1LDPRMvCVoZTnKLuGXT3qZKkNd3iCLhVj" }

const connectedDapp = () => {
  let emit: (event: ProviderEvent) => void = () => {}
  const send = vi.fn((_message: string, _request: unknown, subscriber?: typeof emit) => {
    if (subscriber) emit = subscriber
    return new Promise(() => {})
  })
  // biome-ignore lint/suspicious/noExplicitAny: SendRequest's overloads don't matter to the provider logic under test
  const provider = getSolanaProvider(send as any)
  const events: string[] = []
  for (const type of ["connect", "disconnect", "accountChanged"])
    provider.on(type as "connect", () => events.push(type))
  emit({ type: "connect", account: ACCOUNT })
  return { emit, events }
}

describe("getSolanaProvider events", () => {
  it("tells the dapp it connected", () => {
    const { events } = connectedDapp()

    expect(events).toEqual(["connect"])
  })

  it("stays quiet when a resumed subscription restates the connected account", () => {
    const { emit, events } = connectedDapp()
    events.length = 0

    emit({ type: "connect", account: ACCOUNT })

    expect(events).toEqual([])
  })

  it("tells the dapp it connected again after a disconnect", () => {
    const { emit, events } = connectedDapp()
    emit({ type: "disconnect" })
    events.length = 0

    emit({ type: "connect", account: ACCOUNT })

    expect(events).toEqual(["connect"])
  })
})
