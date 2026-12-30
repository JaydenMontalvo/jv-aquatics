import type { Step } from '../lib/gettingStarted'
import { allDone, nextStep } from '../lib/gettingStarted'
import './GettingStarted.css'
import { CheckIcon } from './icons'
import { Link } from './Link'

type Props = { steps: Step[]; onDismiss: () => void }

/**
 * The first-run checklist. Each step ticks itself off from what the shop already holds,
 * the next one to do carries the button, and once all four are done it shrinks to a line.
 */
export function GettingStarted({ steps, onDismiss }: Props) {
  const next = nextStep(steps)
  const doneCount = steps.filter((step) => step.done).length

  if (allDone(steps)) {
    return (
      <p className="getting-started-done">
        <CheckIcon />
        <span>You are all set up. Everything on the getting started list is done.</span>
        <button type="button" className="link-button" onClick={onDismiss}>
          Hide this
        </button>
      </p>
    )
  }

  return (
    <section className="getting-started" aria-labelledby="getting-started-title">
      <div className="getting-started-head">
        <div>
          <h2 id="getting-started-title">Getting started</h2>
          <p>
            {doneCount} of {steps.length} done. Do these in order and the app has what it needs to help.
          </p>
        </div>
        <button type="button" className="link-button quiet" onClick={onDismiss}>
          Hide this list
        </button>
      </div>
      <ol>
        {steps.map((step, index) => (
          <li key={step.id} className={step.done ? 'done' : step === next ? 'next' : undefined}>
            <span className="getting-started-mark" aria-hidden="true">
              {step.done ? <CheckIcon /> : index + 1}
            </span>
            <div>
              <p className="getting-started-title">
                {step.title}
                {step.done && <span className="visually-hidden"> (done)</span>}
              </p>
              <p className="getting-started-detail">{step.detail}</p>
            </div>
            {step === next && (
              <Link to={step.action.to} query={step.action.query} className="button primary">
                {step.action.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
