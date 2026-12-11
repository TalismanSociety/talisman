import { computeTalismanOrb } from "../computeTalismanOrb"
import type { TalismanOrbLogo } from "../logos"

const logoSvg = (logo: TalismanOrbLogo | null): string => {
  switch (logo) {
    case "polkadot":
      return '<g opacity="0.75" transform="scale(1.0323) translate(14 12)" fill="white" class="orb-type"><circle cx="16.9926" cy="2.83173" r="2.83173"/><circle cx="9.91302" cy="7.47004" r="2.83173"/><circle cx="24.0705" cy="7.47004" r="2.83173"/><circle cx="16.9926" cy="10.8874" r="2.83173"/><circle cx="2.83173" cy="11.1316" r="2.83173"/><circle cx="31.1501" cy="11.1316" r="2.83173"/><circle cx="9.91302" cy="15.2815" r="2.83173"/><circle cx="24.0705" cy="15.2815" r="2.83173"/><circle cx="2.83173" cy="18.6993" r="2.83173"/><circle cx="16.9926" cy="18.9433" r="2.83173"/><circle cx="31.1501" cy="18.6993" r="2.83173"/><circle cx="9.91302" cy="23.0931" r="2.83173"/><circle cx="24.0705" cy="23.0931" r="2.83173"/><circle cx="2.83173" cy="26.2667" r="2.83173"/><circle cx="16.9926" cy="26.999" r="2.83173"/><circle cx="31.1501" cy="26.2667" r="2.83173"/><circle cx="9.91302" cy="30.905" r="2.83173"/><circle cx="24.0705" cy="30.905" r="2.83173"/><circle cx="16.9926" cy="35.0548" r="2.83173"/></g>'
    case "ethereum":
      return '<g opacity="0.75" transform="scale(0.7) translate(14 14)" class="orb-type"><path d="M12.8101 32.76L32.0001 44.62L51.1901 32.76L32.0001 -0.0699997L12.8101 32.76Z" fill="white"/><path d="M12.8101 36.48L32.0001 48.43L51.1901 36.48L32.0001 63.93L12.8101 36.48Z" fill="white"/></g>'
    case "solana":
      return '<g opacity="0.75" class="orb-type" transform="scale(0.45) translate(37.5, 37.5)"><path d="M70.6648 50.1769L58.9393 62.775C58.6844 63.0486 58.376 63.2668 58.0332 63.4159C57.6905 63.5651 57.3208 63.6419 56.9472 63.6417H1.36128C1.09605 63.6417 0.836598 63.5641 0.614804 63.4184C0.393011 63.2727 0.218536 63.0652 0.112817 62.8215C0.00709765 62.5779 -0.0252603 62.3085 0.0197186 62.0467C0.0646974 61.7848 0.185054 61.5418 0.366 61.3476L12.1006 48.7496C12.3548 48.4766 12.6623 48.2589 13.0039 48.1098C13.3455 47.9607 13.714 47.8834 14.0866 47.8828H69.6695C69.9348 47.8828 70.1942 47.9604 70.416 48.1062C70.6378 48.2519 70.8123 48.4593 70.918 48.703C71.0237 48.9467 71.0561 49.216 71.0111 49.4778C70.9661 49.7397 70.8458 49.9827 70.6648 50.1769V50.1769ZM58.9393 24.8081C58.6844 24.5345 58.376 24.3163 58.0332 24.1672C57.6905 24.0181 57.3208 23.9412 56.9472 23.9414H1.36128C1.09605 23.9414 0.836598 24.019 0.614804 24.1647C0.393011 24.3105 0.218536 24.5179 0.112817 24.7616C0.00709765 25.0053 -0.0252603 25.2746 0.0197186 25.5364C0.0646974 25.7983 0.185054 26.0413 0.366 26.2355L12.1006 38.8336C12.3548 39.1065 12.6623 39.3242 13.0039 39.4733C13.3455 39.6224 13.714 39.6997 14.0866 39.7003H69.6695C69.9348 39.7003 70.1942 39.6227 70.416 39.477C70.6378 39.3313 70.8123 39.1238 70.918 38.8801C71.0237 38.6365 71.0561 38.3671 71.0111 38.1053C70.9661 37.8434 70.8458 37.6004 70.6648 37.4062L58.9393 24.8081ZM1.36128 15.7589H56.9472C57.3208 15.7591 57.6905 15.6822 58.0332 15.5331C58.376 15.384 58.6844 15.1658 58.9393 14.8922L70.6648 2.29413C70.8458 2.09986 70.9661 1.85688 71.0111 1.59502C71.0561 1.33317 71.0237 1.06385 70.918 0.820169C70.8123 0.576485 70.6378 0.369047 70.416 0.223341C70.1942 0.0776352 69.9348 8.97308e-06 69.6695 0L14.0866 0C13.714 0.000635258 13.3455 0.077888 13.0039 0.226975C12.6623 0.376063 12.3548 0.593811 12.1006 0.866739L0.369025 13.4648C0.188254 13.6588 0.0679503 13.9016 0.0228694 14.1631C-0.0222115 14.4247 0.00988974 14.6938 0.115236 14.9373C0.220583 15.1809 0.394595 15.3884 0.615931 15.5343C0.837268 15.6802 1.09631 15.7583 1.36128 15.7589V15.7589Z" fill="white"/></g>'
    case "bittensor":
      return '<g transform="translate(15.5544 16.5458) scale(3.2)" class="orb-type"><path d="M4.20703 1.8877C5.35424 1.8877 6.26244 2.78377 6.2627 3.91602V8.35156C6.2627 9.67277 6.35854 10.3812 7.55371 10.4756C7.17125 10.8059 6.64506 10.9476 6.16699 10.9004H6.07129C5.01967 10.9003 4.20708 10.0507 4.20703 9.0127V1.8877ZM10.2783 0C10.2783 1.03809 9.4658 1.88768 8.41406 1.8877H0C0 0.849674 0.860403 0.000121755 1.86426 0H10.2783Z" fill="white"/></g>'
    default:
      return ""
  }
}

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

  const svg = `<svg viewBox="0 0 64 64" version="1.1" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}-bg"><stop offset="20%" stop-color="${bgColor1}"/><stop offset="100%" stop-color="${bgColor2}"/></linearGradient><radialGradient id="${id}-circle"><stop offset="10%" stop-color="${glowColor}"/><stop offset="100%" stop-color="transparent"/></radialGradient><clipPath id="${id}-clip"><circle cx="32" cy="32" r="32"/></clipPath></defs><g clip-path="url(#${id}-clip)"><g transform="${transform}"><rect fill="url(#${id}-bg)" x="0" y="0" width="64" height="64"/><circle fill="url(#${id}-circle)" cx="${cx}" cy="${cy}" r="45" opacity="0.7"/></g>${logoSvg(logo)}</g></svg>`

  return `data:image/svg+xml;base64,${btoa(svg)}`
}
