import type { ReactNode } from 'react'
import './Card.css'
import { Chevron } from './icons'
import { Link } from './Link'

type CardProps = {
  title?: string
  /** A link at the top right, usually "See all". */
  aside?: ReactNode
  children: ReactNode
  className?: string
}

/** A titled block of related things. Screens are built from a few of these. */
export function Card({ title, aside, children, className = '' }: CardProps) {
  return (
    <section className={`card ${className}`.trim()}>
      {(title || aside) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

/** A list of rows inside a card. */
export function Rows({ children }: { children: ReactNode }) {
  return <ul className="rows">{children}</ul>
}

type RowProps = {
  title: ReactNode
  /** The second line: a few facts, never more than two lines. */
  sub?: ReactNode
  /** What sits at the right: a figure, a status, a badge. */
  end?: ReactNode
  icon?: ReactNode
  to?: string
  query?: Record<string, string | number | undefined>
  onClick?: () => void
  className?: string
  label?: string
}

/**
 * One row of a list: a name line, an optional facts line, and something at the end.
 * With `to` or `onClick` the whole row is the tap target and gets a chevron.
 */
export function Row({ title, sub, end, icon, to, query, onClick, className = '', label }: RowProps) {
  const body = (
    <>
      {icon && <span className="row-icon">{icon}</span>}
      <span className="row-text">
        <span className="row-title">{title}</span>
        {sub && <span className="row-sub">{sub}</span>}
      </span>
      {end && <span className="row-end">{end}</span>}
      {(to || onClick) && <Chevron />}
    </>
  )
  return (
    <li className={className || undefined}>
      {to ? (
        <Link to={to} query={query} className="row" aria-label={label}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" className="row" onClick={onClick} aria-label={label}>
          {body}
        </button>
      ) : (
        <div className="row">{body}</div>
      )}
    </li>
  )
}

/** A single figure with its label, and optionally how it compares. */
export function Tile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="tile">
      <p className="tile-label">{label}</p>
      <p className="tile-value">{value}</p>
      {note && <p className="tile-note">{note}</p>}
    </div>
  )
}
