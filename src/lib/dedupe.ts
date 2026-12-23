import type { Transaction } from '../types'
import type { ImportRow } from './importers'
import type { OpenInvoice } from './cards'
import { cents, daysBetween, normText } from './finance'

export interface RowMatch {
  /**
   * same    = já foi importado antes (mesmo lançamento do extrato)
   * similar = parece um lançamento que você já tinha (foto ou digitado)
   * settle  = é o pagamento de uma conta que estava em aberto: em vez de criar outra, marca como paga
   * invoice = é o pagamento de uma fatura de cartão que está no app: marca a fatura como paga
   */
  type: 'same' | 'similar' | 'settle' | 'invoice'
  id: string
  label: string
  date: string
  invoice?: OpenInvoice
}

/**
 * Compara as linhas do extrato com o que já existe e desmarca o que seria repetido.
 * Cada lançamento existente "gasta" só uma linha: duas passagens de ônibus iguais no mesmo dia continuam sendo duas.
 */
export function matchRows(rows: ImportRow[], existing: Transaction[], opts: { cardId?: string | null; invoiceMonth?: string | null; invoices?: OpenInvoice[] } = {}): ImportRow[] {
  const used = new Set<string>()
  const byAmount = new Map<string, Transaction[]>()
  for (const t of existing) {
    const k = `${t.kind}:${cents(t.amount)}`
    byAmount.set(k, [...(byAmount.get(k) ?? []), t])
  }
  const candidates = (r: ImportRow) => (byAmount.get(`${r.kind}:${cents(r.amount)}`) ?? []).filter(t => !used.has(t.id))
  const mark = (r: ImportRow, t: Transaction, type: RowMatch['type']): ImportRow => {
    used.add(t.id)
    return { ...r, selected: type === 'settle' ? r.selected : false, match: { type, id: t.id, label: t.merchant || t.description, date: t.occurred_on } }
  }

  const sameInvoice = (t: Transaction) => !!opts.cardId && t.card_id === opts.cardId && t.invoice_month === opts.invoiceMonth

  // 1ª passada: repetição certa — mesmo identificador do banco, ou mesmo dia (ou fatura), valor e descrição
  const first = rows.map(r => {
    const c = candidates(r)
    const hit = (r.ref && c.find(t => t.import_ref === r.ref))
      || c.find(t => t.source === 'import' && (t.occurred_on === r.occurred_on || sameInvoice(t)) && normText(t.description) === normText(r.description) && !(r.ref && t.import_ref))
    return hit ? mark(r, hit, 'same') : r
  })

  // 2ª passada: mesmo valor em data próxima, vindo de foto, digitado ou conta fixa
  return first.map(r => {
    if (r.match) return r
    // o pagamento da fatura é reconhecido pelo valor exato, perto do vencimento
    const bill = r.cardBill && opts.invoices?.find(i => !used.has(`${i.card.id}:${i.month}`) && cents(i.open) === cents(r.amount) && Math.abs(daysBetween(i.due, r.occurred_on)) <= 20)
    if (bill) {
      const id = `${bill.card.id}:${bill.month}`
      used.add(id)
      return { ...r, selected: true, note: undefined, match: { type: 'invoice', id, label: `fatura ${bill.card.name}`, date: bill.due, invoice: bill } }
    }
    const near = candidates(r).filter(t => {
      if (t.source === 'import') return false
      // na fatura, a parcela traz a data da compra original: vale o mês da fatura, não o dia
      if (sameInvoice(t)) return true
      // a mesma assinatura em dois cartões são duas compras
      if (opts.cardId && t.card_id && t.card_id !== opts.cardId) return false
      if ((r.method === 'credit') !== (t.method === 'credit')) return false
      return Math.abs(daysBetween(t.occurred_on, r.occurred_on)) <= (t.is_paid ? 3 : 7)
    }).sort((a, b) => Math.abs(daysBetween(a.occurred_on, r.occurred_on)) - Math.abs(daysBetween(b.occurred_on, r.occurred_on)))
    if (!near.length) return r
    // na fatura nada é quitado: quem paga as compras é a fatura inteira
    return mark(r, near[0], near[0].is_paid || near[0].card_id || opts.cardId ? 'similar' : 'settle')
  })
}
