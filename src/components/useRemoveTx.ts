import type { Transaction } from '../types'
import type { Scope } from '../lib/store'
import { useFin } from '../lib/financeContext'
import { useFeedback } from './ui/Feedback'

/** Exclui um lançamento perguntando o alcance quando ele se repete ou é parcelado. Devolve true se apagou. */
export function useRemoveTx() {
  const { recurrences, deleteTransaction } = useFin()
  const { ask, act } = useFeedback()
  return async (t: Transaction) => {
    const rule = recurrences.some(r => r.id === t.recurrence_id), series = !!t.series_id && !!t.installment
    let scope: Scope = 'one'
    if (rule || series) {
      const choice = await ask({ title: 'Excluir o quê?', body: series ? `Parcela ${t.installment!.n} de ${t.installment!.of} de ${t.description}.` : t.description, choices: rule
        ? [{ id: 'one', label: 'Só este mês' }, { id: 'next', label: 'Este e os próximos', hint: 'A conta deixa de se repetir.', tone: 'danger' }]
        : [{ id: 'one', label: 'Só esta parcela' }, { id: 'next', label: 'Esta e as próximas' }, { id: 'all', label: 'A compra inteira', tone: 'danger' }] })
      if (!choice) return false
      scope = choice as Scope
    }
    return act(scope === 'one' ? 'Lançamento excluído.' : 'Lançamentos excluídos.', deleteTransaction(t, scope))
  }
}
