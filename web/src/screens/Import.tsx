import type { CSSProperties, FormEvent } from 'react'
import { useRef, useState } from 'react'
import { api } from '../api'
import { CheckIcon } from '../components/icons'
import { Link } from '../components/Link'
import { PageHeader, Section } from '../components/PageHeader'
import { Notice, ResourceView, SkeletonTable } from '../components/States'
import type { Tone } from '../components/StatusWord'
import { StatusWord } from '../components/StatusWord'
import { useResource } from '../hooks/useResource'
import { useShop } from '../hooks/useShop'
import { useSubmit } from '../hooks/useSubmit'
import { useToast } from '../hooks/useToast'
import { formatDateTime } from '../lib/dates'
import { downloadText } from '../lib/forms'
import { importKindLabel } from '../lib/labels'
import { formatNumber } from '../lib/units'
import type { ImportKind, ImportPreview, ImportResult, ImportRowStatus } from '../types'
import './Import.css'

type Choice = { kind: ImportKind; title: string; what: string; where: string; template: boolean }

const CHOICES: Choice[] = [
  {
    kind: 'stock',
    title: 'Current stock',
    what: 'Your plant list with how many of each you have. New plants are added, and plants already here have their count set to match.',
    where: 'Make it from your own spreadsheet, saved as CSV. The template shows the columns.',
    template: true,
  },
  {
    kind: 'sales',
    title: 'Past sales from your own records',
    what: 'Sales you noted down before using this app, one row per sale, so your history starts complete.',
    where: 'Make it from your own notes or spreadsheet, saved as CSV. The template shows the columns.',
    template: true,
  },
  {
    kind: 'etsy_order_items',
    title: 'An Etsy order file',
    what: 'Every item sold on Etsy becomes a sale here. Importing the same file twice adds nothing new.',
    where:
      'On Etsy: Shop Manager, Settings, Options, Download Data, then choose Order Items. Use the file exactly as Etsy gives it.',
    template: false,
  },
  {
    kind: 'google_trends',
    title: 'A Google Trends file',
    what: 'Search interest over time for plant names. It feeds the scores under Insights, What to grow next.',
    where:
      'On Google Trends, search for up to five plant names, then use the download button on the Interest over time chart.',
    template: false,
  },
]

/** What to do when a file is missing columns, which depends on where the file comes from. */
const MISSING_ADVICE: Record<ImportKind, string> = {
  stock: 'Go back and check you picked the right kind of file, or compare it with the template.',
  sales: 'Go back and check you picked the right kind of file, or compare it with the template.',
  etsy_order_items:
    'An Etsy order file always has these. Download the Order Items file from Etsy again and use it exactly as it comes.',
  google_trends: 'Use the file from the download button on the Interest over time chart, exactly as it comes.',
}

const ROW_STATUS: Record<ImportRowStatus, [Tone, string]> = {
  ready: ['ok', 'Ready'],
  duplicate: ['neutral', 'Already imported'],
  unmatched: ['warn', 'Needs matching'],
  invalid: ['problem', 'Problem'],
}

function Stepper({ current }: { current: 1 | 2 | 3 }) {
  const steps = ['Choose a file', 'Check it', 'Done']
  return (
    <ol className="stepper" style={{ '--progress': (current - 1) / (steps.length - 1) } as CSSProperties}>
      {steps.map((label, index) => {
        const number = index + 1
        return (
          <li
            key={label}
            aria-current={number === current ? 'step' : undefined}
            className={number < current ? 'done' : undefined}
          >
            <span className="stepper-dot" aria-hidden="true">
              {number < current ? <CheckIcon /> : number}
            </span>
            <span>
              <span className="visually-hidden">Step {number}: </span>
              {label}
              {number < current && <span className="visually-hidden"> (done)</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function ChooseFile({ onPreview }: { onPreview: (preview: ImportPreview) => void }) {
  const [kind, setKind] = useState<ImportKind>('stock')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { busy, error, run } = useSubmit()
  const template = useSubmit()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!file) return setFileError('Choose a file first.')
    setFileError(null)
    void run(async () => onPreview(await api.imports.preview(kind, file)))
  }

  const downloadTemplate = (choice: Choice) =>
    void template.run(async () => downloadText(`${choice.kind}-template.csv`, await api.imports.template(choice.kind)))

  return (
    <form onSubmit={submit} noValidate>
      <Notice>
        You can bring these in in any order. A sale from before you last counted a plant does not change its stock,
        because your count already includes it.
      </Notice>
      <fieldset className="import-choices">
        <legend>What are you importing?</legend>
        {CHOICES.map((choice) => (
          <div key={choice.kind} className={kind === choice.kind ? 'import-choice chosen' : 'import-choice'}>
            <input
              type="radio"
              name="import-kind"
              id={`import-${choice.kind}`}
              checked={kind === choice.kind}
              aria-describedby={`import-${choice.kind}-about`}
              onChange={() => setKind(choice.kind)}
            />
            <div>
              <label htmlFor={`import-${choice.kind}`}>{choice.title}</label>
              <p id={`import-${choice.kind}-about`}>
                {choice.what} <span className="import-where">{choice.where}</span>
              </p>
              {choice.template && (
                <button type="button" className="link-button" onClick={() => downloadTemplate(choice)}>
                  Download a template
                </button>
              )}
            </div>
          </div>
        ))}
      </fieldset>
      {template.error && <Notice tone="problem">The template could not be downloaded. {template.error}</Notice>}
      <div className="import-file">
        <label htmlFor="import-file">File to import (CSV)</label>
        <input
          id="import-file"
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          aria-describedby="import-file-note"
          aria-invalid={fileError ? true : undefined}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null)
            setFileError(null)
          }}
        />
        <p id="import-file-note" className={fileError ? 'field-error' : 'field-hint'}>
          {fileError ?? 'Nothing is saved yet. You will see what the file contains first.'}
        </p>
      </div>
      {error && <Notice tone="problem">The file could not be read. {error}</Notice>}
      <button type="submit" className="button primary" disabled={busy}>
        {busy ? 'Reading the file' : 'Check this file'}
      </button>
    </form>
  )
}

function Preview({
  preview,
  onConfirmed,
  onReset,
}: {
  preview: ImportPreview
  onConfirmed: (result: ImportResult) => void
  onReset: () => void
}) {
  const { busy, error, run } = useSubmit()
  const { counts } = preview
  const toSave = counts.ready + counts.unmatched
  return (
    <div className="import-preview">
      <p className="import-filename">
        <strong>{preview.filename}</strong> <span className="muted">· {importKindLabel(preview.kind)}</span>
      </p>
      {preview.columns_missing.length > 0 ? (
        <Notice tone="problem">
          This does not look like the right kind of file. It is missing{' '}
          {preview.columns_missing.length === 1 ? 'the column' : 'these columns'}:{' '}
          <strong>{preview.columns_missing.join(', ')}</strong>. {MISSING_ADVICE[preview.kind]}
        </Notice>
      ) : (
        <ul className="import-counts">
          <li>
            <strong className="mono">{formatNumber(counts.ready)}</strong> ready
          </li>
          <li>
            <strong className="mono">{formatNumber(counts.duplicate)}</strong> already imported
          </li>
          <li>
            <strong className="mono">{formatNumber(counts.unmatched)}</strong>{' '}
            {counts.unmatched === 1 ? 'needs' : 'need'} matching
          </li>
          <li>
            <strong className="mono">{formatNumber(counts.invalid)}</strong>{' '}
            {counts.invalid === 1 ? 'problem' : 'problems'}
          </li>
        </ul>
      )}
      {preview.rows.length > 0 && (
        <div className="import-rows">
          <table className="table">
            <thead>
              <tr>
                <th scope="col" className="num">
                  Line
                </th>
                <th scope="col">What it will do</th>
                <th scope="col">Status</th>
                <th scope="col">Message</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((row) => {
                const [tone, word] = ROW_STATUS[row.status]
                return (
                  <tr key={row.line}>
                    <td className="num sub">{row.line}</td>
                    <td className="wrap-cell">{row.summary}</td>
                    <td>
                      <StatusWord tone={tone}>{word}</StatusWord>
                    </td>
                    <td className="wrap-cell sub">{row.message}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {counts.total > preview.rows.length && (
        <p className="table-foot">
          Showing the first {preview.rows.length} of {formatNumber(counts.total)} rows. All of them are counted above.
        </p>
      )}
      {error && <Notice tone="problem">The import did not go through, and nothing was saved. {error}</Notice>}
      <div className="import-confirm">
        <p>
          {preview.can_commit
            ? `Nothing has been saved yet. Confirming saves ${formatNumber(toSave)} ${toSave === 1 ? 'row' : 'rows'}${counts.invalid + counts.duplicate > 0 ? ' and skips the rest' : ''}.`
            : 'There is nothing in this file to save.'}
        </p>
        <div className="row">
          <button type="button" className="button" onClick={onReset}>
            Choose a different file
          </button>
          <button
            type="button"
            className="button primary"
            disabled={!preview.can_commit || busy}
            onClick={() => void run(async () => onConfirmed(await api.imports.commit(preview.token)))}
          >
            {busy ? 'Saving' : 'Confirm import'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Result({ result, onReset }: { result: ImportResult; onReset: () => void }) {
  return (
    <div className="import-result" role="status">
      <p>
        <strong>Import finished.</strong> {formatNumber(result.rows_imported)}{' '}
        {result.rows_imported === 1 ? 'row was' : 'rows were'} saved
        {result.rows_duplicate > 0 && `, ${formatNumber(result.rows_duplicate)} already imported`}
        {result.rows_invalid > 0 && `, ${formatNumber(result.rows_invalid)} skipped because of problems`}.
      </p>
      {result.rows_unmatched > 0 && (
        <p>
          {formatNumber(result.rows_unmatched)} {result.rows_unmatched === 1 ? 'sale needs' : 'sales need'} matching to
          a plant before
          {result.rows_unmatched === 1 ? ' it comes' : ' they come'} out of stock.{' '}
          <Link to="/sales" query={{ view: 'unmatched' }}>
            Match them now
          </Link>
        </p>
      )}
      <button type="button" className="button" onClick={onReset}>
        Import another file
      </button>
    </div>
  )
}

function History({ imports }: { imports: ImportResult[] }) {
  if (imports.length === 0) return <p className="section-note">Nothing has been imported yet.</p>
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">What</th>
          <th scope="col">File</th>
          <th scope="col" className="num">
            Saved
          </th>
          <th scope="col" className="num">
            Already imported
          </th>
          <th scope="col" className="num">
            Needed matching
          </th>
          <th scope="col" className="num">
            Problems
          </th>
        </tr>
      </thead>
      <tbody>
        {imports.map((item) => (
          <tr key={item.id}>
            <td className="nowrap">{formatDateTime(item.created_at)}</td>
            <th scope="row">{importKindLabel(item.kind)}</th>
            <td className="sub">{item.filename}</td>
            <td className="num">{formatNumber(item.rows_imported)}</td>
            <td className="num">{formatNumber(item.rows_duplicate)}</td>
            <td className="num">{formatNumber(item.rows_unmatched)}</td>
            <td className="num">{formatNumber(item.rows_invalid)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Import() {
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const history = useResource('imports', api.imports.history)
  const toast = useToast()
  const { refreshCounts } = useShop()
  const reset = () => {
    setPreview(null)
    setResult(null)
  }

  return (
    <>
      <PageHeader
        title="Import"
        lead="Bring in your stock list or past sales from a file. You always check it first, and nothing is saved until you confirm."
      />
      <div className="stack">
        <div>
          <Stepper current={result ? 3 : preview ? 2 : 1} />
          <div key={result ? 3 : preview ? 2 : 1} className="rise-in">
            {result ? (
              <Result result={result} onReset={reset} />
            ) : preview ? (
              <Preview
                preview={preview}
                onReset={reset}
                onConfirmed={(saved) => {
                  setResult(saved)
                  toast.done(
                    `${formatNumber(saved.rows_imported)} ${saved.rows_imported === 1 ? 'row' : 'rows'} imported from ${saved.filename ?? 'the file'}`,
                  )
                  refreshCounts()
                  history.reload()
                }}
              />
            ) : (
              <ChooseFile onPreview={setPreview} />
            )}
          </div>
        </div>
        <Section title="Past imports">
          <ResourceView resource={history} skeleton={<SkeletonTable columns={7} rows={3} />}>
            {(imports) => <History imports={imports} />}
          </ResourceView>
        </Section>
      </div>
    </>
  )
}
