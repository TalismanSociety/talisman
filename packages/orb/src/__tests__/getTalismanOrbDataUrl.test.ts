import { describe, expect, it } from "vitest"

import { computeTalismanOrb } from "../computeTalismanOrb"
import { getTalismanOrbDataUrl } from "../util/getTalismanOrbDataUrl"

// Known Solana address
const SOLANA_ADDRESS = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
// Known Ethereum address
const ETH_ADDRESS = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
// Known Substrate address (Alice)
const SUBSTRATE_ADDRESS = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
// Alice on Polkadot
const POLKADOT_ADDRESS = "15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5"
const BITCOIN_ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"

const decodeSvg = (url: string) => atob(url.replace("data:image/svg+xml;base64,", ""))

describe("computeTalismanOrb", () => {
  it("returns different output for different seeds", () => {
    const a = computeTalismanOrb(SOLANA_ADDRESS)
    const b = computeTalismanOrb(ETH_ADDRESS)
    expect(a.bgColor1).not.toEqual(b.bgColor1)
  })

  it("returns valid hex colors", () => {
    const result = computeTalismanOrb(ETH_ADDRESS)
    const hexColorRegex = /^#[0-9A-F]{6}$/i
    expect(result.bgColor1).toMatch(hexColorRegex)
    expect(result.bgColor2).toMatch(hexColorRegex)
    expect(result.glowColor).toMatch(hexColorRegex)
  })

  it("returns valid transform string", () => {
    const result = computeTalismanOrb(ETH_ADDRESS)
    expect(result.transform).toMatch(/^rotate\(\d+ 32 32\)$/)
  })

  it("draws the same orb for an account on every Substrate network", () => {
    expect(computeTalismanOrb(POLKADOT_ADDRESS)).toEqual(computeTalismanOrb(SUBSTRATE_ADDRESS))
  })

  it("draws the same orb for an Ethereum address in any letter case", () => {
    expect(computeTalismanOrb(ETH_ADDRESS.toLowerCase())).toEqual(computeTalismanOrb(ETH_ADDRESS))
  })

  it("draws no logo for addresses without one", () => {
    expect(computeTalismanOrb(BITCOIN_ADDRESS).logo).toBeNull()
    expect(computeTalismanOrb("not-a-real-address").logo).toBeNull()
  })

  it("keeps the colours when the logo is overridden", () => {
    const { logo, ...colours } = computeTalismanOrb(SUBSTRATE_ADDRESS, "bittensor")
    const { logo: _, ...defaultColours } = computeTalismanOrb(SUBSTRATE_ADDRESS)
    expect(logo).toBe("bittensor")
    expect(colours).toEqual(defaultColours)
  })
})

describe("getTalismanOrbDataUrl", () => {
  it("returns a valid base64 data URI", () => {
    const url = getTalismanOrbDataUrl(SOLANA_ADDRESS)
    expect(url).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/)
  })

  it("decodes to valid SVG", () => {
    const url = getTalismanOrbDataUrl(ETH_ADDRESS)
    const base64 = url.replace("data:image/svg+xml;base64,", "")
    const svg = atob(base64)
    expect(svg).toContain("<svg")
    expect(svg).toContain("</svg>")
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
  })

  it("includes ethereum logo for eth address", () => {
    const url = getTalismanOrbDataUrl(ETH_ADDRESS)
    const svg = atob(url.replace("data:image/svg+xml;base64,", ""))
    expect(svg).toContain('class="orb-type"')
    expect(svg).toContain("M12.8101 32.76") // ethereum diamond path
  })

  it("includes solana logo for solana address", () => {
    const url = getTalismanOrbDataUrl(SOLANA_ADDRESS)
    const svg = atob(url.replace("data:image/svg+xml;base64,", ""))
    expect(svg).toContain('class="orb-type"')
    expect(svg).toContain("M70.6648 50.1769") // solana path
  })

  it("includes polkadot logo for polkadot address", () => {
    const url = getTalismanOrbDataUrl(SUBSTRATE_ADDRESS)
    const svg = atob(url.replace("data:image/svg+xml;base64,", ""))
    expect(svg).toContain('class="orb-type"')
    expect(svg).toContain('cx="16.9926" cy="2.83173"') // polkadot dot grid
  })

  it("draws the bittensor logo instead of the polkadot one when asked", () => {
    const svg = decodeSvg(getTalismanOrbDataUrl(SUBSTRATE_ADDRESS, "bittensor"))
    expect(svg).toContain("M4.20703 1.8877") // bittensor tau path
    expect(svg).not.toContain('cx="16.9926" cy="2.83173"')
  })

  it("includes correct gradient colors from computation", () => {
    const data = computeTalismanOrb(ETH_ADDRESS)
    const url = getTalismanOrbDataUrl(ETH_ADDRESS)
    const svg = atob(url.replace("data:image/svg+xml;base64,", ""))
    expect(svg).toContain(data.bgColor1)
    expect(svg).toContain(data.bgColor2)
    expect(svg).toContain(data.glowColor)
  })

  it("is deterministic", () => {
    const a = getTalismanOrbDataUrl(SOLANA_ADDRESS)
    const b = getTalismanOrbDataUrl(SOLANA_ADDRESS)
    expect(a).toBe(b)
  })
})
