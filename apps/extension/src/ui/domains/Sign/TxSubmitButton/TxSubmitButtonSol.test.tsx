import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ButtonHTMLAttributes } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const FROM = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"

const { solSubmit, getLatestBlockhash } = vi.hoisted(() => ({
  solSubmit: vi.fn(async () => ({ signature: "sig" })),
  getLatestBlockhash: vi.fn(),
}))
vi.mock("@ui/api", () => ({ api: { solSubmit } }))
vi.mock("@ui/components/Notifications", () => ({ notify: vi.fn() }))
vi.mock("@ui/hooks/useReportPayloadLock", () => ({ useReportPayloadLock: () => vi.fn() }))
vi.mock("@ui/state/accounts", () => ({
  useAccountByAddress: () => ({ type: "keypair", address: FROM }),
}))
vi.mock("@core/domains/keyring/exports", () => ({
  isAccountPlatformSolana: () => true,
  isAccountOwned: () => true,
}))
vi.mock("@ui/util/solana/useSolanaRpc", () => ({
  getFrontEndSolanaRpc: () => ({ getLatestBlockhash: () => ({ send: getLatestBlockhash }) }),
}))
// the transaction is a stand-in: serialising it reads back the blockhash it would be signed with
vi.mock("@talismn/solana", () => ({
  parseTransactionInfo: () => ({ feePayer: FROM }),
  setTransactionBlockhash: (tx: object, blockhash: string) => ({ ...tx, blockhash }),
  serializeTransaction: (tx: { blockhash: string }) => tx.blockhash,
}))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (value: string) => value }) }))
vi.mock("../SignApproveButton", () => ({
  SignApproveButton: ({ processing, primary: _, ...props }: Record<string, unknown>) => (
    <button
      type="button"
      disabled={!!processing}
      {...(props as ButtonHTMLAttributes<HTMLButtonElement>)}
    />
  ),
}))
vi.mock("../SignLedgerSolana", () => ({ SignLedgerSolana: () => null }))

import type { SolTransaction } from "@talismn/solana"

import { TxSubmitButtonSol } from "./TxSubmitButtonSol"

const BUILT = { blockhash: "built" } as unknown as SolTransaction

const renderButton = (withLatestBlockhash?: true) =>
  render(
    <TxSubmitButtonSol
      tx={{
        platform: "solana",
        networkId: "solana-mainnet",
        payload: BUILT,
        ...(withLatestBlockhash && { withLatestBlockhash }),
      }}
      containerId="test"
      label="Confirm Swap"
      onSubmit={vi.fn()}
    />
  )

describe("TxSubmitButtonSol", () => {
  beforeEach(() => {
    solSubmit.mockClear()
    getLatestBlockhash.mockReset()
    getLatestBlockhash.mockResolvedValue({ value: { blockhash: "latest" } })
  })

  it("signs a transaction that asks for it with the latest blockhash, read when the user signs", async () => {
    renderButton(true)
    expect(getLatestBlockhash).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText("Confirm Swap"))

    await waitFor(() =>
      expect(solSubmit).toHaveBeenCalledWith("solana-mainnet", "latest", undefined)
    )
  })

  it("signs any other transaction as built", async () => {
    renderButton()

    fireEvent.click(screen.getByText("Confirm Swap"))

    await waitFor(() =>
      expect(solSubmit).toHaveBeenCalledWith("solana-mainnet", "built", undefined)
    )
    expect(getLatestBlockhash).not.toHaveBeenCalled()
  })
})
