import { createContext, useContext } from 'react'
import type { Access, Settings } from '../types'

export type ShopCounts = { unmatchedSales: number; suggestions: number }

export type Shop = {
  settings: Settings
  /** Call after settings are saved so every screen picks up the new values. */
  setSettings: (settings: Settings) => void
  /** The small numbers shown beside navigation items. */
  counts: ShopCounts
  /** Call after anything that could change those numbers. */
  refreshCounts: () => void
  /** Whether this is the computer or a phone, and how phones pair. Null if the server did not say. */
  access: Access | null
  setAccess: (access: Access) => void
}

export const DEFAULT_SETTINGS: Settings = {
  shop_name: 'JV Aquatics',
  currency: 'USD',
  assistant_can_see_etsy_records: false,
  assistant_model: '',
}

export const ShopContext = createContext<Shop>({
  settings: DEFAULT_SETTINGS,
  setSettings: () => undefined,
  counts: { unmatchedSales: 0, suggestions: 0 },
  refreshCounts: () => undefined,
  access: null,
  setAccess: () => undefined,
})

export function useShop(): Shop {
  return useContext(ShopContext)
}

export function useCurrency(): string {
  return useContext(ShopContext).settings.currency
}
