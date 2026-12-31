// Line icons drawn here so the app needs no icon package. They are decoration beside a
// label, never the only way to tell what something is, so they are hidden from readers.

import type { ReactNode } from 'react'

function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export const NAV_ICONS: Record<string, ReactNode> = {
  '/': (
    <Icon>
      <path d="M3.5 9.5 10 4l6.5 5.5" />
      <path d="M5.5 8.5V16h9V8.5" />
      <path d="M8.5 16v-4h3v4" />
    </Icon>
  ),
  '/plants': (
    <Icon>
      <path d="M4 16c0-7 4-11 12-12 0 8-4 12-12 12Z" />
      <path d="M4 16c2-4 5-7 9-9" />
    </Icon>
  ),
  '/sales': (
    <Icon>
      <path d="M5 3.5h10v13l-2.5-1.5L10 16.5 7.5 15 5 16.5Z" />
      <path d="M7.5 7.5h5M7.5 10.5h5" />
    </Icon>
  ),
  '/propagation': (
    <Icon>
      <path d="M10 17v-7" />
      <path d="M10 11c-3.5 0-5.5-2-5.5-5.5C8 5.5 10 7.5 10 11Z" />
      <path d="M10 9c0-2.8 1.8-4.8 5.5-5 .2 3.6-1.8 5.8-5.5 6" />
    </Icon>
  ),
  '/money': (
    <Icon>
      <ellipse cx="10" cy="6" rx="5.5" ry="2.5" />
      <path d="M4.5 6v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V6" />
      <path d="M4.5 10v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4" />
    </Icon>
  ),
  '/insights': (
    <Icon>
      <path d="M3.5 16.5h13" />
      <path d="M6 16.5V11M10 16.5V5.5M14 16.5V8.5" />
    </Icon>
  ),
  '/assistant': (
    <Icon>
      <path d="M4 4.5h12v9H9.5L6 16.5v-3H4Z" />
      <path d="M7.5 8h5M7.5 10.5h3" />
    </Icon>
  ),
  '/import': (
    <Icon>
      <path d="M10 3.5v8" />
      <path d="m6.5 8.5 3.5 3.5 3.5-3.5" />
      <path d="M3.5 12v4.5h13V12" />
    </Icon>
  ),
  '/settings': (
    <Icon>
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 3v2M10 15v2M3 10h2M15 10h2M5.05 5.05l1.4 1.4M13.55 13.55l1.4 1.4M5.05 14.95l1.4-1.4M13.55 6.45l1.4-1.4" />
    </Icon>
  ),
}

/** Points right; rotate it with CSS for open sections. */
export function Chevron() {
  return (
    <svg
      className="chevron"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </svg>
  )
}

export function CheckIcon() {
  return (
    <svg
      className="check"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 8.5 3 3 6-7" pathLength="1" />
    </svg>
  )
}

/** A small plant in a pot, for places where there is nothing to show yet. */
export function PotDrawing() {
  return (
    <svg
      className="pot-drawing"
      viewBox="0 0 64 64"
      width="64"
      height="64"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 40h24l-3 16H23Z" />
      <path d="M17 36h30v4H17Z" />
      <path d="M32 36V20" />
      <path d="M32 26c-8 0-13-4-13-12 8 0 13 4 13 12Z" />
      <path d="M32 21c0-6 4-10 11-11 1 7-3 12-11 12" />
    </svg>
  )
}

NAV_ICONS['/growing'] = NAV_ICONS['/propagation']
NAV_ICONS['/more'] = (
  <Icon>
    <circle cx="4.5" cy="10" r="1.2" />
    <circle cx="10" cy="10" r="1.2" />
    <circle cx="15.5" cy="10" r="1.2" />
  </Icon>
)
NAV_ICONS['count'] = (
  <Icon>
    <path d="M5.5 4.5h9v12h-9Z" />
    <path d="M8 3.5h4v2H8Z" />
    <path d="m7.5 11 1.8 1.8 3.2-3.6" />
  </Icon>
)
