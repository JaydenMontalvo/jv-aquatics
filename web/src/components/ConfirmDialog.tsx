import type { ReactNode } from 'react'
import { useSubmit } from '../hooks/useSubmit'
import { Dialog } from './Dialog'

type Props = {
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => Promise<void>
  onClose: () => void
}

/** Asks before something is removed, saying what will happen in a sentence. */
export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onClose }: Props) {
  const { busy, error, run } = useSubmit()
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dialog-body">
        <p>{children}</p>
      </div>
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <footer className="dialog-foot">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button primary" disabled={busy} onClick={() => void run(onConfirm)}>
          {busy ? 'Working' : confirmLabel}
        </button>
      </footer>
    </Dialog>
  )
}
