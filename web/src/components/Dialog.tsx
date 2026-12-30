import type { FormEvent, ReactNode } from 'react'
import { useEffect, useId, useRef } from 'react'
import { useSubmit } from '../hooks/useSubmit'
import './Dialog.css'

const EXIT_MS = 180

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}

/**
 * Plays the closing animation after the dialog has gone. The real dialog is removed at
 * once (so focus returns straight away); a lifeless copy of it fades and shrinks in its
 * place. This way every way of closing, including a successful save, eases out.
 */
function leaveGhost(dialog: HTMLDialogElement): void {
  const copy = dialog.cloneNode(true) as HTMLDialogElement
  const ghost = document.createElement('div')
  ghost.className = 'dialog-ghost'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  copy.removeAttribute('open')
  copy.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'))
  ghost.append(copy)
  document.body.append(ghost)
  window.setTimeout(() => ghost.remove(), EXIT_MS)
}

/**
 * A modal dialog built on the native <dialog> element, which traps focus and handles
 * Escape. Focus moves to the first field on open and back to whatever opened it on close.
 */
export function Dialog({ title, onClose, children, wide = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog) return
    const openedAt = performance.now()
    dialog.showModal()
    dialog.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus()
    return () => {
      // Development mode mounts everything twice in quick succession; that first
      // throwaway mount should not leave a ghost behind.
      if (performance.now() - openedAt > 50) leaveGhost(dialog)
      dialog.close()
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={wide ? 'dialog wide' : 'dialog'}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="link-button" onClick={onClose}>
          Close
        </button>
      </header>
      {children}
    </dialog>
  )
}

type FormDialogProps = DialogProps & {
  /** Names the action, such as "Log sale". */
  submitLabel: string
  /** Runs when the form is submitted. Throwing shows the error above the buttons. */
  onSubmit: () => Promise<void>
}

/** A dialog whose body is a form with Cancel and one main action. */
export function FormDialog({ submitLabel, onSubmit, children, ...dialog }: FormDialogProps) {
  const { busy, error, run } = useSubmit()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(onSubmit)
  }

  return (
    <Dialog {...dialog}>
      <form onSubmit={submit} noValidate>
        <div className="dialog-body">{children}</div>
        {error && (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        <footer className="dialog-foot">
          <button type="button" className="button" onClick={dialog.onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Working' : submitLabel}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
