import { useId, useMemo } from "react"

import { computeTalismanOrb } from "../computeTalismanOrb"
import type { TalismanOrbLogo } from "../logos"

export const useTalismanOrb = (seed: string, logo?: TalismanOrbLogo) => {
  const id = useId()

  return useMemo(() => {
    return {
      id, // multiple avatars should cohabit on the same page
      ...computeTalismanOrb(seed, logo),
    }
  }, [id, seed, logo])
}
