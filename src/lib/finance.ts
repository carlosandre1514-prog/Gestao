import type { Transaction } from '../types'

export function totals(items: Transaction[]) {
  const income = items.filter(x => x.kind === 'income').reduce((s, x) => s + Number(x.amount), 0)
  const expense = items.filter(x => x.kind === 'expense').reduce((s, x) => s + Number(x.amount), 0)
  return { income, expense, balance: income - expense }
}

export function monthlySeries(items: Transaction[], year: number) {
  return Array.from({ length: 12 }, (_, i) => {
    const monthItems = items.filter(x => {
      const d = new Date(`${x.occurred_on}T12:00:00`)
      return d.getFullYear() === year && d.getMonth() === i
    })
    return {
      month: new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(new Date(year, i, 1)).replace('.', ''),
      income: monthItems.filter(x => x.kind === 'income').reduce((s, x) => s + Number(x.amount), 0),
      expense: monthItems.filter(x => x.kind === 'expense').reduce((s, x) => s + Number(x.amount), 0),
    }
  })
}

export const money = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n)
export const shortMoney = (n: number) => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n)

const pad = (n: number) => String(n).padStart(2, '0')
/** Data de hoje no fuso local (YYYY-MM-DD). Evita o desvio de toISOString(), que usa UTC. */
export function todayLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const currentMonthLocal = () => todayLocal().slice(0, 7)

/** Aceita "1500", "1500,50", "1.500,50" e "1,500.50"-like simples. Retorna NaN se inválido. */
export function parseAmount(raw: string) {
  let s = raw.trim().replace(/[R$\s]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return s === '' ? NaN : Number(s)
}

export function expensesByCategory(items: Transaction[]) {
  const map = new Map<string, number>()
  for (const x of items) if (x.kind === 'expense') {
    const name = x.category.trim() || 'Sem categoria'
    map.set(name, (map.get(name) ?? 0) + Number(x.amount))
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0)
  return [...map.entries()].map(([name, value]) => ({ name, value, pct: total ? (value / total) * 100 : 0 })).sort((a, b) => b.value - a.value)
}
