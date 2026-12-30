import { Fragment, useState } from 'react'
import { api } from '../api'
import { Meter, Sparkline } from '../components/charts'
import { Collapsible, Explain, Reveal } from '../components/Collapsible'
import { Chevron } from '../components/icons'
import { Link } from '../components/Link'
import { PageHeader } from '../components/PageHeader'
import { StockStatusWord } from '../components/PlantStatusWord'
import { RowChevron, openRow } from '../components/RowLink'
import { EmptyState, Notice, ResourceView, SkeletonLines, SkeletonTable } from '../components/States'
import { Tabs } from '../components/Tabs'
import { useLocation } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { categoryLabel, sentenceCase } from '../lib/labels'
import { formatBundles, formatNumber, formatStock } from '../lib/units'
import type { Expansion, ExpansionCandidate, Plant, StockInsight } from '../types'
import './Insights.css'

function StockTable({ insight, plants }: { insight: StockInsight; plants: Plant[] }) {
  const plantOf = (id: number) => plants.find((plant) => plant.id === id)
  return (
    <>
      <div className="insights-lead">
        <p>
          Your plants, with the ones that need attention first. Worked out from the last {insight.days} days of sales.
        </p>
        <Explain>
          "Weeks left" is how long the stock you have now would last if it keeps selling at the same pace as the last{' '}
          {insight.days} days. "Growing" is what your propagation batches are expected to add when they are ready.
        </Explain>
      </div>
      <div className="table-scroll">
        <table className="table rows-open">
          <thead>
            <tr>
              <th scope="col">Plant</th>
              <th scope="col">Status</th>
              <th scope="col">In stock</th>
              <th scope="col" className="num wide-only">
                Sold per week
              </th>
              <th scope="col" className="num">
                Weeks left
              </th>
              <th scope="col" className="num">
                Growing
              </th>
              <th scope="col" className="num wide-only">
                Days with none
              </th>
              <th scope="col">What to do</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {insight.plants.map((row) => {
              const plant = plantOf(row.plant_id)
              return (
                <tr key={row.plant_id} className="clickable" onClick={openRow(`/plants/${row.plant_id}`)}>
                  <th scope="row" className="nowrap">
                    <Link to={`/plants/${row.plant_id}`} className="row-link">
                      {row.name}
                    </Link>
                  </th>
                  <td>
                    <StockStatusWord status={row.status} />
                  </td>
                  <td className="nowrap">
                    {plant
                      ? formatStock(row.stock_units, plant.bundle_size, plant.unit_name)
                      : formatBundles(row.stock_bundles)}
                  </td>
                  <td className="num wide-only">{row.units_per_week.toFixed(1)}</td>
                  <td className="num">
                    {row.weeks_of_cover === null ? (
                      <span className="sub sans">No sales</span>
                    ) : (
                      row.weeks_of_cover.toFixed(1)
                    )}
                  </td>
                  <td className="num">
                    {row.incoming_units === 0 ? <span className="sub">0</span> : formatNumber(row.incoming_units)}
                  </td>
                  <td className="num wide-only">
                    {row.days_out_of_stock === 0 ? <span className="sub">0</span> : row.days_out_of_stock}
                  </td>
                  <td className="wrap-cell insights-advice">{row.advice}</td>
                  <RowChevron />
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function CandidateDetail({ candidate }: { candidate: ExpansionCandidate }) {
  const trend = candidate.trend
  const score = Math.round(candidate.score)
  return (
    <div className="candidate-detail">
      <div>
        <h3>Why it scored {score} out of 100</h3>
        <div className="candidate-score">
          <Meter value={score} label={`Score ${score} out of 100`} />
        </div>
        <ul className="candidate-reasons">
          {candidate.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3>Growing it</h3>
        <dl className="candidate-care">
          <dt>Difficulty</dt>
          <dd>{sentenceCase(candidate.difficulty)}</dd>
          <dt>Growth</dt>
          <dd>{sentenceCase(candidate.growth_rate)}</dd>
          <dt>Added CO2</dt>
          <dd>{candidate.needs_co2 ? 'Needed' : 'Not needed'}</dd>
          <dt>To propagate</dt>
          <dd>{candidate.propagation ?? 'Not recorded'}</dd>
        </dl>
      </div>
      <div>
        <h3>Search interest</h3>
        {trend ? (
          <>
            <Sparkline
              points={trend.points}
              label={`Search interest for ${trend.term} over ${trend.points.length} readings`}
            />
            <p className="small muted">
              "{trend.term}" is at {trend.latest} out of 100
              {trend.change_pct !== null &&
                trend.change_pct !== 0 &&
                `, ${trend.change_pct > 0 ? 'up' : 'down'} ${Math.abs(trend.change_pct)}% over the period`}
              .
            </p>
          </>
        ) : (
          <p className="small muted">No search interest readings for this plant.</p>
        )}
        <h3 className="candidate-similar">Similar plants you sell</h3>
        {candidate.similar_to.length === 0 ? (
          <p className="small muted">Nothing similar in your shop yet.</p>
        ) : (
          <ul className="candidate-list">
            {candidate.similar_to.map((plant) => (
              <li key={plant.plant_id}>
                <Link to={`/plants/${plant.plant_id}`}>{plant.name}</Link>
                <span>{formatBundles(plant.bundles_90d)} in 90 days</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Candidates({ candidates }: { candidates: ExpansionCandidate[] }) {
  const [open, setOpen] = useState<number | null>(candidates[0]?.catalog_id ?? null)
  return (
    <table className="table candidates">
      <thead>
        <tr>
          <th scope="col" className="num">
            Rank
          </th>
          <th scope="col">Plant</th>
          <th scope="col" className="wide-only">
            Type
          </th>
          <th scope="col">Difficulty</th>
          <th scope="col" colSpan={2}>
            Score
          </th>
          <th scope="col">
            <span className="visually-hidden">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {candidates.map((candidate, index) => {
          const expanded = open === candidate.catalog_id
          const detailId = `candidate-${candidate.catalog_id}`
          const toggle = () => setOpen(expanded ? null : candidate.catalog_id)
          return (
            <Fragment key={candidate.catalog_id}>
              <tr className={expanded ? 'clickable expanded' : 'clickable'} onClick={toggle}>
                <td className="num sub">{index + 1}</td>
                <th scope="row">
                  {candidate.common_name} <span className="sub candidate-latin">{candidate.scientific_name}</span>
                </th>
                <td className="sub wide-only">{categoryLabel(candidate.category)}</td>
                <td className="sub">{sentenceCase(candidate.difficulty)}</td>
                <td className="num candidate-number">{Math.round(candidate.score)}</td>
                <td className="candidate-meter">
                  <Meter value={candidate.score} label={`Score ${Math.round(candidate.score)} out of 100`} />
                </td>
                <td className="actions">
                  <button
                    type="button"
                    className="candidate-toggle"
                    aria-expanded={expanded}
                    aria-controls={detailId}
                    onClick={(event) => {
                      event.stopPropagation()
                      toggle()
                    }}
                  >
                    <span>{expanded ? 'Hide' : 'Why'}</span>
                    <span className="visually-hidden"> {candidate.common_name} scored this</span>
                    <Chevron />
                  </button>
                </td>
              </tr>
              <tr className={expanded ? 'candidate-row expanded' : 'candidate-row'}>
                <td colSpan={7}>
                  <Reveal open={expanded} id={detailId}>
                    <CandidateDetail candidate={candidate} />
                  </Reveal>
                </td>
              </tr>
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

function GrowNext({ data }: { data: Expansion }) {
  return (
    <>
      <div className="insights-lead">
        <p>
          Plants you do not sell yet, best fit first. Press a plant to see why it scored what it did. This is a
          shortlist to look into, not a forecast.
        </p>
        <Explain>
          Each plant gets a score out of 100. It combines what already sells in this shop, how easy the plant is to
          grow, and search interest when a Google Trends file has been imported. It cannot see what other sellers are
          selling.
        </Explain>
      </div>
      {!data.has_trend_data && (
        <Notice tone="warn">
          No search interest has been imported, so scores use your own sales and growing difficulty only.{' '}
          <Link to="/import">Import a Google Trends file</Link>
        </Notice>
      )}
      {data.candidates.length === 0 ? (
        <EmptyState title="No suggestions yet">
          Every plant in the catalogue is either already in your shop or cannot be shipped.
        </EmptyState>
      ) : (
        <Candidates candidates={data.candidates} />
      )}
      {data.excluded.length > 0 && (
        <Collapsible summary={`Not suggested (${data.excluded.length})`} className="excluded">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Plant</th>
                <th scope="col">Why it is left out</th>
              </tr>
            </thead>
            <tbody>
              {data.excluded.map((plant) => (
                <tr key={plant.catalog_id}>
                  <th scope="row">
                    {plant.common_name} <span className="sub candidate-latin">{plant.scientific_name}</span>
                  </th>
                  <td>{plant.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Collapsible>
      )}
    </>
  )
}

function StockTab() {
  const data = useResource('insights:stock', async () => {
    const [insight, plants] = await Promise.all([api.insights.stock(), api.plants.list(true)])
    return { insight, plants }
  })
  return (
    <ResourceView
      resource={data}
      skeleton={
        <>
          <SkeletonLines lines={2} />
          <SkeletonTable columns={8} rows={12} />
        </>
      }
    >
      {({ insight, plants }) =>
        insight.plants.length === 0 ? (
          <EmptyState
            title="No plants to report on"
            action={
              <Link to="/plants" className="button primary">
                Add a plant
              </Link>
            }
          >
            Add plants and log some sales, and this table will show how long each one will last.
          </EmptyState>
        ) : (
          <StockTable insight={insight} plants={plants} />
        )
      }
    </ResourceView>
  )
}

function GrowNextTab() {
  const data = useResource('insights:expansion', api.insights.expansion)
  return (
    <ResourceView
      resource={data}
      skeleton={
        <>
          <SkeletonLines lines={3} />
          <SkeletonTable columns={6} rows={10} />
        </>
      }
    >
      {(expansion) => <GrowNext data={expansion} />}
    </ResourceView>
  )
}

export function Insights() {
  const { query } = useLocation()
  const tab = query.tab === 'grow' ? 'grow' : 'stock'
  return (
    <>
      <PageHeader
        title="Insights"
        lead="What to restock and what to grow next, worked out from your own records by fixed rules."
      />
      <Tabs
        label="Insights"
        to="/insights"
        param="tab"
        current={tab}
        tabs={[
          { id: 'stock', label: 'Stock' },
          { id: 'grow', label: 'What to grow next' },
        ]}
      />
      <div key={tab} className="rise-in">
        {tab === 'stock' ? <StockTab /> : <GrowNextTab />}
      </div>
    </>
  )
}
