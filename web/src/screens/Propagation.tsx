import { useState } from 'react'
import { api } from '../api'
import { Link } from '../components/Link'
import { PageHeader, Section } from '../components/PageHeader'
import { EmptyState, ResourceView, SkeletonTable } from '../components/States'
import { StatusWord } from '../components/StatusWord'
import { FailBatchDialog, HarvestDialog, StartBatchDialog } from '../dialogs/BatchDialogs'
import { useResource } from '../hooks/useResource'
import { useRowEffects } from '../hooks/useRowEffects'
import { useToast } from '../hooks/useToast'
import { formatDate, relativeDay, todayString } from '../lib/dates'
import { formatNumber, formatUnits } from '../lib/units'
import type { Batch, Plant } from '../types'

type Open = { kind: 'start' } | { kind: 'harvest' | 'fail'; batch: Batch } | null

type RowClass = (id: number) => string | undefined

function Growing({
  batches,
  rowClass,
  onOpen,
}: {
  batches: Batch[]
  rowClass: RowClass
  onOpen: (open: Open) => void
}) {
  const today = todayString()
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Plant</th>
          <th scope="col">Started</th>
          <th scope="col">Expected ready</th>
          <th scope="col" className="num">
            Expected
          </th>
          <th scope="col">Note</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {batches.map((batch) => (
          <tr key={batch.id} className={rowClass(batch.id)}>
            <th scope="row">
              <Link to={`/plants/${batch.plant_id}`} className="row-link">
                {batch.plant_name}
              </Link>
            </th>
            <td className="nowrap">{formatDate(batch.started_on)}</td>
            <td className="nowrap">
              {batch.expected_ready_on === null ? (
                <span className="sub">No date</span>
              ) : batch.is_overdue ? (
                <>
                  <StatusWord tone="problem">Overdue</StatusWord>{' '}
                  <span className="sub">since {formatDate(batch.expected_ready_on)}</span>
                </>
              ) : (
                <>
                  {formatDate(batch.expected_ready_on)}{' '}
                  <span className="sub">{relativeDay(batch.expected_ready_on, today)}</span>
                </>
              )}
            </td>
            <td className="num">{formatNumber(batch.expected_units)}</td>
            <td className="sub">{batch.note}</td>
            <td className="actions">
              <button type="button" className="button small" onClick={() => onOpen({ kind: 'harvest', batch })}>
                Harvest<span className="visually-hidden"> {batch.plant_name}</span>
              </button>
              <button type="button" className="link-button" onClick={() => onOpen({ kind: 'fail', batch })}>
                Mark as failed<span className="visually-hidden"> {batch.plant_name}</span>
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Finished({
  batches,
  rowClass,
  unitName,
}: {
  batches: Batch[]
  rowClass: RowClass
  unitName: (batch: Batch) => string
}) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Plant</th>
          <th scope="col">Started</th>
          <th scope="col">Finished</th>
          <th scope="col">Result</th>
          <th scope="col">Note</th>
        </tr>
      </thead>
      <tbody>
        {batches.map((batch) => (
          <tr key={batch.id} className={rowClass(batch.id)}>
            <th scope="row">{batch.plant_name}</th>
            <td className="nowrap">{formatDate(batch.started_on)}</td>
            <td className="nowrap">{batch.finished_on ? formatDate(batch.finished_on) : ''}</td>
            <td>
              {batch.status === 'failed' ? (
                <StatusWord tone="neutral">Failed</StatusWord>
              ) : (
                <>
                  Harvested {formatUnits(batch.harvested_units ?? 0, unitName(batch))}{' '}
                  <span className="sub">expected {formatNumber(batch.expected_units)}</span>
                </>
              )}
            </td>
            <td className="sub">{batch.note}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Propagation() {
  const batches = useResource('batches', api.batches.list)
  const plants = useResource('plants', () => api.plants.list(false))
  const [open, setOpen] = useState<Open>(null)
  const rows = useRowEffects()
  const toast = useToast()

  const unitName = (batch: Batch) =>
    plants.data?.find((plant: Plant) => plant.id === batch.plant_id)?.unit_name ?? 'unit'
  const close = () => setOpen(null)
  const done = (batch: Batch, text: string) => {
    close()
    toast.done(text)
    rows.flash(batch.id)
    batches.reload()
  }

  return (
    <>
      <PageHeader
        title="Propagation"
        lead="Cuttings and divisions you are growing on. When a batch is ready, press Harvest and it is counted into stock."
        actions={
          <button
            type="button"
            className="button primary"
            onClick={() => setOpen({ kind: 'start' })}
            disabled={!plants.data}
          >
            Start a batch
          </button>
        }
      />
      <ResourceView
        resource={batches}
        skeleton={
          <div className="stack">
            <SkeletonTable columns={6} rows={5} />
            <SkeletonTable columns={5} rows={4} />
          </div>
        }
      >
        {(list) => {
          const growing = list.filter((batch) => batch.status === 'growing')
          const finished = list
            .filter((batch) => batch.status !== 'growing')
            .sort((a, b) => (b.finished_on ?? '').localeCompare(a.finished_on ?? ''))
          if (list.length === 0) {
            return (
              <EmptyState
                title="No batches yet"
                action={
                  <button type="button" className="button" onClick={() => setOpen({ kind: 'start' })}>
                    Start a batch
                  </button>
                }
              >
                When you take cuttings or split a plant to grow more, start a batch here. The app tells you when it is
                due and counts it into stock when you harvest.
              </EmptyState>
            )
          }
          return (
            <div className="stack">
              <Section title="Growing now">
                {growing.length === 0 ? (
                  <p className="section-note">
                    Nothing is growing at the moment. Start a batch when you next take cuttings.
                  </p>
                ) : (
                  <Growing batches={growing} rowClass={rows.rowClass} onOpen={setOpen} />
                )}
              </Section>
              <Section title="Finished">
                {finished.length === 0 ? (
                  <p className="section-note">Harvested and failed batches are kept here.</p>
                ) : (
                  <Finished batches={finished} rowClass={rows.rowClass} unitName={unitName} />
                )}
              </Section>
            </div>
          )
        }}
      </ResourceView>
      {open?.kind === 'start' && (
        <StartBatchDialog
          plants={plants.data ?? []}
          onClose={close}
          onSaved={(batch) => done(batch, `Batch started: ${batch.plant_name}`)}
        />
      )}
      {open?.kind === 'harvest' && (
        <HarvestDialog
          batch={open.batch}
          unitName={unitName(open.batch)}
          onClose={close}
          onSaved={(batch) =>
            done(
              batch,
              `Harvested ${formatUnits(batch.harvested_units ?? 0, unitName(batch))} of ${batch.plant_name} and added to stock`,
            )
          }
        />
      )}
      {open?.kind === 'fail' && (
        <FailBatchDialog
          batch={open.batch}
          onClose={close}
          onSaved={(batch) => done(batch, `${batch.plant_name} batch marked as failed`)}
        />
      )}
    </>
  )
}
