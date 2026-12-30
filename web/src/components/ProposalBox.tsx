import { api } from '../api'
import { useSubmit } from '../hooks/useSubmit'
import { PROPOSAL_KIND_LABELS } from '../lib/labels'
import type { Proposal } from '../types'
import './ProposalBox.css'

const OUTCOME: Record<Exclude<Proposal['status'], 'pending'>, string> = {
  approved: 'Approved',
  rejected: 'Not applied',
  failed: 'Could not be applied',
}

type Props = { proposal: Proposal; onDecided: (proposal: Proposal) => void }

/**
 * One change the assistant would like to make. It states what would change and why, and
 * does nothing until the owner chooses.
 */
export function ProposalBox({ proposal, onDecided }: Props) {
  const { busy, error, run } = useSubmit()
  const decide = (action: (id: number) => Promise<Proposal>) => () =>
    void run(async () => onDecided(await action(proposal.id)))

  return (
    <article className={`proposal proposal-${proposal.status}`} aria-label={`Suggestion: ${proposal.summary}`}>
      <p className="proposal-kind">Suggestion · {PROPOSAL_KIND_LABELS[proposal.kind]}</p>
      <p className="proposal-summary">{proposal.summary}</p>
      <p className="proposal-why">
        <span>Why</span> {proposal.rationale}
      </p>
      {proposal.status === 'pending' ? (
        <div className="proposal-actions">
          <button type="button" className="button primary" disabled={busy} onClick={decide(api.proposals.approve)}>
            Approve
          </button>
          <button type="button" className="button" disabled={busy} onClick={decide(api.proposals.reject)}>
            Not now
          </button>
          {error && (
            <span className="field-error" role="alert">
              {error}
            </span>
          )}
        </div>
      ) : (
        <p className="proposal-outcome" role="status">
          <strong>{OUTCOME[proposal.status]}.</strong>{' '}
          {proposal.result ?? (proposal.status === 'rejected' ? 'Nothing was changed.' : '')}
        </p>
      )}
    </article>
  )
}
