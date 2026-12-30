import { useState } from 'react'
import { api } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Facts } from '../components/Facts'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader, Section } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { ResourceView, SkeletonLines, SkeletonTable } from '../components/States'
import { StatusWord } from '../components/StatusWord'
import { AdjustStockDialog } from '../dialogs/AdjustStockDialog'
import { ListingDialog } from '../dialogs/ListingDialog'
import { PlantFormDialog } from '../dialogs/PlantFormDialog'
import { useResource } from '../hooks/useResource'
import { formatDate, formatDateTime } from '../lib/dates'
import { categoryLabel, movementLabel } from '../lib/labels'
import { formatBundles, formatBundleSize, formatNumber, formatStock, formatUnits, pluralize } from '../lib/units'
import type { Batch, Listing, PlantDetail as PlantDetailData } from '../types'
import './PlantDetail.css'

type Open =
  | { kind: 'edit' }
  | { kind: 'adjust' }
  | { kind: 'listing'; listing?: Listing }
  | { kind: 'remove-listing'; listing: Listing }
  | null

function batchOutcome(batch: Batch, unitName: string): string {
  if (batch.status === 'harvested') return `Harvested ${formatUnits(batch.harvested_units ?? 0, unitName)}`
  if (batch.status === 'failed') return 'Failed'
  return batch.expected_ready_on ? `Growing, expected ${formatDate(batch.expected_ready_on)}` : 'Growing'
}

function Listings({ plant, onOpen }: { plant: PlantDetailData; onOpen: (open: Open) => void }) {
  return (
    <Section
      title="Etsy listings"
      aside={
        <button type="button" className="link-button" onClick={() => onOpen({ kind: 'listing' })}>
          Add a listing
        </button>
      }
    >
      {plant.listings.length === 0 ? (
        <p className="section-note">
          No Etsy listing is linked to this plant yet. Add one so imported Etsy sales come out of its stock
          automatically.
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Title on Etsy</th>
              <th scope="col">One sale contains</th>
              <th scope="col">Listing number</th>
              <th scope="col">SKU</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {plant.listings.map((listing) => (
              <tr key={listing.id}>
                <th scope="row" className="wrap-cell">
                  {listing.title}
                </th>
                <td className="nowrap">{formatUnits(listing.units_per_sale, plant.unit_name)}</td>
                <td className="mono">{listing.external_listing_id ?? <span className="sub">None</span>}</td>
                <td className="mono">{listing.sku ?? <span className="sub">None</span>}</td>
                <td className="actions">
                  <button type="button" className="link-button" onClick={() => onOpen({ kind: 'listing', listing })}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="link-button quiet"
                    onClick={() => onOpen({ kind: 'remove-listing', listing })}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function Batches({ plant }: { plant: PlantDetailData }) {
  return (
    <Section title="Propagation batches" aside={<Link to="/propagation">All batches</Link>}>
      {plant.batches.length === 0 ? (
        <p className="section-note">No batches for this plant. Start one from the Propagation screen.</p>
      ) : (
        <table className="table plant-batches">
          <thead>
            <tr>
              <th scope="col">Started</th>
              <th scope="col">What happened</th>
              <th scope="col" className="num">
                Expected
              </th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {plant.batches.map((batch) => (
              <tr key={batch.id}>
                <td className="nowrap">{formatDate(batch.started_on)}</td>
                <td>
                  {batch.is_overdue ? (
                    <StatusWord tone="problem">Overdue</StatusWord>
                  ) : (
                    batchOutcome(batch, plant.unit_name)
                  )}
                </td>
                <td className="num">{formatNumber(batch.expected_units)}</td>
                <td className="sub">{batch.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function History({ plant }: { plant: PlantDetailData }) {
  return (
    <Section title="Stock history">
      {plant.movements.length === 0 ? (
        <p className="section-note">Nothing has changed this plant's stock yet.</p>
      ) : (
        <table className="table plant-history">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col" className="num">
                Change
              </th>
              <th scope="col">Why</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {plant.movements.map((movement) => (
              <tr key={movement.id}>
                <td className="nowrap">{formatDateTime(movement.created_at)}</td>
                <td className="num">
                  {movement.delta_units > 0 ? '+' : '\u2212'}
                  {formatNumber(Math.abs(movement.delta_units))}
                </td>
                <td>{movementLabel(movement.reason)}</td>
                <td className="sub">{movement.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {plant.movements.length === 100 && <p className="table-foot">Showing the latest 100 changes.</p>}
    </Section>
  )
}

function DetailSkeleton() {
  return (
    <div className="stack">
      <SkeletonLines lines={3} />
      <SkeletonTable columns={5} rows={2} />
      <SkeletonTable columns={4} rows={8} />
    </div>
  )
}

export function PlantDetail({ id }: { id: number }) {
  const detail = useResource(`plant:${id}`, () => api.plants.get(id))
  const [open, setOpen] = useState<Open>(null)
  const plant = detail.data
  const close = () => setOpen(null)
  const saved = () => {
    close()
    detail.reload()
  }

  return (
    <>
      <PageHeader
        back={<Link to="/plants">Plants</Link>}
        title={plant?.name ?? 'Plant'}
        lead={plant ? [plant.scientific_name, categoryLabel(plant.category)].filter(Boolean).join(' · ') : undefined}
        actions={
          plant && (
            <>
              <button type="button" className="button" onClick={() => setOpen({ kind: 'edit' })}>
                Edit details
              </button>
              <button type="button" className="button primary" onClick={() => setOpen({ kind: 'adjust' })}>
                Adjust stock
              </button>
            </>
          )
        }
      />
      <ResourceView resource={detail} skeleton={<DetailSkeleton />}>
        {(data) => (
          <div className="stack">
            <div>
              <Facts
                items={[
                  { label: 'In stock', value: formatStock(data.stock_units, data.bundle_size, data.unit_name) },
                  { label: 'Status', value: <PlantStatusWord plant={data} /> },
                  { label: 'Bundle size', value: formatBundleSize(data.bundle_size, data.unit_name) },
                  {
                    label: 'Price per bundle',
                    value: (
                      <span className="mono">
                        <Money cents={data.price_cents} />
                      </span>
                    ),
                  },
                  {
                    label: 'Cost per bundle',
                    value: (
                      <span className="mono">
                        <Money cents={data.cost_cents} />
                      </span>
                    ),
                  },
                  {
                    label: 'Running low at',
                    value:
                      data.bundle_size > 1
                        ? formatBundles(data.low_stock_bundles)
                        : formatUnits(data.low_stock_bundles, data.unit_name),
                  },
                ]}
              />
              <p className="plant-sales">
                {data.sales_90d.orders === 0 ? (
                  'Nothing sold in the last 90 days.'
                ) : (
                  <>
                    In the last 90 days: sold <strong>{formatBundles(data.sales_90d.bundles)}</strong>
                    {data.bundle_size > 1 && ` (${formatUnits(data.sales_90d.units, data.unit_name)})`} across{' '}
                    {formatNumber(data.sales_90d.orders)} {pluralize('order', data.sales_90d.orders)}, for{' '}
                    <strong>
                      <Money cents={data.sales_90d.revenue_cents} />
                    </strong>
                    .{' '}
                    <Link to="/sales" query={{ plant: data.id }}>
                      See these sales
                    </Link>
                  </>
                )}
              </p>
              {data.notes && <p className="plant-notes">{data.notes}</p>}
            </div>
            <Listings plant={data} onOpen={setOpen} />
            <Batches plant={data} />
            <History plant={data} />
          </div>
        )}
      </ResourceView>
      {plant && open?.kind === 'edit' && <PlantFormDialog plant={plant} onClose={close} onSaved={saved} />}
      {plant && open?.kind === 'adjust' && <AdjustStockDialog plant={plant} onClose={close} onSaved={saved} />}
      {plant && open?.kind === 'listing' && (
        <ListingDialog plant={plant} listing={open.listing} onClose={close} onSaved={saved} />
      )}
      {open?.kind === 'remove-listing' && (
        <ConfirmDialog
          title="Remove this listing?"
          confirmLabel="Remove listing"
          onClose={close}
          onConfirm={async () => {
            await api.listings.remove(open.listing.id)
            saved()
          }}
        >
          Future Etsy sales of "{open.listing.title}" will wait to be matched by hand. Sales already recorded are not
          changed.
        </ConfirmDialog>
      )}
    </>
  )
}
