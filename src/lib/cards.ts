import type { Card, Transaction } from '../types'
import { addDays, addMonths, cents, dayIn, shiftMonth } from './finance'

type Cycle = Pick<Card, 'closing_day' | 'due_day'>

/**
 * Mês da fatura (o mês em que ela VENCE) para uma compra feita nesta data.
 * A compra feita no próprio dia do fechamento já entra na fatura seguinte.
 */
export function invoiceMonthFor(date: string, card: Cycle) {
  const ym = date.slice(0, 7)
  const closes = date < dayIn(ym, card.closing_day) ? ym : shiftMonth(ym, 1)
  return card.due_day > card.closing_day ? closes : shiftMonth(closes, 1)
}
export const invoiceDue = (card: Cycle, invoice: string) => dayIn(invoice, card.due_day)
export const invoiceClosing = (card: Cycle, invoice: string) => dayIn(card.due_day > card.closing_day ? invoice : shiftMonth(invoice, -1), card.closing_day)
/** Na fatura do banco, a parcela 3/10 traz a data da compra original: aqui ela passa a contar no mês da própria parcela. */
export function dateInInvoice(date: string, card: Cycle, invoice: string) {
  let d = date
  for (let i = 1; i < 240 && invoiceMonthFor(d, card) < invoice; i++) d = addMonths(date, i)
  return d
}
/** Fatura que está recebendo compras hoje. */
export const openInvoice = (card: Cycle, today: string) => invoiceMonthFor(today, card)

export type InvoiceStatus = 'aberta' | 'fechada' | 'vencida' | 'paga' | 'futura' | 'vazia'
export interface Invoice {
  month: string
  items: Transaction[]
  /** Compras menos estornos. */
  total: number
  /** Quanto ainda falta pagar. */
  open: number
  due: string
  closing: string
  status: InvoiceStatus
}

const signed = (t: Transaction) => (t.kind === 'expense' ? 1 : -1) * cents(t.amount)

export function invoiceOf(card: Card, items: Transaction[], month: string, today: string): Invoice {
  const list = items.filter(t => t.card_id === card.id && t.invoice_month === month)
  const total = list.reduce((s, t) => s + signed(t), 0) / 100
  const open = list.filter(t => !t.is_paid).reduce((s, t) => s + signed(t), 0) / 100
  const due = invoiceDue(card, month), closing = invoiceClosing(card, month)
  const status: InvoiceStatus = list.length === 0 ? 'vazia'
    : list.every(t => t.is_paid) ? 'paga'
    : today > due && open > 0 ? 'vencida'
    : today >= closing ? 'fechada'
    : month === openInvoice(card, today) ? 'aberta' : 'futura'
  return { month, items: list, total, open, due, closing, status }
}

export const invoiceMonths = (card: Card, items: Transaction[]) =>
  [...new Set(items.filter(t => t.card_id === card.id && t.invoice_month).map(t => t.invoice_month!))].sort()

/** Faturas com valor a pagar, para o extrato reconhecer o pagamento delas. */
export interface OpenInvoice { card: Card; month: string; due: string; open: number }
export const openInvoices = (cards: Card[], items: Transaction[], today: string): OpenInvoice[] =>
  cards.flatMap(card => invoiceMonths(card, items).map(m => invoiceOf(card, items, m, today)).filter(i => i.open > 0).map(i => ({ card, month: i.month, due: i.due, open: i.open })))

/** Limite comprometido: o que ainda não foi pago, inclusive parcelas futuras. A assinatura do mês que vem ainda não foi cobrada: não ocupa limite. */
export const usedLimit = (card: Card, items: Transaction[], today: string) =>
  Math.max(0, items.filter(t => t.card_id === card.id && !t.is_paid && !(t.recurrence_id && t.occurred_on > today)).reduce((s, t) => s + signed(t), 0) / 100)

/** Dá para encerrar? Com valor a pagar, sempre; só com estornos (crédito ou zero), depois que fecha. Sem isso ela ficaria "vencida" para sempre. */
export const canClose = (i: Invoice, today: string) => i.status !== 'vazia' && i.status !== 'paga' && (i.open > 0 || today >= i.closing)
/** Fatura importada como já paga: o dinheiro saiu no vencimento ou hoje, se foi paga adiantada. */
export const invoicePaidOn = (card: Cycle, invoice: string, today: string) => { const due = invoiceDue(card, invoice); return due < today ? due : today }

/** Fatura que a pessoa precisa olhar agora: a mais antiga em aberto que já fechou; senão, a atual. */
export function currentInvoice(card: Card, items: Transaction[], today: string): Invoice {
  const pending = invoiceMonths(card, items).map(m => invoiceOf(card, items, m, today)).find(i => i.status === 'vencida' || i.status === 'fechada')
  return pending ?? invoiceOf(card, items, openInvoice(card, today), today)
}

/** Melhor dia para comprar: o do fechamento, quando a compra já vai para a fatura seguinte. */
export const bestBuyDay = (card: Cycle, today: string) => {
  const c = dayIn(today.slice(0, 7), card.closing_day)
  return c >= today ? c : dayIn(shiftMonth(today.slice(0, 7), 1), card.closing_day)
}
export const daysUntil = (from: string, to: string) => { let n = 0; for (let d = from; d < to; d = addDays(d, 1)) n++; return n }

export const INVOICE_LABEL: Record<InvoiceStatus, string> = { aberta: 'Aberta', fechada: 'Fechada, a pagar', vencida: 'Vencida', paga: 'Paga', futura: 'Futura', vazia: 'Sem compras' }
