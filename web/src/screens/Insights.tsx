import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows } from '../components/Card'
import { Meter, Sparkline } from '../components/charts'
import { Collapsible, Explain, Reveal } from '../components/Collapsible'
import { Chevron } from '../components/icons'
import { Link } from '../components/Link'
import { PageHeader } from '../components/PageHeader'
import { StockStatusWord } from '../components/PlantStatusWord'
import { EmptyState, Notice, ResourceView, SkeletonRows } from '../components/States'
import { Tabs } from '../components/Tabs'
import { useLocation } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { categoryLabel, sentenceCase } from '../lib/labels'
import { formatBundles } from '../lib/units'
import type { Expansion, ExpansionCandidate, StockInsight } from '../types'
import './Insights.css'

function Restock({ insight }: { insight: StockInsight }) {
  return (
    <>
      <Explain>
        Worked out from the last {insight.days} days of sales, most urgent first. The advice assumes sales carry on at
        the same pace.
      </Explain>
      <Card>
        <Rows>
          {insight.plants.map((row) => (
            <Row
              key={row.plant_id}
              title={row.name}
              sub={row.advice}
              end={<StockStatusWord status={row.status} />}
              to={`/plants/${row.plant_id}`}
            />
          ))}
        </Rows>
      </Card>
    </>
  )
}

function CandidateDetail({ candidate }: { candidate: ExpansionCandidate }) {
  const trend = candidate.trend
  return (
    <div className="candidate-detail">
      <div>
        <h3>Why it scored {Math.round(candidate.score)} out of 100</h3>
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
      {trend && (
        <div>
          <h3>Search interest</h3>
          <Sparkline
            points={trend.points}
            label={`Search interest for ${trend.term} over ${trend.points.length} readings`}
          />
          <p className="small muted">
            "{trend.term}" is at {trend.latest} out of 100
            {trend.change_pct !== null &&
              trend.change_pct !== 0 &&
              `, ${trend.change_pct > 0 ? 'up' : 'down'} ${Math.abs(trend.change_pct)}%`}
            .
          </p>
        </div>
      )}
      {candidate.similar_to.length > 0 && (
        <div>
          <h3>Similar plants you sell</h3>
          <ul className="candidate-list">
            {candidate.similar_to.map((plant) => (
              <li key={plant.plant_id}>
                <Link to={`/plants/${plant.plant_id}`}>{plant.name}</Link>
                <span>{formatBundles(plant.bundles_90d)} in 90 days</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Candidates({ candidates }: { candidates: ExpansionCandidate[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <Card>
      <ul className="rows candidates">
        {candidates.map((candidate, index) => {
          const expanded = open === candidate.catalog_id
          const detailId = `candidate-${candidate.catalog_id}`
          const score = Math.round(candidate.score)
          return (
            <li key={candidate.catalog_id} className={expanded ? 'expanded' : undefined}>
              <button
                type="button"
                className="row"
                aria-expanded={expanded}
                aria-controls={detailId}
                onClick={() => setOpen(expanded ? null : candidate.catalog_id)}
              >
                <span className="candidate-rank">{index + 1}</span>
                <span className="row-text">
                  <span className="row-title">{candidate.common_name}</span>
                  <span className="row-sub">
                    {categoryLabel(candidate.category)} · {sentenceCase(candidate.difficulty)}
                  </span>
                </span>
                <span className="row-end candidate-score">
                  <span className="mono">{score}</span>
                  <Meter value={score} label={`Score ${score} out of 100`} />
                </span>
                <Chevron />
              </button>
              <Reveal open={expanded} id={detailId}>
                <CandidateDetail candidate={candidate} />
              </Reveal>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function GrowNext({ data }: { data: Expansion }) {
  return (
    <>
      <Explain>
        Plants you do not sell yet, scored out of 100 from what already sells here, how easy each is to grow, and search
        interest if you have imported it. It cannot see other sellers, so treat it as ideas to look into.
      </Explain>
      {!data.has_trend_data && (
        <Notice tone="warn">
          No search interest imported yet. <Link to="/import">Import a Google Trends file</Link>
        </Notice>
      )}
      {data.candidates.length === 0 ? (
        <EmptyState title="No ideas yet">
          Every plant in the catalogue is already in your shop or cannot be shipped.
        </EmptyState>
      ) : (
        <Candidates candidates={data.candidates} />
      )}
      {data.excluded.length > 0 && (
        <Collapsible summary={`Not suggested (${data.excluded.length})`} className="excluded">
          <Rows>
            {data.excluded.map((plant) => (
              <Row key={plant.catalog_id} title={plant.common_name} sub={plant.reason} />
            ))}
          </Rows>
        </Collapsible>
      )}
    </>
  )
}

function RestockTab() {
  const data = useResource('insights:stock', () => api.insights.stock())
  return (
    <ResourceView resource={data} skeleton={<SkeletonRows rows={8} />}>
      {(insight) =>
        insight.plants.length === 0 ? (
          <EmptyState title="No plants yet">Add plants and log some sales to see what to restock.</EmptyState>
        ) : (
          <Restock insight={insight} />
        )
      }
    </ResourceView>
  )
}

function GrowNextTab() {
  const data = useResource('insights:expansion', api.insights.expansion)
  return (
    <ResourceView resource={data} skeleton={<SkeletonRows rows={8} />}>
      {(expansion) => <GrowNext data={expansion} />}
    </ResourceView>
  )
}

export function Insights() {
  const { query } = useLocation()
  const tab = query.tab === 'grow' ? 'grow' : 'stock'
  return (
    <>
      <PageHeader title="What to grow" />
      <Tabs
        label="What to grow"
        to="/insights"
        param="tab"
        current={tab}
        tabs={[
          { id: 'stock', label: 'Restock' },
          { id: 'grow', label: 'Try something new' },
        ]}
      />
      <div key={tab} className="rise-in insights">
        {tab === 'stock' ? <RestockTab /> : <GrowNextTab />}
      </div>
    </>
  )
}
