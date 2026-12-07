import { type Balance, getGammaBorrowed } from "@talismn/balances"

/**
 * Borrowed gamma is in no balance's own total, so a borrower without gamma of its own has a zero
 * balance that the zero-balance filters would hide.
 */
export const holdsGammaBorrowed = (balance: Balance) =>
  balance.source === "substrate-gamma" && getGammaBorrowed(balance.toJSON()) !== null
