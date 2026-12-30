import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { ToastApi } from '../hooks/useToast'
import { ToastContext } from '../hooks/useToast'
import type { Toast } from '../lib/toasts'
import { TOAST_EXIT_MS, lifetimeOf, toastReducer } from '../lib/toasts'
import { CheckIcon } from './icons'
import './Toaster.css'

/**
 * Provides the toast functions and draws the stack at the bottom of the screen. The
 * regions are always in the page so screen readers announce what is added to them.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, dispatch] = useReducer(toastReducer, [])
  const nextId = useRef(1)
  const timers = useRef(new Map<number, number>())

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    dispatch({ type: 'leave', id })
    window.setTimeout(() => dispatch({ type: 'remove', id }), TOAST_EXIT_MS)
  }, [])

  const show = useCallback(
    (tone: Toast['tone'], text: string) => {
      const id = nextId.current
      nextId.current += 1
      dispatch({ type: 'show', id, tone, text })
      const lifetime = lifetimeOf(tone)
      if (lifetime !== null)
        timers.current.set(
          id,
          window.setTimeout(() => dismiss(id), lifetime),
        )
    },
    [dismiss],
  )

  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach((timer) => window.clearTimeout(timer))
  }, [])

  const api = useMemo<ToastApi>(
    () => ({ done: (text) => show('done', text), problem: (text) => show('problem', text) }),
    [show],
  )
  const render = (toast: Toast) => (
    <div key={toast.id} className={`toast toast-${toast.tone}${toast.leaving ? ' leaving' : ''}`}>
      {toast.tone === 'done' && <CheckIcon />}
      <p>{toast.text}</p>
      {toast.tone === 'problem' && (
        <button type="button" className="link-button" onClick={() => dismiss(toast.id)}>
          Dismiss
        </button>
      )}
    </div>
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toaster">
        <div role="status" aria-live="polite">
          {toasts.filter((toast) => toast.tone === 'done').map(render)}
        </div>
        <div role="alert" aria-live="assertive">
          {toasts.filter((toast) => toast.tone === 'problem').map(render)}
        </div>
      </div>
    </ToastContext.Provider>
  )
}
