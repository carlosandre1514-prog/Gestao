import { describe, expect, it } from 'vitest'
import { addMonths, balanceAt, byCategory, dayIn, isDate, last12Months, monthLabel, monthsBetween, monthsOfYear, parseAmount, parseDate, shiftMonth, totals } from '../src/lib/finance'
import { tx } from './helpers'

describe('dinheiro', () => {
  it('soma em centavos, sem resíduo de ponto flutuante', () => {
    const t = totals([tx({ kind: 'income', amount: 0.1 }), tx({ kind: 'income', amount: 0.2 }), tx({ amount: 0.3 })])
    expect(t.balance).toBe(0)
    expect(t.balance < 0).toBe(false)
  })
  it.each([
    ['1500', 1500], ['1500,50', 1500.5], ['1.500,50', 1500.5], ['1,500.50', 1500.5], ['-R$ 12,00', -12], ['R$ 1.234', 1234], ['(45,90)', -45.9], ['12,00-', -12], ['0,05', 0.05], ['\u221293,15', -93.15],
  ])('lê o valor %s', (raw, n) => expect(parseAmount(raw)).toBe(n))
  it.each(['', 'abc', '12,3,4', '1.2.3,x', '--'])('recusa o valor inválido "%s"', raw => expect(parseAmount(raw)).toBeNaN())
  it('saldo só conta o que já foi pago, na data em que o dinheiro saiu', () => {
    const items = [
      tx({ kind: 'income', amount: 1000, occurred_on: '2026-12-05' }),
      tx({ amount: 100, occurred_on: '2026-12-28' }), // paga, mas só cai no dia 28
      tx({ amount: 50, occurred_on: '2026-12-28', paid_on: '2026-12-09' }), // adiantada
      tx({ amount: 300, occurred_on: '2026-12-02', is_paid: false, card_id: 'c1', method: 'credit' }), // fatura em aberto
      tx({ amount: 200, occurred_on: '2026-11-02', paid_on: '2026-12-10', card_id: 'c1', method: 'credit' }), // fatura paga no dia 10
    ]
    expect(balanceAt(500, items, '2026-12-08')).toBe(1500)
    expect(balanceAt(500, items, '2026-12-10')).toBe(1250)
    expect(balanceAt(500, items, '2026-12-31')).toBe(1150)
  })
})

describe('datas', () => {
  it.each([['05/07/2026', '2026-07-05'], ['2026-07-05', '2026-07-05'], ['05-07-26', '2026-07-05'], ['20260705120000[-3:BRT]', '2026-07-05'], ['5/7/2026 14:32', '2026-07-05'], ['29/02/2028', '2028-02-29']])('lê %s', (raw, iso) => expect(parseDate(raw)).toBe(iso))
  it.each(['99/99/2026', '31/02/2026', '29/02/2026', '12345678', '00/10/2026', '2026-13-01', 'texto', ''])('recusa a data impossível "%s"', raw => expect(parseDate(raw)).toBeNull())
  it('isDate confere o calendário', () => { expect(isDate('2026-02-28')).toBe(true); expect(isDate('2026-02-30')).toBe(false); expect(isDate('')).toBe(false) })
  it('mês inválido não derruba a tela', () => expect(() => monthLabel('dez')).not.toThrow())
  it('soma meses respeitando o fim do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(dayIn('2026-04', 31)).toBe('2026-04-30')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthsBetween('2026-11', '2027-02')).toBe(3)
  })
})

describe('gráficos', () => {
  const items = [tx({ amount: 30, category: 'Mercado' }), tx({ amount: 10, category: ' ' }), tx({ kind: 'income', amount: 100, occurred_on: '2026-01-31' })]
  it('monta 12 meses terminando no período', () => {
    const s = last12Months(items, '2026-12')
    expect(s).toHaveLength(12)
    expect(s[0].key).toBe('2026-01'); expect(s[0].income).toBe(100)
    expect(s[11]).toMatchObject({ key: '2026-12', expense: 40, profit: -40, month: 'dez/26' })
    expect(monthsOfYear(items, 2026)[11].expense).toBe(40)
  })
  it('agrupa por categoria com porcentagem', () => expect(byCategory(items, 'expense')).toEqual([{ name: 'Mercado', value: 30, pct: 75 }, { name: 'Outros', value: 10, pct: 25 }]))
})
