import type { SubGammaToken } from "@talismn/chaindata-provider"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TokenLogo } from "../TokenLogo"

const engy: SubGammaToken = {
  id: "bittensor:substrate-gamma:53",
  type: "substrate-gamma",
  platform: "polkadot",
  networkId: "bittensor",
  netuid: 53,
  subnetName: "engy",
  subnetSymbol: "ب",
  symbol: "بSN53",
  name: "SN53 engy credits",
  decimals: 9,
  isDefault: true,
  isTransferable: false,
}

let token: SubGammaToken = engy

vi.mock("@ui/state/chaindata", () => ({ useToken: () => token }))

const badge = () => screen.getByRole("img", { name: "Gamma credits" })

describe("TokenLogo", () => {
  beforeEach(() => {
    token = engy
  })

  it("names the gamma badge for screen readers and keeps its glyph out of the text", () => {
    const { container } = render(<TokenLogo tokenId={token.id} />)

    expect(badge()).toBeTruthy()
    expect(container.textContent).toBe("")
  })

  it("marks the gamma badge with the subnet's own symbol", () => {
    render(<TokenLogo tokenId={token.id} />)

    expect(badge().dataset.symbol).toBe("ب")
  })

  it("falls back to γ for a gamma token without a subnet symbol", () => {
    const { subnetSymbol: _, ...withoutSymbol } = engy
    token = withoutSymbol
    render(<TokenLogo tokenId={token.id} />)

    expect(badge().dataset.symbol).toBe("γ")
  })
})
