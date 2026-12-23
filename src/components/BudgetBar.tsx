import { CircleAlert } from 'lucide-react'
import type { BudgetStatus } from '../lib/budgets'
import { money } from '../lib/finance'

/** Barra do limite: a situação aparece na cor, no texto e no ícone. */
export default function BudgetBar({ b, onClick }: { b: BudgetStatus; onClick?: () => void }) {
  const text = b.state === 'estourou' ? `Passou ${money(-b.left)}` : `Faltam ${money(b.left)}`
  const body = <>
    <span className="budget-top"><strong>{b.budget.category}</strong><span>{money(b.spent)} de {money(b.budget.amount)}</span></span>
    <span className={`budget-bar ${b.state}`} role="progressbar" aria-valuenow={Math.round(b.pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.budget.category}: ${Math.round(b.pct)}% do limite`}><i style={{ width: `${Math.min(100, b.pct)}%` }}/></span>
    <small className={b.state === 'estourou' ? 'negative' : b.state === 'atencao' ? 'warn' : 'muted'}>{b.state !== 'ok' && <CircleAlert size={12}/>} {text} · {Math.round(b.pct)}%</small>
  </>
  return onClick ? <button className="budget" onClick={onClick}>{body}</button> : <div className="budget">{body}</div>
}
