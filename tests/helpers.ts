import type { Card, Recurrence, Transaction } from '../src/types'

let n = 0
export const tx = (o: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`, profile_id: 'p1', kind: 'expense', description: 'Compra', amount: 10, category: 'Outros', occurred_on: '2026-12-10', occurred_time: null,
  method: 'debit', is_fixed: false, is_paid: true, merchant: null, receipt_path: null, receipt: null, source: 'manual', created_at: '2026-12-01T10:00:00.000Z', ...o,
})
export const card = (o: Partial<Card> = {}): Card => ({ id: 'c1', profile_id: 'p1', name: 'Roxinho', color: '#7b5cd6', limit: 3000, closing_day: 3, due_day: 10, created_at: '2026-01-01T00:00:00.000Z', ...o })
export const rule = (o: Partial<Recurrence> = {}): Recurrence => ({
  id: 'r1', profile_id: 'p1', kind: 'expense', description: 'Aluguel', amount: 1200, category: 'Moradia', method: 'pix', merchant: null, card_id: null,
  day: 5, every: 1, start: '2026-10', end: null, auto_paid: false, created_at: '2026-10-01T00:00:00.000Z', ...o,
})
