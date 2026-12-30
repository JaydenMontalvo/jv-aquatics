import { useState } from 'react'
import { api } from '../api'
import { GettingStarted } from '../components/GettingStarted'
import { Link } from '../components/Link'
import { Money } from '../components/Money'
import { PageHeader, Section } from '../components/PageHeader'
import { PlantStatusWord } from '../components/PlantStatusWord'
import { RowChevron, openRow } from '../components/RowLink'
import { ResourceView, SkeletonLines, SkeletonTable } from '../components/States'
import { StockAmount, TickedMoney, TickedNumber } from '../components/Ticked'
import { useResource } from '../hooks/useResource'
import { formatDate, formatDayMonth, relativeDay } from '../lib/dates'
import type { Step } from '../lib/gettingStarted'
import { gettingStartedSteps } from '../lib/gettingStarted'
import { channelLabel } from '../lib/labels'
import { describeChange, formatBundles, formatNumber, formatStock, formatUnits, pluralize } from '../lib/units'
import type { Batch, Dashboard, Plant } from '../types'
import './Home.css'

const HIDE_KEY = 'jv-aquatics-getting-started-hidden'

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HIDE_KEY) === 'yes'
  } catch {
    return false
  }
}

function Summary({ data }: { data: Dashboard }) {
  const now = data.totals_30d
  const before = data.totals_prev_30d
  return (
    <p className="home-summary">
      In the last 30 days you took{' '}
      <strong>
        <TickedMoney cents={now.revenue_cents} />
      </strong>{' '}
      from{' '}
      <strong>
        <TickedNumber value={now.orders} />
      </strong>{' '}
      {pluralize('order', now.orders)} and{' '}
      <strong>
        <TickedNumber value={now.bundles} />
      </strong>{' '}
      {pluralize('bundle', now.bundles)}, and spent{' '}
      <strong>
        <TickedMoney cents={now.expenses_cents} />
      </strong>
      .{' '}
      <span className="home-compare">
        Against the 30 days before, revenue is {describeChange(now.revenue_cents, before.revenue_cents)}, orders are{' '}
        {describeChange(now.orders, before.orders)} and bundles are {describeChange(now.bundles, before.bundles)}.
      </span>
    </p>
  )
}

function LowStock({ plants }: { plants: Plant[] }) {
  return (
    <Section title="Running low" aside={<Link to="/insights">See what to do about it</Link>}>
      {plants.length === 0 ? (
        <p className="section-note">Nothing is running low.</p>
      ) : (
        <table className="table rows-open">
          <thead>
            <tr>
              <th scope="col">Plant</th>
              <th scope="col">In stock</th>
              <th scope="col">Running low at</th>
              <th scope="col">Status</th>
              <td />
            </tr>
          </thead>
          <tbody>
            {plants.map((plant) => (
              <tr key={plant.id} className="clickable" onClick={openRow(`/plants/${plant.id}`)}>
                <th scope="row">
                  <Link to={`/plants/${plant.id}`} className="row-link">
                    {plant.name}
                  </Link>
                </th>
                <td className="nowrap">
                  <StockAmount plant={plant} />
                </td>
                <td className="sub nowrap">
                  {plant.bundle_size > 1
                    ? formatBundles(plant.low_stock_bundles)
                    : formatUnits(plant.low_stock_bundles, plant.unit_name)}
                </td>
                <td>
                  <PlantStatusWord plant={plant} />
                </td>
                <RowChevron />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function Oversold({ plants }: { plants: Plant[] }) {
  if (plants.length === 0) return null
  return (
    <Section title="Sold more than recorded">
      <p className="section-note">
        More of these was sold than the stock count said was there, so the count needs checking. Count the tank, then
        open the plant and press Adjust stock.
      </p>
      <ul className="home-list">
        {plants.map((plant) => (
          <li key={plant.id}>
            <Link to={`/plants/${plant.id}`} className="row-link">
              {plant.name}
            </Link>
            <span className="home-problem">{formatStock(plant.stock_units, plant.bundle_size, plant.unit_name)}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

type WaitingProps = {
  title: string
  count: number
  sentence: string
  to: string
  query?: Record<string, string>
  action: string
}

function Waiting({ title, count, sentence, to, query, action }: WaitingProps) {
  return (
    <Section title={title}>
      {count === 0 ? (
        <p className="section-note">Nothing is waiting.</p>
      ) : (
        <div className="home-waiting">
          <p>
            <strong className="mono">
              <TickedNumber value={count} />
            </strong>{' '}
            {sentence}
          </p>
          <Link to={to} query={query} className="button">
            {action}
          </Link>
        </div>
      )}
    </Section>
  )
}

function Batches({ title, batches, today, empty }: { title: string; batches: Batch[]; today: string; empty: string }) {
  return (
    <Section title={title} aside={<Link to="/propagation">All batches</Link>}>
      {batches.length === 0 ? (
        <p className="section-note">{empty}</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Plant</th>
              <th scope="col">Expected ready</th>
              <th scope="col" className="num">
                Expected
              </th>
            </tr>
          </thead>
          <tbody>
            {batches.map((batch) => (
              <tr key={batch.id}>
                <th scope="row">{batch.plant_name}</th>
                <td>
                  {batch.expected_ready_on ? (
                    <>
                      {formatDayMonth(batch.expected_ready_on)}{' '}
                      <span className="sub">{relativeDay(batch.expected_ready_on, today)}</span>
                    </>
                  ) : (
                    <span className="sub">No date</span>
                  )}
                </td>
                <td className="num">{formatNumber(batch.expected_units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function RecentSales({ data }: { data: Dashboard }) {
  return (
    <Section title="Recent sales" aside={<Link to="/sales">All sales</Link>}>
      {data.recent_sales.length === 0 ? (
        <p className="section-note">No sales yet. Press Log a sale at the top of this page to add the first one.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Plant</th>
              <th scope="col">Sold through</th>
              <th scope="col" className="num">
                Bundles
              </th>
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {data.recent_sales.map((sale) => (
              <tr key={sale.id}>
                <td className="nowrap">{formatDayMonth(sale.sold_at)}</td>
                <th scope="row">{sale.plant_name ?? <span className="sub">Waiting to be matched</span>}</th>
                <td>{channelLabel(sale.channel)}</td>
                <td className="num">{sale.quantity}</td>
                <td className="num">
                  <Money cents={sale.total_cents} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function Today({ data }: { data: Dashboard }) {
  const unmatched = data.unmatched_sales
  return (
    <>
      <Summary data={data} />
      <div className="home-grid">
        <div className="stack">
          <LowStock plants={data.low_stock} />
          <RecentSales data={data} />
        </div>
        <div className="stack">
          <Oversold plants={data.negative_stock} />
          <Waiting
            title="Sales waiting to be matched"
            count={unmatched}
            sentence={`Etsy ${unmatched === 1 ? 'sale is' : 'sales are'} not linked to a plant yet, so ${unmatched === 1 ? 'it has' : 'they have'} not come out of stock.`}
            to="/sales"
            query={{ view: 'unmatched' }}
            action="Match them"
          />
          <Waiting
            title="Suggestions waiting for you"
            count={data.pending_proposals}
            sentence={`${data.pending_proposals === 1 ? 'suggestion' : 'suggestions'} from the assistant. Nothing changes until you approve.`}
            to="/assistant/suggestions"
            action="Review"
          />
          <Batches
            title="Overdue batches"
            batches={data.overdue_batches}
            today={data.today}
            empty="No batch is overdue."
          />
          <Batches
            title="Batches ready soon"
            batches={data.ready_soon_batches}
            today={data.today}
            empty="No batch is due in the next two weeks."
          />
        </div>
      </div>
      {!data.etsy.connected && (
        <p className="home-etsy">
          Etsy is not connected, so Etsy sales arrive only when you import an order file.{' '}
          <Link to="/settings">Connect it in Settings</Link>
        </p>
      )}
    </>
  )
}

function HomeSkeleton() {
  return (
    <>
      <div className="home-summary">
        <SkeletonLines lines={2} />
      </div>
      <div className="home-grid">
        <div className="stack">
          <SkeletonTable columns={4} rows={5} />
          <SkeletonTable columns={5} rows={8} />
        </div>
        <div className="stack">
          <SkeletonLines lines={3} />
          <SkeletonLines lines={2} />
          <SkeletonTable columns={3} rows={3} />
        </div>
      </div>
    </>
  )
}

type HomeData = { dashboard: Dashboard; steps: Step[] }

async function loadHome(): Promise<HomeData> {
  const [dashboard, plants, sales, etsySales, conversations] = await Promise.all([
    api.dashboard(),
    api.plants.list(true),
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
  return { dashboard, steps }
}

export function Home() {
  const home = useResource('home', loadHome)
  const [hidden, setHidden] = useState(readHidden)
  const hasPlants = home.data?.steps[0]?.done ?? false

  const hide = () => {
    setHidden(true)
    try {
      window.localStorage.setItem(HIDE_KEY, 'yes')
    } catch {
      // Without storage the list simply comes back next visit.
    }
  }

  return (
    <>
      <PageHeader
        title="Home"
        lead={
          home.data
            ? `${formatDate(home.data.dashboard.today)}. What needs your attention in the shop today.`
            : 'What needs your attention in the shop today.'
        }
        actions={
          hasPlants && (
            <Link to="/sales" query={{ log: 1 }} className="button primary">
              Log a sale
            </Link>
          )
        }
      />
      <ResourceView resource={home} skeleton={<HomeSkeleton />}>
        {({ dashboard, steps }) => (
          <>
            {!hidden && <GettingStarted steps={steps} onDismiss={hide} />}
            {hasPlants ? (
              <Today data={dashboard} />
            ) : (
              hidden && (
                <p className="section-note">
                  There are no plants yet. <Link to="/plants">Add your first plant</Link> to get going.
                </p>
              )
            )}
          </>
        )}
      </ResourceView>
    </>
  )
}
