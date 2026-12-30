/** A failed API call. `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }

  get unreachable(): boolean {
    return this.status === 0
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.unreachable) {
    return 'Could not reach the shop database. Check that JV Aquatics is still running on this computer.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong. Please try again.'
}
