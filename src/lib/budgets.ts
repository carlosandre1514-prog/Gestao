import type { Budget, Transaction } from '../types'
import { cents, inMonth, shiftMonth } from './finance'

export type BudgetState = 'ok' | 'atencao' | 'estourou'
export interface BudgetStatus { budget: Budget; spent: number; left: number; pct: number; state: BudgetState }

export const budgetId = (profileId: string, category: string) => `${profileId}:${category}`

/** Quanto já foi gasto de cada limite no mês (compras no cartão contam na data da compra). */
export function budgetStatus(budgets: Budget[], items: Transaction[], ym: string): BudgetStatus[] {
  const spent = new Map<string, number>()
  for (const t of items) if (t.kind === 'expense' && inMonth(t, ym)) spent.set(t.category, (spent.get(t.category) ?? 0) + cents(t.amount))
  return budgets.map(budget => {
    const s = spent.get(budget.category) ?? 0, limit = cents(budget.amount)
    const pct = limit > 0 ? (s / limit) * 100 : 0
    const state: BudgetState = s > limit ? 'estourou' : pct >= 80 ? 'atencao' : 'ok'
    return { budget, spent: s / 100, left: (limit - s) / 100, pct, state }
  }).sort((a, b) => b.pct - a.pct)
}

/** Média mensal da categoria nos últimos 3 meses fechados. Quem começou agora não tem 3 meses: divide só pelos que existem. */
export function recentAverage(items: Transaction[], category: string, now: string) {
  const first = items.reduce((m, t) => (t.occurred_on < m ? t.occurred_on : m), '9').slice(0, 7)
  const months = [1, 2, 3].map(n => shiftMonth(now, -n)).filter(m => m >= first)
  const total = items.reduce((s, t) => (t.kind === 'expense' && t.category === category && months.some(m => inMonth(t, m)) ? s + cents(t.amount) : s), 0)
  return { value: months.length ? Math.round(total / months.length) / 100 : 0, months: months.length }
}
