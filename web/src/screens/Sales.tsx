import { useState } from 'react'
import { api } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { Pagination } from '../components/Pagination'
import { EmptyState, ResourceView, SkeletonTable } from '../components/States'
import { Tabs } from '../components/Tabs'
import { LogSaleDialog } from '../dialogs/LogSaleDialog'
import { MatchSaleDialog } from '../dialogs/MatchSaleDialog'
import { navigate, useLocation } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useShop } from '../hooks/useShop'
import { useToast } from '../hooks/useToast'
import { formatDate } from '../lib/dates'
import { channelLabel } from '../lib/labels'
import { formatSold, formatUnits } from '../lib/units'
import type { Plant, Sale, SalesPage } from '../types'

const PAGE_SIZE = 50

type Filters = { from: string; to: string; channel: '' | 'side' | 'etsy'; plant: string }

function unitNameOf(plants: Plant[], sale: Sale): string {
  return plants.find((plant) => plant.id === sale.plant_id)?.unit_name ?? 'unit'
}

type RowClass = (id: number, base?: string) => string | undefined

function SalesTable({
  page,
  plants,
  rowClass,
  onRemove,
}: {
  page: SalesPage
  plants: Plant[]
  rowClass: RowClass
  onRemove: (sale: Sale) => void
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Plant</th>
          <th scope="col">Sold through</th>
          <th scope="col">Sold</th>
          <th scope="col" className="num wide-only">
            Price per bundle
          </th>
          <th scope="col" className="num">
            Total
          </th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {page.items.map((sale) => (
          <tr key={sale.id} className={rowClass(sale.id)}>
            <td className="nowrap">{formatDate(sale.sold_at)}</td>
            <th scope="row">
              {sale.plant_id !== null ? (
                <Link to={`/plants/${sale.plant_id}`} className="row-link">
                  {sale.plant_name}
                </Link>
              ) : (
                <span className="sub">Waiting to be matched</span>
              )}
            </th>
            <td>{channelLabel(sale.channel)}</td>
            <td className="nowrap">
              {sale.plant_id !== null
                ? formatSold(sale.quantity, sale.units_per_bundle, unitNameOf(plants, sale))
                : `${sale.quantity} on Etsy`}
            </td>
            <td className="num wide-only">
              <Money cents={sale.unit_price_cents} />
            </td>
            <td className="num">
              <Money cents={sale.total_cents} />
            </td>
            <td className="actions">
              <button type="button" className="link-button quiet" onClick={() => onRemove(sale)}>
                Remove<span className="visually-hidden"> sale of {sale.plant_name ?? sale.listing_title}</span>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function UnmatchedTable({
  sales,
  rowClass,
  onMatch,
}: {
  sales: Sale[]
  rowClass: RowClass
  onMatch: (sale: Sale) => void
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Title on Etsy</th>
          <th scope="col" className="num">
            Sold
          </th>
          <th scope="col" className="num">
            Price each
          </th>
          <th scope="col" className="num">
            Total
          </th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sales.map((sale) => (
          <tr key={sale.id} className={rowClass(sale.id)}>
            <td className="nowrap">{formatDate(sale.sold_at)}</td>
            <th scope="row" className="wrap-cell">
              {sale.listing_title ?? 'No title'}
            </th>
            <td className="num">{sale.quantity}</td>
            <td className="num">
              <Money cents={sale.unit_price_cents} />
            </td>
            <td className="num">
              <Money cents={sale.total_cents} />
            </td>
            <td className="actions">
              <button type="button" className="button small" onClick={() => onMatch(sale)}>
                Match<span className="visually-hidden"> {sale.listing_title}</span>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Sales() {
  const { query } = useLocation()
  const view = query.view === 'unmatched' ? 'unmatched' : 'all'
  const [filters, setFilters] = useState<Filters>({ from: '', to: '', channel: '', plant: query.plant ?? '' })
  const [offset, setOffset] = useState(0)
  const [logging, setLogging] = useState(query.log === '1')
  const [matching, setMatching] = useState<Sale | null>(null)
  const [removing, setRemoving] = useState<Sale | null>(null)
  const rows = useRowEffects()
  const toast = useToast()
  const { refreshCounts } = useShop()

  const closeLogging = () => {
    setLogging(false)
    // The Home button opens this dialog through the address; tidy it once the dialog closes.
    if (query.log) navigate('/sales')
  }

  const plants = useResource('plants:all', () => api.plants.list(true))
  const customers = useResource('customers', api.customers.list)
  const sales = useResource(`sales:${view}:${JSON.stringify(filters)}:${offset}`, () =>
    view === 'unmatched'
      ? api.sales.list({ unmatched: true, limit: 500 })
      : api.sales.list({
          from: filters.from || undefined,
          to: filters.to || undefined,
          channel: filters.channel || undefined,
          plant_id: filters.plant ? Number(filters.plant) : undefined,
          limit: PAGE_SIZE,
          offset,
        }),
  )

  const change = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }))
    setOffset(0)
  }
  const filtered = Object.values(filters).some((value) => value !== '')
  const activePlants = (plants.data ?? []).filter((plant) => plant.active)

  return (
    <>
      <PageHeader
        title="Sales"
        lead="Every sale, from Etsy and in person. Etsy sales come in through Import; add in-person sales here."
        actions={
          <button type="button" className="button primary" onClick={() => setLogging(true)} disabled={!plants.data}>
            Log a sale
          </button>
        }
      />
      <Tabs
        label="Sales views"
        to="/sales"
        param="view"
        current={view}
        tabs={[
          { id: 'all', label: 'All sales' },
          { id: 'unmatched', label: 'Waiting to be matched', count: sales.data?.unmatched_total },
        ]}
      />

      {view === 'all' && (
        <div className="filters">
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
          <div className="filter">
            <label htmlFor="sales-channel">Sold through</label>
            <select
              id="sales-channel"
              value={filters.channel}
              onChange={(event) => change({ channel: event.target.value as Filters['channel'] })}
            >
              <option value="">Etsy and in person</option>
              <option value="etsy">Etsy</option>
              <option value="side">In person</option>
            </select>
          </div>
          <div className="filter">
            <label htmlFor="sales-plant">Plant</label>
            <select id="sales-plant" value={filters.plant} onChange={(event) => change({ plant: event.target.value })}>
              <option value="">Any plant</option>
              {(plants.data ?? []).map((plant) => (
                <option key={plant.id} value={plant.id}>
                  {plant.name}
                </option>
              ))}
            </select>
          </div>
          {filtered && (
            <button
              type="button"
              className="link-button"
              style={{ height: 'var(--control)' }}
              onClick={() => change({ from: '', to: '', channel: '', plant: '' })}
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <ResourceView resource={sales} skeleton={<SkeletonTable columns={view === 'all' ? 7 : 6} rows={12} />}>
        {(page) => {
          if (view === 'unmatched') {
            if (page.items.length === 0) {
              return (
                <EmptyState title="Nothing is waiting to be matched">
                  When an imported Etsy sale is for a listing the app has not seen before, it waits here until you say
                  which plant it is.
                </EmptyState>
              )
            }
            return (
              <>
                <p className="muted" style={{ maxWidth: '72ch', marginBottom: 12 }}>
                  These Etsy sales are recorded, but they have not come out of stock because the app does not know which
                  plant each listing is. Match a listing once and it is remembered.
                </p>
                <UnmatchedTable sales={page.items} rowClass={rows.rowClass} onMatch={setMatching} />
              </>
            )
          }
          if (page.total === 0) {
            return filtered ? (
              <EmptyState title="No sales match these filters">Widen the dates or clear the filters.</EmptyState>
            ) : (
              <EmptyState
                title="No sales yet"
                action={
                  <>
                    <button type="button" className="button" onClick={() => setLogging(true)}>
                      Log a sale
                    </button>
                    <Link to="/import" className="button">
                      Import past sales
                    </Link>
                  </>
                }
              >
                Log an in-person sale, or import your Etsy order file and past records.
              </EmptyState>
            )
          }
          return (
            <>
              <SalesTable page={page} plants={plants.data ?? []} rowClass={rows.rowClass} onRemove={setRemoving} />
              <Pagination offset={offset} pageSize={PAGE_SIZE} total={page.total} noun="sales" onChange={setOffset} />
            </>
          )
        }}
      </ResourceView>

      {logging && (
        <LogSaleDialog
          plants={activePlants}
          customers={customers.data ?? []}
          onClose={closeLogging}
          onSaved={(sale) => {
            closeLogging()
            toast.done(
              `Sale logged: ${formatSold(sale.quantity, sale.units_per_bundle, unitNameOf(plants.data ?? [], sale))} of ${sale.plant_name}`,
            )
            rows.flash(sale.id)
            refreshCounts()
            setOffset(0)
            sales.reload()
            plants.reload()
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
              result.also_matched === 0
                ? ''
                : result.also_matched === 1
                  ? ' 1 other waiting sale of the same listing was matched too.'
                  : ` ${result.also_matched} other waiting sales of the same listing were matched too.`
            toast.done(
              `Matched to ${plant.name}: ${formatUnits(result.sale.units, plant.unit_name)} came out of stock.${others}`,
            )
            refreshCounts()
            await rows.leave(matched)
            sales.reload()
            plants.reload()
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this sale?"
          confirmLabel="Remove sale"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.sales.remove(removing.id)
            setRemoving(null)
            toast.done('Sale removed')
            refreshCounts()
            await rows.leave(removing.id)
            sales.reload()
            plants.reload()
          }}
        >
          {removing.stock_applied && removing.plant_name
            ? `This removes the sale and puts ${formatUnits(removing.units, unitNameOf(plants.data ?? [], removing))} of ${removing.plant_name} back in stock.`
            : 'This removes the sale. Stock is not affected because it was never matched to a plant.'}
        </ConfirmDialog>
      )}
    </>
  )
}
