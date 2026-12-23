import { useCallback, useEffect, useRef, useState } from 'react'
import { onDbEvent, requestPersistence, storageError } from './db'
import * as store from './store'
import { todayLocal } from './finance'
import type { Budget, Card, Category, FinanceProfile, Goal, Recurrence, Transaction, TransactionInput, TransactionKind } from '../types'

const ACTIVE_KEY = 'finora.activeProfile'
const EMPTY: store.ProfileData = { items: [], goals: [], recurrences: [], cards: [], budgets: [] }

/**
 * Estado da tela sobre os dados do aparelho. As regras de gravação ficam em lib/store.ts.
 * `lock` guarda o motivo quando o app está só para consulta (teste ou plano terminado); vazio = liberado.
 */
export function useFinance(lock?: { current: string }) {
  const [profiles, setProfiles] = useState<FinanceProfile[]>([])
  const [activeId, setActiveIdState] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [data, setData] = useState<store.ProfileData>(EMPTY)
  const [categories, setCategories] = useState<Category[]>([])
  /** Aumenta a cada vez que os dados são relidos (é o sinal para a cópia na nuvem). */
  const [rev, setRev] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  /** Outra aba com versão antiga impede a atualização (blocked) ou esta aba ficou velha (outdated). */
  const [tabs, setTabs] = useState<'blocked' | 'outdated' | null>(null)
  const horizon = useRef<string>()
  const loadedOn = useRef('')

  const refresh = useCallback(async () => {
    const list = await store.loadProfiles()
    const chosen = list.find(p => p.id === localStorage.getItem(ACTIVE_KEY))?.id ?? list[0].id
    const [d, c] = await Promise.all([store.loadProfile(chosen, horizon.current), store.loadCategories()])
    localStorage.setItem(ACTIVE_KEY, chosen)
    loadedOn.current = todayLocal()
    setProfiles(list); setActiveIdState(chosen); setData(d); setCategories(c); setRev(r => r + 1)
  }, [])

  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try { await refresh(); void requestPersistence().catch(() => false) } catch (e) { setError(storageError(e)) }
    setLoading(false)
  }, [refresh])

  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    const off = onDbEvent(e => { if (e === 'changed') void refresh().catch(() => {}); else setTabs(e) })
    // app que ficou aberto de um dia para o outro: atualiza vencimentos e contas fixas ao voltar
    const onShow = () => { if (document.visibilityState === 'visible' && loadedOn.current && loadedOn.current !== todayLocal()) void refresh().catch(() => {}) }
    document.addEventListener('visibilitychange', onShow)
    return () => { off(); document.removeEventListener('visibilitychange', onShow) }
  }, [refresh])

  /** Só consulta? O perfil de exemplo continua liberado para brincar. */
  const guard = () => { if (lock?.current && activeId !== store.DEMO_ID) throw new Error(lock.current) }
  /** Executa uma ação, recarrega a tela e devolve o "desfazer" já ligado à tela. */
  const run = async (action: () => Promise<store.Undo>): Promise<store.Undo> => {
    guard()
    let undo: store.Undo
    try { undo = await action() } catch (e) { throw new Error(storageError(e)) }
    await refresh()
    return async () => { await undo(); await refresh() }
  }
  const need = () => { if (!activeId) throw new Error('Nenhum perfil selecionado.'); return activeId }

  /** Ao navegar para um mês distante, as contas fixas já aparecem lá. */
  const lookAhead = useCallback((month: string) => {
    if (horizon.current && month <= horizon.current) return
    horizon.current = month
    void refresh().catch(() => {})
  }, [refresh])

  async function switchProfile(id: string) { localStorage.setItem(ACTIVE_KEY, id); await refresh() }

  return {
    profiles, profile: profiles.find(p => p.id === activeId) ?? null, categories, ...data, rev,
    loading, error, setError, tabs, reload, refresh, lookAhead, switchProfile,
    createProfile: async (name: string, emoji: string) => { guard(); await switchProfile(await store.createProfile(name, emoji)) },
    updateProfile: async (id: string, patch: Partial<Pick<FinanceProfile, 'name' | 'emoji' | 'opening_balance' | 'monthly_goal'>>) => { await run(() => store.updateProfile(id, patch)) },
    deleteProfile: async (id: string) => {
      if (profiles.filter(p => !p.demo && p.id !== id).length === 0) throw new Error('Mantenha pelo menos um perfil.')
      await store.deleteProfile(id); localStorage.removeItem(ACTIVE_KEY); await refresh()
    },
    startDemo: async () => { await store.loadDemo(); await switchProfile(store.DEMO_ID) },
    leaveDemo: async () => { await store.deleteProfile(store.DEMO_ID); localStorage.removeItem(ACTIVE_KEY); await refresh() },

    saveTransaction: (input: TransactionInput, id?: string, opts: { repeat?: store.Repeat; scope?: store.Scope; photo?: Blob | null } = {}) =>
      run(() => (id ? store.updateTransaction(need(), id, input, opts.scope, opts.repeat, opts.photo) : store.createTransaction(need(), input, opts.repeat, opts.photo))),
    deleteTransaction: (t: Transaction, scope?: store.Scope) => run(() => store.deleteTransaction(t, scope, { tombstones: need() !== store.DEMO_ID })),
    setPaid: async (t: Transaction, paid: boolean, day = todayLocal()) => {
      guard()
      setData(d => ({ ...d, items: d.items.map(x => (x.id === t.id ? { ...x, is_paid: paid, paid_on: paid && x.occurred_on !== day ? day : null } : x)) })) // resposta imediata ao toque
      return run(() => store.setPaid(t, paid, day))
    },
    importRows: (plan: store.ImportPlan) => run(() => store.importRows(need(), plan)),
    stopRecurrence: (r: Recurrence, lastMonth?: string) => run(() => store.stopRecurrence(r.id, lastMonth)),

    saveCard: async (input: store.CardInput, id?: string): Promise<Card> => { guard(); const c = await store.saveCard(need(), input, id); await refresh(); return c },
    deleteCard: (c: Card) => run(() => store.deleteCard(c)),
    payInvoice: (c: Card, month: string, day?: string) => run(() => store.payInvoice(c, month, day)),
    reopenInvoice: (c: Card, month: string) => run(() => store.reopenInvoice(c, month)),

    saveGoal: async (input: store.GoalInput, id?: string) => { await run(() => store.saveGoal(need(), input, id)) },
    deleteGoal: (g: Goal) => run(() => store.deleteGoal(g.id)),
    saveBudget: async (category: string, amount: number) => { await run(() => store.saveBudget(need(), category, amount)) },
    deleteBudget: (b: Budget) => run(() => store.deleteBudget(b.id)),
    saveCategory: async (input: { name: string; kind: TransactionKind; color: string }, id?: string) => { guard(); const c = await store.saveCategory(input, id); await refresh(); return c },
    deleteCategory: (c: Category) => run(() => store.deleteCategory(c)),
  }
}
export type Finance = ReturnType<typeof useFinance>
