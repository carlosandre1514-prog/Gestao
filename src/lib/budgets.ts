import type { Budget, Transaction } from '../types'
import { cents, inMonth } from './finance'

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
