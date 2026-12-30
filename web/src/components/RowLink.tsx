import type { MouseEvent } from 'react'
import { navigate } from '../hooks/useLocation'
import { Chevron } from './icons'

/**
 * Makes a whole table row open a screen when clicked. The row's name is still a real
 * link for keyboards and screen readers; clicks on buttons and links inside the row are
 * left to do their own thing.
 */
export function openRow(to: string): (event: MouseEvent<HTMLTableRowElement>) => void {
  return (event) => {
    if ((event.target as HTMLElement).closest('a, button, input, select')) return
    navigate(to)
  }
}

/** The chevron at the end of a row that opens something. */
export function RowChevron() {
  return (
    <td className="row-chevron" aria-hidden="true">
      <Chevron />
    </td>
  )
}
