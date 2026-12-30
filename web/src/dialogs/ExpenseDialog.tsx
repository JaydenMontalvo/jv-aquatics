import { useState } from 'react'
import { api } from '../api'
import { FormDialog } from '../components/Dialog'
import { Field, FieldRow } from '../components/Field'
import { isValidDateString, todayString } from '../lib/dates'
import { parseMoney } from '../lib/money'
import type { Expense } from '../types'

const USUAL_CATEGORIES = [
  'Shipping supplies',
  'Etsy fees',
  'Fertiliser',
  'Equipment',
  'Electricity',
  'Plants bought in',
]

type Props = { knownCategories: string[]; onSaved: (expense: Expense) => void; onClose: () => void }

export function ExpenseDialog({ knownCategories, onSaved, onClose }: Props) {
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayString())
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'category' | 'amount' | 'date', string>>>({})
  const categories = [...new Set([...knownCategories, ...USUAL_CATEGORIES])].sort()

  const submit = async () => {
    const cents = parseMoney(amount)
    const found: typeof errors = {}
    if (category.trim() === '') found.category = 'Say what it was for, such as Shipping supplies.'
    if (cents === null || cents === 0) found.amount = 'Enter an amount like 4.50.'
    if (!isValidDateString(date)) found.date = 'Choose the day it was paid.'
    setErrors(found)
    if (Object.keys(found).length > 0 || cents === null) return
    onSaved(
      await api.expenses.create({
        category: category.trim(),
        amount_cents: cents,
        spent_on: date,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    )
  }

  return (
    <FormDialog title="Add an expense" submitLabel="Add expense" onSubmit={submit} onClose={onClose}>
      <Field label="What it was for" error={errors.category}>
        {(control) => (
          <>
            <input
              {...control}
              list="expense-categories"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            />
            <datalist id="expense-categories">
              {categories.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <FieldRow>
        <Field label="Amount" error={errors.amount}>
          {(control) => (
            <input
              {...control}
              className="number"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
        <Field label="Date paid" error={errors.date}>
          {(control) => (
            <input {...control} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          )}
        </Field>
      </FieldRow>
      <Field label="Note (optional)">
        {(control) => <input {...control} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </FormDialog>
  )
}
