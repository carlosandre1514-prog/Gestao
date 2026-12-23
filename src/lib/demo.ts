import type { Budget, Card, DigitalReceipt, Goal, PaymentMethod, Recurrence, Transaction } from '../types'
import type { DataStore } from './db'
import { addDays, dayIn, daysInMonth, round2, shiftMonth, sum } from './finance'
import { invoiceDue, invoiceMonthFor } from './cards'
import { occurrenceOf, ruleMonths } from './series'

/** Dados fictícios para conhecer o app: 8 meses de uma vida financeira comum, sempre relativos a hoje. */

/** Sorteio com semente fixa: a demonstração sai igual toda vez. */
function dice(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

type Shop = [merchant: string, description: string, category: string, method: PaymentMethod, min: number, max: number, everyDays: number]
const SHOPS: Shop[] = [
  ['Mercado Bom Preço', 'Compras da semana', 'Mercado', 'debit', 95, 210, 7],
  ['Padaria do Bairro', 'Café da manhã', 'Alimentação', 'pix', 9, 24, 4],
  ['Restaurante Sabor Caseiro', 'Almoço', 'Alimentação', 'credit', 26, 48, 5],
  ['Posto Avenida', 'Gasolina', 'Combustível', 'credit', 90, 150, 13],
  ['App de corrida', 'Corrida', 'Transporte', 'credit', 12, 34, 9],
  ['Farmácia Central', 'Remédios', 'Saúde', 'debit', 18, 85, 24],
  ['Cine Praça', 'Cinema', 'Lazer', 'credit', 38, 76, 19],
  ['Pizzaria da Esquina', 'Pizza', 'Lazer', 'pix', 58, 94, 15],
  ['Loja Mais Moda', 'Roupa', 'Vestuário', 'credit', 80, 190, 47],
]

export function demoData(today: string): Partial<Record<DataStore, { id: string }[]>> {
  const rnd = dice(20260), pid = 'demo', at = `${shiftMonth(today.slice(0, 7), -8)}-01T12:00:00.000Z`
  const now = today.slice(0, 7), first = shiftMonth(now, -7)
  const card: Card = { id: 'demo-card', profile_id: pid, name: 'Cartão principal', color: '#7b5cd6', limit: 4500, closing_day: 28, due_day: 7, created_at: at }
  const row = (o: Partial<Transaction> & Pick<Transaction, 'id' | 'description' | 'amount' | 'category' | 'occurred_on'>): Transaction => {
    const onCard = o.method === 'credit' && o.kind !== 'income'
    const invoice_month = onCard ? o.invoice_month ?? invoiceMonthFor(o.occurred_on, card) : null
    const due = invoice_month ? invoiceDue(card, invoice_month) : null
    return {
      profile_id: pid, kind: 'expense', occurred_time: null, method: 'pix', is_fixed: false, merchant: null, receipt_path: null, receipt: null, source: 'manual', created_at: at,
      ...o, card_id: onCard ? card.id : null, invoice_month,
      is_paid: due ? due < today : o.is_paid ?? o.occurred_on <= today, paid_on: due && due < today ? due : null,
    }
  }
  const rule = (id: string, description: string, amount: number, category: string, day: number, o: Partial<Recurrence> = {}): Recurrence => ({
    id: `demo-${id}`, profile_id: pid, kind: 'expense', description, amount, category, method: 'pix', merchant: null, card_id: null, day, every: 1, start: first, end: null, auto_paid: false, created_at: at, ...o,
  })
  const onCard = { method: 'credit' as const, card_id: card.id }
  const recurrences = [
    rule('salario', 'Salário', 4200, 'Salário', 5, { kind: 'income', auto_paid: true }),
    rule('aluguel', 'Aluguel', 1150, 'Moradia', 10), rule('luz', 'Conta de luz', 148.3, 'Contas', 18), rule('internet', 'Internet', 99.9, 'Contas', 15, { method: 'debit', auto_paid: true }),
    rule('academia', 'Academia', 89.9, 'Saúde', 8, onCard), rule('filmes', 'Streaming de filmes', 39.9, 'Assinaturas', 12, onCard), rule('musica', 'Streaming de música', 21.9, 'Assinaturas', 20, onCard),
  ]
  const transactions: Transaction[] = []
  // contas fixas: meses passados quitados; neste mês, a que ainda vai vencer fica em aberto
  for (const r of recurrences) for (const m of ruleMonths(r, shiftMonth(now, 3))) {
    const o = occurrenceOf(r, m, r.card_id ? card : undefined)
    transactions.push({ ...row(o), is_fixed: true, is_paid: r.auto_paid || (r.card_id ? invoiceDue(card, o.invoice_month!) < today : o.occurred_on < today) })
  }
  // gastos do dia a dia
  for (const [i, [merchant, description, category, method, min, max, every]] of SHOPS.entries()) {
    for (let d = addDays(dayIn(first, 1), i), n = 0; d <= today; d = addDays(d, Math.max(1, Math.round(every * (0.7 + rnd() * 0.6)))), n++) {
      const time = `${String(8 + Math.floor(rnd() * 12)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`
      transactions.push(row({ id: `demo-${i}-${n}`, merchant, description, category, method, amount: round2(min + rnd() * (max - min)), occurred_on: d, occurred_time: time }))
    }
  }
  // renda extra em alguns meses e uma compra parcelada em andamento
  for (const [n, back] of [6, 4, 3, 1, 0].entries()) { const d = dayIn(shiftMonth(now, -back), 17); if (d <= today) transactions.push(row({ id: `demo-extra-${n}`, kind: 'income', description: 'Trabalho extra', merchant: 'Cliente', category: 'Freelance', amount: [650, 480, 820, 540, 700][n], occurred_on: d })) }
  const buy = dayIn(shiftMonth(now, -4), Math.min(14, daysInMonth(now)))
  for (let n = 1; n <= 10; n++) transactions.push({ ...row({ id: `demo-note-${n}`, description: 'Notebook', merchant: 'Loja Tech', category: 'Compras', method: 'credit', amount: 289.9, occurred_on: dayIn(shiftMonth(buy.slice(0, 7), n - 1), 14), invoice_month: shiftMonth(invoiceMonthFor(buy, card), n - 1) }), series_id: 'demo-note', installment: { n, of: 10 } })
  // um comprovante digital completo, como se tivesse vindo de uma foto
  const last = transactions.filter(t => t.category === 'Mercado').sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)).pop()
  if (last) {
    const items = [['ARROZ TIPO 1 5KG', 1, 26.9], ['FEIJÃO CARIOCA 1KG', 2, 8.49], ['CAFÉ TORRADO 500G', 1, 17.9], ['LEITE INTEGRAL 1L', 6, 4.79], ['DETERGENTE 500ML', 3, 2.39], ['BANANA PRATA KG', 1.35, 6.99]].map(([description, qty, unit_price]) => ({ description: String(description), qty: Number(qty), unit: Number(qty) % 1 ? 'KG' : 'UN', unit_price: Number(unit_price), total: round2(Number(qty) * Number(unit_price)) }))
    const total = sum(items.map(i => ({ amount: i.total })))
    const receipt: DigitalReceipt = { merchant: 'Mercado Bom Preço', legal_name: 'Comércio de Alimentos Exemplo Ltda', cnpj: '', address: 'Rua das Flores, 100', doc_type: 'Cupom Fiscal', doc_number: '000123', date: last.occurred_on, time: last.occurred_time ?? '', items, subtotal: total, discount: 0, total, payment_method: 'debit', payment_detail: '', amount_paid: total, change: 0, access_key: '', raw_text: '' }
    Object.assign(last, { amount: total, receipt, source: 'receipt' })
  }
  const budgets: Budget[] = [['Alimentação', 420], ['Mercado', 700], ['Lazer', 260], ['Transporte', 120]].map(([category, amount]) => ({ id: `${pid}:${category}`, profile_id: pid, category: String(category), amount: Number(amount), created_at: at }))
  const goals: Goal[] = [
    { id: 'demo-reserva', profile_id: pid, name: 'Reserva de emergência', target: 10000, saved: 3600, deadline: null, created_at: at },
    { id: 'demo-viagem', profile_id: pid, name: 'Viagem de férias', target: 4500, saved: 1900, deadline: dayIn(shiftMonth(now, 7), 10), created_at: at },
  ]
  return {
    profiles: [{ id: pid, name: 'Exemplo', emoji: 'estrela', opening_balance: 1850, monthly_goal: 5000, demo: true, created_at: at, updated_at: at } as { id: string }],
    transactions, recurrences, cards: [card], budgets, goals,
  }
}
