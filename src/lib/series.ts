import type { Card, Recurrence, Transaction, TransactionInput } from '../types'
import { addMonths, cents, dayIn, normText, shiftMonth } from './finance'
import { invoiceMonthFor } from './cards'

/* ───────────── Compras parceladas ───────────── */
/** Divide em parcelas sem perder centavos: o que sobra vai para a primeira (100 ÷ 3 = 33,34 + 33,33 + 33,33). */
export function splitAmount(total: number, n: number) {
  const c = cents(total), base = Math.floor(c / n), rest = c - base * n
  return Array.from({ length: n }, (_, i) => (base + (i === 0 ? rest : 0)) / 100)
}

export interface InstallmentPlan {
  count: number
  /** O valor informado é o da compra inteira ou o de cada parcela? */
  mode: 'total' | 'each'
  /** Primeira parcela a lançar (para compras que já estavam em andamento). A data informada é a dela. */
  from?: number
}

export function buildInstallments(input: TransactionInput, plan: InstallmentPlan, seriesId: string): TransactionInput[] {
  const { count, mode, from = 1 } = plan
  const values = mode === 'total' ? splitAmount(input.amount, count) : Array.from({ length: count }, () => input.amount)
  return values.slice(from - 1).map((amount, i) => ({
    ...input, amount,
    occurred_on: addMonths(input.occurred_on, i),
    occurred_time: i === 0 ? input.occurred_time : null,
    invoice_month: input.card_id && input.invoice_month ? shiftMonth(input.invoice_month, i) : null,
    is_paid: input.card_id ? false : i === 0 ? input.is_paid : false,
    paid_on: input.card_id || i > 0 ? null : input.paid_on ?? null,
    is_fixed: false,
    // a foto do comprovante fica só na primeira parcela
    receipt_path: i === 0 ? input.receipt_path : null,
    receipt: i === 0 ? input.receipt : null,
    series_id: seriesId, installment: { n: from + i, of: count },
  }))
}

/* ───────────── Contas fixas ───────────── */
export const occurrenceId = (ruleId: string, ym: string) => `${ruleId}:${ym}`

/** Lançamento de um mês, criado a partir da regra. O id é sempre o mesmo: dois aparelhos não duplicam. */
export function occurrenceOf(rule: Recurrence, ym: string, card?: Card): Transaction {
  const occurred_on = dayIn(ym, rule.day)
  return {
    id: occurrenceId(rule.id, ym), profile_id: rule.profile_id, kind: rule.kind, description: rule.description, amount: rule.amount,
    category: rule.category, occurred_on, occurred_time: null, method: rule.method, is_fixed: true,
    is_paid: rule.card_id ? false : rule.auto_paid, merchant: rule.merchant, receipt_path: null, receipt: null, source: 'manual',
    card_id: rule.card_id, invoice_month: card ? invoiceMonthFor(occurred_on, card) : null,
    recurrence_id: rule.id, recurrence_month: ym,
    // data da REGRA, não de agora: assim uma edição feita em outro aparelho sempre vence ao juntar backups
    created_at: rule.created_at, updated_at: rule.updated_at ?? rule.created_at,
  }
}

export function ruleMonths(rule: Recurrence, upTo: string) {
  const out: string[] = []
  const last = rule.end && rule.end < upTo ? rule.end : upTo
  for (let m = rule.start; m <= last && out.length < 600; m = shiftMonth(m, Math.max(1, rule.every))) out.push(m)
  return out
}

/**
 * Lançamentos que ainda faltam criar até o mês `upTo`. Pula o que já existe, o que a pessoa apagou
 * e os meses em que ela já tinha lançado a mesma conta à mão. Outra conta fixa com o mesmo nome
 * (a escola de dois filhos) é outra conta: não conta como repetida.
 */
export function missingOccurrences(rule: Recurrence, existing: Transaction[], deleted: Set<string>, upTo: string, card?: Card) {
  const ids = new Set(existing.map(t => t.id)), name = normText(rule.description)
  const same = new Set(existing
    .filter(t => t.recurrence_id === rule.id || (!t.recurrence_id && t.is_fixed && t.kind === rule.kind && normText(t.description) === name))
    .map(t => t.recurrence_month ?? t.occurred_on.slice(0, 7)))
  return ruleMonths(rule, upTo)
    .filter(m => !ids.has(occurrenceId(rule.id, m)) && !deleted.has(occurrenceId(rule.id, m)) && !same.has(m))
    .map(m => occurrenceOf(rule, m, card))
}

export const EVERY_LABEL: Record<number, string> = { 1: 'Todo mês', 2: 'A cada 2 meses', 3: 'A cada 3 meses', 6: 'A cada 6 meses', 12: 'Todo ano' }
/** Quanto a conta pesa por mês, em média (anual ÷ 12). */
export const monthlyWeight = (r: Recurrence) => cents(r.amount) / Math.max(1, r.every) / 100
