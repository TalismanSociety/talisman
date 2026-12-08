import { type RefObject, useEffect, useRef } from "react"

const CLICK_AWAY_EVENTS = ["mousedown", "touchstart"] as const

export const useClickAway = (
  ref: RefObject<Element | null>,
  onClickAway: (event: Event) => void
) => {
  const latestOnClickAway = useRef(onClickAway)

  useEffect(() => {
    latestOnClickAway.current = onClickAway
  }, [onClickAway])

  useEffect(() => {
    const handler = (event: Event) => {
      if (ref.current && !ref.current.contains(event.target as Node))
        latestOnClickAway.current(event)
    }

    for (const eventName of CLICK_AWAY_EVENTS) document.addEventListener(eventName, handler)
    return () => {
      for (const eventName of CLICK_AWAY_EVENTS) document.removeEventListener(eventName, handler)
    }
  }, [ref])
}
