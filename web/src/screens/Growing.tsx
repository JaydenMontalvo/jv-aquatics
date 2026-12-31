import { useState } from 'react'
import { api } from '../api'
import { Card, Row, Rows } from '../components/Card'
import { Collapsible } from '../components/Collapsible'
import { Meter } from '../components/charts'
import { PageHeader } from '../components/PageHeader'
import { EmptyState, ResourceView, SkeletonLines } from '../components/States'
import { FailBatchDialog, HarvestDialog, StartBatchDialog } from '../dialogs/BatchDialogs'
import { useResource } from '../hooks/useResource'
import { useToast } from '../hooks/useToast'
import { formatDate, formatDayMonth, todayString } from '../lib/dates'
import { batchProgress } from '../lib/flows'
import { formatUnits } from '../lib/units'
import type { Batch } from '../types'
import './Growing.css'

type Open = { kind: 'start' } | { kind: 'harvest' | 'fail'; batch: Batch } | null

type BatchCardProps = { batch: Batch; unit: string; fresh: boolean; onOpen: (open: Open) => void }

function BatchCard({ batch, unit, fresh, onOpen }: BatchCardProps) {
  const progress = batchProgress(batch, todayString())
  return (
    <Card className={fresh ? 'batch fresh' : 'batch'}>
      <div className="batch-top">
        <h2>{batch.plant_name}</h2>
        <span className={progress.overdue ? 'batch-when overdue' : 'batch-when'}>{progress.label}</span>
      </div>
      <Meter value={progress.fraction} max={1} label={progress.label} />
      <p className="batch-facts">
        Started {formatDayMonth(batch.started_on)} · expecting {formatUnits(batch.expected_units, unit)}
        {batch.note && ` · ${batch.note}`}
      </p>
      <div className="batch-actions">
        <button type="button" className="button primary" onClick={() => onOpen({ kind: 'harvest', batch })}>
          Harvested<span className="visually-hidden"> {batch.plant_name}</span>
        </button>
        <button type="button" className="button" onClick={() => onOpen({ kind: 'fail', batch })}>
          Did not work<span className="visually-hidden">: {batch.plant_name}</span>
        </button>
      </div>
    </Card>
  )
}

export function Growing() {
  const batches = useResource('batches', api.batches.list)
  const plants = useResource('plants', () => api.plants.list(false))
  const [open, setOpen] = useState<Open>(null)
  const [freshId, setFreshId] = useState<number | null>(null)
  const toast = useToast()

  const unitName = (batch: Batch) => plants.data?.find((plant) => plant.id === batch.plant_id)?.unit_name ?? 'unit'
  const close = () => setOpen(null)
  const done = (batch: Batch, text: string) => {
    close()
    toast.done(text)
    setFreshId(batch.id)
    batches.reload()
  }

  return (
    <>
      <PageHeader
        title="Growing"
        action={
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
          <div className="cards">
            <Card>
              <SkeletonLines lines={3} />
            </Card>
            <Card>
              <SkeletonLines lines={3} />
            </Card>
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
              <EmptyState title="Nothing growing yet">
                When you take cuttings or split a plant, start a batch. It is counted into stock when you harvest it.
              </EmptyState>
            )
          }
          return (
            <>
              {growing.length === 0 ? (
                <p className="card-note">Nothing is growing at the moment.</p>
              ) : (
                <div className="cards">
                  {growing.map((batch) => (
                    <BatchCard
                      key={batch.id}
                      batch={batch}
                      unit={unitName(batch)}
                      fresh={batch.id === freshId}
                      onOpen={setOpen}
                    />
                  ))}
                </div>
              )}
              {finished.length > 0 && (
                <Card className="growing-finished">
                  <Collapsible summary={`Finished batches (${finished.length})`}>
                    <Rows>
                      {finished.map((batch) => (
                        <Row
                          key={batch.id}
                          className={batch.id === freshId ? 'row-flash' : undefined}
                          title={batch.plant_name}
                          sub={
                            batch.status === 'failed'
                              ? `Did not work${batch.note ? `: ${batch.note}` : ''}`
                              : `Harvested ${formatUnits(batch.harvested_units ?? 0, unitName(batch))}, expected ${batch.expected_units}`
                          }
                          end={<span className="muted">{batch.finished_on ? formatDate(batch.finished_on) : ''}</span>}
                        />
                      ))}
                    </Rows>
                  </Collapsible>
                </Card>
              )}
            </>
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
              `${formatUnits(batch.harvested_units ?? 0, unitName(batch))} of ${batch.plant_name} added to stock`,
            )
          }
        />
      )}
      {open?.kind === 'fail' && (
        <FailBatchDialog
          batch={open.batch}
          onClose={close}
          onSaved={(batch) => done(batch, `${batch.plant_name} batch closed`)}
        />
      )}
    </>
  )
}
