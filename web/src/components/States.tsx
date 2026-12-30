import type { ReactNode } from 'react'
import { ApiError, errorMessage } from '../api/errors'
import type { Resource } from '../hooks/useResource'
import { PotDrawing } from './icons'
import './States.css'

type EmptyProps = { title: string; children?: ReactNode; action?: ReactNode }

/** Shown where a list would be when there is nothing in it yet; says what to do next. */
export function EmptyState({ title, children, action }: EmptyProps) {
  return (
    <div className="state">
      <PotDrawing />
      <div>
        <p className="state-title">{title}</p>
        {children && <p className="state-body">{children}</p>}
        {action && <div className="state-action">{action}</div>}
      </div>
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const unreachable = error instanceof ApiError && error.unreachable
  const missing = error instanceof ApiError && error.status === 404
  return (
    <div className="state-error" role="alert">
      <p className="state-title">
        {unreachable
          ? 'The shop database is not answering'
          : missing
            ? 'This is no longer here'
            : 'This could not be loaded'}
      </p>
      <p className="state-body">
        {unreachable
          ? 'JV Aquatics runs on this computer. Check that it is still running, then try again. Nothing has been lost.'
          : errorMessage(error)}
      </p>
      {!missing && (
        <div className="state-action">
          <button type="button" className="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

/** A standing note above a list or inside a form. Things that just happened use toasts. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'problem'; children: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'problem' ? 'alert' : 'note'}>
      {children}
    </div>
  )
}

type SkeletonTableProps = { columns: number; rows?: number }

/** A table-shaped placeholder: a header rule and rows of bars at the real row height. */
export function SkeletonTable({ columns, rows = 8 }: SkeletonTableProps) {
  return (
    <div className="skeleton-table" style={{ gridTemplateColumns: `2fr repeat(${Math.max(columns - 1, 1)}, 1fr)` }}>
      {Array.from({ length: (rows + 1) * columns }, (_, index) => (
        <div key={index} className={index < columns ? 'skeleton-cell head' : 'skeleton-cell'}>
          <span className="skeleton-bar" style={{ width: `${45 + ((index * 37) % 40)}%` }} />
        </div>
      ))}
    </div>
  )
}

export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-lines">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="skeleton-bar" style={{ width: `${88 - ((index * 23) % 45)}%` }} />
      ))}
    </div>
  )
}

type ResourceViewProps<T> = {
  resource: Resource<T>
  /** A placeholder with the same layout as the loaded content. */
  skeleton: ReactNode
  children: (data: T) => ReactNode
  className?: string
}

/**
 * Shows a resource's skeleton, then its error or its content. The skeleton only appears
 * if loading takes a moment, and the content fades in over it, so a fast load is one
 * smooth step and a slow one never pops.
 */
export function ResourceView<T>({ resource, skeleton, children, className = '' }: ResourceViewProps<T>) {
  if (resource.data !== undefined) {
    return (
      <div className={`resource ${className}`.trim()} aria-busy={resource.refreshing || undefined}>
        {children(resource.data)}
      </div>
    )
  }
  if (resource.error) return <ErrorState error={resource.error} onRetry={resource.reload} />
  return (
    <div className={`resource-loading ${className}`.trim()} aria-busy="true">
      <span className="visually-hidden">Loading</span>
      {skeleton}
    </div>
  )
}
