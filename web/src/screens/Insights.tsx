import { Fragment, useState } from 'react'
import { api } from '../api'
import { Meter, Sparkline } from '../components/charts'
import { Link } from '../components/Link'
import { PageHeader } from '../components/PageHeader'
import { StockStatusWord } from '../components/PlantStatusWord'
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
      <p className="insights-lead">
        Worked out from the last {insight.days} days of sales, most urgent first. Weeks left is how long the stock on
        hand lasts if sales carry on at the same pace.
      </p>
      <div className="table-scroll">
        <table className="table">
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
                Days out
              </th>
              <th scope="col">What to do</th>
            </tr>
          </thead>
          <tbody>
            {insight.plants.map((row) => {
              const plant = plantOf(row.plant_id)
              return (
                <tr key={row.plant_id}>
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
  return (
    <div className="candidate-detail">
      <div>
        <h3>Why it scored {candidate.score} out of 100</h3>
        <div className="candidate-score">
          <Meter value={candidate.score} label={`Score ${candidate.score} out of 100`} />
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
          <th scope="col">Type</th>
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
          return (
            <Fragment key={candidate.catalog_id}>
              <tr className={expanded ? 'expanded' : undefined}>
                <td className="num sub">{index + 1}</td>
                <th scope="row">
                  {candidate.common_name} <span className="sub candidate-latin">{candidate.scientific_name}</span>
                </th>
                <td className="sub">{categoryLabel(candidate.category)}</td>
                <td className="sub">{sentenceCase(candidate.difficulty)}</td>
                <td className="num candidate-number">{candidate.score}</td>
                <td className="candidate-meter">
                  <Meter value={candidate.score} label={`Score ${candidate.score} out of 100`} />
                </td>
                <td className="actions">
                  <button
                    type="button"
                    className="link-button"
                    aria-expanded={expanded}
                    aria-controls={detailId}
                    onClick={() => setOpen(expanded ? null : candidate.catalog_id)}
                  >
                    {expanded ? 'Hide' : 'Why'}
                    <span className="visually-hidden"> {candidate.common_name} scored this</span>
                  </button>
                </td>
              </tr>
              {expanded && (
                <tr id={detailId} className="candidate-row">
                  <td colSpan={7}>
                    <CandidateDetail candidate={candidate} />
                  </td>
                </tr>
              )}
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
      <p className="insights-lead">
        Each plant you do not stock yet gets a score out of 100. The score combines what already sells in this shop, how
        easy the plant is to grow, and search interest when a Google Trends file has been imported. It cannot see what
        other sellers are selling, so treat it as a shortlist to look into, not a forecast.
      </p>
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
        <details className="excluded">
          <summary>Not suggested ({data.excluded.length})</summary>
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
        </details>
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
              <Link to="/plants" className="button">
                Go to Plants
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
        lead="Worked out from your own records by fixed rules. The assistant is not involved in these numbers."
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
      {tab === 'stock' ? <StockTab /> : <GrowNextTab />}
    </>
  )
}
