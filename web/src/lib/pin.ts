export const PIN_LENGTH = 6

/** Keeps only the digits someone typed or pasted, up to the length of a PIN. */
export function cleanPin(text: string): string {
  return text.replace(/\D/g, '').slice(0, PIN_LENGTH)
}

export function isCompletePin(pin: string): boolean {
  return pin.length === PIN_LENGTH
}

/** The PIN as boxes to draw: one entry per position, empty where nothing is typed yet. */
export function pinBoxes(pin: string): string[] {
  return Array.from({ length: PIN_LENGTH }, (_, index) => pin[index] ?? '')
}
