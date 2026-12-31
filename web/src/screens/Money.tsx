import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows, Tile } from '../components/Card'
import { WeeklyRevenueChart } from '../components/charts'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Money as Amount } from '../components/Money'
import { PageHeader } from '../components/PageHeader'
import { Segmented } from '../components/Segmented'
import { ResourceView, SkeletonLines, SkeletonRows } from '../components/States'
import { TickedMoney } from '../components/Ticked'
import { ExpenseDialog } from '../dialogs/ExpenseDialog'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useToast } from '../hooks/useToast'
import { addDays, formatDate, formatDayMonth, todayString } from '../lib/dates'
import { channelLabel } from '../lib/labels'
import { formatBundles } from '../lib/units'
import type { Expense, Overview } from '../types'

function OverviewCards({ data }: { data: Overview }) {
  const left = data.revenue_cents - data.expenses_cents
  return (
    <>
      <Card title="Summary" className="span-all">
        <div className="tiles">
          <Tile
            label="Takings"
            value={<TickedMoney cents={data.revenue_cents} />}
            note={`${formatBundles(data.bundles)} sold`}
          />
          <Tile label="Spent" value={<TickedMoney cents={data.expenses_cents} />} />
          <Tile
            label="Left over"
            value={
              <>
                {left < 0 && '\u2212'}
                <TickedMoney cents={Math.abs(left)} />
              </>
            }
            note="Before fees and postage"
          />
        </div>
      </Card>
      {data.orders > 0 && (
        <>
          <Card title="Takings by week">
            <WeeklyRevenueChart weeks={data.by_week} />
          </Card>
          <Card title="Where it sold">
            <Rows>
              {data.by_channel.map((channel) => (
                <Row
                  key={channel.channel}
                  title={channelLabel(channel.channel)}
                  sub={`${channel.orders} orders · ${formatBundles(channel.bundles)}`}
                  end={
                    <span className="mono">
                      <Amount cents={channel.revenue_cents} />
                    </span>
                  }
                />
              ))}
            </Rows>
          </Card>
          <Card title="Best sellers" className="span-all">
            <Rows>
              {data.top_plants.slice(0, 5).map((plant) => (
                <Row
                  key={plant.plant_id}
                  title={plant.name}
                  sub={`${formatBundles(plant.bundles)} · ${plant.share_pct.toFixed(0)}% of takings`}
                  end={
                    <span className="mono">
                      <Amount cents={plant.revenue_cents} />
                    </span>
                  }
                  to={`/plants/${plant.plant_id}`}
                />
              ))}
            </Rows>
          </Card>
        </>
      )}
    </>
  )
}

export function Money() {
  const [days, setDays] = useState(90)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Expense | null>(null)
  const overview = useResource(`overview:${days}`, () => api.insights.overview(days))
  const expenses = useResource(`expenses:${days}`, () =>
    api.expenses.list(addDays(todayString(), -(days - 1)), todayString()),
  )
  const rows = useRowEffects()
  const toast = useToast()

  const changed = () => {
    overview.reload()
    expenses.reload()
  }

  return (
    <>
      <PageHeader
        title="Money"
        action={
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add an expense
          </button>
        }
      />
      <div className="list-tools">
        <Segmented
          label="Period"
          value={days}
          onChange={setDays}
          options={[
            [30, '30 days'],
            [90, '90 days'],
            [365, 'A year'],
          ]}
        />
      </div>
      <div className="cards">
        <ResourceView
          resource={overview}
          className="cards-inline"
          skeleton={
            <Card className="span-all">
              <SkeletonLines lines={4} />
            </Card>
          }
        >
          {(data) => <OverviewCards data={data} />}
        </ResourceView>
        <Card title="Expenses" className="span-all">
          <ResourceView resource={expenses} skeleton={<SkeletonRows rows={4} />}>
            {(list) =>
              list.length === 0 ? (
                <p className="card-note">Nothing spent in this period.</p>
              ) : (
                <Rows>
                  {list.map((expense) => (
                    <Row
                      key={expense.id}
                      className={rows.rowClass(expense.id)}
                      title={expense.category}
                      sub={[formatDayMonth(expense.spent_on), expense.note].filter(Boolean).join(' · ')}
                      end={
                        <span className="mono">
                          <Amount cents={expense.amount_cents} />
                        </span>
                      }
                      onClick={() => setRemoving(expense)}
                      label={`${expense.category}, tap to delete`}
                    />
                  ))}
                </Rows>
              )
            }
          </ResourceView>
        </Card>
      </div>
      {adding && (
        <ExpenseDialog
          knownCategories={(expenses.data ?? []).map((expense) => expense.category)}
          onClose={() => setAdding(false)}
          onSaved={(expense) => {
            setAdding(false)
            toast.done('Expense added')
            rows.flash(expense.id)
            changed()
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Delete this expense?"
          confirmLabel="Delete it"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.expenses.remove(removing.id)
            setRemoving(null)
            toast.done('Expense deleted')
            await rows.leave(removing.id)
            changed()
          }}
        >
          {removing.category} on {formatDate(removing.spent_on)} will be removed from your records.
        </ConfirmDialog>
      )}
    </>
  )
}
