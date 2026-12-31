import type { ReactNode } from 'react'
import { IS_FIXTURE_MODE } from '../api/transport'
import { useLocation } from '../hooks/useLocation'
import { useShop } from '../hooks/useShop'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { TABS, tabFor } from '../lib/nav'
import './AppShell.css'
import { NAV_ICONS } from './icons'
import { Link } from './Link'
import { Wordmark } from './Wordmark'

/**
 * The frame around every screen. The same five destinations are a tab bar along the
 * bottom on a phone and a slim sidebar on a wide screen; one highlight slides between them.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { path } = useLocation()
  const { settings, counts } = useShop()
  const current = tabFor(path)
  const [tabsRef, indicator, settled] = useSlidingIndicator<HTMLUListElement>(current)
  const badges: Record<string, { count: number; words: string }> = {
    '/sales': { count: counts.unmatchedSales, words: 'sales waiting to be matched' },
    '/more': { count: counts.suggestions, words: 'suggestions waiting' },
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <nav className="tabbar" aria-label="Main">
        <Link to="/" className="tabbar-brand">
          <Wordmark name={settings.shop_name} />
        </Link>
        <ul ref={tabsRef}>
          <li
            className={settled ? 'tabbar-indicator settled' : 'tabbar-indicator'}
            style={indicator}
            aria-hidden="true"
          />
          {TABS.map((tab) => {
            const badge = badges[tab.to]
            return (
              <li key={tab.to}>
                <Link to={tab.to} aria-current={current === tab.to ? 'page' : undefined}>
                  <span className="tabbar-icon">
                    {NAV_ICONS[tab.to]}
                    {badge && badge.count > 0 && (
                      <span className="badge">
                        {badge.count}
                        <span className="visually-hidden"> {badge.words}</span>
                      </span>
                    )}
                  </span>
                  <span>{tab.label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
        {IS_FIXTURE_MODE && <p className="tabbar-note">Sample data. Changes reset when the page reloads.</p>}
      </nav>
      <main id="content" className="shell-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
