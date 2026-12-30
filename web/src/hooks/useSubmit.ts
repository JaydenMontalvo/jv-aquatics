import { useCallback, useState } from 'react'
import { errorMessage } from '../api/errors'

/** Tracks one write: whether it is in flight and what went wrong, in plain words. */
export function useSubmit(): {
  busy: boolean
  error: string | null
  run: (action: () => Promise<void>) => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }, [])

  return { busy, error, run }
}
