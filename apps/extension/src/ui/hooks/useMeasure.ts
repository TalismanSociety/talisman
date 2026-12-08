import { useLayoutEffect, useState } from "react"

type MeasuredRect = Pick<
  DOMRectReadOnly,
  "x" | "y" | "width" | "height" | "top" | "left" | "bottom" | "right"
>

const EMPTY_RECT: MeasuredRect = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
}

export const useMeasure = <E extends Element>() => {
  const [element, ref] = useState<E | null>(null)
  const [rect, setRect] = useState(EMPTY_RECT)

  useLayoutEffect(() => {
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { x, y, width, height, top, left, bottom, right } = entry.contentRect
      setRect({ x, y, width, height, top, left, bottom, right })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  return [ref, rect] as const
}
