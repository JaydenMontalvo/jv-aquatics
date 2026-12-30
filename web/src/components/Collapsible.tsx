import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import './Collapsible.css'
import { Chevron } from './icons'

type RevealProps = { open: boolean; id?: string; children: ReactNode }

/**
 * Shows or hides its content by animating height, so what is below slides rather than
 * jumps. The content is first rendered when it is first opened.
 */
export function Reveal({ open, id, children }: RevealProps) {
  const [everOpened, setEverOpened] = useState(open)
  if (open && !everOpened) setEverOpened(true)
  return (
    <div id={id} className={open ? 'reveal open' : 'reveal'}>
      <div className="reveal-inner">{everOpened && children}</div>
    </div>
  )
}

type Props = { summary: ReactNode; children: ReactNode; defaultOpen?: boolean; className?: string }

/** A line that opens to show more, with a chevron that turns as it opens. */
export function Collapsible({ summary, children, defaultOpen = false, className = '' }: Props) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={`collapsible ${className}`.trim()}>
      <button
        type="button"
        className="collapsible-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Chevron />
        <span>{summary}</span>
      </button>
      <Reveal open={open} id={id}>
        {children}
      </Reveal>
    </div>
  )
}

/** A small "What is this?" line that opens to a couple of plain sentences. */
export function Explain({ children }: { children: ReactNode }) {
  return (
    <Collapsible summary="What is this?" className="explain">
      <p>{children}</p>
    </Collapsible>
  )
}
