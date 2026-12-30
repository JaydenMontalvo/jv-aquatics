import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Checkbox, Field } from '../components/Field'
import { parseWhole } from '../lib/forms'
import { formatUnits, pluralize } from '../lib/units'
import type { MatchSaleResult, Plant, Sale } from '../types'

type Props = {
  sale: Sale
  plants: Plant[]
  onMatched: (result: MatchSaleResult, plant: Plant) => void
  onClose: () => void
}

/** Links an imported Etsy sale to a plant and says how much stock one sale takes. */
export function MatchSaleDialog({ sale, plants, onMatched, onClose }: Props) {
  const [plantId, setPlantId] = useState('')
  const [units, setUnits] = useState('')
  const [remember, setRemember] = useState(true)
  const [errors, setErrors] = useState<{ plant?: string; units?: string }>({})
  const plant = plants.find((item) => item.id === Number(plantId))
  const perSale = parseWhole(units)

  const choosePlant = (value: string) => {
    setPlantId(value)
    const chosen = plants.find((item) => item.id === Number(value))
    if (chosen) setUnits(String(chosen.bundle_size))
  }

  const submit = async () => {
    const found: typeof errors = {}
    if (!plant) found.plant = 'Choose the plant this listing sells.'
    if (perSale === null || perSale < 1) found.units = 'Enter a whole number, 1 or more.'
    setErrors(found)
    if (!plant || perSale === null || perSale < 1) return
    onMatched(await api.sales.match(sale.id, { plant_id: plant.id, units_per_bundle: perSale, remember }), plant)
  }

  return (
    <FormDialog title="Match this Etsy sale" submitLabel="Match" onSubmit={submit} onClose={onClose}>
      <p>
        Etsy listing: <strong>{sale.listing_title ?? 'No title'}</strong>
      </p>
      <Field label="Which plant is this?" error={errors.plant}>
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
      <Field
        label={
          plant ? `How many ${pluralize(plant.unit_name, 2)} are in one Etsy sale` : 'How many are in one Etsy sale'
        }
        hint={
          plant && perSale !== null && perSale > 0
            ? `This sale of ${sale.quantity} takes ${formatUnits(sale.quantity * perSale, plant.unit_name)} out of stock.`
            : 'Etsy listings often hold more or less than your usual bundle.'
        }
        error={errors.units}
      >
        {(control) => (
          <input
            {...control}
            className="number"
            inputMode="numeric"
            value={units}
            onChange={(event) => setUnits(event.target.value)}
          />
        )}
      </Field>
      <Checkbox
        label="Remember this for next time"
        hint="Other waiting sales of this listing are matched now, and future ones are matched as they arrive."
        checked={remember}
        onChange={setRemember}
      />
    </FormDialog>
  )
}
