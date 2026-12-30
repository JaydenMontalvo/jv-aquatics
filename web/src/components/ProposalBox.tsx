import { useState } from 'react'
import { api } from '../api'
import { useSubmit } from '../hooks/useSubmit'
import { PROPOSAL_KIND_LABELS } from '../lib/labels'
import type { Proposal } from '../types'
import { CheckIcon } from './icons'
import './ProposalBox.css'

const OUTCOME: Record<Exclude<Proposal['status'], 'pending'>, string> = {
  approved: 'Approved',
  rejected: 'Not applied',
  failed: 'Could not be applied',
}

type Props = { proposal: Proposal; onDecided: (proposal: Proposal) => void }

/**
 * One change the assistant would like to make. "What will change" is the app's own
 * statement of the effect, worked out from the details, so it leads. The assistant's
 * wording and reasons sit below it as supporting text. Nothing happens until the owner
 * chooses.
 */
export function ProposalBox({ proposal, onDecided }: Props) {
  const { busy, error, run } = useSubmit()
  // Only a decision made here and now plays the confirmation; old ones just show it.
  const [justDecided, setJustDecided] = useState(false)

  const decide = (action: (id: number) => Promise<Proposal>) => () =>
    void run(async () => {
      const decided = await action(proposal.id)
      setJustDecided(true)
      onDecided(decided)
    })

  return (
    <article
      className={`proposal proposal-${proposal.status}${justDecided ? ' just-decided' : ''}`}
      aria-label={`Suggestion: ${proposal.change}`}
    >
      <p className="proposal-kind">Suggestion · {PROPOSAL_KIND_LABELS[proposal.kind]}</p>
      <h3>What will change</h3>
      <p className="proposal-change">{proposal.change}</p>
      <h3>Why the assistant suggests it</h3>
      <p className="proposal-why">
        {proposal.summary} {proposal.rationale}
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
          <strong>
            {proposal.status === 'approved' && <CheckIcon />}
            {OUTCOME[proposal.status]}.
          </strong>{' '}
          <span>{proposal.result ?? (proposal.status === 'rejected' ? 'Nothing was changed.' : '')}</span>
        </p>
      )}
    </article>
  )
}
