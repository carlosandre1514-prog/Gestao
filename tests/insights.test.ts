import { describe, expect, it } from 'vitest'
import { budgetStatus, recentAverage } from '../src/lib/budgets'
import { dueLabel, upcomingBills } from '../src/lib/due'
import { monthInsights } from '../src/lib/insights'
import { toCsv, toIcs } from '../src/lib/exporters'
import { card, rule, tx } from './helpers'

const budget = (category: string, amount: number) => ({ id: `p1:${category}`, profile_id: 'p1', category, amount, created_at: '' })

describe('limites por categoria', () => {
  it('avisa em 80% e quando passa', () => {
    const items = [tx({ category: 'Lazer', amount: 80 }), tx({ category: 'Mercado', amount: 100.01 }), tx({ category: 'Pets', amount: 10 }), tx({ category: 'Pets', amount: 999, occurred_on: '2026-11-30' })]
    const s = budgetStatus([budget('Lazer', 100), budget('Mercado', 100), budget('Pets', 100), budget('Viagem', 50)], items, '2026-12')
    expect(s.map(b => [b.budget.category, b.state, b.left])).toEqual([['Mercado', 'estourou', -0.01], ['Lazer', 'atencao', 20], ['Pets', 'ok', 90], ['Viagem', 'ok', 50]])
  })
})

describe('média para sugerir o limite', () => {
  it('quem começou no mês passado não tem a média dividida por 3', () => {
    const items = [tx({ category: 'Mercado', amount: 900, occurred_on: '2026-11-10' }), tx({ category: 'Mercado', amount: 50 })]
    expect(recentAverage(items, 'Mercado', '2026-12')).toEqual({ value: 900, months: 1 })
    expect(recentAverage([...items, tx({ category: 'Lazer', occurred_on: '2026-06-01' })], 'Mercado', '2026-12')).toEqual({ value: 300, months: 3 })
    expect(recentAverage([], 'Mercado', '2026-12')).toEqual({ value: 0, months: 0 })
  })
})

describe('contas a vencer', () => {
  it('junta contas em aberto e faturas, atrasadas primeiro, sem contar a compra do cartão duas vezes', () => {
    const items = [
      tx({ description: 'Luz', is_paid: false, amount: 150, occurred_on: '2026-12-20' }), tx({ description: 'Internet', is_paid: false, amount: 100, occurred_on: '2026-12-25' }),
      tx({ description: 'Longe', is_paid: false, occurred_on: '2027-02-01' }), tx({ description: 'Paga', occurred_on: '2026-12-24' }),
      tx({ description: 'Tênis', is_paid: false, amount: 300, card_id: 'c1', method: 'credit', invoice_month: '2027-01', occurred_on: '2026-12-10' }),
      tx({ kind: 'income', is_paid: false, occurred_on: '2026-12-24' }),
    ]
    const d = upcomingBills(items, [card({ due_day: 5, closing_day: 28 })], '2026-12-23')
    expect(d.map(x => [x.title, x.days, x.amount])).toEqual([['Luz', -3, 150], ['Internet', 2, 100], ['Fatura Roxinho', 13, 300]])
  })
  it('rótulos', () => expect([-5, -1, 0, 1, 4].map(dueLabel)).toEqual(['Atrasada há 5 dias', 'Venceu ontem', 'Vence hoje', 'Vence amanhã', 'Vence em 4 dias']))
})

describe('análises automáticas', () => {
  const daily = (ym: string, category: string, amount: number, days = [2, 5, 9, 12, 15]) => days.map(d => tx({ category, amount, occurred_on: `${ym}-${String(d).padStart(2, '0')}` }))
  it('compara a categoria até o mesmo dia dos meses anteriores', () => {
    const items = [...daily('2026-12', 'Alimentação', 60), ...daily('2026-11', 'Alimentação', 30), ...daily('2026-10', 'Alimentação', 30), tx({ category: 'Alimentação', amount: 5000, occurred_on: '2026-11-28' })]
    const up = monthInsights(items, '2026-12', '2026-12-20').find(i => i.id === 'subiu')
    expect(up?.title).toMatch(/Alimentação: R\$\s150,00 acima/); expect(up?.text).toMatch(/^100%/)
  })
  it('mês fechado compara o mês inteiro, inclusive os dias 29 a 31 dos outros meses', () => {
    const items = ['2026-11', '2026-12', '2027-01', '2027-02'].flatMap(m => [tx({ category: 'Moradia', amount: 100, occurred_on: `${m}-05` }), tx({ category: 'Moradia', amount: 1200, occurred_on: `${m}-${m === '2027-02' ? '28' : '30'}` })])
    expect(monthInsights(items, '2027-02', '2027-03-10').map(i => i.id)).toEqual([])
  })
  it('projeta o fim do mês com o que já está lançado mais o ritmo', () => {
    const items = [tx({ kind: 'income', amount: 3000, occurred_on: '2026-12-05' }), tx({ amount: 1000, is_fixed: true, is_paid: false, occurred_on: '2026-12-28' }), ...daily('2026-12', 'Mercado', 100)]
    const p = monthInsights(items, '2026-12', '2026-12-20').find(i => i.id === 'projecao')! // 1000 fixa + 500 + 500/20*11 = 1775
    expect(p.title).toMatch(/sobrar R\$\s1\.225,00/); expect(p.tone).toBe('good')
  })
  it('sem dados suficientes, não inventa nada', () => {
    expect(monthInsights([], '2026-12', '2026-12-20')).toEqual([])
    expect(monthInsights([tx({ occurred_on: '2026-12-01' })], '2026-12', '2026-12-02')).toEqual([])
    expect(monthInsights([tx({ occurred_on: '2027-03-01' })], '2027-03', '2026-12-20')).toEqual([])
  })
  it('assinaturas por ano e peso das fixas', () => {
    const ids = monthInsights([tx({ kind: 'income', amount: 2000 })], '2026-12', '2026-12-20', [rule(), rule({ id: 'r2', category: 'Assinaturas', amount: 55.9 })])
    expect(ids.find(i => i.id === 'assinaturas')?.title).toMatch(/670,80 por ano/)
    expect(ids.find(i => i.id === 'fixas')?.title).toMatch(/63%/)
  })
})

describe('exportar', () => {
  it('débito automático de um dia à frente sai como agendado', () => {
    const line = (o: object) => toCsv([tx(o)], [], '2026-12-23').split('\r\n')[1].split(';')[10]
    expect([line({ occurred_on: '2026-12-28' }), line({ occurred_on: '2026-12-20' }), line({ occurred_on: '2026-12-28', is_paid: false })]).toEqual(['Agendado', 'Pago', 'A pagar'])
  })
  it('planilha abre certa no Excel em português e não executa fórmula', () => {
    const csv = toCsv([tx({ description: '=SOMA(A1)', merchant: 'Bar; "Zé"', amount: 1234.5, installment: { n: 2, of: 3 } })])
    expect(csv.startsWith('\uFEFFData;Hora;')).toBe(true)
    expect(csv).toContain(`10/12/2026;;Despesa;'=SOMA(A1);"Bar; ""Zé""";Outros;Débito;;2 de 3;Não;Pago;-1234,50\r\n`)
  })
  it('agenda repete a conta e avisa na véspera; dia 31 vira o último dia', () => {
    const ics = toIcs([rule({ day: 31 }), rule({ id: 'x', kind: 'income' }), rule({ id: 'y', end: '2026-11' })], [card()], [], '2026-12-23')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231'); expect(ics).toContain('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1')
    expect(ics).toContain('DTSTART;VALUE=DATE:20270110'); expect(ics).toContain('TRIGGER:-PT15H')
    expect(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75)).toBe(true)
  })
  it('agenda não lembra de conta que termina neste mês e já venceu', () => {
    expect(toIcs([rule({ day: 5, end: '2026-12' })], [], [], '2026-12-23')).not.toContain('BEGIN:VEVENT')
    expect(toIcs([rule({ day: 28, end: '2026-12' })], [], [], '2026-12-23')).toContain('UNTIL=20261231')
    expect(toIcs([rule({ description: 'Internet', auto_paid: true })], [], [], '2026-12-23')).toContain('SUMMARY:Débito automático: Internet')
  })
})
