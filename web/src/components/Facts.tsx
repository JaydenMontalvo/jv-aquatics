import type { ReactNode } from 'react'
import './Facts.css'

export type Fact = { label: string; value: ReactNode; note?: ReactNode }

/** A row of labelled figures, set as text rather than as tiles. */
export function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="facts">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.note && <dd className="facts-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}
