export type Location = { path: string; query: Record<string, string> }

/** Turns a location hash such as "#/sales?view=unmatched" into a path and query. */
export function parseHash(hash: string): Location {
  const raw = hash.replace(/^#/, '')
  const [pathPart = '', queryPart = ''] = raw.split('?')
  const trimmed = pathPart.replace(/\/+$/, '')
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const query: Record<string, string> = {}
  new URLSearchParams(queryPart).forEach((value, key) => {
    query[key] = value
  })
  return { path: path === '' ? '/' : path, query }
}

/**
 * Matches a path against a pattern like "/plants/:id". Returns the named parts, or null
 * when the path does not fit.
 */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)
  if (patternParts.length !== pathParts.length) return null
  const params: Record<string, string> = {}
  for (const [index, part] of patternParts.entries()) {
    const value = pathParts[index]
    if (value === undefined) return null
    if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(value)
    else if (part !== value) return null
  }
  return params
}

/** Builds an href for the hash router, leaving out empty query values. */
export function href(path: string, query: Record<string, string | number | undefined> = {}): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const queryString = search.toString()
  return `#${path}${queryString ? `?${queryString}` : ''}`
}

/** The first path segment, used to mark the current item in the navigation. */
export function sectionOf(path: string): string {
  return `/${path.split('/').filter(Boolean)[0] ?? ''}`
}
