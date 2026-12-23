import type { Card, Recurrence, Transaction } from '../types'
import { cents, daysInMonth, inMonth, money, monthName, shiftMonth, sum, totals } from './finance'
import { monthlyWeight } from './series'

export interface Insight { id: string; tone: 'good' | 'warn' | 'info'; title: string; text: string }

const pct = (n: number) => `${Math.round(n)}%`

/**
 * Leituras automáticas do mês — só contas simples sobre os dados do próprio aparelho.
 * Cada frase só aparece quando há dados suficientes para ser verdadeira.
 */
export function monthInsights(items: Transaction[], ym: string, today: string, rules: Recurrence[] = [], cards: Card[] = []): Insight[] {
  const out: Insight[] = []
  const month = items.filter(x => inMonth(x, ym))
  const isCurrent = today.slice(0, 7) === ym
  if (ym > today.slice(0, 7) || month.length === 0) return out
  const { income, expense } = totals(month)
  const day = isCurrent ? Number(today.slice(8)) : daysInMonth(ym), days = daysInMonth(ym)

  // 1) Projeção: o que já está lançado (inclui contas fixas e parcelas do mês) + ritmo dos gastos do dia a dia
  if (isCurrent && day >= 7 && day < days) {
    const daily = month.filter(x => x.kind === 'expense' && !x.is_fixed && !x.installment && x.occurred_on <= today)
    const forecast = expense + (sum(daily) / day) * (days - day)
    if (daily.length >= 4) {
      const left = income - forecast
      out.push(income > 0
        ? { id: 'projecao', tone: left < 0 ? 'warn' : 'good', title: left < 0 ? `Neste ritmo, devem faltar ${money(-left)}` : `Neste ritmo, devem sobrar ${money(left)}`, text: `As despesas de ${monthName(ym)} devem fechar perto de ${money(forecast)}.` }
        : { id: 'projecao', tone: 'info', title: `Despesas devem fechar perto de ${money(forecast)}`, text: 'Conta feita com o que já está lançado mais o seu ritmo de gastos.' })
    }
    // 2) Quanto dá para gastar por dia
    const free = income - expense
    if (income > 0 && free > 0) out.push({ id: 'pordia', tone: 'info', title: `Dá para gastar ${money(free / (days - day))} por dia`, text: `É o que sobra das receitas de ${monthName(ym)}, dividido pelos ${days - day} dias que faltam.` })
  }

  // 3) Categoria que fugiu do normal: no mês atual, compara até o mesmo dia dos 3 anteriores; no mês fechado, os meses inteiros
  const cut = isCurrent ? String(day).padStart(2, '0') : '31'
  const byCat = (m: string) => { const map = new Map<string, number>(); for (const x of items) if (x.kind === 'expense' && inMonth(x, m) && x.occurred_on.slice(8) <= cut) map.set(x.category, (map.get(x.category) ?? 0) + cents(x.amount)); return map }
  const past = [1, 2, 3].map(n => byCat(shiftMonth(ym, -n))).filter(m => m.size)
  if (past.length >= 2) {
    const now = byCat(ym)
    const diffs = [...now].map(([name, v]) => { const avg = past.reduce((s, m) => s + (m.get(name) ?? 0), 0) / past.length; return { name, v, avg, diff: v - avg } }).filter(d => d.avg > 0)
    const up = diffs.sort((a, b) => b.diff - a.diff)[0]
    if (up && up.diff >= 3000 && up.diff / up.avg >= 0.25) out.push({ id: 'subiu', tone: 'warn', title: `${up.name}: ${money(up.diff / 100)} acima do seu normal`, text: `${pct((up.diff / up.avg) * 100)} a mais que a média dos últimos ${past.length} meses${isCurrent ? ' até o mesmo dia' : ''}.` })
    const down = diffs[diffs.length - 1]
    if (down && down.diff <= -3000 && -down.diff / down.avg >= 0.25) out.push({ id: 'caiu', tone: 'good', title: `${down.name}: ${money(-down.diff / 100)} a menos`, text: `${pct((-down.diff / down.avg) * 100)} abaixo da média dos últimos ${past.length} meses${isCurrent ? ' até o mesmo dia' : ''}.` })
  }

  // 4) Peso das contas fixas e das assinaturas
  const active = rules.filter(r => r.kind === 'expense' && (!r.end || r.end >= ym))
  const fixed = active.reduce((s, r) => s + monthlyWeight(r), 0)
  if (fixed > 0 && income > 0 && fixed / income >= 0.3) out.push({ id: 'fixas', tone: fixed / income > 0.6 ? 'warn' : 'info', title: `Contas fixas levam ${pct((fixed / income) * 100)} da renda`, text: `São ${money(fixed)} por mês antes de qualquer outro gasto.` })
  const subs = active.filter(r => r.category === 'Assinaturas').reduce((s, r) => s + monthlyWeight(r), 0)
  if (subs >= 30) out.push({ id: 'assinaturas', tone: 'info', title: `Assinaturas: ${money(subs * 12)} por ano`, text: `Hoje são ${money(subs)} por mês. Vale conferir se você usa todas.` })

  // 5) Parcelas que ainda vêm
  const future = items.filter(x => x.kind === 'expense' && x.installment && !x.is_paid && (x.invoice_month ?? x.occurred_on.slice(0, 7)) > ym)
  if (future.length && isCurrent) {
    const last = future.map(x => x.invoice_month ?? x.occurred_on.slice(0, 7)).sort().pop()!
    out.push({ id: 'parcelas', tone: 'info', title: `${money(sum(future))} em parcelas futuras`, text: `A última é de ${monthName(last)} de ${last.slice(0, 4)}${cards.length ? ', somando todos os cartões' : ''}.` })
  }
  const rank = { warn: 0, good: 1, info: 2 }
  return out.sort((a, b) => rank[a.tone] - rank[b.tone])
}
