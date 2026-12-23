import type { Budget, Card, Category, FinanceProfile, Goal, Recurrence, Transaction, TransactionInput, TransactionKind } from '../types'
import { announceChange, db, forgetReceiptUrl, newId, nowIso, STORES, type DataStore } from './db'
import { currentMonthLocal, dayIn, monthsBetween, normText, round2, settledBy, shiftMonth, todayLocal } from './finance'
import { invoiceMonthFor } from './cards'
import { buildInstallments, missingOccurrences, occurrenceId, type InstallmentPlan } from './series'
import { budgetId } from './budgets'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './categories'

/** Tudo o que grava no banco passa por aqui: cada ação é uma transação só (ou grava tudo, ou nada) e pode ser desfeita. */

interface RowOf {
  profiles: FinanceProfile; transactions: Transaction; goals: Goal; categories: Category; recurrences: Recurrence; cards: Card; budgets: Budget
}
export type Undo = () => Promise<void>
type Stamped = { id: string; created_at?: string; updated_at?: string }

interface Writer {
  at: string
  get: <S extends DataStore>(store: S, id: string) => Promise<RowOf[S] | undefined>
  /** Todos os registros de um perfil. */
  mine: <S extends Exclude<DataStore, 'profiles' | 'categories'>>(store: S, profileId: string) => Promise<RowOf[S][]>
  put: <S extends DataStore>(store: S, rec: Omit<RowOf[S], 'created_at'> & { created_at?: string }) => Promise<void>
  remove: (store: DataStore, id: string) => Promise<void>
  /** Marca um id como apagado mesmo que ele não exista (o mês de uma conta fixa que não deve voltar). */
  bury: (id: string) => Promise<void>
  /** Guarda a foto junto com o lançamento: ou entram os dois, ou nenhum. */
  photo: (blob: Blob) => Promise<string>
}

async function change(work: (w: Writer) => Promise<void>, opts: { tombstones?: boolean } = {}): Promise<Undo> {
  const tx = (await db()).transaction([...STORES, 'deleted', 'receipts'], 'readwrite')
  const at = nowIso()
  const before = new Map<string, { store: DataStore; id: string; rec?: Stamped }>()
  const photos = new Map<string, { id: string; blob: Blob; created_at: string }>()
  const remember = (store: DataStore, id: string, rec?: Stamped) => { const k = `${store}/${id}`; if (!before.has(k)) before.set(k, { store, id, rec }) }
  const w: Writer = {
    at,
    get: async (s, id) => (await tx.objectStore(s).get(id)) as never,
    mine: async (s, pid) => (await tx.objectStore(s).index('by_profile').getAll(pid as never)) as never,
    put: async (s, rec) => {
      const prev = (await tx.objectStore(s).get(rec.id)) as Stamped | undefined
      remember(s, rec.id, prev)
      await tx.objectStore(s).put({ ...rec, created_at: prev?.created_at ?? (rec as Stamped).created_at ?? at, updated_at: at } as never)
      await tx.objectStore('deleted').delete(rec.id)
    },
    photo: async blob => { const id = newId(); await tx.objectStore('receipts').put({ id, blob, created_at: at }); return id },
    bury: async id => { if (opts.tombstones !== false) await tx.objectStore('deleted').put({ id, store: 'transactions', deleted_at: at }) },
    remove: async (s, id) => {
      const prev = (await tx.objectStore(s).get(id)) as Stamped | undefined
      if (!prev) return
      remember(s, id, prev)
      await tx.objectStore(s).delete(id)
      if (opts.tombstones !== false) await tx.objectStore('deleted').put({ id, store: s, deleted_at: at })
      const photo = s === 'transactions' ? (prev as Transaction).receipt_path : null
      const rec = photo ? await tx.objectStore('receipts').get(photo) : undefined
      if (rec) { photos.set(rec.id, rec); await tx.objectStore('receipts').delete(rec.id); forgetReceiptUrl(rec.id) }
    },
  }
  try { await work(w); await tx.done } catch (e) {
    try { tx.abort() } catch { /* já tinha sido cancelada */ }
    await tx.done.catch(() => {})
    throw e
  }
  announceChange()
  return async () => {
    if (photos.size) { const t = (await db()).transaction('receipts', 'readwrite'); for (const p of photos.values()) await t.store.put(p); await t.done }
    await change(async u => { for (const b of before.values()) if (b.rec) await u.put(b.store, b.rec as never); else await u.remove(b.store, b.id) }, opts)
  }
}

/* ───────────── Leitura ───────────── */
/** Até quantos meses à frente as contas fixas já aparecem lançadas. */
export const AHEAD = 3
const MAX_AHEAD = 24

export interface ProfileData { items: Transaction[]; goals: Goal[]; recurrences: Recurrence[]; cards: Card[]; budgets: Budget[] }

const byDateDesc = (a: Transaction, b: Transaction) =>
  b.occurred_on.localeCompare(a.occurred_on) || (b.occurred_time ?? '').localeCompare(a.occurred_time ?? '') || b.created_at.localeCompare(a.created_at)
const byCreated = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at)

/** Carrega o perfil e completa os lançamentos das contas fixas até `upTo` (padrão: 3 meses à frente). */
export async function loadProfile(profileId: string, upTo?: string): Promise<ProfileData> {
  const d = await db(), now = currentMonthLocal()
  const min = shiftMonth(now, AHEAD), max = shiftMonth(now, MAX_AHEAD)
  const horizon = upTo && upTo > min ? (upTo > max ? max : upTo) : min
  const [items, goals, recurrences, cards, budgets] = await Promise.all([
    d.getAllFromIndex('transactions', 'by_profile', profileId), d.getAllFromIndex('goals', 'by_profile', profileId),
    d.getAllFromIndex('recurrences', 'by_profile', profileId), d.getAllFromIndex('cards', 'by_profile', profileId), d.getAllFromIndex('budgets', 'by_profile', profileId),
  ])
  if (recurrences.length) {
    const deleted = new Set((await d.getAllKeys('deleted')))
    const cardOf = new Map(cards.map(c => [c.id, c]))
    const missing: Transaction[] = []
    for (const r of recurrences) missing.push(...missingOccurrences(r, [...items, ...missing], deleted, horizon, cardOf.get(r.card_id ?? '')))
    if (missing.length) {
      const t = d.transaction('transactions', 'readwrite')
      // outra aba pode ter criado (e a pessoa já ter editado) o mesmo lançamento neste meio-tempo: não sobrescreve
      for (const m of missing) if (!(await t.store.get(m.id))) { await t.store.put(m); items.push(m) }
      await t.done
    }
  }
  return { items: items.sort(byDateDesc), goals: goals.sort(byCreated), recurrences: recurrences.sort((a, b) => a.day - b.day), cards: cards.sort(byCreated), budgets }
}

export async function loadProfiles() {
  const d = await db()
  let list = await d.getAll('profiles')
  if (!list.some(p => !p.demo)) {
    // confere de novo dentro da gravação: duas leituras ao mesmo tempo (ou duas abas) criariam um perfil cada uma
    const t = d.transaction('profiles', 'readwrite')
    list = await t.store.getAll()
    if (!list.some(p => !p.demo)) {
      const first: FinanceProfile = { id: newId(), name: 'Pessoal', emoji: 'casa', opening_balance: 0, monthly_goal: 0, created_at: nowIso() }
      await t.store.put(first)
      list = [first, ...list]
    }
    await t.done
  }
  return list.sort((a, b) => Number(!!a.demo) - Number(!!b.demo) || byCreated(a, b))
}
export const loadCategories = async () => (await (await db()).getAll('categories')).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

/* ───────────── Lançamentos ───────────── */
export type Repeat =
  | { type: 'once' }
  | { type: 'monthly'; every: number; auto_paid: boolean }
  | { type: 'installments'; plan: InstallmentPlan }
/** one = só este · next = este e os próximos · all = todas as parcelas */
export type Scope = 'one' | 'next' | 'all'

/** Quando a pessoa marca "pago" num lançamento de data futura, o dinheiro saiu hoje (ou no dia informado). */
function paidOn(input: Pick<TransactionInput, 'is_paid' | 'occurred_on' | 'paid_on'>, prev?: Transaction) {
  if (!input.is_paid) return null
  if (input.paid_on) return input.paid_on
  const today = todayLocal()
  // já estava pago e a data foi corrigida para a frente: o dinheiro saiu quando saiu
  if (prev?.is_paid) return prev.paid_on ?? (input.occurred_on > today && prev.occurred_on <= today ? prev.occurred_on : null)
  return input.occurred_on > today ? today : null
}
/** Já foi pago de verdade? O débito automático de um dia que ainda não chegou está marcado, mas pode mudar ou sair. */
const isDone = (t: Transaction) => t.is_paid && (!!t.card_id || settledBy(t, todayLocal()))
const ruleFrom = (input: TransactionInput) => ({
  kind: input.kind, description: input.description, amount: input.amount, category: input.category, method: input.method,
  merchant: input.merchant, card_id: input.card_id ?? null, day: Number(input.occurred_on.slice(8, 10)),
})

async function createRule(w: Writer, profileId: string, input: TransactionInput, repeat: { every: number; auto_paid: boolean }, existingId?: string) {
  const id = newId(), month = input.occurred_on.slice(0, 7), every = Math.max(1, repeat.every)
  // lançamento antigo: a conta passa a se repetir daqui para a frente, sem inventar os meses que já passaram
  const behind = Math.max(0, monthsBetween(month, currentMonthLocal()))
  const start = shiftMonth(month, Math.ceil(behind / every) * every)
  const auto_paid = !input.card_id && repeat.auto_paid
  await w.put('recurrences', { ...ruleFrom(input), id, profile_id: profileId, every, start, end: null, auto_paid })
  // débito automático com a primeira data à frente: o dinheiro só sai no dia
  const first = auto_paid && input.occurred_on > todayLocal() ? { ...input, is_paid: true, paid_on: null } : input
  await w.put('transactions', { ...first, is_fixed: true, id: existingId ?? occurrenceId(id, month), profile_id: profileId, recurrence_id: id, recurrence_month: month })
}

export function createTransaction(profileId: string, input: TransactionInput, repeat: Repeat = { type: 'once' }, photo?: Blob | null) {
  return change(async w => {
    const data = { ...input, paid_on: paidOn(input), receipt_path: photo ? await w.photo(photo) : input.receipt_path }
    if (repeat.type === 'monthly') return createRule(w, profileId, data, repeat)
    const rows = repeat.type === 'installments' ? buildInstallments(data, repeat.plan, newId()) : [data]
    for (const r of rows) await w.put('transactions', { ...r, id: newId(), profile_id: profileId })
  })
}

export function updateTransaction(profileId: string, id: string, input: TransactionInput, scope: Scope = 'one', repeat: Repeat = { type: 'once' }, photo?: Blob | null) {
  return change(async w => {
    const prev = await w.get('transactions', id)
    if (!prev) throw new Error('Este lançamento não existe mais.')
    const next: Transaction = { ...prev, ...input, paid_on: paidOn(input, prev), receipt_path: photo ? await w.photo(photo) : input.receipt_path }
    const rule = prev.recurrence_id ? await w.get('recurrences', prev.recurrence_id) : undefined
    if (repeat.type === 'monthly' && !rule) return createRule(w, prev.profile_id ?? profileId, next, repeat, id)
    await w.put('transactions', next)
    if (scope === 'one') return

    const card = next.card_id ? await w.get('cards', next.card_id) : undefined
    const siblings = await w.mine('transactions', prev.profile_id ?? profileId)
    // o dia só muda se a pessoa trocou o dia: a conta do dia 31 não vira 28 porque foi editada em fevereiro
    const dayOf = (iso: string) => Number(iso.slice(8, 10)), newDay = dayOf(next.occurred_on) !== dayOf(prev.occurred_on) ? dayOf(next.occurred_on) : null
    /** Aplica a mudança aos outros lançamentos da mesma conta; os que já foram pagos só mudam de nome e categoria. */
    const apply = async (t: Transaction, month: string) => {
      const base = { ...t, description: next.description, category: next.category, merchant: next.merchant }
      if (isDone(t)) return w.put('transactions', base)
      const occurred_on = dayIn(month, newDay ?? rule?.day ?? dayOf(t.occurred_on))
      await w.put('transactions', {
        ...base, kind: next.kind, amount: next.amount, method: next.method, card_id: next.card_id ?? null, occurred_on,
        is_paid: t.is_paid && !next.card_id, // no cartão, quem paga é a fatura
        invoice_month: card ? (t.installment && prev.invoice_month && next.invoice_month ? shiftMonth(next.invoice_month, monthsBetween(prev.invoice_month, t.invoice_month ?? prev.invoice_month)) : invoiceMonthFor(occurred_on, card)) : null,
      })
    }
    if (prev.recurrence_id) {
      const from = prev.recurrence_month ?? prev.occurred_on.slice(0, 7)
      if (rule) await w.put('recurrences', { ...rule, ...ruleFrom(next), day: newDay ?? rule.day, auto_paid: next.card_id ? false : rule.auto_paid })
      for (const t of siblings) if (t.recurrence_id === prev.recurrence_id && t.id !== id && (t.recurrence_month ?? '') > from) await apply(t, t.recurrence_month!)
    } else if (prev.series_id && prev.installment) {
      for (const t of siblings) if (t.series_id === prev.series_id && t.id !== id && (scope === 'all' || t.installment!.n > prev.installment.n)) await apply(t, shiftMonth(next.occurred_on.slice(0, 7), t.installment!.n - prev.installment.n))
    }
  })
}

/** Encerra a conta fixa: o último lançamento é o de `lastMonth`. Os seguintes saem, menos os que já foram pagos adiantado. */
async function endRule(w: Writer, rule: Recurrence, lastMonth: string) {
  for (const t of await w.mine('transactions', rule.profile_id)) if (t.recurrence_id === rule.id && (t.recurrence_month ?? '') > lastMonth && !isDone(t)) await w.remove('transactions', t.id)
  if (lastMonth < rule.start) await w.remove('recurrences', rule.id)
  else await w.put('recurrences', { ...rule, end: lastMonth })
}

export function deleteTransaction(t: Transaction, scope: Scope = 'one', opts?: { tombstones?: boolean }) {
  return change(async w => {
    await w.remove('transactions', t.id)
    if (t.recurrence_id && t.recurrence_month) await w.bury(occurrenceId(t.recurrence_id, t.recurrence_month))
    if (scope === 'one') return
    if (t.recurrence_id) {
      const rule = await w.get('recurrences', t.recurrence_id)
      if (rule) await endRule(w, rule, shiftMonth(t.recurrence_month ?? t.occurred_on.slice(0, 7), -1))
    } else if (t.series_id && t.installment) {
      for (const s of await w.mine('transactions', t.profile_id!)) if (s.series_id === t.series_id && (scope === 'all' || s.installment!.n > t.installment.n)) await w.remove('transactions', s.id)
    }
  }, opts)
}

export function stopRecurrence(ruleId: string, lastMonth = currentMonthLocal()) {
  return change(async w => { const r = await w.get('recurrences', ruleId); if (r) await endRule(w, r, lastMonth) })
}

export function setPaid(t: Transaction, paid: boolean, day = todayLocal()) {
  return change(async w => {
    const cur = await w.get('transactions', t.id)
    if (cur) await w.put('transactions', { ...cur, is_paid: paid, paid_on: paid && cur.occurred_on !== day ? day : null })
  })
}

export interface ImportPlan {
  create: TransactionInput[]
  settle: { id: string; day: string; ref: string | null; amount: number }[]
  /** Faturas de cartão que este extrato mostra pagas. */
  invoices?: { card_id: string; month: string; day: string }[]
}
/** Paga a fatura inteira: só aqui o dinheiro das compras sai do saldo. */
async function settleInvoice(w: Writer, profileId: string, cardId: string, month: string, day: string) {
  for (const t of await w.mine('transactions', profileId)) if (t.card_id === cardId && t.invoice_month === month && !t.is_paid) await w.put('transactions', { ...t, is_paid: true, paid_on: day })
}
export function importRows(profileId: string, plan: ImportPlan) {
  return change(async w => {
    for (const r of plan.create) await w.put('transactions', { ...r, id: newId(), profile_id: profileId })
    for (const s of plan.settle) {
      const cur = await w.get('transactions', s.id)
      if (cur) await w.put('transactions', { ...cur, is_paid: true, paid_on: s.day, import_ref: s.ref })
    }
    for (const f of plan.invoices ?? []) await settleInvoice(w, profileId, f.card_id, f.month, f.day)
  })
}

/* ───────────── Cartões ───────────── */
export type CardInput = Pick<Card, 'name' | 'color' | 'limit' | 'closing_day' | 'due_day'>
export async function saveCard(profileId: string, data: CardInput, id: string = newId()) {
  const name = data.name.trim().replace(/\s+/g, ' ')
  if (!name) throw new Error('Dê um nome para o cartão.')
  const okDay = (n: number) => Number.isInteger(n) && n >= 1 && n <= 31
  if (!okDay(data.closing_day) || !okDay(data.due_day)) throw new Error('Os dias de fechamento e vencimento vão de 1 a 31.')
  if (data.closing_day === data.due_day) throw new Error('O fechamento e o vencimento não podem ser no mesmo dia.')
  if (!(data.limit >= 0)) throw new Error('Confira o limite do cartão.')
  await change(async w => {
    const prev = await w.get('cards', id)
    await w.put('cards', { ...prev, ...data, name, id, profile_id: prev?.profile_id ?? profileId })
    // mudou o ciclo: as compras ainda não pagas vão para a fatura certa; faturas pagas ficam como estavam
    if (prev && (prev.closing_day !== data.closing_day || prev.due_day !== data.due_day)) {
      for (const t of await w.mine('transactions', prev.profile_id)) if (t.card_id === id && !t.is_paid && t.invoice_month === invoiceMonthFor(t.occurred_on, prev)) await w.put('transactions', { ...t, invoice_month: invoiceMonthFor(t.occurred_on, data) })
    }
  })
  return (await (await db()).get('cards', id))!
}
export function deleteCard(card: Card) {
  return change(async w => {
    for (const t of await w.mine('transactions', card.profile_id)) if (t.card_id === card.id) await w.put('transactions', { ...t, card_id: null, invoice_month: null })
    for (const r of await w.mine('recurrences', card.profile_id)) if (r.card_id === card.id) await w.put('recurrences', { ...r, card_id: null })
    await w.remove('cards', card.id)
  })
}
export const payInvoice = (card: Card, month: string, day = todayLocal()) => change(w => settleInvoice(w, card.profile_id, card.id, month, day))
export function reopenInvoice(card: Card, month: string) {
  return change(async w => { for (const t of await w.mine('transactions', card.profile_id)) if (t.card_id === card.id && t.invoice_month === month && t.is_paid) await w.put('transactions', { ...t, is_paid: false, paid_on: null }) })
}

/* ───────────── Metas e limites ───────────── */
export type GoalInput = Pick<Goal, 'name' | 'target' | 'saved' | 'deadline'>
export const saveGoal = (profileId: string, data: GoalInput, id: string = newId()) => change(async w => { const prev = await w.get('goals', id); await w.put('goals', { ...data, id, profile_id: prev?.profile_id ?? profileId }) })
export const deleteGoal = (id: string) => change(w => w.remove('goals', id))
export function saveBudget(profileId: string, category: string, amount: number) {
  if (!(amount > 0)) throw new Error('Informe um limite maior que zero.')
  return change(w => w.put('budgets', { id: budgetId(profileId, category), profile_id: profileId, category, amount }))
}
export const deleteBudget = (id: string) => change(w => w.remove('budgets', id))

/* ───────────── Categorias (valem para todos os perfis) ───────────── */
export async function saveCategory(data: { name: string; kind: TransactionKind; color: string }, id: string = newId()) {
  const typed = data.name.trim().replace(/\s+/g, ' ')
  if (!typed) throw new Error('Dê um nome para a categoria.')
  // "alimentacao" é a Alimentação que já existe no app: assim os gastos não se dividem em duas
  const name = (data.kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).find(c => normText(c) === normText(typed)) ?? typed
  const all = await loadCategories()
  if (all.some(c => c.id !== id && c.kind === data.kind && c.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe uma categoria com esse nome.')
  const profiles = await (await db()).getAllKeys('profiles')
  await change(async w => {
    const prev = await w.get('categories', id)
    await w.put('categories', { id, name, kind: data.kind, color: data.color })
    if (!prev || prev.name === name) return
    // renomeou: lançamentos, contas fixas e limites acompanham o novo nome
    for (const pid of profiles) {
      for (const t of await w.mine('transactions', pid)) if (t.kind === prev.kind && t.category === prev.name) await w.put('transactions', { ...t, category: name })
      for (const r of await w.mine('recurrences', pid)) if (r.kind === prev.kind && r.category === prev.name) await w.put('recurrences', { ...r, category: name })
      if (prev.kind === 'expense') for (const b of await w.mine('budgets', pid)) if (b.category === prev.name) {
        // a outra categoria já tinha limite: os gastos se juntam, os limites também
        const other = await w.get('budgets', budgetId(pid, name))
        await w.remove('budgets', b.id)
        await w.put('budgets', { ...b, id: budgetId(pid, name), category: name, amount: round2(b.amount + (other?.amount ?? 0)) })
      }
    }
  })
  return (await (await db()).get('categories', id))!
}
export const deleteCategory = (c: Category) => change(w => w.remove('categories', c.id))

/* ───────────── Perfis ───────────── */
export async function createProfile(name: string, emoji: string) {
  const id = newId()
  await change(w => w.put('profiles', { id, name, emoji, opening_balance: 0, monthly_goal: 0 }))
  return id
}
export const updateProfile = (id: string, patch: Partial<Pick<FinanceProfile, 'name' | 'emoji' | 'opening_balance' | 'monthly_goal'>>) =>
  change(async w => { const cur = await w.get('profiles', id); if (cur) await w.put('profiles', { ...cur, ...patch }) })
export async function deleteProfile(id: string) {
  const demo = (await (await db()).get('profiles', id))?.demo
  await change(async w => {
    for (const s of ['transactions', 'goals', 'recurrences', 'cards', 'budgets'] as const) for (const r of await w.mine(s, id)) await w.remove(s, r.id)
    await w.remove('profiles', id)
  }, { tombstones: !demo })
}

/* ───────────── Demonstração ───────────── */
export const DEMO_ID = 'demo'
export async function loadDemo() {
  const { demoData } = await import('./demo')
  const data = demoData(todayLocal())
  const t = (await db()).transaction([...STORES], 'readwrite')
  for (const s of STORES) for (const r of data[s] ?? []) await t.objectStore(s).put(r as never)
  await t.done
  announceChange()
}
