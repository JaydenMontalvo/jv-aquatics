import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { AppShell } from './components/AppShell'
import { ScreenTransition } from './components/ScreenTransition'
import { ToastProvider } from './components/Toaster'
import { useLocation } from './hooks/useLocation'
import type { ShopCounts } from './hooks/useShop'
import { DEFAULT_SETTINGS, ShopContext } from './hooks/useShop'
import { matchPath, sectionOf } from './lib/router'
import { Assistant } from './screens/Assistant'
import { Home } from './screens/Home'
import { Import } from './screens/Import'
import { Insights } from './screens/Insights'
import { Money } from './screens/Money'
import { NotFound } from './screens/NotFound'
import { PlantDetail } from './screens/PlantDetail'
import { Plants } from './screens/Plants'
import { Propagation } from './screens/Propagation'
import { Sales } from './screens/Sales'
import { Settings } from './screens/Settings'
import type { Settings as ShopSettings } from './types'

type Route = [pattern: string, render: (params: Record<string, string>) => ReactNode]

function wholeId(text: string | undefined): number | null {
  return text !== undefined && /^\d+$/.test(text) ? Number(text) : null
}

const ROUTES: Route[] = [
  ['/', () => <Home />],
  ['/plants', () => <Plants />],
  [
    '/plants/:id',
    ({ id }) => {
      const plantId = wholeId(id)
      // Keyed so moving between plants starts from that plant's own loading state.
      return plantId === null ? <NotFound /> : <PlantDetail key={plantId} id={plantId} />
    },
  ],
  ['/sales', () => <Sales />],
  ['/propagation', () => <Propagation />],
  ['/money', () => <Money />],
  ['/insights', () => <Insights />],
  ['/assistant', () => <Assistant conversationId={null} suggestions={false} />],
  ['/assistant/suggestions', () => <Assistant conversationId={null} suggestions />],
  [
    '/assistant/:id',
    ({ id }) => {
      const conversationId = wholeId(id)
      return conversationId === null ? <NotFound /> : <Assistant conversationId={conversationId} suggestions={false} />
    },
  ],
  ['/import', () => <Import />],
  ['/settings', () => <Settings />],
]

function renderRoute(path: string): ReactNode {
  for (const [pattern, render] of ROUTES) {
    const params = matchPath(pattern, path)
    if (params) return render(params)
  }
  return <NotFound />
}

/** Moving around inside the assistant is one screen; everywhere else each path is its own. */
function screenKeyOf(path: string): string {
  return sectionOf(path) === '/assistant' ? '/assistant' : path
}

export function App() {
  const { path } = useLocation()
  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SETTINGS)
  const [counts, setCounts] = useState<ShopCounts>({ unmatchedSales: 0, suggestions: 0 })

  const refreshCounts = useCallback(() => {
    // The navigation markers are a nicety; if this fails each screen reports its own errors.
    api.dashboard().then(
      (dashboard) => setCounts({ unmatchedSales: dashboard.unmatched_sales, suggestions: dashboard.pending_proposals }),
      () => undefined,
    )
  }, [])

  useEffect(() => {
    api.settings.get().then(setSettings, () => undefined)
  }, [])

  useEffect(refreshCounts, [refreshCounts, path])

  useEffect(() => {
    document.title = settings.shop_name
  }, [settings.shop_name])

  const shop = useMemo(() => ({ settings, setSettings, counts, refreshCounts }), [settings, counts, refreshCounts])

  return (
    <ShopContext.Provider value={shop}>
      <ToastProvider>
        <AppShell>
          <ScreenTransition screenKey={screenKeyOf(path)}>{renderRoute(path)}</ScreenTransition>
        </AppShell>
      </ToastProvider>
    </ShopContext.Provider>
  )
}
