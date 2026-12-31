import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows } from '../components/Card'
import { Checkbox } from '../components/Field'
import { Link } from '../components/Link'
import { PageHeader } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { Segmented } from '../components/Segmented'
import { EmptyState, ResourceView, SkeletonRows } from '../components/States'
import { PlantFormDialog } from '../dialogs/PlantFormDialog'
import { navigate, useLocation } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { useToast } from '../hooks/useToast'
import { searchPlants } from '../lib/flows'
import { formatStock, plantStatus } from '../lib/units'

type Show = 'all' | 'low' | 'out'

export function Plants() {
  const { query } = useLocation()
  const [includeInactive, setIncludeInactive] = useState(false)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<Show>(query.show === 'low' || query.show === 'out' ? query.show : 'all')
  const [adding, setAdding] = useState(false)
  const plants = useResource(`plants:${includeInactive}`, () => api.plants.list(includeInactive))
  const toast = useToast()

  return (
    <>
      <PageHeader
        title="Plants"
        action={
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add a plant
          </button>
        }
      />
      <div className="list-tools">
        <label htmlFor="plant-search" className="visually-hidden">
          Find a plant
        </label>
        <input
          id="plant-search"
          className="input"
          type="search"
          placeholder="Find a plant"
          autoComplete="off"
          enterKeyHint="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Segmented
          label="Which plants to show"
          value={show}
          onChange={setShow}
          options={[
            ['all', 'All'],
            ['low', 'Running low'],
            ['out', 'Out'],
          ]}
        />
      </div>
      <ResourceView resource={plants} skeleton={<SkeletonRows rows={8} />}>
        {(list) => {
          const shown = searchPlants(list, search).filter((plant) => show === 'all' || plantStatus(plant) === show)
          if (list.length === 0) {
            return (
              <EmptyState
                title="No plants yet"
                action={
                  <Link to="/import" className="button">
                    Import your stock list
                  </Link>
                }
              >
                Add the first plant you sell, or bring in your whole list from a spreadsheet.
              </EmptyState>
            )
          }
          return (
            <>
              {shown.length === 0 ? (
                <EmptyState title="No plants match">Try another name, or switch back to All.</EmptyState>
              ) : (
                <Card>
                  <Rows>
                    {shown.map((plant) => (
                      <Row
                        key={plant.id}
                        title={plant.name}
                        sub={formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}
                        end={<PlantStatusWord plant={plant} />}
                        to={`/plants/${plant.id}`}
                      />
                    ))}
                  </Rows>
                </Card>
              )}
              <div className="list-foot">
                <Checkbox
                  label="Include plants no longer for sale"
                  checked={includeInactive}
                  onChange={setIncludeInactive}
                />
              </div>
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
    </>
  )
}
