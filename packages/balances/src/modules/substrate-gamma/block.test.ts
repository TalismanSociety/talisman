import type { IChainConnectorDot } from "@talismn/chain-connectors"
import { describe, expect, it, vi } from "vitest"

import { watchSpecVersion } from "./block"

vi.mock("../../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

type Callback = (error: Error | null, result: { specVersion: number } | null) => void

const watch = () => {
  const unsubscribe = vi.fn()
  let push: Callback = () => {}
  const connector = {
    subscribe: async (...args: unknown[]) => {
      push = args[4] as Callback
      return unsubscribe
    },
  } as unknown as IChainConnectorDot

  const specVersions: number[] = []
  const errors: unknown[] = []
  const subscription = watchSpecVersion(connector, "bittensor").subscribe({
    next: (specVersion) => specVersions.push(specVersion),
    error: (error) => errors.push(error),
  })
  return {
    push: (...args: Parameters<Callback>) => push(...args),
    specVersions,
    errors,
    unsubscribe,
    subscription,
  }
}

describe("watchSpecVersion", () => {
  it("keeps the subscription through a StaleRpcError and emits the next upgrade", async () => {
    const { push, specVersions, errors, unsubscribe, subscription } = watch()
    await Promise.resolve()

    push(null, { specVersion: 498 })
    push(
      Object.assign(new Error("RPCs are stale/unavailable for chain bittensor"), {
        type: "STALE_RPC_ERROR",
      }),
      null
    )
    push(null, { specVersion: 498 })
    push(null, { specVersion: 499 })

    expect({ specVersions, errors, closed: subscription.closed }).toEqual({
      specVersions: [498, 499],
      errors: [],
      closed: false,
    })
    expect(unsubscribe).not.toHaveBeenCalled()
    subscription.unsubscribe()
  })

  it("ends with any other subscription error", async () => {
    const { push, specVersions, errors } = watch()
    await Promise.resolve()

    push(null, { specVersion: 498 })
    push(new Error("ws error"), null)

    expect({ specVersions, errors }).toEqual({
      specVersions: [498],
      errors: [new Error("ws error")],
    })
  })
})
