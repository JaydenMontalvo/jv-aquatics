import { describe, expect, it } from 'vitest'
import type { Toast } from './toasts'
import { lifetimeOf, toastReducer } from './toasts'

const show = (toasts: Toast[], id: number, text: string, tone: Toast['tone'] = 'done') =>
  toastReducer(toasts, { type: 'show', id, tone, text })

describe('toastReducer', () => {
  it('adds toasts in order', () => {
    const toasts = show(show([], 1, 'Sale logged'), 2, 'Stock updated')
    expect(toasts.map((toast) => toast.text)).toEqual(['Sale logged', 'Stock updated'])
    expect(toasts.every((toast) => !toast.leaving)).toBe(true)
  })

  it('replaces a repeat of the same message', () => {
    const toasts = show(show([], 1, 'Sale logged'), 2, 'Sale logged')
    expect(toasts).toHaveLength(1)
    expect(toasts[0]?.id).toBe(2)
  })

  it('marks a toast as leaving, then removes it', () => {
    let toasts = show([], 1, 'Sale logged')
    toasts = toastReducer(toasts, { type: 'leave', id: 1 })
    expect(toasts[0]?.leaving).toBe(true)
    expect(toastReducer(toasts, { type: 'remove', id: 1 })).toEqual([])
  })

  it('keeps at most three, dropping the oldest confirmation first', () => {
    let toasts: Toast[] = []
    for (let id = 1; id <= 4; id += 1) toasts = show(toasts, id, `Message ${id}`)
    expect(toasts.map((toast) => toast.id)).toEqual([2, 3, 4])
  })

  it('never drops a problem to make room', () => {
    let toasts = show([], 1, 'The import failed', 'problem')
    for (let id = 2; id <= 5; id += 1) toasts = show(toasts, id, `Message ${id}`)
    expect(toasts.map((toast) => toast.id)).toEqual([1, 4, 5])
  })
})

describe('lifetimeOf', () => {
  it('times out confirmations and keeps problems', () => {
    expect(lifetimeOf('done')).toBe(4000)
    expect(lifetimeOf('problem')).toBeNull()
  })
})
