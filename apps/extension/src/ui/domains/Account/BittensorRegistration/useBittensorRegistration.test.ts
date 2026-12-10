import type { Account } from "@core/domains/keyring/exports"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import { createElement, type PropsWithChildren } from "react"
import { describe, expect, it, vi } from "vitest"

import { shouldOfferRegistration, useBittensorRegistrationCheck } from "./useBittensorRegistration"

const rpc = vi.hoisted(() => ({ isDown: true, pending: [] as (() => void)[] }))

vi.mock("@ui/api", () => ({
  api: {
    subSend: (_networkId: string, method: string) =>
      new Promise((resolve, reject) => {
        const answer = () =>
          rpc.isDown
            ? reject(new Error("rpc down"))
            : resolve(method === "chain_getFinalizedHead" ? "0x01" : "0x02")
        if (rpc.isDown) answer()
        else rpc.pending.push(answer)
      }),
  },
}))

const ROTATING: Account = {
  type: "keypair",
  curve: "bittensor-mldsa65-rotating",
  address: "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps",
  name: "Rotating",
  createdAt: 0,
  pqDescriptor: `0x0204${"11".repeat(64)}`,
}

describe("shouldOfferRegistration", () => {
  it.each([
    [["unregistered", "unregistered"], true],
    [["unregistered", "unknown"], true],
    [["registered", "unregistered"], false],
    [["unknown", "unknown"], false],
    [["not-needed", "not-needed"], false],
    [[], false],
  ] as const)("%j → %s", (registrations, expected) => {
    expect(shouldOfferRegistration([...registrations])).toBe(expected)
  })
})

describe("useBittensorRegistrationCheck", () => {
  it("stays failed while it retries a check that has never answered", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: PropsWithChildren) =>
      createElement(QueryClientProvider, { client }, children)
    const { result } = renderHook(() => useBittensorRegistrationCheck(ROTATING, "bittensor"), {
      wrapper,
    })
    await waitFor(() => expect(result.current.hasCheckFailed).toBe(true))

    rpc.isDown = false
    act(() => void client.refetchQueries({ queryKey: ["isRegisteredOnBittensor"] }))
    await waitFor(() => expect(rpc.pending.length).toBe(1))
    expect(result.current).toMatchObject({ registration: "unknown", hasCheckFailed: true })

    await act(async () => {
      while (rpc.pending.length) {
        rpc.pending.shift()?.()
        await Promise.resolve()
      }
    })
    await waitFor(() => expect(result.current.registration).toBe("registered"))
    expect(result.current.hasCheckFailed).toBe(false)
  })
})
