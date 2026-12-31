import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows, Tile } from '../components/Card'
import { WeeklyRevenueChart } from '../components/charts'
import { GettingStarted } from '../components/GettingStarted'
import { NAV_ICONS } from '../components/icons'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { ResourceView, SkeletonLines, SkeletonRows } from '../components/States'
import { TickedMoney, TickedNumber } from '../components/Ticked'
import { StartBatchDialog } from '../dialogs/BatchDialogs'
import { CountStockSheet } from '../dialogs/CountStockSheet'
import { LogSaleSheet } from '../dialogs/LogSaleSheet'
import { useResource } from '../hooks/useResource'
import { useShop } from '../hooks/useShop'
import { useToast } from '../hooks/useToast'
import { formatDate, formatDayMonth, relativeDay } from '../lib/dates'
import type { Step } from '../lib/gettingStarted'
import { gettingStartedSteps } from '../lib/gettingStarted'
import { channelLabel, sentenceCase } from '../lib/labels'
import { describeChange, formatBundles, formatStock, formatUnits, pluralize } from '../lib/units'
import type { Dashboard, Overview, Plant } from '../types'
import './Home.css'

const HIDE_KEY = 'jv-aquatics-getting-started-hidden'

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDE_KEY) === 'yes'
  } catch {
    return false
  }
}

type Waiting = { key: string; title: string; sub: string; to: string; query?: Record<string, string> }

/** The things that are waiting for the owner, one line each, only where there are any. */
export function needsYou(data: Dashboard): Waiting[] {
  const names = (plants: Plant[]) =>
    plants
      .slice(0, 2)
      .map((plant) => plant.name)
      .join(', ') + (plants.length > 2 ? ` and ${plants.length - 2} more` : '')
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const rows: Waiting[] = []
  if (data.negative_stock.length > 0) {
    rows.push({
      key: 'count',
      title: count(data.negative_stock.length, 'plant needs counting', 'plants need counting'),
      sub: `${names(data.negative_stock)}: more sold than was recorded`,
      to: '/plants',
      query: { show: 'out' },
    })
  }
  if (data.low_stock.length > 0) {
    rows.push({
      key: 'low',
      title: count(data.low_stock.length, 'plant running low', 'plants running low'),
      sub: names(data.low_stock),
      to: '/plants',
      query: { show: 'low' },
    })
  }
  if (data.unmatched_sales > 0) {
    rows.push({
      key: 'match',
      title: count(data.unmatched_sales, 'Etsy sale to match', 'Etsy sales to match'),
      sub: 'Not out of stock yet',
      to: '/sales',
    })
  }
  if (data.pending_proposals > 0) {
    rows.push({
      key: 'suggest',
      title: count(data.pending_proposals, 'suggestion to approve', 'suggestions to approve'),
      sub: 'From the assistant',
      to: '/assistant/suggestions',
    })
  }
  if (data.overdue_batches.length > 0) {
    rows.push({
      key: 'overdue',
      title: count(data.overdue_batches.length, 'batch overdue', 'batches overdue'),
      sub: data.overdue_batches.map((batch) => batch.plant_name).join(', '),
      to: '/growing',
    })
  }
  return rows
}

type HomeData = { dashboard: Dashboard; overview: Overview; plants: Plant[]; steps: Step[] }

async function loadHome(): Promise<HomeData> {
  const [dashboard, overview, plants, sales, etsySales, conversations] = await Promise.all([
    api.dashboard(),
    api.insights.overview(90),
    api.plants.list(false),
    api.sales.list({ limit: 1 }),
    api.sales.list({ channel: 'etsy', limit: 1 }),
    // The assistant may not be set up; that should not stop Home from loading.
    api.assistant.conversations().catch(() => []),
  ])
  const steps = gettingStartedSteps({
    plants: plants.length,
    sales: sales.total,
    etsyConnected: dashboard.etsy.connected,
    etsySales: etsySales.total,
    conversations: conversations.length,
  })
  return { dashboard, overview, plants, steps }
}

function Today({ data }: { data: HomeData }) {
  const { dashboard, overview } = data
  const now = dashboard.totals_30d
  const before = dashboard.totals_prev_30d
  const waiting = needsYou(dashboard)

  return (
    <div className="cards">
      <Card title="Needs you" className="span-all">
        {waiting.length === 0 ? (
          <p className="card-note">Nothing needs you right now.</p>
        ) : (
          <Rows>
            {waiting.map((row) => (
              <Row key={row.key} title={row.title} sub={row.sub} to={row.to} query={row.query} />
            ))}
          </Rows>
        )}
      </Card>

      <Card title="Last 30 days">
        <div className="tiles">
          <Tile
            label="Takings"
            value={<TickedMoney cents={now.revenue_cents} />}
            note={`${describeChange(now.revenue_cents, before.revenue_cents)} on the 30 days before`}
          />
          <Tile
            label="Bundles sold"
            value={<TickedNumber value={now.bundles} />}
            note={describeChange(now.bundles, before.bundles)}
          />
        </div>
        {overview.orders > 0 && (
          <figure className="home-chart">
            <figcaption>Takings by week</figcaption>
            <WeeklyRevenueChart weeks={overview.by_week} />
          </figure>
        )}
      </Card>

      <Card title="Ask about your shop">
        <Rows>
          <Row
            icon={NAV_ICONS['/assistant']}
            title="Ask the assistant"
            sub={'Try "What am I about to run out of?"'}
            to="/assistant"
          />
        </Rows>
      </Card>

      <Card
        title="Running low"
        aside={
          <Link to="/plants" query={{ show: 'low' }}>
            See all
          </Link>
        }
      >
        {dashboard.low_stock.length === 0 ? (
          <p className="card-note">Nothing is running low.</p>
        ) : (
          <Rows>
            {dashboard.low_stock.slice(0, 3).map((plant) => (
              <Row
                key={plant.id}
                title={plant.name}
                sub={formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}
                end={<PlantStatusWord plant={plant} />}
                to={`/plants/${plant.id}`}
              />
            ))}
          </Rows>
        )}
      </Card>

      <Card title="Ready soon" aside={<Link to="/growing">See all</Link>}>
        {dashboard.ready_soon_batches.length === 0 ? (
          <p className="card-note">No batch is due in the next two weeks.</p>
        ) : (
          <Rows>
            {dashboard.ready_soon_batches.slice(0, 3).map((batch) => (
              <Row
                key={batch.id}
                title={batch.plant_name}
                sub={
                  batch.expected_ready_on
                    ? `${sentenceCase(relativeDay(batch.expected_ready_on, dashboard.today))} · ${formatDayMonth(batch.expected_ready_on)} · ${batch.expected_units} expected`
                    : `No date · ${batch.expected_units} expected`
                }
                to="/growing"
              />
            ))}
          </Rows>
        )}
      </Card>

      <Card title="Latest sales" aside={<Link to="/sales">See all</Link>} className="span-all">
        {dashboard.recent_sales.length === 0 ? (
          <p className="card-note">No sales yet.</p>
        ) : (
          <Rows>
            {dashboard.recent_sales.slice(0, 5).map((sale) => (
              <Row
                key={sale.id}
                title={sale.plant_name ?? 'Waiting to be matched'}
                sub={`${formatDayMonth(sale.sold_at)} · ${channelLabel(sale.channel)} · ${
                  sale.plant_id === null ? `${sale.quantity} sold` : formatBundles(sale.quantity)
                }`}
                end={
                  <span className="mono">
                    <Money cents={sale.total_cents} />
                  </span>
                }
              />
            ))}
          </Rows>
        )}
      </Card>
    </div>
  )
}

function HomeSkeleton() {
  return (
    <div className="cards">
      <Card className="span-all">
        <SkeletonRows rows={2} />
      </Card>
      <Card>
        <SkeletonLines lines={4} />
      </Card>
      <Card>
        <SkeletonRows rows={3} />
      </Card>
    </div>
  )
}

type Open = 'sale' | 'count' | 'batch' | null

export function Home() {
  const home = useResource('home', loadHome)
  const { settings, refreshCounts } = useShop()
  const toast = useToast()
  const [hidden, setHidden] = useState(readHidden)
  const [open, setOpen] = useState<Open>(null)
  const plants = home.data?.plants ?? []
  const hasPlants = plants.length > 0

  const hide = () => {
    setHidden(true)
    try {
      window.localStorage.setItem(HIDE_KEY, 'yes')
    } catch {
      // Without storage the list simply comes back next visit.
    }
  }
  const done = (text: string) => {
    setOpen(null)
    toast.done(text)
    refreshCounts()
    home.reload()
  }

  return (
    <>
      <header className="home-head">
        <h1>{settings.shop_name}</h1>
        {home.data && <p>{formatDate(home.data.dashboard.today)}</p>}
      </header>
      <div className="home-actions">
        <button type="button" className="home-action main" disabled={!hasPlants} onClick={() => setOpen('sale')}>
          {NAV_ICONS['/sales']}
          Log a sale
        </button>
        <button type="button" className="home-action" disabled={!hasPlants} onClick={() => setOpen('count')}>
          {NAV_ICONS['count']}
          Count stock
        </button>
        <button type="button" className="home-action" disabled={!hasPlants} onClick={() => setOpen('batch')}>
          {NAV_ICONS['/growing']}
          Start a batch
        </button>
      </div>
      <ResourceView resource={home} skeleton={<HomeSkeleton />}>
        {(data) => (
          <>
            {!hidden && <GettingStarted steps={data.steps} onDismiss={hide} />}
            {hasPlants && <Today data={data} />}
          </>
        )}
      </ResourceView>
      {open === 'sale' && (
        <LogSaleSheet
          plants={plants}
          onClose={() => setOpen(null)}
          onSaved={(sale, plant) =>
            done(`Sale saved: ${sale.quantity} ${pluralize('bundle', sale.quantity)} of ${plant.name}`)
          }
        />
      )}
      {open === 'count' && (
        <CountStockSheet
          plants={plants}
          onClose={() => setOpen(null)}
          onSaved={(plant, changed) =>
            done(
              changed
                ? `${plant.name} is now ${formatUnits(plant.stock_units, plant.unit_name)}`
                : `${plant.name} already matched. Nothing changed`,
            )
          }
        />
      )}
      {open === 'batch' && (
        <StartBatchDialog
          plants={plants}
          onClose={() => setOpen(null)}
          onSaved={(batch) => done(`Batch started: ${batch.plant_name}`)}
        />
      )}
    </>
  )
}
