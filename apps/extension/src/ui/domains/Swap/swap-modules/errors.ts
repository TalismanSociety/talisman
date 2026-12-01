/** The provider cannot take the swap right now: paused, migrating, a closed lane, a full rate limit */
export class SwapProviderUnavailableError extends Error {
  readonly name = "SwapProviderUnavailableError"
}

/** The provider quoted a route it cannot build a transaction for: its own simulation of the route reverts */
export class SwapRouteUnbuildableError extends Error {
  readonly name = "SwapRouteUnbuildableError"
}

/**
 * The provider's service gave no answer: no response, a rate limit or a server error. Its quotes
 * are missing, not refused, so another provider's quote may not be the best one there is.
 */
export class SwapProviderUnreachableError extends Error {
  readonly name = "SwapProviderUnreachableError"
}
