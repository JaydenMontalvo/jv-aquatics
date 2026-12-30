import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { parseWhole } from '../lib/forms'
import { ADJUST_REASONS } from '../lib/labels'
import { formatUnits, pluralize } from '../lib/units'
import type { MovementReason, Plant } from '../types'

type Props = { plant: Plant; onSaved: (plant: Plant) => void; onClose: () => void }

export function AdjustStockDialog({ plant, onSaved, onClose }: Props) {
  const [direction, setDirection] = useState<'add' | 'remove'>('add')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState<MovementReason>('count_correction')
  const [note, setNote] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)

  const reasons = ADJUST_REASONS.filter((option) => option.direction === 'either' || option.direction === direction)
  const units = parseWhole(amount)
  const after = units === null ? null : plant.stock_units + (direction === 'add' ? units : -units)
  const unitWord = pluralize(plant.unit_name, 2)

  const changeDirection = (next: 'add' | 'remove') => {
    setDirection(next)
    const stillOffered = ADJUST_REASONS.some(
      (option) => option.value === reason && (option.direction === 'either' || option.direction === next),
    )
    if (!stillOffered) setReason('count_correction')
  }

  const submit = async () => {
    if (units === null || units < 1) return setAmountError('Enter a whole number, 1 or more.')
    if (after !== null && after < 0) {
      return setAmountError(`There are only ${formatUnits(Math.max(plant.stock_units, 0), plant.unit_name)} to remove.`)
    }
    setAmountError(null)
    onSaved(
      await api.plants.adjust(plant.id, {
        delta_units: direction === 'add' ? units : -units,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    )
  }

  return (
    <FormDialog
      title={`Adjust stock for ${plant.name}`}
      submitLabel="Save adjustment"
      onSubmit={submit}
      onClose={onClose}
    >
      <p>
        There {plant.stock_units === 1 ? 'is' : 'are'} {formatUnits(plant.stock_units, plant.unit_name)} recorded right
        now.
      </p>
      <FieldRow>
        <Field label="Add or remove">
          {(control) => (
            <select
              {...control}
              value={direction}
              onChange={(event) => changeDirection(event.target.value as 'add' | 'remove')}
            >
              <option value="add">Add</option>
              <option value="remove">Remove</option>
            </select>
          )}
        </Field>
        <Field
          label={`How many ${unitWord}`}
          error={amountError}
          hint={
            after !== null && after >= 0 && units !== 0
              ? `Stock will be ${formatUnits(after, plant.unit_name)}.`
              : undefined
          }
        >
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
      </FieldRow>
      <Field label="Why">
        {(control) => (
          <select {...control} value={reason} onChange={(event) => setReason(event.target.value as MovementReason)}>
            {reasons.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Note (optional)">
        {(control) => <input {...control} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </FormDialog>
  )
}
