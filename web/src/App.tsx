import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { onUnpaired } from './api/transport'
import { AppShell } from './components/AppShell'
import { ScreenTransition } from './components/ScreenTransition'
import { ToastProvider } from './components/Toaster'
import { useLocation } from './hooks/useLocation'
import type { ShopCounts } from './hooks/useShop'
import { DEFAULT_SETTINGS, ShopContext } from './hooks/useShop'
import { depthOf } from './lib/nav'
import { matchPath, sectionOf } from './lib/router'
import { Assistant } from './screens/Assistant'
import { Growing } from './screens/Growing'
import { Home } from './screens/Home'
import { Import } from './screens/Import'
import { Insights } from './screens/Insights'
import { Money } from './screens/Money'
import { More } from './screens/More'
import { NotFound } from './screens/NotFound'
import { Pairing } from './screens/Pairing'
import { PlantDetail } from './screens/PlantDetail'
import { Plants } from './screens/Plants'
import { Sales } from './screens/Sales'
import { Settings } from './screens/Settings'
import type { Access, Settings as ShopSettings } from './types'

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
  ['/growing', () => <Growing />],
  ['/more', () => <More />],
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

/** The app itself, shown once this device is allowed in. */
function Shop({ access, setAccess }: { access: Access | null; setAccess: (access: Access) => void }) {
  const { path } = useLocation()
  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SETTINGS)
  const [counts, setCounts] = useState<ShopCounts>({ unmatchedSales: 0, suggestions: 0 })

  const refreshCounts = useCallback(() => {
    // The markers on the tabs are a nicety; if this fails each screen reports its own errors.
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

  const shop = useMemo(
    () => ({ settings, setSettings, counts, refreshCounts, access, setAccess }),
    [settings, counts, refreshCounts, access, setAccess],
  )

  return (
    <ShopContext.Provider value={shop}>
      <ToastProvider>
        <AppShell>
          <ScreenTransition screenKey={screenKeyOf(path)} depth={depthOf(path)}>
            {renderRoute(path)}
          </ScreenTransition>
        </AppShell>
      </ToastProvider>
    </ShopContext.Provider>
  )
}

type Gate = { state: 'checking' } | { state: 'open'; access: Access | null } | { state: 'pair' }

/**
 * Decides between the app and the PIN screen. A phone that has not been paired sees only
 * the PIN screen, and any later refusal for the same reason brings it back.
 */
export function App() {
  const [gate, setGate] = useState<Gate>({ state: 'checking' })

  useEffect(() => {
    api.access.get().then(
      (access) => setGate(access.paired ? { state: 'open', access } : { state: 'pair' }),
      // If the server cannot say, let the app through; its screens explain what is wrong.
      () => setGate({ state: 'open', access: null }),
    )
    return onUnpaired(() => setGate({ state: 'pair' }))
  }, [])

  const setAccess = useCallback((access: Access) => setGate({ state: 'open', access }), [])

  if (gate.state === 'checking') return null
  if (gate.state === 'pair') return <Pairing onPaired={setAccess} />
  return <Shop access={gate.access} setAccess={setAccess} />
}
