import './StatusWord.css'

export type Tone = 'ok' | 'warn' | 'problem' | 'neutral'

/**
 * A status as a word with a small mark beside it. The mark's shape changes with the tone
 * as well as its colour, so the status never depends on colour alone.
 */
export function StatusWord({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span className={`status status-${tone}`}>
      <span className="status-mark" aria-hidden="true" />
      {children}
    </span>
  )
}
