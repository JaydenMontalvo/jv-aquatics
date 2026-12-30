import { useCallback, useEffect, useRef, useState } from 'react'

export type Resource<T> = {
  data: T | undefined
  error: unknown
  /** True while a newer copy is being fetched and older data is still on screen. */
  refreshing: boolean
  reload: () => void
  /** Replaces the data locally, for showing the result of a write straight away. */
  setData: (next: T) => void
}

/**
 * Loads data for a screen. `key` names what is being loaded; when it changes (a filter,
 * a page) the data is fetched again while the previous result stays visible, so tables
 * do not flash back to a skeleton. Responses that arrive out of order are dropped.
 */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; refreshing: boolean }>({
    data: undefined,
    error: null,
    refreshing: false,
  })
  const [version, setVersion] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    let current = true
    setState((previous) => ({ ...previous, error: null, refreshing: previous.data !== undefined }))
    loadRef.current().then(
      (data) => {
        if (current) setState({ data, error: null, refreshing: false })
      },
      (error: unknown) => {
        if (current) setState((previous) => ({ ...previous, error, refreshing: false }))
      },
    )
    return () => {
      current = false
    }
  }, [key, version])

  const reload = useCallback(() => setVersion((value) => value + 1), [])
  const setData = useCallback((data: T) => setState({ data, error: null, refreshing: false }), [])
  return { ...state, reload, setData }
}
