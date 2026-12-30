import { createContext, useContext } from 'react'

export type ToastApi = {
  /** Confirms something that just happened, such as "Sale logged". */
  done: (text: string) => void
  /** Reports something that went wrong. Stays until dismissed. */
  problem: (text: string) => void
}

export const ToastContext = createContext<ToastApi>({ done: () => undefined, problem: () => undefined })

export function useToast(): ToastApi {
  return useContext(ToastContext)
}
