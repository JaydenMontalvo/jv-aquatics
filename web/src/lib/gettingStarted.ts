// The first-run checklist on Home. Whether a step is done is worked out from what the
// shop already holds; nothing extra is stored on the server.

export type ShopFacts = {
  plants: number
  sales: number
  etsyConnected: boolean
  etsySales: number
  conversations: number
}

export type Step = {
  id: 'plants' | 'sales' | 'etsy' | 'assistant'
  title: string
  detail: string
  done: boolean
  action: { label: string; to: string; query?: Record<string, string> }
}

export function gettingStartedSteps(facts: ShopFacts): Step[] {
  return [
    {
      id: 'plants',
      title: 'Add your plants',
      detail: 'Type them in one at a time, or import your stock list from a spreadsheet.',
      done: facts.plants > 0,
      action: { label: 'Add plants', to: '/plants' },
    },
    {
      id: 'sales',
      title: 'Bring in past sales',
      detail: 'Import the sales you have noted down so your history starts complete.',
      done: facts.sales > 0,
      action: { label: 'Import past sales', to: '/import' },
    },
    {
      id: 'etsy',
      title: 'Connect Etsy or import an Etsy file',
      detail: 'So Etsy orders come out of stock without typing them in.',
      done: facts.etsyConnected || facts.etsySales > 0,
      action: { label: 'Import an Etsy file', to: '/import' },
    },
    {
      id: 'assistant',
      title: 'Ask the assistant a question',
      detail: 'Try "What am I about to run out of?"',
      done: facts.conversations > 0,
      action: { label: 'Ask a question', to: '/assistant' },
    },
  ]
}

/** The step to nudge towards: the first one not done yet. */
export function nextStep(steps: Step[]): Step | undefined {
  return steps.find((step) => !step.done)
}

export function allDone(steps: Step[]): boolean {
  return steps.every((step) => step.done)
}
