import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { FinanceProfile, Goal, Transaction, TransactionInput } from '../types'

const ACTIVE_KEY = 'finora.activeProfile'

/** Carrega perfis, lançamentos e metas do usuário (RLS garante que só vêm os dados dele). */
export function useFinance(enabled: boolean) {
  const [userId, setUserId] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<FinanceProfile[]>([])
  const [activeId, setActiveIdState] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY))
  const [items, setItems] = useState<Transaction[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const setActiveId = (id: string) => { localStorage.setItem(ACTIVE_KEY, id); setActiveIdState(id) }

  const loadProfiles = useCallback(async () => {
    if (!supabase) return null
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) throw new Error('Não foi possível iniciar a sessão. Ative "Allow anonymous sign-ins" no Supabase.')
    setUserId(auth.user.id)
    let { data, error } = await supabase.from('finance_profiles').select('*').order('created_at')
    if (error) throw error
    if (!data?.length) {
      // Primeiro acesso: cria o perfil "Pessoal" e adota lançamentos antigos sem perfil.
      const created = await supabase.from('finance_profiles').insert({ user_id: auth.user.id, name: 'Pessoal', emoji: '🏠' }).select().single()
      if (created.error) throw created.error
      await supabase.from('transactions').update({ profile_id: created.data.id }).is('profile_id', null)
      data = [created.data]
    }
    setProfiles(data as FinanceProfile[])
    const stored = localStorage.getItem(ACTIVE_KEY)
    const chosen = data.find(p => p.id === stored)?.id ?? data[0].id
    setActiveId(chosen)
    return chosen as string
  }, [])

  const loadData = useCallback(async (profileId: string) => {
    if (!supabase) return
    const [tx, gl] = await Promise.all([
      supabase.from('transactions').select('*').eq('profile_id', profileId).order('occurred_on', { ascending: false }).order('occurred_time', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
      supabase.from('goals').select('*').eq('profile_id', profileId).order('created_at'),
    ])
    if (tx.error) throw tx.error
    if (gl.error) throw gl.error
    setItems((tx.data ?? []) as Transaction[])
    setGoals((gl.data ?? []) as Goal[])
  }, [])

  const reload = useCallback(async () => {
    if (!supabase || !enabled) { setLoading(false); return }
    setLoading(true); setError('')
    try {
      const id = await loadProfiles()
      if (id) await loadData(id)
    } catch (e) { setError((e as { message?: string }).message ?? 'Erro ao carregar.') }
    setLoading(false)
  }, [enabled, loadProfiles, loadData])

  useEffect(() => { void reload() }, [reload])

  async function switchProfile(id: string) {
    setActiveId(id); setLoading(true)
    try { await loadData(id) } catch (e) { setError((e as { message?: string }).message ?? 'Erro ao carregar.') }
    setLoading(false)
  }

  function need() {
    if (!supabase || !userId || !activeId) throw new Error('Configure o Supabase antes de salvar.')
    return { db: supabase, userId, profileId: activeId }
  }
  const refresh = async () => { if (activeId) await loadData(activeId) }

  async function saveTransaction(data: TransactionInput, id?: string) {
    const { db, userId, profileId } = need()
    const res = id
      ? await db.from('transactions').update(data).eq('id', id)
      : await db.from('transactions').insert({ ...data, user_id: userId, profile_id: profileId })
    if (res.error) throw res.error
    await refresh()
  }
  async function insertMany(rows: TransactionInput[]) {
    const { db, userId, profileId } = need()
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from('transactions').insert(rows.slice(i, i + 500).map(r => ({ ...r, user_id: userId, profile_id: profileId })))
      if (error) throw error
    }
    await refresh()
  }
  async function deleteTransaction(tx: Transaction) {
    const { db } = need()
    const { error } = await db.from('transactions').delete().eq('id', tx.id)
    if (error) throw error
    if (tx.receipt_path) await db.storage.from('receipts').remove([tx.receipt_path])
    await refresh()
  }
  async function togglePaid(tx: Transaction) {
    const { db } = need()
    setItems(list => list.map(x => (x.id === tx.id ? { ...x, is_paid: !x.is_paid } : x)))
    const { error } = await db.from('transactions').update({ is_paid: !tx.is_paid }).eq('id', tx.id)
    if (error) { setError(error.message); await refresh() }
  }

  async function createProfile(name: string, emoji: string) {
    const { db, userId } = need()
    const { data, error } = await db.from('finance_profiles').insert({ user_id: userId, name, emoji }).select().single()
    if (error) throw error
    setProfiles(p => [...p, data as FinanceProfile])
    await switchProfile(data.id)
  }
  async function updateProfile(id: string, patch: Partial<Pick<FinanceProfile, 'name' | 'emoji' | 'opening_balance' | 'monthly_goal'>>) {
    const { db } = need()
    const { error } = await db.from('finance_profiles').update(patch).eq('id', id)
    if (error) throw error
    setProfiles(list => list.map(p => (p.id === id ? { ...p, ...patch } : p)))
  }
  async function deleteProfile(id: string) {
    const { db } = need()
    if (profiles.length <= 1) throw new Error('Mantenha pelo menos um perfil.')
    const { error } = await db.from('finance_profiles').delete().eq('id', id)
    if (error) throw error
    const rest = profiles.filter(p => p.id !== id)
    setProfiles(rest)
    await switchProfile(rest[0].id)
  }

  async function saveGoal(data: { name: string; target: number; saved: number; deadline: string | null }, id?: string) {
    const { db, userId, profileId } = need()
    const res = id ? await db.from('goals').update(data).eq('id', id) : await db.from('goals').insert({ ...data, user_id: userId, profile_id: profileId })
    if (res.error) throw res.error
    await refresh()
  }
  async function deleteGoal(id: string) {
    const { db } = need()
    const { error } = await db.from('goals').delete().eq('id', id)
    if (error) throw error
    await refresh()
  }

  const profile = profiles.find(p => p.id === activeId) ?? null
  return {
    userId, profiles, profile, items, goals, loading, error, setError, reload,
    switchProfile, createProfile, updateProfile, deleteProfile,
    saveTransaction, insertMany, deleteTransaction, togglePaid, saveGoal, deleteGoal,
  }
}
export type Finance = ReturnType<typeof useFinance>
