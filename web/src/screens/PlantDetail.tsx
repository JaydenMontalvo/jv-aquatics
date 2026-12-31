import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows } from '../components/Card'
import { Collapsible } from '../components/Collapsible'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Money } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { ResourceView, SkeletonLines, SkeletonRows } from '../components/States'
import { StockAmount } from '../components/Ticked'
import { AdjustStockDialog } from '../dialogs/AdjustStockDialog'
import { CountStockSheet } from '../dialogs/CountStockSheet'
import { ListingDialog } from '../dialogs/ListingDialog'
import { LogSaleSheet } from '../dialogs/LogSaleSheet'
import { PlantFormDialog } from '../dialogs/PlantFormDialog'
import { useResource } from '../hooks/useResource'
import { useShop } from '../hooks/useShop'
import { useToast } from '../hooks/useToast'
import { formatDate, formatDateTime } from '../lib/dates'
import { categoryLabel, movementLabel } from '../lib/labels'
import { formatBundles, formatBundleSize, formatNumber, formatUnits, pluralize } from '../lib/units'
import type { Batch, Listing, PlantDetail as PlantDetailData } from '../types'
import './PlantDetail.css'

type Open =
  | { kind: 'edit' | 'count' | 'sale' | 'adjust' }
  | { kind: 'listing'; listing?: Listing }
  | { kind: 'remove-listing'; listing: Listing }
  | null

function batchOutcome(batch: Batch, unitName: string): string {
  if (batch.status === 'harvested') return `Harvested ${formatUnits(batch.harvested_units ?? 0, unitName)}`
  if (batch.status === 'failed') return 'Did not work'
  if (batch.is_overdue) return 'Overdue'
  return batch.expected_ready_on ? `Growing, due ${formatDate(batch.expected_ready_on)}` : 'Growing'
}

function Details({ plant, onOpen }: { plant: PlantDetailData; onOpen: (open: Open) => void }) {
  const sold = plant.sales_90d
  return (
    <div className="cards">
      <Card className="plant-stock span-all">
        <p className="plant-stock-label">In stock</p>
        <p className="plant-stock-figure">
          <StockAmount plant={plant} />
        </p>
        <PlantStatusWord plant={plant} />
        <div className="plant-actions">
          <button type="button" className="button primary" onClick={() => onOpen({ kind: 'count' })}>
            Fix count
          </button>
          <button type="button" className="button" onClick={() => onOpen({ kind: 'sale' })} disabled={!plant.active}>
            Log a sale
          </button>
        </div>
      </Card>

      <Card title="About">
        <Rows>
          <Row
            title="Price per bundle"
            end={
              <span className="mono">
                <Money cents={plant.price_cents} />
              </span>
            }
          />
          <Row title="Bundle size" end={formatBundleSize(plant.bundle_size, plant.unit_name)} />
          <Row
            title="Running low at"
            end={
              plant.bundle_size > 1
                ? formatBundles(plant.low_stock_bundles)
                : formatUnits(plant.low_stock_bundles, plant.unit_name)
            }
          />
          <Row
            title="Sold in 90 days"
            end={
              sold.orders === 0 ? (
                'Nothing'
              ) : (
                <>
                  {formatBundles(sold.bundles)} · <Money cents={sold.revenue_cents} />
                </>
              )
            }
            to={sold.orders === 0 ? undefined : '/sales'}
            query={{ plant: plant.id }}
          />
        </Rows>
      </Card>

      <Card title="More">
        <div className="plant-sections">
          <Collapsible summary={`Stock history (${plant.movements.length})`}>
            {plant.movements.length === 0 ? (
              <p className="card-note">Nothing has changed this plant's stock yet.</p>
            ) : (
              <Rows>
                {plant.movements.map((movement) => (
                  <Row
                    key={movement.id}
                    title={movementLabel(movement.reason)}
                    sub={[formatDateTime(movement.created_at), movement.note].filter(Boolean).join(' · ')}
                    end={
                      <span className="mono">
                        {movement.delta_units > 0 ? '+' : '\u2212'}
                        {formatNumber(Math.abs(movement.delta_units))}
                      </span>
                    }
                  />
                ))}
              </Rows>
            )}
          </Collapsible>
          <Collapsible summary={`Etsy listings (${plant.listings.length})`}>
            <Rows>
              {plant.listings.map((listing) => (
                <Row
                  key={listing.id}
                  title={listing.title}
                  sub={`One sale takes ${formatUnits(listing.units_per_sale, plant.unit_name)}`}
                  onClick={() => onOpen({ kind: 'listing', listing })}
                />
              ))}
            </Rows>
            <button type="button" className="button small plant-add" onClick={() => onOpen({ kind: 'listing' })}>
              Add a listing
            </button>
          </Collapsible>
          <Collapsible summary={`Batches (${plant.batches.length})`}>
            {plant.batches.length === 0 ? (
              <p className="card-note">No batches for this plant yet.</p>
            ) : (
              <Rows>
                {plant.batches.map((batch) => (
                  <Row
                    key={batch.id}
                    title={batchOutcome(batch, plant.unit_name)}
                    sub={`Started ${formatDate(batch.started_on)} · expected ${formatNumber(batch.expected_units)}`}
                  />
                ))}
              </Rows>
            )}
          </Collapsible>
          {plant.notes && (
            <Collapsible summary="Notes">
              <p className="plant-notes">{plant.notes}</p>
            </Collapsible>
          )}
        </div>
        <div className="plant-quiet">
          <button type="button" className="button small" onClick={() => onOpen({ kind: 'edit' })}>
            Edit details
          </button>
          <button type="button" className="button small" onClick={() => onOpen({ kind: 'adjust' })}>
            Add or remove stock
          </button>
        </div>
      </Card>
    </div>
  )
}

export function PlantDetail({ id }: { id: number }) {
  const detail = useResource(`plant:${id}`, () => api.plants.get(id))
  const [open, setOpen] = useState<Open>(null)
  const toast = useToast()
  const { refreshCounts } = useShop()
  const plant = detail.data
  const close = () => setOpen(null)
  const saved = (text: string) => {
    close()
    toast.done(text)
    refreshCounts()
    detail.reload()
  }

  return (
    <>
      <PageHeader
        title={plant?.name ?? 'Plant'}
        lead={plant ? [plant.scientific_name, categoryLabel(plant.category)].filter(Boolean).join(' · ') : undefined}
      />
      <ResourceView
        resource={detail}
        skeleton={
          <div className="cards">
            <Card className="span-all">
              <SkeletonLines lines={3} />
            </Card>
            <Card>
              <SkeletonRows rows={4} />
            </Card>
          </div>
        }
      >
        {(data) => <Details plant={data} onOpen={setOpen} />}
      </ResourceView>
      {plant && open?.kind === 'count' && (
        <CountStockSheet
          plants={[plant]}
          plant={plant}
          onClose={close}
          onSaved={(updated, changed) =>
            saved(changed ? `Now ${formatUnits(updated.stock_units, updated.unit_name)}` : 'The count already matched')
          }
        />
      )}
      {plant && open?.kind === 'sale' && (
        <LogSaleSheet
          plants={[plant]}
          plant={plant}
          onClose={close}
          onSaved={(sale) => saved(`Sale saved: ${sale.quantity} ${pluralize('bundle', sale.quantity)}`)}
        />
      )}
      {plant && open?.kind === 'edit' && (
        <PlantFormDialog plant={plant} onClose={close} onSaved={() => saved('Plant saved')} />
      )}
      {plant && open?.kind === 'adjust' && (
        <AdjustStockDialog
          plant={plant}
          onClose={close}
          onSaved={(updated) => saved(`Now ${formatUnits(updated.stock_units, updated.unit_name)}`)}
        />
      )}
      {plant && open?.kind === 'listing' && (
        <ListingDialog
          plant={plant}
          listing={open.listing}
          onClose={close}
          onSaved={() => saved('Listing saved')}
          onRemove={
            open.listing ? () => setOpen({ kind: 'remove-listing', listing: open.listing as Listing }) : undefined
          }
        />
      )}
      {open?.kind === 'remove-listing' && (
        <ConfirmDialog
          title="Remove this listing?"
          confirmLabel="Remove listing"
          onClose={close}
          onConfirm={async () => {
            await api.listings.remove(open.listing.id)
            saved('Listing removed')
          }}
        >
          Future Etsy sales of "{open.listing.title}" will wait to be matched by hand. Sales already recorded stay as
          they are.
        </ConfirmDialog>
      )}
    </>
  )
}
