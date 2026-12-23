import { describe, expect, it } from 'vitest'
import { addMonths, amountSearch, amountStr, balanceAt, byCategory, byMerchant, dayIn, dayLabel, fmtDay, inYear, isDate, isPending, isScheduled, last12Months, monthLabel, monthsBetween, monthsOfYear, normText, openingFor, parseAmount, parseDate, shiftMonth, totals, trimStart } from '../src/lib/finance'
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
  it('acertar o saldo com o banco: o app passa a mostrar o mesmo valor', () => {
    const items = [tx({ kind: 'income', amount: 1000.1 }), tx({ amount: 0.2 }), tx({ amount: 77, is_paid: false })]
    for (const real of [2500.55, 0, -120.3]) expect(balanceAt(openingFor(real, items, '2026-12-23'), items, '2026-12-23')).toBe(real)
  })
  it('agendado ainda vai sair; compra no cartão sai pela fatura', () => {
    const state = (o: object) => { const x = tx(o); return [isPending(x, '2026-12-23'), isScheduled(x, '2026-12-23')] }
    expect(state({ occurred_on: '2026-12-20' })).toEqual([false, false])
    expect(state({ occurred_on: '2026-12-28' })).toEqual([true, true]) // débito automático
    expect(state({ occurred_on: '2026-12-28', paid_on: '2026-12-22' })).toEqual([false, false])
    expect(state({ occurred_on: '2026-12-20', is_paid: false })).toEqual([true, false])
    expect(state({ occurred_on: '2026-12-20', is_paid: false, card_id: 'c1' })).toEqual([false, false])
  })
  it('o mesmo lugar escrito de dois jeitos é um só', () => {
    const m = byMerchant([tx({ merchant: 'Padaria São José', amount: 10 }), tx({ merchant: 'PADARIA SAO JOSE ', amount: 5.5 }), tx({ description: 'Uber', amount: 12 }), tx({ kind: 'income', amount: 99 }), tx({ merchant: '***', amount: 1 })])
    expect(m).toEqual([{ name: 'Padaria São José', value: 15.5, count: 2 }, { name: 'Uber', value: 12, count: 1 }, { name: '***', value: 1, count: 1 }])
  })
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

describe('valores para digitar e buscar', () => {
  it('mostra os centavos quando existem', () => expect([1150, 26.9, 0.05, 0, null].map(amountStr)).toEqual(['1150', '26,90', '0,05', '', '']))
  it('a busca acha o valor como a pessoa escreve', () => {
    for (const q of ['1150', '1.150', '1150,00', '1.150,00', 'R$ 1.150,00']) expect(normText(amountSearch(1150))).toContain(normText(q).replace(/^r /, ''))
    for (const q of ['26,9', '26,90']) expect(normText(amountSearch(26.9))).toContain(normText(q))
  })
})

describe('datas para ler', () => {
  it('título do dia nas listas', () => {
    expect(['2026-12-23', '2026-12-22', '2026-12-24', '2026-12-17', '2025-12-20'].map(d => dayLabel(d, '2026-12-23'))).toEqual(['Hoje', 'Ontem', 'Amanhã', 'Quinta, 17 de dezembro', 'Sábado, 20 de dezembro de 2025'])
  })
  it('data curta esconde só o ano atual', () => expect([fmtDay('2026-12-07', '2026-12-23'), fmtDay('2025-12-07', '2026-12-23')]).toEqual(['07/12', '07/12/2025']))
})

describe('gráficos', () => {
  const items = [tx({ amount: 30, category: 'Mercado' }), tx({ amount: 10, category: ' ' }), tx({ kind: 'income', amount: 100, occurred_on: '2026-01-31' })]
  it('monta 12 meses terminando no período', () => {
    const s = last12Months(items, '2026-12')
    expect(s).toHaveLength(12)
    expect(s[0].key).toBe('2026-01'); expect(s[0].income).toBe(100)
    expect(s[11]).toMatchObject({ key: '2026-12', expense: 40, profit: -40, month: 'dez/26' })
    expect(monthsOfYear(items, 2026, '2027-02')[11].expense).toBe(40)
  })
  it('no ano atual, para no mês de hoje: depois dele só há contas fixas e o resultado seria falso', () => {
    expect(monthsOfYear(items, 2026, '2026-03').map(m => m.month)).toEqual(['jan', 'fev', 'mar'])
    expect(monthsOfYear(items, 2025, '2026-03')).toHaveLength(12)
    const at = (d: string) => tx({ occurred_on: d })
    expect([at('2026-03-31'), at('2026-04-01'), at('2025-12-31')].map(t => inYear(t, 2026, '2026-03'))).toEqual([true, false, false])
    expect(inYear(at('2027-05-10'), 2027, '2026-03')).toBe(true) // ano seguinte: mostra o que já foi planejado
  })
  it('esconde os meses vazios do começo, mas mantém pelo menos 6', () => {
    const s = last12Months(items, '2026-12')
    expect(trimStart(last12Months([items[0]], '2026-12')).map(m => m.month)).toEqual(['jul/26', 'ago/26', 'set/26', 'out/26', 'nov/26', 'dez/26'])
    expect(trimStart(s)).toHaveLength(12); expect(trimStart(last12Months([], '2026-12'))).toHaveLength(12)
  })
  it('agrupa por categoria com porcentagem', () => expect(byCategory(items, 'expense')).toEqual([{ name: 'Mercado', value: 30, pct: 75 }, { name: 'Outros', value: 10, pct: 25 }]))
})
