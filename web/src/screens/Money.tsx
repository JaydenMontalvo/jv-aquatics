import { useState } from 'react'
import { api } from '../api'
import { WeeklyRevenueChart, Meter } from '../components/charts'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Facts } from '../components/Facts'
import { Link } from '../components/Link'
import { Money as Amount } from '../components/Money'
import { PageHeader, Section } from '../components/PageHeader'
import { TickedMoney, TickedNumber } from '../components/Ticked'
import { EmptyState, ResourceView, SkeletonLines, SkeletonTable } from '../components/States'
import { ExpenseDialog } from '../dialogs/ExpenseDialog'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { useToast } from '../hooks/useToast'
import { addDays, formatDate, todayString } from '../lib/dates'
import { channelLabel } from '../lib/labels'
import { formatNumber } from '../lib/units'
import type { Expense, Overview } from '../types'
import './Money.css'

const WINDOWS: [days: number, label: string][] = [
  [30, '30 days'],
  [90, '90 days'],
  [365, 'A year'],
]

function WindowPicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  const [ref, indicator, settled] = useSlidingIndicator<HTMLDivElement>(days)
  return (
    <div className="money-period">
      <span id="money-period-label">Showing the last</span>
      <div className="segmented" role="group" aria-labelledby="money-period-label" ref={ref}>
        <span
          className={settled ? 'segmented-indicator settled' : 'segmented-indicator'}
          style={indicator}
          aria-hidden="true"
        />
        {WINDOWS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={days === value} onClick={() => onChange(value)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function OverviewPanel({ data }: { data: Overview }) {
  const left = data.revenue_cents - data.expenses_cents
  return (
    <div className="stack">
      <Facts
        items={[
          {
            label: 'Revenue',
            value: (
              <span className="mono">
                <TickedMoney cents={data.revenue_cents} />
              </span>
            ),
          },
          {
            label: 'Expenses',
            value: (
              <span className="mono">
                <TickedMoney cents={data.expenses_cents} />
              </span>
            ),
          },
          {
            label: 'Left after expenses',
            value: (
              <span className="mono">
                {left < 0 && '\u2212'}
                <TickedMoney cents={Math.abs(left)} />
              </span>
            ),
          },
          ...(data.cost_cents === null
            ? []
            : [
                {
                  label: 'Cost of plants sold',
                  value: (
                    <span className="mono">
                      <TickedMoney cents={data.cost_cents} />
                    </span>
                  ),
                },
              ]),
          {
            label: 'Orders',
            value: (
              <span className="mono">
                <TickedNumber value={data.orders} />
              </span>
            ),
          },
          {
            label: 'Bundles sold',
            value: (
              <span className="mono">
                <TickedNumber value={data.bundles} />
              </span>
            ),
          },
        ]}
      />
      {data.orders === 0 ? (
        <EmptyState
          title="No sales in this period"
          action={
            <Link to="/sales" className="button">
              Go to Sales
            </Link>
          }
        >
          Once sales are logged or imported, revenue by week and your best sellers appear here.
        </EmptyState>
      ) : (
        <>
          <div className="money-split">
            <div className="stack">
              <Section title="Revenue by week">
                <div className="money-chart">
                  <WeeklyRevenueChart weeks={data.by_week} />
                </div>
              </Section>
              <Section title="Top plants">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Plant</th>
                      <th scope="col" className="num">
                        Bundles
                      </th>
                      <th scope="col" className="num">
                        Revenue
                      </th>
                      <th scope="col" colSpan={2}>
                        Share of revenue
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.top_plants.map((plant) => (
                      <tr key={plant.plant_id}>
                        <th scope="row">
                          <Link to={`/plants/${plant.plant_id}`} className="row-link">
                            {plant.name}
                          </Link>
                        </th>
                        <td className="num">{formatNumber(plant.bundles)}</td>
                        <td className="num">
                          <Amount cents={plant.revenue_cents} />
                        </td>
                        <td className="num money-share">{plant.share_pct.toFixed(1)}%</td>
                        <td className="money-meter">
                          <Meter
                            value={plant.share_pct}
                            max={Math.max(...data.top_plants.map((item) => item.share_pct), 1)}
                            label={`${plant.share_pct}% of revenue`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>
            </div>
            <Section title="Where it sold">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Sold through</th>
                    <th scope="col" className="num">
                      Orders
                    </th>
                    <th scope="col" className="num">
                      Bundles
                    </th>
                    <th scope="col" className="num">
                      Revenue
                    </th>
                    <th scope="col" className="num">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_channel.map((channel) => (
                    <tr key={channel.channel}>
                      <th scope="row">{channelLabel(channel.channel)}</th>
                      <td className="num">{formatNumber(channel.orders)}</td>
                      <td className="num">{formatNumber(channel.bundles)}</td>
                      <td className="num">
                        <Amount cents={channel.revenue_cents} />
                      </td>
                      <td className="num">
                        {data.revenue_cents === 0
                          ? '0'
                          : Math.round((channel.revenue_cents / data.revenue_cents) * 100)}
                        %
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </div>
        </>
      )}
    </div>
  )
}

type ExpensesProps = {
  expenses: Expense[]
  rowClass: (id: number) => string | undefined
  onRemove: (expense: Expense) => void
}

function Expenses({ expenses, rowClass, onRemove }: ExpensesProps) {
  if (expenses.length === 0) {
    return (
      <p className="section-note">
        No expenses recorded in this period. Add shipping supplies, fees and anything else the shop pays for.
      </p>
    )
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">What it was for</th>
          <th scope="col">Note</th>
          <th scope="col" className="num">
            Amount
          </th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {expenses.map((expense) => (
          <tr key={expense.id} className={rowClass(expense.id)}>
            <td className="nowrap">{formatDate(expense.spent_on)}</td>
            <th scope="row">{expense.category}</th>
            <td className="sub">{expense.note}</td>
            <td className="num">
              <Amount cents={expense.amount_cents} />
            </td>
            <td className="actions">
              <button type="button" className="link-button quiet" onClick={() => onRemove(expense)}>
                Delete<span className="visually-hidden"> {expense.category} expense</span>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
        lead="What came in and what went out. Revenue is what customers paid for plants, before fees and postage."
        actions={
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add an expense
          </button>
        }
      />
      <WindowPicker days={days} onChange={setDays} />
      <div className="stack">
        <ResourceView
          resource={overview}
          skeleton={
            <div className="stack">
              <SkeletonLines lines={2} />
              <div className="money-chart skeleton-chart" />
              <SkeletonTable columns={5} rows={6} />
            </div>
          }
        >
          {(data) => <OverviewPanel data={data} />}
        </ResourceView>
        <Section title="Expenses">
          <ResourceView resource={expenses} skeleton={<SkeletonTable columns={5} rows={5} />}>
            {(list) => <Expenses expenses={list} rowClass={rows.rowClass} onRemove={setRemoving} />}
          </ResourceView>
        </Section>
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
          confirmLabel="Delete expense"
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
