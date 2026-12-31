import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

const LEAVE_MS = 90

type Props = {
  screenKey: string
  /** How deep the screen sits; going deeper slides forward, coming back slides back. */
  depth: number
  children: ReactNode
}

/**
 * Eases one screen into the next. When `screenKey` changes, the screen that was showing
 * fades out for a moment, then the new one comes in from the direction of travel.
 * Changes within a screen (a tab, a filter) keep the same key and are not animated here.
 */
export function ScreenTransition({ screenKey, depth, children }: Props) {
  const [shown, setShown] = useState({ key: screenKey, depth, travel: 'same' })
  const lastShown = useRef(children)
  const leaving = shown.key !== screenKey
  if (!leaving) lastShown.current = children

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => {
      window.scrollTo(0, 0)
      setShown((previous) => ({
        key: screenKey,
        depth,
        travel: depth > previous.depth ? 'forward' : depth < previous.depth ? 'back' : 'same',
      }))
    }, LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, screenKey, depth])

  return (
    <div key={shown.key} className={leaving ? 'screen leaving' : 'screen'} data-travel={shown.travel}>
      {leaving ? lastShown.current : children}
    </div>
  )
}
