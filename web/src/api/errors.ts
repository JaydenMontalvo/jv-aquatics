/** A failed API call. `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  readonly status: number
  /** True when the server refused because this device has not been paired with the PIN. */
  readonly needsPairing: boolean

  constructor(message: string, status: number, needsPairing = false) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.needsPairing = needsPairing
  }

  get unreachable(): boolean {
    return this.status === 0
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.unreachable) {
    return 'Could not reach the shop. Check that JV Aquatics is still running on the computer.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Please try again.'
}
