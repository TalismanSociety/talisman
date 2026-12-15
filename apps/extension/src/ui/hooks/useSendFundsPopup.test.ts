import { Balances } from "@talismn/balances"
import type { Token } from "@talismn/chaindata-provider"
import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { makeBalance, makeToken } from "../domains/Asset/__tests__/tokenPickerFixtures"

const HELD = makeToken("held", "TAO")
const OTHER_HELD = makeToken("other-held", "DOT")
const NOT_HELD = makeToken("not-held", "ξ")
const GAMMA = {
  ...makeToken("gamma", "γSN51"),
  type: "substrate-gamma",
  isTransferable: false,
} as Token
const LOCKED_ALPHA = {
  ...makeToken("locked-alpha", "α"),
  type: "substrate-dtao",
  isTransferable: false,
} as Token

const sendFundsOpen = vi.hoisted(() => vi.fn())
vi.mock("@ui/api", () => ({ api: { sendFundsOpen } }))
vi.mock("@ui/state/accounts", () => ({ useAccounts: () => [{ address: "account" }] }))
vi.mock("@ui/state/balances", () => ({
  useBalances: () =>
    new Balances([
      makeBalance(HELD, 1),
      makeBalance(OTHER_HELD, 1),
      makeBalance(GAMMA, 1),
      makeBalance(LOCKED_ALPHA, 1),
    ]),
}))

import { useSendFundsPopup } from "./useSendFundsPopup"

const renderPopup = (tokenIds?: string[]) =>
  renderHook(() => useSendFundsPopup("token_details", undefined, undefined, tokenIds)).result
    .current

describe("useSendFundsPopup", () => {
  beforeEach(() => vi.clearAllMocks())

  it("opens the wizard with the given tokens", () => {
    const tokenIds = [HELD.id, NOT_HELD.id]

    renderPopup(tokenIds).openSendFundsPopup()

    expect(sendFundsOpen).toHaveBeenCalledExactlyOnceWith({
      entry: "token_details",
      from: undefined,
      tokenId: undefined,
      tokenIds,
      to: undefined,
    })
  })

  it("cannot send when none of the given tokens has a transferable balance", () => {
    const { canSendFunds, cannotSendFundsReason } = renderPopup([NOT_HELD.id])

    expect(canSendFunds).toBe(false)
    expect(cannotSendFundsReason).toBe("No tokens available to send")
  })

  it.each([
    ["gamma credits", GAMMA],
    ["alpha of a subnet that disabled transfers", LOCKED_ALPHA],
  ])("cannot send %s, even with a balance", (_, token) => {
    const { canSendFunds, cannotSendFundsReason } = renderPopup([token.id])

    expect(canSendFunds).toBe(false)
    expect(cannotSendFundsReason).toBe("This token is not transferable")
  })

  it("cannot send a single token that is not transferable", () => {
    const { canSendFunds, cannotSendFundsReason } = renderHook(() =>
      useSendFundsPopup("token_details", undefined, GAMMA.id)
    ).result.current

    expect(canSendFunds).toBe(false)
    expect(cannotSendFundsReason).toBe("This token is not transferable")
  })

  it("can send when one of the given tokens is transferable", () => {
    expect(renderPopup([GAMMA.id, HELD.id]).canSendFunds).toBe(true)
  })

  it("cannot send when no tokens are given by an asset page showing none", () => {
    expect(renderPopup([]).canSendFunds).toBe(false)
  })

  it("can send without a token restriction", () => {
    expect(renderPopup().canSendFunds).toBe(true)
  })
})
