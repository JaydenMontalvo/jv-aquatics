import { useSyncExternalStore } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'jv-aquatics-theme'
const listeners = new Set<() => void>()

function systemPrefersDark(): MediaQueryList {
  return window.matchMedia('(prefers-color-scheme: dark)')
}

function readChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch {
    return 'system'
  }
}

function apply(): void {
  const choice = readChoice()
  const theme = choice === 'system' ? (systemPrefersDark().matches ? 'dark' : 'light') : choice
  document.documentElement.dataset.theme = theme
}

/** Sets the theme before first paint and keeps following the system when asked to. */
export function initTheme(): void {
  apply()
  systemPrefersDark().addEventListener('change', apply)
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Private browsing can refuse storage; the theme still applies for this visit.
    document.documentElement.dataset.theme =
      choice === 'system' ? (systemPrefersDark().matches ? 'dark' : 'light') : choice
    return
  }
  apply()
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, readChoice)
}
