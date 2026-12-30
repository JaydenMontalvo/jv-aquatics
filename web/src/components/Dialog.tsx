import type { FormEvent, ReactNode } from 'react'
import { useEffect, useId, useRef } from 'react'
import { useSubmit } from '../hooks/useSubmit'
import './Dialog.css'

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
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
    dialog.showModal()
    dialog.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus()
    return () => {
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
  submitLabel: string
  /** Runs when the form is submitted. Throwing shows the error above the buttons. */
  onSubmit: () => Promise<void>
  submitDisabled?: boolean
}

/** A dialog whose body is a form with Cancel and one main action. */
export function FormDialog({ submitLabel, onSubmit, submitDisabled = false, children, ...dialog }: FormDialogProps) {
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
          <button type="submit" className="button primary" disabled={busy || submitDisabled}>
            {busy ? 'Saving' : submitLabel}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
