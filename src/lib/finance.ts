import type { Transaction } from '../types'

const amountOf = (x: Transaction) => Number(x.amount)
export const sum = (items: Transaction[]) => items.reduce((s, x) => s + amountOf(x), 0)

export function totals(items: Transaction[]) {
  const income = sum(items.filter(x => x.kind === 'income'))
  const expense = sum(items.filter(x => x.kind === 'expense'))
  return { income, expense, balance: income - expense }
}

export const parseLocalDate = (iso: string) => new Date(`${iso}T12:00:00`)
export const inMonth = (x: Transaction, ym: string) => x.occurred_on.slice(0, 7) === ym
export const inYear = (x: Transaction, y: number) => x.occurred_on.slice(0, 4) === String(y)

const monthShort = (y: number, m: number) => new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(new Date(y, m, 1)).replace('.', '')

/** Últimos 12 meses terminando em `ym` (YYYY-MM), com receitas, despesas e lucro. */
export function last12Months(items: Transaction[], ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(y, m - 1 - (11 - i), 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const t = totals(items.filter(x => inMonth(x, key)))
    return { key, month: `${monthShort(d.getFullYear(), d.getMonth())}/${String(d.getFullYear()).slice(2)}`, income: t.income, expense: t.expense, profit: t.balance }
  })
}

export function monthsOfYear(items: Transaction[], year: number) {
  return Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`
    const t = totals(items.filter(x => inMonth(x, key)))
    return { key, month: monthShort(year, i), income: t.income, expense: t.expense, profit: t.balance }
  })
}

export function byCategory(items: Transaction[], kind: 'income' | 'expense') {
  const map = new Map<string, number>()
  for (const x of items) if (x.kind === kind) {
    const name = x.category.trim() || 'Outros'
    map.set(name, (map.get(name) ?? 0) + amountOf(x))
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0)
  return [...map.entries()].map(([name, value]) => ({ name, value, pct: total ? (value / total) * 100 : 0 })).sort((a, b) => b.value - a.value)
}

export const money = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n)
export const shortMoney = (n: number) => `R$ ${new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`
export const fmtDate = (iso: string) => parseLocalDate(iso).toLocaleDateString('pt-BR')

const pad = (n: number) => String(n).padStart(2, '0')
/** Data de hoje no fuso local (YYYY-MM-DD). Evita o desvio de toISOString(), que usa UTC. */
export function todayLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const nowTimeLocal = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const currentMonthLocal = () => todayLocal().slice(0, 7)
export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
export const monthLabel = (ym: string) => new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(`${ym}-15T12:00:00`))

/** Aceita "1500", "1500,50", "1.500,50", "1,500.50", "-R$ 12,00". Retorna NaN se inválido. */
export function parseAmount(raw: string) {
  let s = String(raw).trim().replace(/[R$\s\u00a0]/g, '')
  const neg = /^-|^\(.*\)$|-$/.test(s)
  s = s.replace(/[()+-]/g, '')
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
  else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, '')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (s === '' || !/^\d*\.?\d+$/.test(s)) return NaN
  return neg ? -Number(s) : Number(s)
}

/** Converte "05/07/2026", "2026-07-05", "05-07-26", "20260705" para AAAA-MM-DD. */
export function parseDate(raw: string): string | null {
  const s = String(raw).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{8})/)
  if (m) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return null
}
