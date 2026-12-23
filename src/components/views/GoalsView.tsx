import { useMemo, useState } from 'react'
import { Gauge, Plus, Target, Trash2 } from 'lucide-react'
import type { Budget, Goal } from '../../types'
import { budgetStatus } from '../../lib/budgets'
import { useCategories } from '../../lib/categoriesContext'
import { amountStr, currentMonthLocal, fmtDate, inMonth, money, monthName, parseAmount, round2, shiftMonth, sum } from '../../lib/finance'
import { useFin } from '../../lib/financeContext'
import { useFeedback } from '../ui/Feedback'
import Modal from '../ui/Modal'
import BudgetBar from '../BudgetBar'

function BudgetModal({ budget, taken, onClose }: { budget: Budget | null; taken: string[]; onClose: () => void }) {
  const { items, saveBudget, deleteBudget } = useFin()
  const { list } = useCategories()
  const { act } = useFeedback()
  const free = list('expense').filter(c => !taken.includes(c) || c === budget?.category)
  const [category, setCategory] = useState(budget?.category ?? free[0] ?? 'Outros')
  const [amount, setAmount] = useState(amountStr(budget?.amount))
  const [error, setError] = useState('')
  // média dos últimos 3 meses completos: um ponto de partida realista
  const average = useMemo(() => { const now = currentMonthLocal(); return [1, 2, 3].reduce((s, n) => s + sum(items.filter(t => t.kind === 'expense' && t.category === category && inMonth(t, shiftMonth(now, -n)))), 0) / 3 }, [items, category])
  async function submit() { try { await saveBudget(category, parseAmount(amount)); onClose() } catch (e) { setError((e as Error).message) } }
  return <Modal eyebrow="LIMITE MENSAL" title={budget ? 'Editar limite' : 'Novo limite'} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    <label>Categoria<select value={category} onChange={e => setCategory(e.target.value)} disabled={!!budget}>{free.map(c => <option key={c}>{c}</option>)}</select></label>
    <label>Gastar no máximo por mês (R$)<input autoFocus className="big-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00"/></label>
    {average > 0 && <p className="hint">Sua média dos últimos 3 meses é {money(average)}. <button type="button" className="text-button" onClick={() => setAmount(amountStr(Math.ceil(average / 10) * 10))}>Usar {money(Math.ceil(average / 10) * 10)}</button></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions">{budget && <button type="button" className="button ghost danger" onClick={() => void act('Limite excluído.', deleteBudget(budget)).then(ok => ok && onClose())}><Trash2 size={15}/> Excluir</button>}<span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary">Salvar limite</button></div>
  </Modal>
}

export default function GoalsView() {
  const { goals, budgets, items, saveGoal, deleteGoal } = useFin()
  const { act, toast } = useFeedback()
  const [editing, setEditing] = useState<Goal | 'new' | null>(null)
  const [budget, setBudget] = useState<Budget | 'new' | null>(null)
  const [deposit, setDeposit] = useState<Record<string, string>>({})
  const month = currentMonthLocal()
  const status = useMemo(() => budgetStatus(budgets, items, month), [budgets, items, month])

  async function move(g: Goal, sign: 1 | -1) {
    const v = Math.abs(parseAmount(deposit[g.id] ?? ''))
    if (!(v > 0)) { toast({ text: 'Digite o valor primeiro.', tone: 'error' }); return }
    if (sign < 0 && v > Number(g.saved)) { toast({ text: `Só há ${money(Number(g.saved))} guardados em ${g.name}.`, tone: 'error' }); return }
    try { await saveGoal({ name: g.name, target: g.target, saved: round2(Number(g.saved) + sign * v), deadline: g.deadline }, g.id); setDeposit(d => ({ ...d, [g.id]: '' })); toast(sign > 0 ? `${money(v)} guardados em ${g.name}.` : `${money(v)} retirados de ${g.name}.`) } catch (err) { toast({ text: (err as Error).message, tone: 'error' }) }
  }
  /** Quanto guardar por mês para chegar lá no prazo. */
  const perMonth = (g: Goal) => { if (!g.deadline || g.saved >= g.target) return null; const [y, m] = month.split('-').map(Number), [dy, dm] = g.deadline.split('-').map(Number); const n = (dy - y) * 12 + dm - m; return n > 0 ? (g.target - g.saved) / n : null }

  return <div className="stack">
    <section className="panel glass">
      <div className="panel-heading spaced"><div><span className="panel-icon"><Gauge size={19}/></span><div><h2>Limites por categoria</h2><p>Quanto você aceita gastar em {monthName(month)}</p></div></div><button className="button primary" onClick={() => setBudget('new')}><Plus size={15}/> Limite</button></div>
      {status.length === 0 ? <div className="empty-state compact"><Gauge size={28}/><strong>Nenhum limite definido</strong><span>Escolha uma categoria e um valor. O app avisa quando chegar em 80% e quando passar.</span></div>
        : <div className="budget-grid">{status.map(b => <BudgetBar key={b.budget.id} b={b} onClick={() => setBudget(b.budget)}/>)}</div>}
      {budget && <BudgetModal budget={budget === 'new' ? null : budget} taken={budgets.map(b => b.category)} onClose={() => setBudget(null)}/>}
    </section>

    <section className="panel glass">
      <div className="panel-heading spaced"><div><span className="panel-icon"><Target size={19}/></span><div><h2>Metas</h2><p>Dinheiro separado para os seus objetivos</p></div></div><button className="button primary" onClick={() => setEditing('new')}><Plus size={15}/> Meta</button></div>
      {goals.length === 0 && <div className="empty-state compact"><Target size={28}/><strong>Defina sua primeira meta</strong><span>Ex.: reserva de emergência, viagem, troca de notebook.</span></div>}
      {editing && <GoalModal goal={editing === 'new' ? null : editing} onClose={() => setEditing(null)}/>}
      <div className="goal-grid">{goals.map(g => {
        const pct = Math.min(100, (Number(g.saved) / Number(g.target)) * 100), need = perMonth(g)
        return <article key={g.id} className="goal-card-item">
          <div className="goal-top"><strong>{g.name}</strong><button className="text-button" onClick={() => setEditing(g)}>Editar</button></div>
          <div className="goal-values"><b>{money(Number(g.saved))}</b><span>de {money(Number(g.target))}</span></div>
          <div className="progress" role="progressbar" aria-label={g.name} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }}/></div>
          <small className="muted">{pct >= 100 ? 'Meta alcançada' : `${pct.toFixed(0)}%`}{g.deadline ? ` · até ${fmtDate(g.deadline)}` : ''}{need ? ` · guarde ${money(need)} por mês` : ''}</small>
          <form className="goal-deposit" onSubmit={e => { e.preventDefault(); void move(g, 1) }}><input inputMode="decimal" placeholder="R$" aria-label={`Valor para guardar ou retirar de ${g.name}`} value={deposit[g.id] ?? ''} onChange={e => setDeposit(d => ({ ...d, [g.id]: e.target.value }))}/><button className="button secondary">Guardar</button><button type="button" className="button ghost" onClick={() => void move(g, -1)}>Retirar</button></form>
          <button className="text-button danger" onClick={() => void act(`Meta ${g.name} excluída.`, deleteGoal(g))}><Trash2 size={12}/> Excluir</button>
        </article>
      })}</div>
    </section>
  </div>
}

function GoalModal({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const { saveGoal } = useFin()
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(amountStr(goal?.target))
  const [saved, setSaved] = useState(amountStr(goal?.saved))
  const [deadline, setDeadline] = useState(goal?.deadline ?? '')
  const [error, setError] = useState('')
  async function submit() {
    const t = parseAmount(target), s = parseAmount(saved || '0')
    if (!name.trim() || !(t > 0) || !(s >= 0)) { setError('Preencha o nome e valores válidos.'); return }
    try { await saveGoal({ name: name.trim(), target: t, saved: s, deadline: deadline || null }, goal?.id); onClose() } catch (err) { setError((err as Error).message) }
  }
  return <Modal eyebrow="META" title={goal ? 'Editar meta' : 'Nova meta'} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    <label>Nome<input autoFocus={!goal} value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: reserva de emergência" maxLength={60}/></label>
    <div className="form-row"><label>Valor que quer juntar (R$)<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="0,00"/></label><label>Já guardado (R$)<input inputMode="decimal" value={saved} onChange={e => setSaved(e.target.value)} placeholder="0,00"/></label></div>
    <label>Prazo (opcional)<input type="date" value={deadline} onChange={e => setDeadline(e.target.value)}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary">Salvar meta</button></div>
  </Modal>
}
