import { render } from "@testing-library/react"
import BigNumber from "bignumber.js"
import { describe, expect, it, vi } from "vitest"
import { SwapNetValue } from "../components/SwapValueAfterFees"

vi.mock("@ui/state/settings", () => ({ useSelectedCurrency: () => "usd" }))
vi.mock("@ui/domains/Asset/Fiat", () => ({
  Fiat: ({ amount, className }: { amount: number; className?: string }) => (
    <span data-testid="net" className={className}>
      {Object.is(amount, -0) ? "-0" : amount}
    </span>
  ),
}))

const renderNet = (net: string) => render(<SwapNetValue net={BigNumber(net)} />).getByTestId("net")

describe("SwapNetValue", () => {
  it("shows a negative value in the warning colour", () => {
    const net = renderNet("-1.5")

    expect(net.textContent).toBe("-1.5")
    expect(net.className).toContain("text-alert-warn")
  })

  it("shows a value that rounds to zero cents as zero, not as a negative", () => {
    const net = renderNet("-0.004")

    expect(net.textContent).toBe("0")
    expect(net.className).not.toContain("text-alert-warn")
  })

  it("shows a positive value as it is", () => {
    expect(renderNet("12.3456").textContent).toBe("12.3456")
  })
})
