import type { Transaction } from '../types'

/* ───────────── Dinheiro ───────────── */
/** As somas são feitas em centavos inteiros: 0,10 + 0,20 − 0,30 dá zero, e não 0,00000000000000005. */
export const cents = (n: number) => Math.round(Number(n) * 100)
export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
export const sum = (items: { amount: number }[]) => items.reduce((s, x) => s + cents(x.amount), 0) / 100

export function totals(items: Transaction[]) {
  let income = 0, expense = 0
  for (const x of items) if (x.kind === 'income') income += cents(x.amount); else expense += cents(x.amount)
  return { income: income / 100, expense: expense / 100, balance: (income - expense) / 100 }
}

/** O dinheiro já saiu (ou entrou) de verdade até este dia? Compra no cartão só conta quando a fatura é paga. */
export const settledBy = (x: Transaction, day: string) => x.is_paid && (x.paid_on ?? x.occurred_on) <= day
export const balanceAt = (opening: number, items: Transaction[], day: string) =>
  (cents(opening) + cents(totals(items.filter(x => settledBy(x, day))).balance)) / 100
/** Saldo inicial que faz o app mostrar o mesmo que o banco hoje. */
export const openingFor = (real: number, items: Transaction[], day: string) => (cents(real) - cents(balanceAt(0, items, day))) / 100
/** Débito automático de um dia que ainda não chegou: está marcado como pago, mas o dinheiro só sai na data. */
export const isScheduled = (x: Transaction, day: string) => x.is_paid && !x.card_id && !settledBy(x, day)
/** Ainda vai sair (ou entrar) da conta: em aberto ou agendado. A compra no cartão sai pela fatura. */
export const isPending = (x: Transaction, day: string) => !x.card_id && !settledBy(x, day)

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
export const money = (n: number) => brl.format(n || 0)
/** Espaço que não quebra a linha: nos gráficos o valor ficava partido em dois. */
export const shortMoney = (n: number) => `R$\u00a0${compact.format(n)}`

/* ───────────── Datas ───────────── */
const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parseLocalDate = (iso: string) => new Date(`${iso}T12:00:00`)
export const inMonth = (x: Transaction, ym: string) => x.occurred_on.slice(0, 7) === ym
/** No ano atual conta só até o mês de hoje (`now`): os meses à frente têm apenas as contas fixas e dariam um resultado falso. */
export const inYear = (x: Transaction, y: number, now: string) => { const ym = x.occurred_on.slice(0, 7), year = String(y); return ym.startsWith(year) && (!now.startsWith(year) || ym <= now) }

/** Data de hoje no fuso local (AAAA-MM-DD). Evita o desvio de toISOString(), que usa UTC. */
export const todayLocal = () => isoOf(new Date())
export const nowTimeLocal = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const currentMonthLocal = () => todayLocal().slice(0, 7)
export const isMonth = (ym: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(ym)
export const daysInMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate() }
export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
export const monthsBetween = (from: string, to: string) => {
  const [a, b] = [from, to].map(x => { const [y, m] = x.split('-').map(Number); return y * 12 + m })
  return b - a
}
/** Dia do mês dentro do mês pedido: dia 31 em fevereiro vira 28 (ou 29). */
export const dayIn = (ym: string, day: number) => `${ym}-${pad(Math.min(Math.max(1, day), daysInMonth(ym)))}`
export const addMonths = (iso: string, n: number) => dayIn(shiftMonth(iso.slice(0, 7), n), Number(iso.slice(8, 10)))
export function addDays(iso: string, n: number) { const d = parseLocalDate(iso); d.setDate(d.getDate() + n); return isoOf(d) }
export const daysBetween = (a: string, b: string) => Math.round((parseLocalDate(b).getTime() - parseLocalDate(a).getTime()) / 86400000)

const dateFmt = new Intl.DateTimeFormat('pt-BR')
const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
const monthShortFmt = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
export const fmtDate = (iso: string) => { const d = parseLocalDate(iso); return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d) }
/** Data curta para listas: sem o ano quando é o ano atual. */
export const fmtDay = (iso: string, today = todayLocal()) => (iso.slice(0, 4) === today.slice(0, 4) ? fmtDate(iso).slice(0, 5) : fmtDate(iso))
const weekFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
/** Título de cada dia nas listas do celular. */
export function dayLabel(iso: string, today: string) {
  const n = daysBetween(today, iso)
  if (n >= -1 && n <= 1) return ['Ontem', 'Hoje', 'Amanhã'][n + 1]
  const s = weekFmt.format(parseLocalDate(iso)).replace('-feira', '')
  return s[0].toUpperCase() + s.slice(1) + (iso.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${iso.slice(0, 4)}`)
}
export const monthLabel = (ym: string) => (isMonth(ym) ? monthFmt.format(new Date(`${ym}-15T12:00:00`)) : 'Período inválido')
export const monthShort = (y: number, m: number) => monthShortFmt.format(new Date(y, m, 1)).replace('.', '')
export const monthName = (ym: string) => monthLabel(ym).split(' ')[0]

/** A data existe no calendário? (31/02 e 99/99 não existem.) */
export function isDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return false
  const y = Number(m[1])
  return y >= 1990 && y <= 2100 && isMonth(iso.slice(0, 7)) && Number(m[3]) >= 1 && Number(m[3]) <= daysInMonth(iso.slice(0, 7))
}

/** Converte "05/07/2026", "2026-07-05", "05-07-26", "20260705" para AAAA-MM-DD. Datas impossíveis viram null. */
export function parseDate(raw: string): string | null {
  const s = String(raw).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  let iso = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  if (!iso && (m = s.match(/^(\d{4})(\d{2})(\d{2})/))) iso = `${m[1]}-${m[2]}-${m[3]}`
  if (!iso && (m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/))) iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return isDate(iso) ? iso : null
}

/* ───────────── Séries e agrupamentos ───────────── */
function monthly(items: Transaction[]) {
  const map = new Map<string, { income: number; expense: number }>()
  for (const x of items) {
    const key = x.occurred_on.slice(0, 7)
    const cur = map.get(key) ?? { income: 0, expense: 0 }
    cur[x.kind] += cents(x.amount)
    map.set(key, cur)
  }
  return (key: string) => {
    const t = map.get(key) ?? { income: 0, expense: 0 }
    return { key, income: t.income / 100, expense: t.expense / 100, profit: (t.income - t.expense) / 100 }
  }
}

/** Últimos 12 meses terminando em `ym` (AAAA-MM), com receitas, despesas e resultado. */
export function last12Months(items: Transaction[], ym: string) {
  const of = monthly(items)
  return Array.from({ length: 12 }, (_, i) => {
    const key = shiftMonth(ym, i - 11), [y, m] = key.split('-').map(Number)
    return { ...of(key), month: `${monthShort(y, m - 1)}/${String(y).slice(2)}` }
  })
}
export function monthsOfYear(items: Transaction[], year: number, now: string) {
  const of = monthly(items)
  return Array.from({ length: 12 }, (_, i) => ({ ...of(`${year}-${pad(i + 1)}`), month: monthShort(year, i) })).filter(p => !now.startsWith(String(year)) || p.key <= now)
}
/** Tira do gráfico os meses vazios de antes do primeiro lançamento (deixa pelo menos 6). */
export const trimStart = <T extends { income: number; expense: number }>(series: T[]) => {
  const first = series.findIndex(p => p.income || p.expense)
  return first > 0 ? series.slice(Math.min(first, Math.max(0, series.length - 6))) : series
}

export function byCategory(items: Transaction[], kind: 'income' | 'expense') {
  const map = new Map<string, number>()
  for (const x of items) if (x.kind === kind) {
    const name = x.category.trim() || 'Outros'
    map.set(name, (map.get(name) ?? 0) + cents(x.amount))
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0)
  return [...map.entries()].map(([name, value]) => ({ name, value: value / 100, pct: total ? (value / total) * 100 : 0 })).sort((a, b) => b.value - a.value)
}

/** Onde mais se gasta. "PADARIA CENTRAL" (da foto) e "Padaria Central" (digitado) são o mesmo lugar. */
export function byMerchant(items: Transaction[]) {
  const map = new Map<string, { name: string; value: number; count: number }>()
  for (const x of items) if (x.kind === 'expense') {
    const name = (x.merchant || x.description).trim(), key = normText(name) || name, cur = map.get(key)
    map.set(key, { name: cur?.name ?? name, value: (cur?.value ?? 0) + cents(x.amount), count: (cur?.count ?? 0) + 1 })
  }
  return [...map.values()].map(m => ({ ...m, value: m.value / 100 })).sort((a, b) => b.value - a.value)
}

/** Aceita "1500", "1500,50", "1.500,50", "1,500.50", "-R$ 12,00". Retorna NaN se inválido. */
export function parseAmount(raw: string) {
  let s = String(raw).trim().replace(/[R$\s\u00a0]/g, '').replace(/^\u2212/, '-')
  const neg = /^-|^\(.*\)$|-$/.test(s)
  s = s.replace(/[()+-]/g, '')
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
  else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, '')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (s === '' || !/^\d*\.?\d+$/.test(s)) return NaN
  return neg ? -Number(s) : Number(s)
}
/** Número para mostrar num campo de texto ("1234,50" ou "1200"). */
export const amountStr = (n: number | null | undefined) => (!n ? '' : Number.isInteger(round2(n)) ? String(round2(n)) : round2(n).toFixed(2).replace('.', ','))
/** Valor escrito dos jeitos que a pessoa pode digitar na busca: "1150,00" e "1.150,00". */
export const amountSearch = (n: number) => `${Number(n).toFixed(2)} ${money(n)}`

export const normText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
