import { ApiError } from '../errors'
import type { Transport } from '../transport'
import { createDb } from './seed'
import { createMockServer } from './server'

const LATENCY_MS = 140
const ASSISTANT_DELAY_MS = 2400

/**
 * The transport used by `npm run dev:fixtures`. Add `?scenario=` to the address to see
 * the other states: `empty` (a brand-new shop), `offline` (the server cannot be reached),
 * `no-assistant` (the assistant is not set up), `phone` (seen from a paired phone) and
 * `unpaired` (a phone that has not entered the PIN yet; the fixture PIN is 246810).
 */
export function createFixtureTransport(): Transport {
  const scenario = new URLSearchParams(window.location.search).get('scenario')
  const db = createDb(new Date(), scenario === 'empty' ? 'empty' : 'default')
  if (scenario === 'no-assistant') {
    db.assistant = {
      available: false,
      reason: 'The assistant needs an access key, and none has been added to the local config file.',
    }
  }
  if (scenario === 'phone' || scenario === 'unpaired') {
    db.access.thisComputer = false
    db.access.paired = scenario === 'phone'
  }
  const server = createMockServer(db, { assistantDelayMs: ASSISTANT_DELAY_MS })
  return async (method, path, body) => {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS))
    if (scenario === 'offline') throw new ApiError('', 0)
    return server.handle(method, path, body)
  }
}
