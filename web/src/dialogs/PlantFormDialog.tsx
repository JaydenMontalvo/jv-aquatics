import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Checkbox, Field, FieldRow } from '../components/Field'
import { useResource } from '../hooks/useResource'
import { emptyToNull, parseWhole } from '../lib/forms'
import { CATEGORIES, CATEGORY_LABELS } from '../lib/labels'
import { centsToInput, parseMoney } from '../lib/money'
import { pluralize } from '../lib/units'
import type { Plant, PlantInput } from '../types'

type Props = {
  /** The plant being edited; leave out to add a new one. */
  plant?: Plant
  onSaved: (plant: Plant) => void
  onClose: () => void
}

type Errors = Partial<Record<'name' | 'unit' | 'bundle' | 'price' | 'cost' | 'low' | 'opening', string>>

export function PlantFormDialog({ plant, onSaved, onClose }: Props) {
  const [name, setName] = useState(plant?.name ?? '')
  const [scientific, setScientific] = useState(plant?.scientific_name ?? '')
  const [category, setCategory] = useState<Plant['category']>(plant?.category ?? 'stem')
  const [unit, setUnit] = useState(plant?.unit_name ?? 'stem')
  const [bundle, setBundle] = useState(String(plant?.bundle_size ?? 5))
  const [price, setPrice] = useState(centsToInput(plant?.price_cents ?? null))
  const [cost, setCost] = useState(centsToInput(plant?.cost_cents ?? null))
  const [low, setLow] = useState(String(plant?.low_stock_bundles ?? 3))
  const [opening, setOpening] = useState('0')
  const [notes, setNotes] = useState(plant?.notes ?? '')
  const [active, setActive] = useState(plant?.active ?? true)
  const [errors, setErrors] = useState<Errors>({})
  const catalog = useResource('catalog', () => api.catalog.search())
  const unitWord = pluralize(unit.trim() || 'unit', 2)

  const known = catalog.data?.find((entry) => entry.common_name.toLowerCase() === name.trim().toLowerCase())

  // Picking a known species fills in what the catalogue already knows about it.
  const changeName = (value: string) => {
    setName(value)
    const match = catalog.data?.find((entry) => entry.common_name.toLowerCase() === value.trim().toLowerCase())
    if (!match) return
    setScientific(match.scientific_name)
    if ((CATEGORIES as string[]).includes(match.category)) setCategory(match.category as Plant['category'])
  }

  const submit = async () => {
    const bundleSize = parseWhole(bundle)
    const lowLevel = parseWhole(low)
    const openingUnits = parseWhole(opening)
    const priceCents = price.trim() === '' ? null : parseMoney(price)
    const costCents = cost.trim() === '' ? null : parseMoney(cost)
    const found: Errors = {}
    if (name.trim() === '') found.name = 'Give the plant a name.'
    if (unit.trim() === '') found.unit = 'Say what you count, such as stem or pot.'
    if (bundleSize === null || bundleSize < 1) found.bundle = 'Enter a whole number, 1 or more.'
    if (price.trim() !== '' && priceCents === null) found.price = 'Enter an amount like 4.50.'
    if (cost.trim() !== '' && costCents === null) found.cost = 'Enter an amount like 4.50.'
    if (lowLevel === null) found.low = 'Enter a whole number, 0 or more.'
    if (!plant && openingUnits === null) found.opening = 'Enter a whole number, 0 or more.'
    setErrors(found)
    if (Object.keys(found).length > 0 || bundleSize === null || lowLevel === null) return

    const input: PlantInput = {
      name: name.trim(),
      scientific_name: emptyToNull(scientific) ?? known?.scientific_name ?? null,
      category,
      unit_name: unit.trim(),
      bundle_size: bundleSize,
      low_stock_bundles: lowLevel,
      price_cents: priceCents,
      cost_cents: costCents,
      catalog_id: known?.id ?? (name.trim() === plant?.name ? plant.catalog_id : null),
      active,
      notes: emptyToNull(notes),
    }
    const saved = plant
      ? await api.plants.update(plant.id, input)
      : await api.plants.create({ ...input, opening_units: openingUnits ?? 0 })
    onSaved(saved)
  }

  return (
    <FormDialog
      title={plant ? `Edit ${plant.name}` : 'Add plant'}
      submitLabel={plant ? 'Save changes' : 'Add plant'}
      onSubmit={submit}
      onClose={onClose}
      wide
    >
      <FieldRow>
        <Field label="Name" error={errors.name}>
          {(control) => (
            <>
              <input
                {...control}
                value={name}
                list="plant-catalog"
                autoComplete="off"
                onChange={(event) => changeName(event.target.value)}
              />
              <datalist id="plant-catalog">
                {catalog.data
                  ?.filter((entry) => !entry.federal_noxious && entry.stocked_plant_id === null)
                  .map((entry) => (
                    <option key={entry.id} value={entry.common_name} />
                  ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Scientific name (optional)">
          {(control) => (
            <input {...control} value={scientific} onChange={(event) => setScientific(event.target.value)} />
          )}
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Type">
          {(control) => (
            <select
              {...control}
              value={category}
              onChange={(event) => setCategory(event.target.value as Plant['category'])}
            >
              {CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Counted in" hint="One of what you count: stem, pot, portion." error={errors.unit}>
          {(control) => <input {...control} value={unit} onChange={(event) => setUnit(event.target.value)} />}
        </Field>
        <Field label="Bundle size" hint={`How many ${unitWord} in one bundle.`} error={errors.bundle}>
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
      <FieldRow>
        <Field label="Price per bundle" error={errors.price}>
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="decimal"
              placeholder="0.00"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          )}
        </Field>
        <Field label="Cost per bundle (optional)" error={errors.cost}>
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="decimal"
              placeholder="0.00"
              value={cost}
              onChange={(event) => setCost(event.target.value)}
            />
          )}
        </Field>
        <Field label="Running low at" hint="Bundles left when it counts as running low." error={errors.low}>
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={low}
              onChange={(event) => setLow(event.target.value)}
            />
          )}
        </Field>
      </FieldRow>
      {!plant && (
        <Field
          label={`Opening stock, in ${unitWord}`}
          hint="How many you have right now. You can adjust it later."
          error={errors.opening}
        >
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={opening}
              onChange={(event) => setOpening(event.target.value)}
            />
          )}
        </Field>
      )}
      <Field label="Notes (optional)">
        {(control) => (
          <textarea {...control} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
        )}
      </Field>
      {plant && (
        <Checkbox
          label="For sale"
          hint="Untick to hide a plant you no longer sell. Its history is kept."
          checked={active}
          onChange={setActive}
        />
      )}
    </FormDialog>
  )
}
