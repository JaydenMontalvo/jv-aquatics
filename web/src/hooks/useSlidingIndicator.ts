import type { CSSProperties, RefObject } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'

type Box = { x: number; y: number; width: number; height: number }

/**
 * Measures the current item inside a container so a highlight can slide to it. Put the
 * returned ref on the container; the current item is the one marked aria-current or
 * aria-pressed. `watch` is whatever changes when the current item does.
 */
export function useSlidingIndicator<T extends HTMLElement>(watch: unknown): [RefObject<T>, CSSProperties, boolean] {
  const container = useRef<T>(null)
  const [box, setBox] = useState<Box | null>(null)
  // The first placement must not animate, or the highlight would fly in from the corner.
  const [settled, setSettled] = useState(false)

  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    const measure = () => {
      const current = element.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]')
      if (!current) return setBox(null)
      const outer = element.getBoundingClientRect()
      const inner = current.getBoundingClientRect()
      setBox({
        x: inner.left - outer.left + element.scrollLeft,
        y: inner.top - outer.top + element.scrollTop,
        width: inner.width,
        height: inner.height,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [watch])

  useLayoutEffect(() => {
    if (box === null || settled) return
    const frame = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(frame)
  }, [box, settled])

  const style: CSSProperties = box
    ? { transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height, opacity: 1 }
    : { opacity: 0 }
  return [container, style, settled]
}
