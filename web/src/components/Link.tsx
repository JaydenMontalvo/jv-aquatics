import type { AnchorHTMLAttributes } from 'react'
import { href } from '../lib/router'

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string
  query?: Record<string, string | number | undefined>
}

/** A link to another screen of the app. */
export function Link({ to, query, ...rest }: Props) {
  return <a href={href(to, query)} {...rest} />
}
