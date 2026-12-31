import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { ApiError, errorMessage } from '../api/errors'
import { Wordmark } from '../components/Wordmark'
import { cleanPin, isCompletePin, pinBoxes } from '../lib/pin'
import type { Access } from '../types'
import './Pairing.css'

type Props = { onPaired: (access: Access) => void }

/**
 * Shown in place of the app on a phone that has not been paired yet. One input takes the
 * six digits (so the phone's number pad and paste both work) and is drawn as six boxes;
 * the PIN is sent as soon as the sixth digit is in.
 */
export function Pairing({ onPaired }: Props) {
  const [pin, setPin] = useState('')
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState<{ text: string; locked: boolean } | null>(null)
  // Changes on every wrong PIN so the shake animation plays again.
  const [attempt, setAttempt] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => input.current?.focus(), [])

  const submit = async (complete: string) => {
    setChecking(true)
    try {
      onPaired(await api.access.pair(complete))
    } catch (error) {
      const locked = error instanceof ApiError && error.status === 429
      setProblem({
        text:
          locked || !(error instanceof ApiError && error.status === 400)
            ? errorMessage(error)
            : 'That PIN is not right. Check it and try again.',
        locked,
      })
      setPin('')
      setAttempt((count) => count + 1)
      setChecking(false)
      input.current?.focus()
    }
  }

  const change = (text: string) => {
    const next = cleanPin(text)
    setPin(next)
    if (next !== '') setProblem((current) => (current?.locked ? current : null))
    if (isCompletePin(next) && !checking) void submit(next)
  }

  return (
    <main className="pairing">
      <Wordmark name="JV Aquatics" />
      <h1 id="pairing-title">Enter the PIN shown on your computer</h1>
      <p className="pairing-help">Open Settings on the computer and look under "Use on your phone".</p>
      <div key={attempt} className={problem && !problem.locked ? 'pin shake' : 'pin'}>
        <input
          ref={input}
          aria-labelledby="pairing-title"
          aria-describedby={problem ? 'pairing-problem' : undefined}
          aria-invalid={problem ? true : undefined}
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="go"
          maxLength={6}
          value={pin}
          disabled={checking}
          onChange={(event) => change(event.target.value)}
        />
        <div className="pin-boxes" aria-hidden="true">
          {pinBoxes(pin).map((digit, index) => (
            <span key={index} className={index === pin.length ? 'next' : digit ? 'filled' : undefined}>
              {digit}
            </span>
          ))}
        </div>
      </div>
      <p id="pairing-problem" className="pairing-problem" role="alert">
        {checking ? '' : (problem?.text ?? '')}
      </p>
      {checking && (
        <p className="pairing-help" role="status">
          Checking
        </p>
      )}
    </main>
  )
}
