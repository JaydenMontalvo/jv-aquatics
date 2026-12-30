import { useState } from 'react'
import { api } from '../api'
import { Checkbox } from '../components/Field'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { EmptyState, Notice, ResourceView, SkeletonTable } from '../components/States'
import { AdjustStockDialog } from '../dialogs/AdjustStockDialog'
import { PlantFormDialog } from '../dialogs/PlantFormDialog'
import { navigate } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { categoryLabel } from '../lib/labels'
import type { PlantStatus } from '../lib/units'
import { formatBundleSize, formatStock, plantStatus } from '../lib/units'
import type { Plant } from '../types'

type StatusFilter = 'all' | Exclude<PlantStatus, 'inactive'>

function PlantsTable({ plants, onAdjust }: { plants: Plant[]; onAdjust: (plant: Plant) => void }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Plant</th>
          <th scope="col" className="wide-only">
            Type
          </th>
          <th scope="col">In stock</th>
          <th scope="col">Bundle size</th>
          <th scope="col" className="num">
            Price per bundle
          </th>
          <th scope="col">Status</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {plants.map((plant) => (
          <tr key={plant.id} className="clickable">
            <th scope="row" className="nowrap">
              <Link to={`/plants/${plant.id}`} className="row-link">
                {plant.name}
              </Link>
            </th>
            <td className="sub wide-only">{categoryLabel(plant.category)}</td>
            <td className="nowrap">{formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}</td>
            <td className="sub nowrap">{formatBundleSize(plant.bundle_size, plant.unit_name)}</td>
            <td className="num">
              <Money cents={plant.price_cents} />
            </td>
            <td>
              <PlantStatusWord plant={plant} />
            </td>
            <td className="actions">
              <button type="button" className="link-button" onClick={() => onAdjust(plant)}>
                Adjust stock<span className="visually-hidden"> for {plant.name}</span>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Plants() {
  const [includeInactive, setIncludeInactive] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [adding, setAdding] = useState(false)
  const [adjusting, setAdjusting] = useState<Plant | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const plants = useResource(`plants:${includeInactive}`, () => api.plants.list(includeInactive))

  const matches = (plant: Plant) => {
    const text = search.trim().toLowerCase()
    const inText =
      text === '' ||
      plant.name.toLowerCase().includes(text) ||
      (plant.scientific_name ?? '').toLowerCase().includes(text)
    return inText && (status === 'all' || plantStatus(plant) === status)
  }

  return (
    <>
      <PageHeader
        title="Plants"
        lead="Everything you grow, with what is on hand. Stock is counted in stems, pots or portions and sold in bundles."
        actions={
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add plant
          </button>
        }
      />
      {message && <Notice onDismiss={() => setMessage(null)}>{message}</Notice>}
      <div className="filters">
        <div className="filter grow">
          <label htmlFor="plant-search">Search</label>
          <input
            id="plant-search"
            type="search"
            placeholder="Name or scientific name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="filter">
          <label htmlFor="plant-status">Status</label>
          <select id="plant-status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="all">Any status</option>
            <option value="out">Out of stock</option>
            <option value="low">Running low</option>
            <option value="ok">OK</option>
          </select>
        </div>
        <Checkbox label="Show plants no longer for sale" checked={includeInactive} onChange={setIncludeInactive} />
      </div>
      <ResourceView resource={plants} skeleton={<SkeletonTable columns={7} rows={12} />}>
        {(list) => {
          const shown = list.filter(matches)
          if (list.length === 0) {
            return (
              <EmptyState
                title="No plants yet"
                action={
                  <>
                    <button type="button" className="button primary" onClick={() => setAdding(true)}>
                      Add plant
                    </button>
                    <Link to="/import" className="button">
                      Import your stock
                    </Link>
                  </>
                }
              >
                Add the first plant you sell, or bring in your whole stock list from a spreadsheet.
              </EmptyState>
            )
          }
          if (shown.length === 0) {
            return (
              <EmptyState title="No plants match">
                Try a different search, or set the status back to any status.
              </EmptyState>
            )
          }
          return (
            <>
              <PlantsTable plants={shown} onAdjust={setAdjusting} />
              <p className="table-foot">
                {shown.length === list.length ? `${list.length} plants` : `${shown.length} of ${list.length} plants`}
              </p>
            </>
          )
        }}
      </ResourceView>
      {adding && (
        <PlantFormDialog
          onClose={() => setAdding(false)}
          onSaved={(plant) => {
            setAdding(false)
            navigate(`/plants/${plant.id}`)
          }}
        />
      )}
      {adjusting && (
        <AdjustStockDialog
          plant={adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={(plant) => {
            setAdjusting(null)
            setMessage(`${plant.name} now has ${formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}.`)
            plants.reload()
          }}
        />
      )}
    </>
  )
}
