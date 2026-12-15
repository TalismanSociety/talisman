import { type Balance, getGammaPositions } from "@talismn/balances"

/**
 * Borrowed gamma never counts in a total, so a borrower without gamma of its own has a zero
 * balance that the zero-balance filters would hide.
 */
export const holdsGammaBorrowed = (balance: Balance) =>
  balance.source === "substrate-gamma" && getGammaPositions(balance.toJSON()).borrowed !== null
