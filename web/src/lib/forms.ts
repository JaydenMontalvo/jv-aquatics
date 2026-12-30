/** Reads a whole number from a text box, or null when it is not one. */
export function parseWhole(text: string): number | null {
  const trimmed = text.trim().replace(/,/g, '')
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null
}

/** An empty text box means "not set", sent to the API as null. */
export function emptyToNull(text: string): string | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

/** Offers a text file to the browser as a download. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
