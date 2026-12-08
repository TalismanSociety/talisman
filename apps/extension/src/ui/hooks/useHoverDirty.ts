import { type RefObject, useEffect, useState } from "react"

export const useHoverDirty = (ref: RefObject<Element | null>) => {
  const [isHovered, setIsHovered] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const onMouseOver = () => setIsHovered(true)
    const onMouseOut = () => setIsHovered(false)
    element.addEventListener("mouseover", onMouseOver)
    element.addEventListener("mouseout", onMouseOut)
    return () => {
      element.removeEventListener("mouseover", onMouseOver)
      element.removeEventListener("mouseout", onMouseOut)
    }
  }, [ref])

  return isHovered
}
