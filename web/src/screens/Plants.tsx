import { useState } from 'react'
import { api } from '../api'
import { Checkbox } from '../components/Field'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { RowChevron, openRow } from '../components/RowLink'
import { EmptyState, ResourceView, SkeletonTable } from '../components/States'
import { StockAmount } from '../components/Ticked'
import { AdjustStockDialog } from '../dialogs/AdjustStockDialog'
import { PlantFormDialog } from '../dialogs/PlantFormDialog'
import { navigate } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useToast } from '../hooks/useToast'
import { categoryLabel } from '../lib/labels'
import type { PlantStatus } from '../lib/units'
import { formatBundleSize, formatStock, plantStatus } from '../lib/units'
import type { Plant } from '../types'

type StatusFilter = 'all' | Exclude<PlantStatus, 'inactive'>

type TableProps = {
  plants: Plant[]
  rowClass: (id: number, base?: string) => string | undefined
  onAdjust: (plant: Plant) => void
}

function PlantsTable({ plants, rowClass, onAdjust }: TableProps) {
  return (
    <table className="table rows-open">
      <thead>
        <tr>
          <th scope="col">Plant</th>
          <th scope="col" className="wide-only">
            Type
          </th>
          <th scope="col">In stock</th>
          <th scope="col" className="wide-only">
            Bundle size
          </th>
          <th scope="col" className="num">
            Price per bundle
          </th>
          <th scope="col">Status</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
          <td />
        </tr>
      </thead>
      <tbody>
        {plants.map((plant) => (
          <tr key={plant.id} className={rowClass(plant.id, 'clickable')} onClick={openRow(`/plants/${plant.id}`)}>
            <th scope="row" className="nowrap">
              <Link to={`/plants/${plant.id}`} className="row-link">
                {plant.name}
              </Link>
            </th>
            <td className="sub wide-only">{categoryLabel(plant.category)}</td>
            <td className="nowrap">
              <StockAmount plant={plant} />
            </td>
            <td className="sub nowrap wide-only">{formatBundleSize(plant.bundle_size, plant.unit_name)}</td>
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
            <RowChevron />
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
  const plants = useResource(`plants:${includeInactive}`, () => api.plants.list(includeInactive))
  const rows = useRowEffects()
  const toast = useToast()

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
        lead="Everything you grow and how much of it you have. Press a plant to see its history."
        actions={
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add a plant
          </button>
        }
      />
      <div className="filters">
        <div className="filter grow">
          <label htmlFor="plant-search">Find a plant</label>
          <input
            id="plant-search"
            type="search"
            placeholder="Type a name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="filter">
          <label htmlFor="plant-status">Show</label>
          <select id="plant-status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="all">All plants</option>
            <option value="out">Out of stock</option>
            <option value="low">Running low</option>
            <option value="ok">OK</option>
          </select>
        </div>
        <Checkbox label="Include plants no longer for sale" checked={includeInactive} onChange={setIncludeInactive} />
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
                    <button type="button" className="button" onClick={() => setAdding(true)}>
                      Add a plant
                    </button>
                    <Link to="/import" className="button">
                      Import your stock list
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
              <EmptyState title="No plants match">Try a different name, or set Show back to All plants.</EmptyState>
            )
          }
          return (
            <>
              <div className="table-scroll">
                <PlantsTable plants={shown} rowClass={rows.rowClass} onAdjust={setAdjusting} />
              </div>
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
            toast.done(`${plant.name} added`)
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
            toast.done(
              `Stock updated: ${plant.name} now has ${formatStock(plant.stock_units, plant.bundle_size, plant.unit_name).toLowerCase()}`,
            )
            rows.flash(plant.id)
            plants.reload()
          }}
        />
      )}
    </>
  )
}
