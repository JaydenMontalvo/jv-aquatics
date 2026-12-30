import type { ReactNode } from 'react'
import { IS_FIXTURE_MODE } from '../api/transport'
import { useLocation } from '../hooks/useLocation'
import { useShop } from '../hooks/useShop'
import { sectionOf } from '../lib/router'
import './AppShell.css'
import { Link } from './Link'
import { Wordmark } from './Wordmark'

const SECTIONS: [path: string, label: string][] = [
  ['/', 'Home'],
  ['/plants', 'Plants'],
  ['/sales', 'Sales'],
  ['/propagation', 'Propagation'],
  ['/money', 'Money'],
  ['/insights', 'Insights'],
  ['/assistant', 'Assistant'],
  ['/import', 'Import'],
  ['/settings', 'Settings'],
]

export function AppShell({ children }: { children: ReactNode }) {
  const { path } = useLocation()
  const { settings } = useShop()
  const current = sectionOf(path)

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <nav className="shell-nav" aria-label="Main">
        <Link to="/" className="shell-brand">
          <Wordmark name={settings.shop_name} />
        </Link>
        <ul>
          {SECTIONS.map(([to, label]) => (
            <li key={to}>
              <Link to={to} aria-current={current === to ? 'page' : undefined}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
        {IS_FIXTURE_MODE && <p className="shell-note">Sample data. Changes reset when the page reloads.</p>}
      </nav>
      <main id="content" className="shell-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
