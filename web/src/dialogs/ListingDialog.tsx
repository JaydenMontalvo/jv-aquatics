import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { parseWhole } from '../lib/forms'
import { sentenceCase } from '../lib/labels'
import { pluralize } from '../lib/units'
import type { Listing, Plant } from '../types'

type Props = { plant: Plant; listing?: Listing; onSaved: () => void; onClose: () => void; onRemove?: () => void }

export function ListingDialog({ plant, listing, onSaved, onClose, onRemove }: Props) {
  const [title, setTitle] = useState(listing?.title ?? '')
  const [units, setUnits] = useState(String(listing?.units_per_sale ?? plant.bundle_size))
  const [listingNumber, setListingNumber] = useState(listing?.external_listing_id ?? '')
  const [sku, setSku] = useState(listing?.sku ?? '')
  const [errors, setErrors] = useState<{ title?: string; units?: string }>({})
  const unitWord = pluralize(plant.unit_name, 2)

  const submit = async () => {
    const unitsPerSale = parseWhole(units)
    const found: typeof errors = {}
    if (title.trim() === '') found.title = 'Enter the title as it appears on Etsy.'
    if (unitsPerSale === null || unitsPerSale < 1) found.units = 'Enter a whole number, 1 or more.'
    setErrors(found)
    if (Object.keys(found).length > 0 || unitsPerSale === null) return

    const body = {
      title: title.trim(),
      units_per_sale: unitsPerSale,
      ...(listingNumber.trim() ? { external_listing_id: listingNumber.trim() } : {}),
      ...(sku.trim() ? { sku: sku.trim() } : {}),
    }
    if (listing) await api.listings.update(listing.id, body)
    else await api.listings.create({ plant_id: plant.id, ...body })
    onSaved()
  }

  return (
    <FormDialog
      title={listing ? 'Edit Etsy listing' : `Add an Etsy listing for ${plant.name}`}
      submitLabel={listing ? 'Save listing' : 'Add listing'}
      onSubmit={submit}
      onClose={onClose}
    >
      <p>A listing tells the app which plant an Etsy sale is for, and how much of it one sale takes out of stock.</p>
      <Field label="Listing title" hint="Exactly as it appears on Etsy." error={errors.title}>
        {(control) => <input {...control} value={title} onChange={(event) => setTitle(event.target.value)} />}
      </Field>
      <FieldRow>
        <Field
          label={sentenceCase(`${unitWord} in one sale`)}
          hint="The bundle size for this listing."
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
        <Field label="Etsy listing number (optional)">
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="numeric"
              value={listingNumber}
              onChange={(event) => setListingNumber(event.target.value)}
            />
          )}
        </Field>
        <Field label="SKU (optional)">
          {(control) => <input {...control} value={sku} onChange={(event) => setSku(event.target.value)} />}
        </Field>
      </FieldRow>
      {onRemove && (
        <button type="button" className="link-button quiet" onClick={onRemove}>
          Remove this listing
        </button>
      )}
    </FormDialog>
  )
}
