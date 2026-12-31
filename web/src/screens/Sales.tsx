import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows } from '../components/Card'
import { Collapsible } from '../components/Collapsible'
import { Dialog } from '../components/Dialog'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { Segmented } from '../components/Segmented'
import { EmptyState, ResourceView, SkeletonRows } from '../components/States'
import { LogSaleSheet } from '../dialogs/LogSaleSheet'
import { MatchSaleDialog } from '../dialogs/MatchSaleDialog'
import { navigate, useLocation } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useShop } from '../hooks/useShop'
import { useSubmit } from '../hooks/useSubmit'
import { useToast } from '../hooks/useToast'
import { formatDate, formatDayMonth } from '../lib/dates'
import { channelLabel } from '../lib/labels'
import { formatBundles, formatSold, formatUnits, pluralize } from '../lib/units'
import type { Plant, Sale } from '../types'

const PAGE_SIZE = 30

type Filters = { from: string; to: string; channel: '' | 'side' | 'etsy'; plant: string }

function unitNameOf(plants: Plant[], sale: Sale): string {
  return plants.find((plant) => plant.id === sale.plant_id)?.unit_name ?? 'unit'
}

function soldText(plants: Plant[], sale: Sale): string {
  return sale.plant_id === null
    ? `${sale.quantity} sold on Etsy`
    : sale.units_per_bundle > 1
      ? formatBundles(sale.quantity)
      : formatUnits(sale.quantity, unitNameOf(plants, sale))
}

type DetailProps = { sale: Sale; plants: Plant[]; onRemoved: () => void; onClose: () => void }

/** One sale in full, with the option to remove it. Removing asks first and says what it does. */
function SaleDetail({ sale, plants, onRemoved, onClose }: DetailProps) {
  const [confirming, setConfirming] = useState(false)
  const { busy, error, run } = useSubmit()
  const backInStock =
    sale.stock_applied && sale.plant_name
      ? `This removes the sale and puts ${formatUnits(sale.units, unitNameOf(plants, sale))} of ${sale.plant_name} back in stock.`
      : 'This removes the sale. Stock does not change, because it was never matched to a plant.'
  return (
    <Dialog title={sale.plant_name ?? 'Etsy sale'} onClose={onClose}>
      <div className="dialog-body">
        <Rows>
          <Row
            title="Sold"
            end={
              sale.plant_id === null
                ? `${sale.quantity} on Etsy`
                : formatSold(sale.quantity, sale.units_per_bundle, unitNameOf(plants, sale))
            }
          />
          <Row title="When" end={formatDate(sale.sold_at)} />
          <Row title="Through" end={channelLabel(sale.channel)} />
          <Row title="Price per bundle" end={<Money cents={sale.unit_price_cents} />} />
          <Row title="Total" end={<Money cents={sale.total_cents} />} />
          {sale.customer_name && <Row title="Customer" end={sale.customer_name} />}
          {sale.note && <Row title="Note" sub={sale.note} />}
        </Rows>
        {confirming && (
          <p className="dialog-sum" role="alert">
            {backInStock}
          </p>
        )}
      </div>
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      <footer className="dialog-foot">
        <button type="button" className="button" onClick={confirming ? () => setConfirming(false) : onClose}>
          {confirming ? 'Keep it' : 'Close'}
        </button>
        {confirming ? (
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api.sales.remove(sale.id)
                onRemoved()
              })
            }
          >
            {busy ? 'Working' : 'Yes, remove it'}
          </button>
        ) : (
          <button type="button" className="button" onClick={() => setConfirming(true)}>
            Remove this sale
          </button>
        )}
      </footer>
    </Dialog>
  )
}

export function Sales() {
  const { query } = useLocation()
  const [filters, setFilters] = useState<Filters>({ from: '', to: '', channel: '', plant: query.plant ?? '' })
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [logging, setLogging] = useState(query.log === '1')
  const [matching, setMatching] = useState<Sale | null>(null)
  const [viewing, setViewing] = useState<Sale | null>(null)
  const rows = useRowEffects()
  const toast = useToast()
  const { refreshCounts } = useShop()

  const plants = useResource('plants:all', () => api.plants.list(true))
  const waiting = useResource('sales:waiting', () => api.sales.list({ unmatched: true, limit: 200 }))
  const sales = useResource(`sales:${JSON.stringify(filters)}:${limit}`, () =>
    api.sales.list({
      from: filters.from || undefined,
      to: filters.to || undefined,
      channel: filters.channel || undefined,
      plant_id: filters.plant ? Number(filters.plant) : undefined,
      limit,
    }),
  )

  const change = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }))
    setLimit(PAGE_SIZE)
  }
  const reload = () => {
    refreshCounts()
    sales.reload()
    waiting.reload()
    plants.reload()
  }
  const closeLogging = () => {
    setLogging(false)
    // Other screens open this sheet through the address; tidy it once the sheet closes.
    if (query.log) navigate('/sales')
  }
  const filtered = Object.values(filters).some((value) => value !== '')
  const allPlants = plants.data ?? []
  const activePlants = allPlants.filter((plant) => plant.active)

  return (
    <>
      <PageHeader
        title="Sales"
        action={
          <button type="button" className="button primary" onClick={() => setLogging(true)} disabled={!plants.data}>
            Log a sale
          </button>
        }
      />
      <div className="cards">
        {waiting.data && waiting.data.items.length > 0 && (
          <Card title={`Waiting to be matched (${waiting.data.items.length})`} className="span-all needs-card">
            <p className="card-note">Tap one and say which plant it is. It is remembered next time.</p>
            <Rows>
              {waiting.data.items.map((sale) => (
                <Row
                  key={sale.id}
                  className={rows.rowClass(sale.id)}
                  title={sale.listing_title ?? 'No title'}
                  sub={`${formatDayMonth(sale.sold_at)} · ${sale.quantity} sold`}
                  end={
                    <span className="mono">
                      <Money cents={sale.total_cents} />
                    </span>
                  }
                  onClick={() => setMatching(sale)}
                  label={`Match ${sale.listing_title ?? 'this sale'}`}
                />
              ))}
            </Rows>
          </Card>
        )}

        <Card className="span-all">
          <Collapsible summary={filtered ? 'Filter (on)' : 'Filter'}>
            <div className="sales-filters">
              <Segmented
                label="Sold through"
                value={filters.channel}
                onChange={(channel) => change({ channel })}
                options={[
                  ['', 'All'],
                  ['etsy', 'Etsy'],
                  ['side', 'In person'],
                ]}
              />
              <div className="filter">
                <label htmlFor="sales-plant">Plant</label>
                <select
                  id="sales-plant"
                  value={filters.plant}
                  onChange={(event) => change({ plant: event.target.value })}
                >
                  <option value="">Any plant</option>
                  {allPlants.map((plant) => (
                    <option key={plant.id} value={plant.id}>
                      {plant.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="filter">
                <label htmlFor="sales-from">From</label>
                <input
                  id="sales-from"
                  type="date"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={(event) => change({ from: event.target.value })}
                />
              </div>
              <div className="filter">
                <label htmlFor="sales-to">To</label>
                <input
                  id="sales-to"
                  type="date"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={(event) => change({ to: event.target.value })}
                />
              </div>
              {filtered && (
                <button
                  type="button"
                  className="button small"
                  onClick={() => change({ from: '', to: '', channel: '', plant: '' })}
                >
                  Clear the filter
                </button>
              )}
            </div>
          </Collapsible>
          <ResourceView resource={sales} skeleton={<SkeletonRows rows={8} />}>
            {(page) => {
              if (page.total === 0) {
                return filtered ? (
                  <EmptyState title="No sales match">Widen the dates or clear the filter.</EmptyState>
                ) : (
                  <EmptyState
                    title="No sales yet"
                    action={
                      <Link to="/import" className="button">
                        Import past sales
                      </Link>
                    }
                  >
                    Log one with the button above, or import your Etsy orders.
                  </EmptyState>
                )
              }
              return (
                <>
                  <Rows>
                    {page.items.map((sale) => (
                      <Row
                        key={sale.id}
                        className={rows.rowClass(sale.id)}
                        title={sale.plant_name ?? sale.listing_title ?? 'Waiting to be matched'}
                        sub={`${formatDayMonth(sale.sold_at)} · ${channelLabel(sale.channel)} · ${soldText(allPlants, sale)}`}
                        end={
                          <span className="mono">
                            <Money cents={sale.total_cents} />
                          </span>
                        }
                        onClick={() => setViewing(sale)}
                      />
                    ))}
                  </Rows>
                  <div className="list-foot inline wrap">
                    <span className="muted">
                      Showing {page.items.length} of {page.total}
                    </span>
                    {page.items.length < page.total && (
                      <button type="button" className="button small" onClick={() => setLimit(limit + PAGE_SIZE)}>
                        Show more
                      </button>
                    )}
                  </div>
                </>
              )
            }}
          </ResourceView>
        </Card>
      </div>

      {logging && (
        <LogSaleSheet
          plants={activePlants}
          onClose={closeLogging}
          onSaved={(sale, plant) => {
            closeLogging()
            toast.done(`Sale saved: ${sale.quantity} ${pluralize('bundle', sale.quantity)} of ${plant.name}`)
            rows.flash(sale.id)
            reload()
          }}
        />
      )}
      {matching && (
        <MatchSaleDialog
          sale={matching}
          plants={activePlants}
          onClose={() => setMatching(null)}
          onMatched={async (result, plant) => {
            const matched = matching.id
            setMatching(null)
            const others =
              result.also_matched === 0 ? '' : ` ${result.also_matched} more of the same listing matched too.`
            toast.done(
              `Matched to ${plant.name}: ${formatUnits(result.sale.units, plant.unit_name)} out of stock.${others}`,
            )
            await rows.leave(matched)
            reload()
          }}
        />
      )}
      {viewing && (
        <SaleDetail
          sale={viewing}
          plants={allPlants}
          onClose={() => setViewing(null)}
          onRemoved={async () => {
            const removed = viewing.id
            setViewing(null)
            toast.done('Sale removed')
            await rows.leave(removed)
            reload()
          }}
        />
      )}
    </>
  )
}
