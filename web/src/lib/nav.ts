import { sectionOf } from './router'

export type TabId = '/' | '/plants' | '/sales' | '/growing' | '/more'

export const TABS: { to: TabId; label: string }[] = [
  { to: '/', label: 'Home' },
  { to: '/plants', label: 'Plants' },
  { to: '/sales', label: 'Sales' },
  { to: '/growing', label: 'Growing' },
  { to: '/more', label: 'More' },
]

/** Screens reached from More, in the order they are listed there. */
export const MORE_ITEMS: { to: string; label: string; detail: string; query?: Record<string, string> }[] = [
  { to: '/assistant', label: 'Ask the assistant', detail: 'Questions about your shop, in your own words' },
  {
    to: '/insights',
    label: 'What to grow next',
    detail: 'Ideas for new plants, and what to restock',
    query: { tab: 'grow' },
  },
  { to: '/money', label: 'Money', detail: 'Takings, costs and best sellers' },
  { to: '/import', label: 'Import', detail: 'Bring in stock or sales from a file' },
  { to: '/settings', label: 'Settings', detail: 'Phone, Etsy, assistant and theme' },
]

/** Which of the five tabs is lit for a path. Everything that is not a main tab lives under More. */
export function tabFor(path: string): TabId {
  const section = sectionOf(path)
  return section === '/' || section === '/plants' || section === '/sales' || section === '/growing' ? section : '/more'
}

/** Where the back arrow on a screen goes, or null on the five top-level screens. */
export function backTarget(path: string): { to: string; label: string } | null {
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return null
  if (parts.length === 1) {
    return tabFor(path) === '/more' && parts[0] !== 'more' ? { to: '/more', label: 'More' } : null
  }
  const parent = `/${parts[0]}`
  const labels: Record<string, string> = { '/plants': 'Plants', '/assistant': 'Assistant' }
  return { to: parent, label: labels[parent] ?? 'Back' }
}

/** How deep a screen sits, used to slide forward into detail and back out of it. */
export function depthOf(path: string): number {
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return 0
  return (tabFor(path) === '/more' && parts[0] !== 'more' ? 1 : 0) + parts.length - 1
}
