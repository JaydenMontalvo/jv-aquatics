import { createContext, useContext } from 'react'
import type { Settings } from '../types'

export type Shop = {
  settings: Settings
  /** Call after settings are saved so every screen picks up the new values. */
  setSettings: (settings: Settings) => void
}

export const DEFAULT_SETTINGS: Settings = {
  shop_name: 'JV Aquatics',
  currency: 'USD',
  assistant_can_see_etsy_records: false,
  assistant_model: '',
}

export const ShopContext = createContext<Shop>({ settings: DEFAULT_SETTINGS, setSettings: () => undefined })

export function useShop(): Shop {
  return useContext(ShopContext)
}

export function useCurrency(): string {
  return useContext(ShopContext).settings.currency
}
