import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { MoneyInput } from '../components/MoneyInput'
import { Money } from '../components/Money'
import { dateToTimestamp, isValidDateString, todayString } from '../lib/dates'
import { parseWhole } from '../lib/forms'
import { sentenceCase } from '../lib/labels'
import { centsToInput, parseMoney } from '../lib/money'
import { formatBundles, formatUnits, pluralize } from '../lib/units'
import type { Customer, Plant, Sale } from '../types'

type Props = { plants: Plant[]; customers: Customer[]; onSaved: (sale: Sale) => void; onClose: () => void }

type Errors = Partial<Record<'plant' | 'quantity' | 'bundle' | 'price' | 'date', string>>

/** Logs an in-person sale. Choosing a plant fills in its usual bundle size and price. */
export function LogSaleDialog({ plants, customers, onSaved, onClose }: Props) {
  const [plantId, setPlantId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [bundle, setBundle] = useState('')
  const [price, setPrice] = useState('')
  const [date, setDate] = useState(todayString())
  const [customerId, setCustomerId] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const plant = plants.find((item) => item.id === Number(plantId))
  const bundles = parseWhole(quantity)
  const bundleSize = parseWhole(bundle)
  const priceCents = parseMoney(price)
  const unitsNeeded = bundles !== null && bundleSize !== null ? bundles * bundleSize : null

  const choosePlant = (value: string) => {
    setPlantId(value)
    const chosen = plants.find((item) => item.id === Number(value))
    if (!chosen) return
    setBundle(String(chosen.bundle_size))
    setPrice(centsToInput(chosen.price_cents))
  }

  const submit = async () => {
    const found: Errors = {}
    if (!plant) found.plant = 'Choose the plant that was sold.'
    if (bundles === null || bundles < 1) found.quantity = 'Enter a whole number, 1 or more.'
    if (bundleSize === null || bundleSize < 1) found.bundle = 'Enter a whole number, 1 or more.'
    if (priceCents === null) found.price = 'Enter an amount like 4.50.'
    if (!isValidDateString(date)) found.date = 'Choose the day it was sold.'
    else if (date > todayString()) found.date = 'The sale cannot be in the future.'
    if (plant && unitsNeeded !== null && unitsNeeded > plant.stock_units) {
      found.quantity = `Only ${formatUnits(Math.max(plant.stock_units, 0), plant.unit_name)} in stock. Adjust the stock first if the count is wrong.`
    }
    setErrors(found)
    if (Object.keys(found).length > 0 || !plant || bundles === null || bundleSize === null || priceCents === null)
      return

    onSaved(
      await api.sales.create({
        plant_id: plant.id,
        quantity: bundles,
        units_per_bundle: bundleSize,
        unit_price_cents: priceCents,
        sold_at: dateToTimestamp(date),
        ...(customerId ? { customer_id: Number(customerId) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    )
  }

  return (
    <FormDialog title="Log a sale" submitLabel="Log sale" onSubmit={submit} onClose={onClose} wide>
      <Field label="Plant" error={errors.plant}>
        {(control) => (
          <select {...control} value={plantId} onChange={(event) => choosePlant(event.target.value)}>
            <option value="">Choose a plant</option>
            {plants.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <FieldRow>
        <Field label="Bundles sold" error={errors.quantity}>
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={plant ? sentenceCase(`${pluralize(plant.unit_name, 2)} per bundle`) : 'Bundle size'}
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
        <Field label="Price per bundle" error={errors.price}>
          {(control) => <MoneyInput {...control} value={price} onChange={setPrice} />}
        </Field>
      </FieldRow>
      {plant && unitsNeeded !== null && priceCents !== null && bundles !== null && (
        <p className="dialog-sum" role="status">
          {bundleSize !== null && bundleSize > 1
            ? `${formatBundles(bundles)} of ${formatUnits(bundleSize, plant.unit_name)} = ${formatUnits(unitsNeeded, plant.unit_name)}`
            : formatUnits(unitsNeeded, plant.unit_name)}
          ; {formatUnits(Math.max(plant.stock_units - unitsNeeded, 0), plant.unit_name)} will be left. Total{' '}
          <strong>
            <Money cents={bundles * priceCents} />
          </strong>
          .
        </p>
      )}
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
        <Field label="Customer (optional)">
          {(control) => (
            <select {...control} value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
              <option value="">No customer recorded</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </FieldRow>
      <Field label="Note (optional)">
        {(control) => <input {...control} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </FormDialog>
  )
}
