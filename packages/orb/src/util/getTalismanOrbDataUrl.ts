import { computeTalismanOrb } from "../computeTalismanOrb"
import { ORB_LOGO_SVG, type TalismanOrbLogo } from "../logos"

/**
 * Returns a base64 encoded data url for the Talisman Orb svg.
 * Pure implementation — no React or react-dom dependency.
 */
export const getTalismanOrbDataUrl = (
  address: string,
  logoOverride?: TalismanOrbLogo
): `data:image/svg+xml;base64,${string}` => {
  const { bgColor1, bgColor2, glowColor, transform, cx, cy, logo } = computeTalismanOrb(
    address,
    logoOverride
  )

  // Standalone SVGs embedded as data URIs don't share a DOM, so a fixed ID prefix is safe
  const id = "orb"

  const svg = `<svg viewBox="0 0 64 64" version="1.1" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}-bg"><stop offset="20%" stop-color="${bgColor1}"/><stop offset="100%" stop-color="${bgColor2}"/></linearGradient><radialGradient id="${id}-circle"><stop offset="10%" stop-color="${glowColor}"/><stop offset="100%" stop-color="transparent"/></radialGradient><clipPath id="${id}-clip"><circle cx="32" cy="32" r="32"/></clipPath></defs><g clip-path="url(#${id}-clip)"><g transform="${transform}"><rect fill="url(#${id}-bg)" x="0" y="0" width="64" height="64"/><circle fill="url(#${id}-circle)" cx="${cx}" cy="${cy}" r="45" opacity="0.7"/></g>${logo ? ORB_LOGO_SVG[logo] : ""}</g></svg>`

  return `data:image/svg+xml;base64,${btoa(svg)}`
}
