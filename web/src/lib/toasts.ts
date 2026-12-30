// The queue behind the toasts at the bottom of the screen, as plain data so it can be
// tested without a browser.

export type Toast = {
  id: number
  tone: 'done' | 'problem'
  text: string
  /** True while the toast plays its exit before being removed. */
  leaving: boolean
}

export type ToastAction =
  | { type: 'show'; id: number; tone: Toast['tone']; text: string }
  | { type: 'leave'; id: number }
  | { type: 'remove'; id: number }

/** How long a confirmation stays up. Problems stay until they are dismissed. */
export const TOAST_LIFETIME_MS = 4000
export const TOAST_EXIT_MS = 200
const MAX_VISIBLE = 3

export function toastReducer(toasts: Toast[], action: ToastAction): Toast[] {
  switch (action.type) {
    case 'show': {
      // Saying the same thing twice in a row replaces the earlier copy.
      const others = toasts.filter((toast) => toast.text !== action.text || toast.leaving)
      const next = [...others, { id: action.id, tone: action.tone, text: action.text, leaving: false }]
      const overflow = next.filter((toast) => !toast.leaving).length - MAX_VISIBLE
      if (overflow <= 0) return next
      // When the stack is full the oldest confirmations make room; problems are kept.
      let toDrop = overflow
      return next.filter((toast) => {
        if (toDrop > 0 && toast.tone === 'done' && !toast.leaving && toast.id !== action.id) {
          toDrop -= 1
          return false
        }
        return true
      })
    }
    case 'leave':
      return toasts.map((toast) => (toast.id === action.id ? { ...toast, leaving: true } : toast))
    case 'remove':
      return toasts.filter((toast) => toast.id !== action.id)
  }
}

/** Confirmations time out on their own; problems wait for the owner. */
export function lifetimeOf(tone: Toast['tone']): number | null {
  return tone === 'done' ? TOAST_LIFETIME_MS : null
}
