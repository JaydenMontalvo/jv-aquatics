import { formatNumber } from '../lib/units'

type Props = { offset: number; pageSize: number; total: number; noun: string; onChange: (offset: number) => void }

export function Pagination({ offset, pageSize, total, noun, onChange }: Props) {
  const last = Math.min(offset + pageSize, total)
  return (
    <div className="table-foot">
      <span>
        {total === 0
          ? `No ${noun}`
          : `${formatNumber(offset + 1)} to ${formatNumber(last)} of ${formatNumber(total)} ${noun}`}
      </span>
      <span className="row">
        <button
          type="button"
          className="button small"
          disabled={offset === 0}
          onClick={() => onChange(Math.max(0, offset - pageSize))}
        >
          Previous
        </button>
        <button
          type="button"
          className="button small"
          disabled={last >= total}
          onClick={() => onChange(offset + pageSize)}
        >
          Next
        </button>
      </span>
    </div>
  )
}
