import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { addDays, isValidDateString, todayString } from '../lib/dates'
import { parseWhole } from '../lib/forms'
import { formatUnits, pluralize } from '../lib/units'
import type { Batch, Plant } from '../types'

const USUAL_GROWING_DAYS = 28

type StartProps = { plants: Plant[]; onSaved: (batch: Batch) => void; onClose: () => void }

export function StartBatchDialog({ plants, onSaved, onClose }: StartProps) {
  const [plantId, setPlantId] = useState('')
  const [started, setStarted] = useState(todayString())
  const [ready, setReady] = useState(addDays(todayString(), USUAL_GROWING_DAYS))
  const [expected, setExpected] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'plant' | 'started' | 'ready' | 'expected', string>>>({})
  const plant = plants.find((item) => item.id === Number(plantId))

  const submit = async () => {
    const units = parseWhole(expected)
    const found: typeof errors = {}
    if (!plant) found.plant = 'Choose the plant you are propagating.'
    if (!isValidDateString(started)) found.started = 'Choose the day the batch was started.'
    if (ready !== '' && ready < started) found.ready = 'This is before the batch was started.'
    if (units === null || units < 1) found.expected = 'Enter a whole number, 1 or more.'
    setErrors(found)
    if (Object.keys(found).length > 0 || !plant || units === null) return
    onSaved(
      await api.batches.create({
        plant_id: plant.id,
        started_on: started,
        expected_units: units,
        ...(ready ? { expected_ready_on: ready } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    )
  }

  return (
    <FormDialog title="Start a batch" submitLabel="Start batch" onSubmit={submit} onClose={onClose} wide>
      <FieldRow>
        <Field label="Plant" error={errors.plant}>
          {(control) => (
            <select {...control} value={plantId} onChange={(event) => setPlantId(event.target.value)}>
              <option value="">Choose a plant</option>
              {plants.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={plant ? `How many ${pluralize(plant.unit_name, 2)} you expect` : 'How many you expect'}
          error={errors.expected}
        >
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={expected}
              onChange={(event) => setExpected(event.target.value)}
            />
          )}
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Started" error={errors.started}>
          {(control) => (
            <input {...control} type="date" value={started} onChange={(event) => setStarted(event.target.value)} />
          )}
        </Field>
        <Field
          label="Expected ready (optional)"
          hint="Set to four weeks from today to begin with."
          error={errors.ready}
        >
          {(control) => (
            <input {...control} type="date" value={ready} onChange={(event) => setReady(event.target.value)} />
          )}
        </Field>
      </FieldRow>
      <Field label="Note (optional)" hint="Where it is growing, or anything to remember.">
        {(control) => <input {...control} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </FormDialog>
  )
}

type FinishProps = { batch: Batch; unitName: string; onSaved: (batch: Batch) => void; onClose: () => void }

export function HarvestDialog({ batch, unitName, onSaved, onClose }: FinishProps) {
  const [amount, setAmount] = useState(String(batch.expected_units))
  const [error, setError] = useState<string | null>(null)
  const units = parseWhole(amount)

  const submit = async () => {
    if (units === null) return setError('Enter a whole number, 0 or more.')
    setError(null)
    onSaved(await api.batches.harvest(batch.id, { harvested_units: units }))
  }

  return (
    <FormDialog
      title={`Harvest ${batch.plant_name}`}
      submitLabel="Harvest and add to stock"
      onSubmit={submit}
      onClose={onClose}
    >
      <p>
        Count what came out of this batch. That number is added to the stock for {batch.plant_name}, and the batch is
        marked as finished.
      </p>
      <Field
        label={`How many ${pluralize(unitName, 2)} came out`}
        hint={`You expected ${formatUnits(batch.expected_units, unitName)}.`}
        error={error}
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
    </FormDialog>
  )
}

export function FailBatchDialog({ batch, onSaved, onClose }: Omit<FinishProps, 'unitName'>) {
  const [note, setNote] = useState('')
  return (
    <FormDialog
      title={`Mark ${batch.plant_name} batch as failed`}
      submitLabel="Mark as failed"
      onSubmit={async () => onSaved(await api.batches.fail(batch.id, note.trim() || undefined))}
      onClose={onClose}
    >
      <p>The batch is closed and nothing is added to stock. It stays in the list of finished batches.</p>
      <Field label="What went wrong (optional)">
        {(control) => <input {...control} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </FormDialog>
  )
}
