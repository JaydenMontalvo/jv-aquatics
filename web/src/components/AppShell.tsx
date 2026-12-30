import type { ReactNode } from 'react'
import { IS_FIXTURE_MODE } from '../api/transport'
import { useLocation } from '../hooks/useLocation'
import { useShop } from '../hooks/useShop'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { sectionOf } from '../lib/router'
import './AppShell.css'
import { NAV_ICONS } from './icons'
import { Link } from './Link'
import { Wordmark } from './Wordmark'

type Item = { to: string; label: string; count?: 'unmatchedSales' | 'suggestions'; countWords?: string }

const GROUPS: { heading: string; items: Item[] }[] = [
  {
    heading: 'Your shop',
    items: [
      { to: '/', label: 'Home' },
      { to: '/plants', label: 'Plants' },
      { to: '/sales', label: 'Sales', count: 'unmatchedSales', countWords: 'waiting to be matched' },
      { to: '/propagation', label: 'Propagation' },
      { to: '/money', label: 'Money' },
    ],
  },
  {
    heading: 'Help me decide',
    items: [
      { to: '/insights', label: 'Insights' },
      { to: '/assistant', label: 'Assistant', count: 'suggestions', countWords: 'suggestions waiting' },
    ],
  },
  {
    heading: 'Set up',
    items: [
      { to: '/import', label: 'Import' },
      { to: '/settings', label: 'Settings' },
    ],
  },
]

export function AppShell({ children }: { children: ReactNode }) {
  const { path } = useLocation()
  const { settings, counts } = useShop()
  const current = sectionOf(path)
  const [groupsRef, indicator, settled] = useSlidingIndicator<HTMLDivElement>(current)

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <nav className="shell-nav" aria-label="Main">
        <Link to="/" className="shell-brand">
          <Wordmark name={settings.shop_name} />
        </Link>
        <div className="shell-groups" ref={groupsRef}>
          <span
            className={settled ? 'shell-indicator settled' : 'shell-indicator'}
            style={indicator}
            aria-hidden="true"
          />
          {GROUPS.map((group) => (
            <section key={group.heading} aria-label={group.heading}>
              <h2>{group.heading}</h2>
              <ul>
                {group.items.map((item) => {
                  const count = item.count ? counts[item.count] : 0
                  return (
                    <li key={item.to}>
                      <Link to={item.to} aria-current={current === item.to ? 'page' : undefined}>
                        {NAV_ICONS[item.to]}
                        <span>{item.label}</span>
                        {count > 0 && (
                          <span className="shell-count">
                            {count}
                            <span className="visually-hidden"> {item.countWords}</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
        {IS_FIXTURE_MODE && <p className="shell-note">Sample data. Changes reset when the page reloads.</p>}
      </nav>
      <main id="content" className="shell-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
