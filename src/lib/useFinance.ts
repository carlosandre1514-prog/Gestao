import { useCallback, useEffect, useState } from 'react'
import { db, deleteReceipt, markDeleted, newId, nowIso, requestPersistence } from './db'
import type { Category, FinanceProfile, Goal, Transaction, TransactionInput, TransactionKind } from '../types'

const ACTIVE_KEY = 'finora.activeProfile'

const byDateDesc = (a: Transaction, b: Transaction) =>
  b.occurred_on.localeCompare(a.occurred_on) || (b.occurred_time ?? '').localeCompare(a.occurred_time ?? '') || b.created_at.localeCompare(a.created_at)

/** Lê e grava tudo no banco interno do aparelho (IndexedDB). */
export function useFinance() {
  const [profiles, setProfiles] = useState<FinanceProfile[]>([])
  const [activeId, setActiveIdState] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [items, setItems] = useState<Transaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [categories, setCategories] = useState<Category[]>([])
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
      setCategories((await d.getAll('categories')).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))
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
    const at = nowIso()
    await d.put('transactions', { ...data, id: id ?? newId(), profile_id: prev?.profile_id ?? profileId, created_at: prev?.created_at ?? at, updated_at: at })
    await refresh()
  }
  async function insertMany(rows: TransactionInput[]) {
    const profileId = need()
    const tx = (await db()).transaction('transactions', 'readwrite')
    const at = nowIso()
    for (const r of rows) await tx.store.put({ ...r, id: newId(), profile_id: profileId, created_at: at, updated_at: at })
    await tx.done
    await refresh()
  }
  async function deleteTransaction(t: Transaction) {
    await (await db()).delete('transactions', t.id)
    await markDeleted('transactions', [t.id])
    if (t.receipt_path) await deleteReceipt(t.receipt_path)
    await refresh()
  }
  async function togglePaid(t: Transaction) {
    const next = { ...t, is_paid: !t.is_paid, updated_at: nowIso() }
    setItems(list => list.map(x => (x.id === t.id ? next : x)))
    await (await db()).put('transactions', next)
  }

  async function createProfile(name: string, emoji: string) {
    const at = nowIso()
    const p: FinanceProfile = { id: newId(), name, emoji, opening_balance: 0, monthly_goal: 0, created_at: at, updated_at: at }
    await (await db()).put('profiles', p)
    setProfiles(list => [...list, p])
    await switchProfile(p.id)
  }
  async function updateProfile(id: string, patch: Partial<Pick<FinanceProfile, 'name' | 'emoji' | 'opening_balance' | 'monthly_goal'>>) {
    const d = await db()
    const cur = await d.get('profiles', id)
    if (!cur) return
    const next = { ...cur, ...patch, updated_at: nowIso() }
    await d.put('profiles', next)
    setProfiles(list => list.map(p => (p.id === id ? next : p)))
  }
  async function deleteProfile(id: string) {
    if (profiles.length <= 1) throw new Error('Mantenha pelo menos um perfil.')
    const d = await db()
    const [txs, gls] = await Promise.all([d.getAllFromIndex('transactions', 'by_profile', id), d.getAllFromIndex('goals', 'by_profile', id)])
    for (const t of txs) { await d.delete('transactions', t.id); if (t.receipt_path) await deleteReceipt(t.receipt_path) }
    for (const g of gls) await d.delete('goals', g.id)
    await d.delete('profiles', id)
    await markDeleted('transactions', txs.map(t => t.id))
    await markDeleted('goals', gls.map(g => g.id))
    await markDeleted('profiles', [id])
    const rest = profiles.filter(p => p.id !== id)
    setProfiles(rest)
    await switchProfile(rest[0].id)
  }

  async function saveGoal(data: { name: string; target: number; saved: number; deadline: string | null }, id?: string) {
    const profileId = need()
    const d = await db()
    const prev = id ? await d.get('goals', id) : undefined
    const at = nowIso()
    await d.put('goals', { ...data, id: id ?? newId(), profile_id: prev?.profile_id ?? profileId, created_at: prev?.created_at ?? at, updated_at: at })
    await refresh()
  }
  async function deleteGoal(id: string) {
    await (await db()).delete('goals', id)
    await markDeleted('goals', [id])
    await refresh()
  }

  /* ── Categorias personalizadas (valem para todos os perfis) ── */
  const loadCategories = async () => setCategories((await (await db()).getAll('categories')).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))
  async function saveCategory(data: { name: string; kind: TransactionKind; color: string }, id?: string) {
    const name = data.name.trim().replace(/\s+/g, ' ')
    if (!name) throw new Error('Dê um nome para a categoria.')
    const d = await db()
    const all = await d.getAll('categories')
    if (all.some(c => c.id !== id && c.kind === data.kind && c.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe uma categoria com esse nome.')
    const prev = id ? all.find(c => c.id === id) : undefined
    const at = nowIso()
    const cat: Category = { id: id ?? newId(), name, kind: data.kind, color: data.color, created_at: prev?.created_at ?? at, updated_at: at }
    await d.put('categories', cat)
    // renomeou: os lançamentos acompanham o novo nome
    if (prev && prev.name !== name) {
      const tx = d.transaction('transactions', 'readwrite')
      for (const t of await tx.store.getAll()) if (t.kind === prev.kind && t.category === prev.name) await tx.store.put({ ...t, category: name, updated_at: at })
      await tx.done
      await refresh()
    }
    await loadCategories()
    return cat
  }
  async function deleteCategory(c: Category) {
    await (await db()).delete('categories', c.id)
    await markDeleted('categories', [c.id])
    await loadCategories()
  }

  const profile = profiles.find(p => p.id === activeId) ?? null
  return {
    profiles, profile, items, goals, categories, saveCategory, deleteCategory, loading, error, setError, reload,
    switchProfile, createProfile, updateProfile, deleteProfile,
    saveTransaction, insertMany, deleteTransaction, togglePaid, saveGoal, deleteGoal,
  }
}
export type Finance = ReturnType<typeof useFinance>
