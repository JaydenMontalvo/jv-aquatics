import { ApiError } from './errors'

export type Transport = (method: string, path: string, body?: unknown) => Promise<unknown>

export const IS_FIXTURE_MODE = import.meta.env.VITE_FIXTURES === '1'

const httpTransport: Transport = async (method, path, body) => {
  let response: Response
  try {
    const isForm = body instanceof FormData
    response = await fetch(path, {
      method,
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('', 0)
  }
  if (response.status === 204) return null
  const isJson = response.headers.get('content-type')?.includes('json') ?? false
  if (!response.ok) {
    // The dev proxy answers with a bare 5xx when the backend is not running.
    if (!isJson) throw new ApiError('', response.status >= 500 ? 0 : response.status)
    const payload = (await response.json()) as { error?: string; pair?: boolean }
    throw new ApiError(payload.error ?? '', response.status, response.status === 401 && payload.pair === true)
  }
  return isJson ? response.json() : response.text()
}

// The fixture layer is loaded on demand so a normal build does not ship it.
const transport: Promise<Transport> = IS_FIXTURE_MODE
  ? import('./mock').then((mock) => mock.createFixtureTransport())
  : Promise.resolve(httpTransport)

const unpairedListeners = new Set<() => void>()

/** Calls `listener` whenever any request is refused because this device is not paired. */
export function onUnpaired(listener: () => void): () => void {
  unpairedListeners.add(listener)
  return () => unpairedListeners.delete(listener)
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const send = await transport
  try {
    return (await send(method, path, body)) as T
  } catch (error) {
    if (error instanceof ApiError && error.needsPairing) unpairedListeners.forEach((listener) => listener())
    throw error
  }
}
