import type { FormEvent, MouseEvent, ReactNode } from 'react'
import { useEffect, useId, useRef } from 'react'
import { useSubmit } from '../hooks/useSubmit'
import './Dialog.css'

const EXIT_MS = 220

type DialogProps = {
  title: string
  onClose: () => void
  children: ReactNode
  /** On a phone, take the full height: for flows with a list to pick from. */
  tall?: boolean
}

/**
 * Plays the closing animation after the dialog has gone. The real dialog is removed at
 * once (so focus returns straight away); a lifeless copy of it eases out in its place.
 * This way every way of closing, including a successful save, is animated.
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
 * A modal built on the native <dialog> element, which traps focus and handles Escape.
 * On a phone it is a sheet that slides up from the bottom and stays above the keyboard;
 * on a wide screen it is a centred dialog. Tapping outside it closes it.
 */
export function Dialog({ title, onClose, children, tall = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog) return
    const openedAt = performance.now()
    dialog.showModal()

    // The on-screen keyboard covers the bottom of the page without resizing it. Lifting
    // the sheet by the covered height keeps its Save button in view.
    const viewport = window.visualViewport
    const liftAboveKeyboard = () => {
      if (!viewport) return
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      dialog.style.setProperty('--keyboard', `${Math.round(covered)}px`)
    }
    liftAboveKeyboard()
    viewport?.addEventListener('resize', liftAboveKeyboard)
    viewport?.addEventListener('scroll', liftAboveKeyboard)

    return () => {
      viewport?.removeEventListener('resize', liftAboveKeyboard)
      viewport?.removeEventListener('scroll', liftAboveKeyboard)
      // Development mode mounts everything twice in quick succession; that first
      // throwaway mount should not leave a ghost behind.
      if (performance.now() - openedAt > 50) leaveGhost(dialog)
      dialog.close()
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  // A click that lands on the dialog element itself is a click on the backdrop.
  const closeFromBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === ref.current) onClose()
  }

  return (
    <dialog
      ref={ref}
      className={tall ? 'dialog tall' : 'dialog'}
      aria-labelledby={titleId}
      onClick={closeFromBackdrop}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-sheet">
        <header className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

type FormDialogProps = DialogProps & {
  /** Names the action, such as "Log sale". */
  submitLabel: string
  /** Runs when the form is submitted. Throwing shows the error above the buttons. */
  onSubmit: () => Promise<void>
  submitDisabled?: boolean
  /** Shown beside the buttons, for a running total. */
  footNote?: ReactNode
}

/** A sheet whose body is a form, with the main action pinned at the bottom. */
export function FormDialog({ submitLabel, onSubmit, submitDisabled, footNote, children, ...dialog }: FormDialogProps) {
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
          {footNote && <div className="dialog-footnote">{footNote}</div>}
          <button type="button" className="button" onClick={dialog.onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy || submitDisabled}>
            {busy ? 'Working' : submitLabel}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
