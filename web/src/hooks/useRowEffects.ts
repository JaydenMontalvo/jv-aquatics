import { useCallback, useEffect, useRef, useState } from 'react'

const FLASH_MS = 1300
const EXIT_MS = 260

/**
 * Tracks which table row just changed (it gets a soft highlight that fades) and which
 * row is on its way out (it collapses before the list is reloaded).
 */
export function useRowEffects(): {
  flashId: number | null
  leavingId: number | null
  flash: (id: number) => void
  /** Collapses the row, then resolves so the caller can reload the list. */
  leave: (id: number) => Promise<void>
  rowClass: (id: number, base?: string) => string | undefined
} {
  const [flashId, setFlashId] = useState<number | null>(null)
  const [leavingId, setLeavingId] = useState<number | null>(null)
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const flash = useCallback((id: number) => {
    window.clearTimeout(timer.current)
    setFlashId(id)
    timer.current = window.setTimeout(() => setFlashId(null), FLASH_MS)
  }, [])

  const leave = useCallback(
    (id: number) =>
      new Promise<void>((resolve) => {
        setLeavingId(id)
        window.setTimeout(() => {
          setLeavingId(null)
          resolve()
        }, EXIT_MS)
      }),
    [],
  )

  const rowClass = (id: number, base = '') => {
    const name = [base, id === flashId ? 'row-flash' : '', id === leavingId ? 'row-leaving' : '']
      .filter(Boolean)
      .join(' ')
    return name || undefined
  }

  return { flashId, leavingId, flash, leave, rowClass }
}
