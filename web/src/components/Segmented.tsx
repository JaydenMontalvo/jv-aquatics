import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import './Segmented.css'

type Props<T extends string | number> = {
  label: string
  options: [value: T, label: string][]
  value: T
  onChange: (value: T) => void
}

/** A row of choices where one is on; the highlight slides to the chosen one. */
export function Segmented<T extends string | number>({ label, options, value, onChange }: Props<T>) {
  const [ref, indicator, settled] = useSlidingIndicator<HTMLDivElement>(value)
  return (
    <div className="segmented" role="group" aria-label={label} ref={ref}>
      <span
        className={settled ? 'segmented-indicator settled' : 'segmented-indicator'}
        style={indicator}
        aria-hidden="true"
      />
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>
          {text}
        </button>
      ))}
    </div>
  )
}
