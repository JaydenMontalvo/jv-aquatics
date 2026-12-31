import { useState } from 'react'
import { searchPlants } from '../lib/flows'
import { formatStock } from '../lib/units'
import type { Plant } from '../types'
import { Rows, Row } from './Card'
import { PlantStatusWord } from './PlantStatusWord'

type Props = { plants: Plant[]; onPick: (plant: Plant) => void }

/** A searchable list of plants with large rows, for the first step of a quick flow. */
export function PlantPicker({ plants, onPick }: Props) {
  const [search, setSearch] = useState('')
  const shown = searchPlants(plants, search)
  return (
    <div className="plant-picker">
      <label htmlFor="plant-picker-search" className="visually-hidden">
        Find a plant
      </label>
      <input
        id="plant-picker-search"
        className="input"
        type="search"
        placeholder="Find a plant"
        autoComplete="off"
        enterKeyHint="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {shown.length === 0 ? (
        <p className="card-note">No plant matches "{search.trim()}".</p>
      ) : (
        <Rows>
          {shown.map((plant) => (
            <Row
              key={plant.id}
              title={plant.name}
              sub={formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}
              end={plant.is_low || plant.stock_bundles <= 0 ? <PlantStatusWord plant={plant} /> : undefined}
              onClick={() => onPick(plant)}
            />
          ))}
        </Rows>
      )}
    </div>
  )
}
