import { describe, expect, it } from 'vitest'
import { bestBuyDay, canClose, currentInvoice, dateInInvoice, invoiceClosing, invoiceDue, invoiceMonthFor, invoiceOf, invoicePaidOn, openInvoices, usedLimit } from '../src/lib/cards'
import { card, tx } from './helpers'

describe('fatura do cartão', () => {
  it('fecha dia 3 e vence dia 10: a compra do dia do fechamento vai para a próxima', () => {
    const c = card({ closing_day: 3, due_day: 10 })
    expect(invoiceMonthFor('2026-12-02', c)).toBe('2026-12')
    expect(invoiceMonthFor('2026-12-03', c)).toBe('2027-01')
    expect(invoiceMonthFor('2026-12-31', c)).toBe('2027-01')
    expect(invoiceClosing(c, '2027-01')).toBe('2027-01-03')
    expect(invoiceDue(c, '2027-01')).toBe('2027-01-10')
  })
  it('fecha dia 25 e vence dia 5: vence no mês seguinte ao fechamento', () => {
    const c = card({ closing_day: 25, due_day: 5 })
    expect(invoiceMonthFor('2026-12-24', c)).toBe('2027-01')
    expect(invoiceMonthFor('2026-12-25', c)).toBe('2027-02')
    expect(invoiceClosing(c, '2027-01')).toBe('2026-12-25')
    expect(invoiceDue(c, '2027-01')).toBe('2027-01-05')
  })
  it('fechamento dia 31 em meses curtos', () => {
    const c = card({ closing_day: 31, due_day: 8 })
    expect(invoiceMonthFor('2027-02-27', c)).toBe('2027-03')
    expect(invoiceMonthFor('2027-02-28', c)).toBe('2027-04')
    expect(invoiceClosing(c, '2027-03')).toBe('2027-02-28')
  })
  it('parcela da fatura do banco conta no mês dela, não no mês da compra', () => {
    const c = card({ closing_day: 3, due_day: 10 })
    expect(dateInInvoice('2026-12-02', c, '2026-12')).toBe('2026-12-02') // compra do próprio ciclo fica como está
    expect(dateInInvoice('2026-10-05', c, '2027-01')).toBe('2026-12-05')
    expect(dateInInvoice('2026-08-31', c, '2026-12')).toBe('2026-11-30')
    for (const m of ['2026-12', '2027-01', '2027-06']) expect(invoiceMonthFor(dateInInvoice('2026-10-15', c, m), c)).toBe(m)
  })
  it('status, estorno e limite usado', () => {
    const c = card()
    const t = (o: object) => tx({ card_id: 'c1', method: 'credit', is_paid: false, ...o })
    const items = [
      t({ amount: 200, invoice_month: '2026-12' }), t({ amount: 100, invoice_month: '2027-01' }),
      t({ kind: 'income', amount: 30, invoice_month: '2027-01' }), t({ amount: 100, invoice_month: '2027-02' }),
      t({ amount: 999, invoice_month: '2026-11', is_paid: true }),
    ]
    expect(invoiceOf(c, items, '2027-01', '2026-12-23')).toMatchObject({ total: 70, open: 70, status: 'aberta' })
    expect(invoiceOf(c, items, '2027-02', '2026-12-23').status).toBe('futura')
    expect(invoiceOf(c, items, '2026-11', '2026-12-23')).toMatchObject({ status: 'paga', open: 0, total: 999 })
    expect(invoiceOf(c, items, '2026-12', '2026-12-05').status).toBe('fechada')
    expect(invoiceOf(c, items, '2026-12', '2026-12-10').status).toBe('fechada')
    expect(invoiceOf(c, items, '2026-12', '2026-12-11').status).toBe('vencida')
    expect(invoiceOf(c, items, '2027-05', '2026-12-11').status).toBe('vazia')
    expect(usedLimit(c, items, '2026-12-23')).toBe(370)
    expect(openInvoices([c], items, '2026-12-23').map(i => [i.month, i.due, i.open])).toEqual([['2026-12', '2026-12-10', 200], ['2027-01', '2027-01-10', 70], ['2027-02', '2027-02-10', 100]])
    expect(currentInvoice(c, items, '2026-12-23').month).toBe('2026-12') // a vencida aparece antes da atual
  })
  it('fatura só com estorno pode ser encerrada depois que fecha; com valor a pagar, sempre', () => {
    const t = (o: object) => tx({ card_id: 'c1', method: 'credit', is_paid: false, invoice_month: '2026-12', ...o }), at = (items: ReturnType<typeof tx>[], day: string) => canClose(invoiceOf(card(), items, '2026-12', day), day)
    const refund = [t({ kind: 'income', amount: 30 })]
    expect([at(refund, '2026-12-02'), at(refund, '2026-12-03'), at([t({ amount: 5 })], '2026-11-20'), at([t({ is_paid: true })], '2026-12-20'), at([], '2026-12-20')]).toEqual([false, true, true, false, false])
  })
  it('fatura importada como paga antes do vencimento: o dinheiro já saiu', () => {
    expect([invoicePaidOn(card(), '2026-12', '2026-12-23'), invoicePaidOn(card(), '2027-01', '2026-12-23')]).toEqual(['2026-12-10', '2026-12-23'])
  })
  it('assinatura dos próximos meses ainda não ocupa o limite; parcela ocupa', () => {
    const t = (o: object) => tx({ card_id: 'c1', method: 'credit', is_paid: false, ...o })
    const items = [t({ amount: 50, recurrence_id: 'r1', occurred_on: '2026-12-10' }), t({ amount: 50, recurrence_id: 'r1', occurred_on: '2027-01-10' }), t({ amount: 100, installment: { n: 2, of: 2 }, series_id: 's', occurred_on: '2027-01-15' })]
    expect(usedLimit(card(), items, '2026-12-23')).toBe(150)
  })
  it('melhor dia de compra é o próximo fechamento', () => { expect(bestBuyDay(card(), '2026-12-23')).toBe('2027-01-03'); expect(bestBuyDay(card(), '2026-12-02')).toBe('2026-12-03') })
})
