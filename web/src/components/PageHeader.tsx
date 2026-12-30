import type { ReactNode } from 'react'
import { Chevron } from './icons'
import { Link } from './Link'
import './PageHeader.css'

type Props = {
  title: string
  /** One plain sentence under the title saying what the screen is for. */
  lead?: ReactNode
  /** The one main thing people do on this screen, plus any quieter actions. */
  actions?: ReactNode
  /** On a detail screen, where "Back" goes. */
  back?: { to: string; label: string }
}

export function PageHeader({ title, lead, actions, back }: Props) {
  return (
    <header className="page-header">
      <div>
        {back && (
          <Link to={back.to} className="page-back">
            <Chevron />
            Back to {back.label}
          </Link>
        )}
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
