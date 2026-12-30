import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { Link } from './Link'
import './Tabs.css'

export type Tab = { id: string; label: string; count?: number }

type Props = {
  label: string
  tabs: Tab[]
  current: string
  /** The route these tabs live on; each tab is a link so it can be bookmarked. */
  to: string
  param: string
}

export function Tabs({ label, tabs, current, to, param }: Props) {
  const [ref, indicator, settled] = useSlidingIndicator<HTMLElement>(current)
  return (
    <nav className="tabs" aria-label={label} ref={ref}>
      {tabs.map((tab, index) => (
        <Link
          key={tab.id}
          to={to}
          query={index === 0 ? {} : { [param]: tab.id }}
          aria-current={tab.id === current ? 'page' : undefined}
        >
          {tab.label}
          {tab.count !== undefined && tab.count > 0 && <span className="tab-count">{tab.count}</span>}
        </Link>
      ))}
      <span className={settled ? 'tabs-indicator settled' : 'tabs-indicator'} style={indicator} aria-hidden="true" />
    </nav>
  )
}
