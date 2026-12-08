import { type EffectCallback, useEffect } from "react"

export const useEffectOnce = (effect: EffectCallback) => {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect runs on mount only
  useEffect(effect, [])
}
