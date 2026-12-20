import { useCallback, useEffect, useState } from 'react'
import { db, deleteReceipt, newId, nowIso, requestPersistence } from './db'
import type { FinanceProfile, Goal, Transaction, TransactionInput } from '../types'

const ACTIVE_KEY = 'finora.activeProfile'

const byDateDesc = (a: Transaction, b: Transaction) =>
  b.occurred_on.localeCompare(a.occurred_on) || (b.occurred_time ?? '').localeCompare(a.occurred_time ?? '') || b.created_at.localeCompare(a.created_at)

/** Lê e grava tudo no banco interno do aparelho (IndexedDB). */
export function useFinance() {
  const [profiles, setProfiles] = useState<FinanceProfile[]>([])
  const [activeId, setActiveIdState] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [items, setItems] = useState<Transaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const setActiveId = (id: string) => { localStorage.setItem(ACTIVE_KEY, id); setActiveIdState(id) }

  const loadData = useCallback(async (profileId: string) => {
    const d = await db()
    const [tx, gl] = await Promise.all([d.getAllFromIndex('transactions', 'by_profile', profileId), d.getAllFromIndex('goals', 'by_profile', profileId)])
    setItems(tx.sort(byDateDesc))
    setGoals(gl.sort((a, b) => a.created_at.localeCompare(b.created_at)))
  }, [])

  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try {
      void requestPersistence()
      const d = await db()
      let list = await d.getAll('profiles')
      if (!list.length) {
        const first: FinanceProfile = { id: newId(), name: 'Pessoal', emoji: 'casa', opening_balance: 0, monthly_goal: 0, created_at: nowIso() }
        await d.put('profiles', first)
        list = [first]
      }
      list.sort((a, b) => a.created_at.localeCompare(b.created_at))
      setProfiles(list)
      const chosen = list.find(p => p.id === localStorage.getItem(ACTIVE_KEY))?.id ?? list[0].id
      setActiveId(chosen)
      await loadData(chosen)
    } catch (e) { setError((e as Error).message || 'Não foi possível abrir os dados do aparelho.') }
    setLoading(false)
  }, [loadData])

  useEffect(() => { void reload() }, [reload])

  async function switchProfile(id: string) {
    setActiveId(id)
    await loadData(id)
  }
  function need() {
    if (!activeId) throw new Error('Nenhum perfil selecionado.')
    return activeId
  }
  const refresh = async () => { if (activeId) await loadData(activeId) }

  async function saveTransaction(data: TransactionInput, id?: string) {
    const profileId = need()
    const d = await db()
    const prev = id ? await d.get('transactions', id) : undefined
    await d.put('transactions', { ...data, id: id ?? newId(), profile_id: prev?.profile_id ?? profileId, created_at: prev?.created_at ?? nowIso() })
    await refresh()
  }
  async function insertMany(rows: TransactionInput[]) {
    const profileId = need()
    const tx = (await db()).transaction('transactions', 'readwrite')
    const at = nowIso()
    for (const r of rows) await tx.store.put({ ...r, id: newId(), profile_id: profileId, created_at: at })
    await tx.done
    await refresh()
  }
  async function deleteTransaction(t: Transaction) {
    await (await db()).delete('transactions', t.id)
    if (t.receipt_path) await deleteReceipt(t.receipt_path)
    await refresh()
  }
  async function togglePaid(t: Transaction) {
    setItems(list => list.map(x => (x.id === t.id ? { ...x, is_paid: !x.is_paid } : x)))
    await (await db()).put('transactions', { ...t, is_paid: !t.is_paid })
  }

  async function createProfile(name: string, emoji: string) {
    const p: FinanceProfile = { id: newId(), name, emoji, opening_balance: 0, monthly_goal: 0, created_at: nowIso() }
    await (await db()).put('profiles', p)
    setProfiles(list => [...list, p])
    await switchProfile(p.id)
  }
  async function updateProfile(id: string, patch: Partial<Pick<FinanceProfile, 'name' | 'emoji' | 'opening_balance' | 'monthly_goal'>>) {
    const d = await db()
    const cur = await d.get('profiles', id)
    if (!cur) return
    await d.put('profiles', { ...cur, ...patch })
    setProfiles(list => list.map(p => (p.id === id ? { ...p, ...patch } : p)))
  }
  async function deleteProfile(id: string) {
    if (profiles.length <= 1) throw new Error('Mantenha pelo menos um perfil.')
    const d = await db()
    const [txs, gls] = await Promise.all([d.getAllFromIndex('transactions', 'by_profile', id), d.getAllFromIndex('goals', 'by_profile', id)])
    for (const t of txs) { await d.delete('transactions', t.id); if (t.receipt_path) await deleteReceipt(t.receipt_path) }
    for (const g of gls) await d.delete('goals', g.id)
    await d.delete('profiles', id)
    const rest = profiles.filter(p => p.id !== id)
    setProfiles(rest)
    await switchProfile(rest[0].id)
  }

  async function saveGoal(data: { name: string; target: number; saved: number; deadline: string | null }, id?: string) {
    const profileId = need()
    const d = await db()
    const prev = id ? await d.get('goals', id) : undefined
    await d.put('goals', { ...data, id: id ?? newId(), profile_id: prev?.profile_id ?? profileId, created_at: prev?.created_at ?? nowIso() })
    await refresh()
  }
  async function deleteGoal(id: string) {
    await (await db()).delete('goals', id)
    await refresh()
  }

  const profile = profiles.find(p => p.id === activeId) ?? null
  return {
    profiles, profile, items, goals, loading, error, setError, reload,
    switchProfile, createProfile, updateProfile, deleteProfile,
    saveTransaction, insertMany, deleteTransaction, togglePaid, saveGoal, deleteGoal,
  }
}
export type Finance = ReturnType<typeof useFinance>
