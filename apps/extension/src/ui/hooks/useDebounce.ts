import { type DependencyList, useEffect, useRef } from "react"

export const useDebounce = (fn: () => void, ms: number, deps: DependencyList) => {
  const latestFn = useRef(fn)

  useEffect(() => {
    latestFn.current = fn
  }, [fn])

  useEffect(() => {
    const timeout = setTimeout(() => latestFn.current(), ms)
    return () => clearTimeout(timeout)
  }, [ms, ...deps])
}
