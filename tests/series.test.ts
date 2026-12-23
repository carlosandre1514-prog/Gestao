import { describe, expect, it } from 'vitest'
import { buildInstallments, missingOccurrences, monthlyWeight, occurrenceId, ruleMonths, splitAmount } from '../src/lib/series'
import { sum } from '../src/lib/finance'
import { card, rule, tx } from './helpers'

describe('parcelas', () => {
  it('não perde nem inventa centavos', () => {
    expect(splitAmount(100, 3)).toEqual([33.34, 33.33, 33.33])
    for (const [v, n] of [[1999.99, 12], [0.05, 3], [49.9, 7], [1234.56, 48]] as const) expect(sum(splitAmount(v, n).map(amount => ({ amount })))).toBe(v)
  })
  const { id: _i, profile_id: _p, created_at: _c, ...base } = tx({ amount: 1000, method: 'credit', card_id: 'c1', invoice_month: '2027-01', occurred_on: '2026-12-31', occurred_time: '10:00', receipt_path: 'foto' })
  it('cada parcela cai no mês e na fatura certos, e a foto fica só na primeira', () => {
    const p = buildInstallments(base, { count: 3, mode: 'total' }, 's1')
    expect(p.map(x => x.occurred_on)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
    expect(p.map(x => x.invoice_month)).toEqual(['2027-01', '2027-02', '2027-03'])
    expect(p.map(x => x.installment)).toEqual([{ n: 1, of: 3 }, { n: 2, of: 3 }, { n: 3, of: 3 }])
    expect(p.map(x => x.receipt_path)).toEqual(['foto', null, null])
    expect(p.every(x => x.is_paid === false && x.series_id === 's1')).toBe(true)
  })
  it('aceita compra que já estava em andamento', () => {
    const p = buildInstallments(base, { count: 10, mode: 'each', from: 8 }, 's1')
    expect(p.map(x => x.installment!.n)).toEqual([8, 9, 10])
    expect(p.map(x => x.amount)).toEqual([1000, 1000, 1000])
  })
})

describe('contas fixas', () => {
  it('lança os meses que faltam, no último dia quando o mês é curto', () => {
    const made = missingOccurrences(rule({ day: 31, start: '2026-12' }), [], new Set(), '2027-02')
    expect(made.map(t => t.occurred_on)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
    expect(made.every(t => !t.is_paid && t.is_fixed)).toBe(true)
  })
  it('rodar de novo não duplica, e o que foi apagado não volta', () => {
    const r = rule()
    const first = missingOccurrences(r, [], new Set(), '2026-12')
    expect(first).toHaveLength(3)
    expect(missingOccurrences(r, first, new Set(), '2026-12')).toHaveLength(0)
    expect(missingOccurrences(r, first.slice(0, 2), new Set([occurrenceId('r1', '2026-12')]), '2026-12')).toHaveLength(0)
  })
  it('pula o mês em que a pessoa já tinha lançado a mesma conta à mão', () => {
    const mine = tx({ description: 'ALUGUEL ', is_fixed: true, occurred_on: '2026-11-07' })
    expect(missingOccurrences(rule(), [mine], new Set(), '2026-12').map(t => t.recurrence_month)).toEqual(['2026-10', '2026-12'])
  })
  it('duas contas com o mesmo nome (a escola de dois filhos) são lançadas as duas', () => {
    const first = missingOccurrences(rule({ description: 'Escola' }), [], new Set(), '2026-12')
    expect(missingOccurrences(rule({ id: 'r2', description: 'Escola', day: 8 }), first, new Set(), '2026-12')).toHaveLength(3)
  })
  it('respeita o fim, o intervalo e o débito automático', () => {
    expect(ruleMonths(rule({ end: '2026-11' }), '2027-06')).toEqual(['2026-10', '2026-11'])
    expect(ruleMonths(rule({ every: 12 }), '2028-12')).toEqual(['2026-10', '2027-10', '2028-10'])
    expect(missingOccurrences(rule({ auto_paid: true }), [], new Set(), '2026-10')[0].is_paid).toBe(true)
    expect(monthlyWeight(rule({ amount: 1200, every: 12 }))).toBe(100)
  })
  it('conta fixa no cartão entra na fatura certa e não paga', () => {
    const [t] = missingOccurrences(rule({ card_id: 'c1', method: 'credit', auto_paid: true, day: 20, start: '2026-12' }), [], new Set(), '2026-12', card())
    expect(t).toMatchObject({ invoice_month: '2027-01', is_paid: false, card_id: 'c1' })
  })
  it('a data de alteração vem da regra: uma edição feita em outro aparelho sempre vence', () => {
    const [t] = missingOccurrences(rule({ updated_at: '2026-10-02T00:00:00.000Z' }), [], new Set(), '2026-10')
    expect(t.updated_at).toBe('2026-10-02T00:00:00.000Z')
  })
})
