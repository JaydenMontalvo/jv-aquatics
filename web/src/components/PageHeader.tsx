import type { ReactNode } from 'react'
import './PageHeader.css'

type Props = {
  title: string
  /** One line under the title saying what the screen is for. */
  lead?: ReactNode
  actions?: ReactNode
  /** A link back to the parent screen, shown above the title. */
  back?: ReactNode
}

export function PageHeader({ title, lead, actions, back }: Props) {
  return (
    <header className="page-header">
      <div>
        {back && <p className="page-back">{back}</p>}
        <h1>{title}</h1>
        {lead && <p className="page-lead">{lead}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

/** A titled part of a screen: a heading on a hairline, with an optional link or action. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {aside && <div className="section-aside">{aside}</div>}
      </div>
      {children}
    </section>
  )
}
