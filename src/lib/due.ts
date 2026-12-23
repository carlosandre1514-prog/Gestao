import type { Card, Transaction } from '../types'
import { addDays, daysBetween } from './finance'
import { invoiceMonths, invoiceOf, type Invoice } from './cards'

export interface DueItem {
  key: string
  title: string
  date: string
  amount: number
  /** Dias até vencer (negativo = atrasada). */
  days: number
  tx?: Transaction
  card?: Card
  invoice?: Invoice
}

/** Contas em aberto e faturas que vencem nos próximos dias, com as atrasadas primeiro. */
export function upcomingBills(items: Transaction[], cards: Card[], today: string, horizon = 15): DueItem[] {
  const limit = addDays(today, horizon)
  const bills: DueItem[] = items
    .filter(t => t.kind === 'expense' && !t.is_paid && !t.card_id && t.occurred_on <= limit)
    .map(t => ({ key: t.id, title: t.description, date: t.occurred_on, amount: Number(t.amount), days: daysBetween(today, t.occurred_on), tx: t }))
  for (const card of cards) for (const m of invoiceMonths(card, items)) {
    const invoice = invoiceOf(card, items, m, today)
    if (invoice.open > 0 && invoice.due <= limit) bills.push({ key: `${card.id}:${m}`, title: `Fatura ${card.name}`, date: invoice.due, amount: invoice.open, days: daysBetween(today, invoice.due), card, invoice })
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)
}

export const dueLabel = (days: number) => (days < -1 ? `Atrasada há ${-days} dias` : days === -1 ? 'Venceu ontem' : days === 0 ? 'Vence hoje' : days === 1 ? 'Vence amanhã' : `Vence em ${days} dias`)
