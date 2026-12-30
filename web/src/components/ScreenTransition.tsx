import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

const LEAVE_MS = 90

/**
 * Eases one screen into the next. When `screenKey` changes, the screen that was showing
 * fades out for a moment, then the new one fades in and rises. Changes within a screen
 * (a tab, a filter) keep the same key and are not animated here.
 */
export function ScreenTransition({ screenKey, children }: { screenKey: string; children: ReactNode }) {
  const [shownKey, setShownKey] = useState(screenKey)
  const lastShown = useRef(children)
  const leaving = shownKey !== screenKey
  if (!leaving) lastShown.current = children

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => {
      window.scrollTo(0, 0)
      setShownKey(screenKey)
    }, LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, screenKey])

  return (
    <div key={shownKey} className={leaving ? 'screen leaving' : 'screen'}>
      {leaving ? lastShown.current : children}
    </div>
  )
}
