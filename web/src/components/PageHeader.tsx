import type { ReactNode } from 'react'
import { useLocation } from '../hooks/useLocation'
import { backTarget } from '../lib/nav'
import { Chevron } from './icons'
import { Link } from './Link'
import './PageHeader.css'

type Props = {
  title: string
  /** At most one short line saying what the screen is for. */
  lead?: ReactNode
  /** The one main thing people do on this screen. */
  action?: ReactNode
}

/** The top of every screen: a back arrow where there is somewhere to go back to, the title, and the main action. */
export function PageHeader({ title, lead, action }: Props) {
  const { path } = useLocation()
  const back = backTarget(path)
  return (
    <header className="page-head">
      <div className="page-title">
        {back && (
          <Link to={back.to} className="page-back" aria-label={`Back to ${back.label}`}>
            <Chevron />
          </Link>
        )}
        <div>
          <h1>{title}</h1>
          {lead && <p>{lead}</p>}
        </div>
      </div>
      {action && <div className="page-action">{action}</div>}
    </header>
  )
}
