import { type RefObject, useEffect, useState } from "react"

export const useIntersection = (
  ref: RefObject<Element | null>,
  { root, rootMargin, threshold }: IntersectionObserverInit
) => {
  const [entry, setEntry] = useState<IntersectionObserverEntry | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const observer = new IntersectionObserver(([latest]) => setEntry(latest ?? null), {
      root,
      rootMargin,
      threshold,
    })
    observer.observe(element)
    return () => {
      setEntry(null)
      observer.disconnect()
    }
  }, [ref, root, rootMargin, threshold])

  return entry
}
