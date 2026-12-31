import { useState } from 'react'
import { api } from '../api'
import { Collapsible } from '../components/Collapsible'
import { Dialog, FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { Money } from '../components/Money'
import { MoneyInput } from '../components/MoneyInput'
import { PlantPicker } from '../components/PlantPicker'
import { Stepper } from '../components/Stepper'
import { dateToTimestamp, isValidDateString, todayString } from '../lib/dates'
import { saleSum } from '../lib/flows'
import { parseWhole } from '../lib/forms'
import { centsToInput, parseMoney } from '../lib/money'
import { formatUnits, pluralize } from '../lib/units'
import type { Plant, Sale } from '../types'

type Props = {
  plants: Plant[]
  /** Start with this plant already chosen, as from a plant's own screen. */
  plant?: Plant
  onSaved: (sale: Sale, plant: Plant) => void
  onClose: () => void
}

type Errors = Partial<Record<'quantity' | 'bundle' | 'price' | 'date', string>>

/**
 * Logs an in-person sale in two steps: pick the plant, then say how many bundles. The
 * price and bundle size come from the plant, and the total is worked out as you go.
 */
export function LogSaleSheet({ plants, plant: preset, onSaved, onClose }: Props) {
  const [plant, setPlant] = useState<Plant | undefined>(preset)
  const [quantity, setQuantity] = useState('1')
  const [bundle, setBundle] = useState(String(preset?.bundle_size ?? ''))
  const [price, setPrice] = useState(centsToInput(preset?.price_cents ?? null))
  const [date, setDate] = useState(todayString())
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const choose = (chosen: Plant) => {
    setPlant(chosen)
    setBundle(String(chosen.bundle_size))
    setPrice(centsToInput(chosen.price_cents))
  }

  if (!plant) {
    return (
      <Dialog title="Log a sale" onClose={onClose} tall>
        <div className="dialog-body">
          <PlantPicker plants={plants} onPick={choose} />
        </div>
      </Dialog>
    )
  }

  const bundles = parseWhole(quantity)
  const bundleSize = parseWhole(bundle)
  const priceCents = parseMoney(price)
  const sum =
    bundles !== null && bundleSize !== null && priceCents !== null
      ? saleSum(plant, bundles, bundleSize, priceCents)
      : null

  const submit = async () => {
    const found: Errors = {}
    if (bundles === null || bundles < 1) found.quantity = 'Enter a whole number, 1 or more.'
    if (bundleSize === null || bundleSize < 1) found.bundle = 'Enter a whole number, 1 or more.'
    if (priceCents === null) found.price = 'Enter an amount like 4.50.'
    if (!isValidDateString(date)) found.date = 'Choose the day it was sold.'
    else if (date > todayString()) found.date = 'The sale cannot be in the future.'
    if (sum && !sum.enough) {
      found.quantity = `Only ${formatUnits(Math.max(plant.stock_units, 0), plant.unit_name)} in stock. Fix the count first if that is wrong.`
    }
    setErrors(found)
    if (Object.keys(found).length > 0 || bundles === null || bundleSize === null || priceCents === null) return
    const sale = await api.sales.create({
      plant_id: plant.id,
      quantity: bundles,
      units_per_bundle: bundleSize,
      unit_price_cents: priceCents,
      sold_at: dateToTimestamp(date),
      ...(note.trim() ? { note: note.trim() } : {}),
    })
    onSaved(sale, plant)
  }

  return (
    <FormDialog
      title="Log a sale"
      submitLabel="Save sale"
      onSubmit={submit}
      onClose={onClose}
      tall
      footNote={
        <p className="sale-total" role="status">
          <span>
            {sum
              ? `${formatUnits(sum.units, plant.unit_name)} out, ${formatUnits(Math.max(sum.left, 0), plant.unit_name)} left`
              : 'Total'}
          </span>
          <strong>
            <Money cents={sum?.totalCents ?? 0} />
          </strong>
        </p>
      }
    >
      <div className="picked">
        <div>
          <p className="picked-name">{plant.name}</p>
          <p className="picked-facts">{formatUnits(plant.stock_units, plant.unit_name)} in stock</p>
        </div>
        {!preset && (
          <button type="button" className="button small" onClick={() => setPlant(undefined)}>
            Change
          </button>
        )}
      </div>
      <Field label="Bundles sold" error={errors.quantity}>
        {(control) => <Stepper {...control} value={quantity} onChange={setQuantity} />}
      </Field>
      <Field label="Price per bundle" error={errors.price}>
        {(control) => <MoneyInput {...control} value={price} onChange={setPrice} />}
      </Field>
      <Collapsible summary="Date, bundle size and note">
        <div className="dialog-more">
          <FieldRow>
            <Field label="Date sold" error={errors.date}>
              {(control) => (
                <input
                  {...control}
                  type="date"
                  max={todayString()}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              )}
            </Field>
            <Field
              label={`${pluralize(plant.unit_name, 2)} per bundle`.replace(/^./, (first) => first.toUpperCase())}
              error={errors.bundle}
            >
              {(control) => (
                <input
                  {...control}
                  className="number"
                  inputMode="numeric"
                  value={bundle}
                  onChange={(event) => setBundle(event.target.value)}
                />
              )}
            </Field>
          </FieldRow>
          <Field label="Note (optional)">
            {(control) => (
              <input {...control} enterKeyHint="done" value={note} onChange={(event) => setNote(event.target.value)} />
            )}
          </Field>
        </div>
      </Collapsible>
    </FormDialog>
  )
}
