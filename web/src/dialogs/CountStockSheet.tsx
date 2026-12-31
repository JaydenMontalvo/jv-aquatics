import { useState } from 'react'
import { api } from '../api'
import { Dialog, FormDialog } from '../components/Dialog'
import { Field } from '../components/Field'
import { PlantPicker } from '../components/PlantPicker'
import { countChange, orderForCounting } from '../lib/flows'
import { parseWhole } from '../lib/forms'
import { formatUnits, pluralize } from '../lib/units'
import type { Plant } from '../types'

type Props = {
  plants: Plant[]
  plant?: Plant
  /** `changed` is false when the count already matched and nothing was saved. */
  onSaved: (plant: Plant, changed: boolean) => void
  onClose: () => void
}

/**
 * Sets a plant's stock to what was just counted. Pick the plant (the ones running low
 * come first), type the count, and see "was, now" before saving.
 */
export function CountStockSheet({ plants, plant: preset, onSaved, onClose }: Props) {
  const [plant, setPlant] = useState<Plant | undefined>(preset)
  const [count, setCount] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!plant) {
    return (
      <Dialog title="Count stock" onClose={onClose} tall>
        <div className="dialog-body">
          <PlantPicker plants={orderForCounting(plants)} onPick={setPlant} />
        </div>
      </Dialog>
    )
  }

  const counted = parseWhole(count)
  const change = counted === null ? null : countChange(plant, counted)

  const submit = async () => {
    if (counted === null || change === null) return setError('Type how many there are, as a whole number.')
    setError(null)
    if (change.delta === 0) return onSaved(plant, false)
    onSaved(await api.plants.adjust(plant.id, { delta_units: change.delta, reason: 'count_correction' }), true)
  }

  return (
    <FormDialog title="Count stock" submitLabel="Save count" onSubmit={submit} onClose={onClose}>
      <div className="picked">
        <div>
          <p className="picked-name">{plant.name}</p>
          <p className="picked-facts">The app thinks there are {formatUnits(plant.stock_units, plant.unit_name)}</p>
        </div>
        {!preset && (
          <button type="button" className="button small" onClick={() => setPlant(undefined)}>
            Change
          </button>
        )}
      </div>
      <Field label={`How many ${pluralize(plant.unit_name, 2)} are there now?`} error={error}>
        {(control) => (
          <input
            {...control}
            className="number count-input"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        )}
      </Field>
      {change && (
        <p className="dialog-sum" role="status">
          {change.summary}
        </p>
      )}
    </FormDialog>
  )
}
