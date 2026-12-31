import type { ControlProps } from './Field'
import { parseWhole } from '../lib/forms'

type Props = ControlProps & { value: string; onChange: (value: string) => void; min?: number; unit?: string }

/** A whole-number box with large minus and plus buttons either side, for one-handed use. */
export function Stepper({ value, onChange, min = 1, unit = 'bundle', ...control }: Props) {
  const number = parseWhole(value)
  const step = (by: number) => onChange(String(Math.max(min, (number ?? min) + by)))
  return (
    <span className="stepper-input">
      <button
        type="button"
        aria-label={`One ${unit} fewer`}
        disabled={number !== null && number <= min}
        onClick={() => step(-1)}
      >
        <span aria-hidden="true">{'\u2212'}</span>
      </button>
      <input
        {...control}
        className="number"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.target.select()}
      />
      <button type="button" aria-label={`One ${unit} more`} onClick={() => step(1)}>
        <span aria-hidden="true">+</span>
      </button>
    </span>
  )
}
