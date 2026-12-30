import { useEffect, useRef, useState } from 'react'

const DURATION_MS = 320

/**
 * Returns a number that runs from its previous value to the new one over a moment, so a
 * figure that changes in place is seen to change. The first value shows at once, and
 * people who ask for reduced motion always get the final figure immediately.
 */
export function useTicker(value: number): number {
  const [shown, setShown] = useState(value)
  const from = useRef(value)

  useEffect(() => {
    const start = from.current
    from.current = value
    if (start === value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value)
      return
    }
    let frame = 0
    const began = performance.now()
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / DURATION_MS)
      const eased = 1 - (1 - progress) ** 3
      setShown(Math.round(start + (value - start) * eased))
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    // A tab in the background gets no animation frames; make sure the real figure still lands.
    const settle = window.setTimeout(() => setShown(value), DURATION_MS + 80)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
    }
  }, [value])

  return shown
}
