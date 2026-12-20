import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Category, FinanceProfile, Goal, Transaction } from '../types'

/**
 * Banco de dados local (IndexedDB) — tudo fica guardado no próprio aparelho, inclusive as fotos.
 * Nada é enviado para a internet.
 */
interface ReceiptRecord { id: string; blob: Blob; created_at: string }
export type DataStore = 'profiles' | 'transactions' | 'goals' | 'categories'
/** Marca de exclusão: impede que um backup antigo "ressuscite" algo que você apagou. */
export interface Tombstone { id: string; store: DataStore; deleted_at: string }
interface FinoraDB extends DBSchema {
  profiles: { key: string; value: FinanceProfile }
  transactions: { key: string; value: Transaction; indexes: { by_profile: string } }
  goals: { key: string; value: Goal; indexes: { by_profile: string } }
  receipts: { key: string; value: ReceiptRecord }
  categories: { key: string; value: Category }
  deleted: { key: string; value: Tombstone }
}

let dbPromise: Promise<IDBPDatabase<FinoraDB>> | null = null
export function db() {
  dbPromise ??= openDB<FinoraDB>('finora', 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('profiles', { keyPath: 'id' })
        d.createObjectStore('transactions', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
        d.createObjectStore('goals', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
        d.createObjectStore('receipts', { keyPath: 'id' })
      }
      if (oldVersion < 2) {
        d.createObjectStore('categories', { keyPath: 'id' })
        d.createObjectStore('deleted', { keyPath: 'id' })
      }
    },
  })
  return dbPromise
}

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()
/** Data da última alteração de um registro (registros antigos não tinham updated_at). */
export const stampOf = (r: { updated_at?: string; created_at?: string }) => r.updated_at ?? r.created_at ?? ''
export async function markDeleted(store: DataStore, ids: string[]) {
  const tx = (await db()).transaction('deleted', 'readwrite')
  const at = nowIso()
  for (const id of ids) await tx.store.put({ id, store, deleted_at: at })
  await tx.done
}

/** Pede ao navegador para nunca apagar estes dados automaticamente (ex.: quando falta espaço). */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return false
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
export async function storageInfo() {
  const persisted = (await navigator.storage?.persisted?.()) ?? false
  const est = await navigator.storage?.estimate?.()
  return { persisted, usage: est?.usage ?? 0, quota: est?.quota ?? 0 }
}

/* ───────────── Fotos ───────────── */
export async function saveReceiptBlob(blob: Blob) {
  const id = newId()
  await (await db()).put('receipts', { id, blob, created_at: nowIso() })
  return id
}
const urlCache = new Map<string, string>()
export async function receiptUrl(id: string) {
  if (urlCache.has(id)) return urlCache.get(id)!
  const rec = await (await db()).get('receipts', id)
  if (!rec) return null
  const url = URL.createObjectURL(rec.blob)
  urlCache.set(id, url)
  return url
}
export async function deleteReceipt(id: string) {
  await (await db()).delete('receipts', id)
  const url = urlCache.get(id)
  if (url) { URL.revokeObjectURL(url); urlCache.delete(id) }
}

/* ───────────── Backup ───────────── */
const BACKUP_KEY = 'finora.lastBackup'
export const lastBackupAt = () => localStorage.getItem(BACKUP_KEY)
export function markBackupDone(at = nowIso()) { localStorage.setItem(BACKUP_KEY, at) }

const blobToB64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b) })
const b64ToBlob = async (dataUrl: string) => (await fetch(dataUrl)).blob()

interface BackupFile {
  app: 'finora'; version: 1 | 2; exported_at: string
  profiles: FinanceProfile[]; transactions: Transaction[]; goals: Goal[]
  categories?: Category[]; deleted?: Tombstone[]
  receipts: { id: string; created_at: string; data: string }[]
}

const STORES: DataStore[] = ['profiles', 'transactions', 'goals', 'categories']
const LABEL: Record<DataStore, [string, string]> = { profiles: ['perfil', 'perfis'], transactions: ['lançamento', 'lançamentos'], goals: ['meta', 'metas'], categories: ['categoria', 'categorias'] }

/** O que mudou neste aparelho desde o último backup (novos, alterados e excluídos). */
export async function changesSinceBackup() {
  const d = await db()
  const since = lastBackupAt() ?? ''
  const out = { created: 0, updated: 0, removed: 0, total: 0, photos: 0 }
  for (const s of STORES) for (const r of await d.getAll(s)) {
    out.total++
    if ((r.created_at ?? '') > since) out.created++
    else if (stampOf(r) > since) out.updated++
  }
  out.removed = (await d.getAll('deleted')).filter(t => t.deleted_at > since).length
  out.photos = await d.count('receipts')
  return out
}

/**
 * Gera o arquivo de backup com a versão mais recente de TODOS os dados do app
 * (todos os perfis, lançamentos, metas, categorias, comprovantes e fotos).
 * Cada item leva um id fixo e a data da última alteração — assim, ao restaurar,
 * o app mescla em vez de duplicar.
 */
export async function exportBackup(): Promise<File> {
  const d = await db()
  const [profiles, transactions, goals, categories, deleted, receipts] = await Promise.all([d.getAll('profiles'), d.getAll('transactions'), d.getAll('goals'), d.getAll('categories'), d.getAll('deleted'), d.getAll('receipts')])
  const body: BackupFile = {
    app: 'finora', version: 2, exported_at: nowIso(), profiles, transactions, goals, categories, deleted,
    receipts: await Promise.all(receipts.map(async r => ({ id: r.id, created_at: r.created_at, data: await blobToB64(r.blob) }))),
  }
  const stamp = new Date().toISOString().slice(0, 10)
  return new File([JSON.stringify(body)], `finora-backup-${stamp}.json`, { type: 'application/json' })
}

export interface MergeResult { added: number; updated: number; same: number; removed: number; photos: number; details: string }

/**
 * Mescla um arquivo de backup com os dados do aparelho, sem duplicar:
 * - item que não existe aqui → é acrescentado;
 * - item que existe nos dois → fica a versão alterada por último;
 * - item igual → nada muda;
 * - item excluído (em qualquer um dos lados) depois da última alteração → continua excluído.
 */
export async function mergeBackup(file: File): Promise<MergeResult> {
  let data: BackupFile
  try { data = JSON.parse(await file.text()) } catch { throw new Error('Arquivo inválido.') }
  if (data?.app !== 'finora' || !Array.isArray(data.profiles) || !Array.isArray(data.transactions)) throw new Error('Este arquivo não é um backup do Finora.')
  const photos = await Promise.all((data.receipts ?? []).map(async r => ({ id: r.id, created_at: r.created_at, blob: await b64ToBlob(r.data) })))

  const d = await db()
  const tx = d.transaction(['profiles', 'transactions', 'goals', 'categories', 'deleted', 'receipts'], 'readwrite')
  const res: MergeResult = { added: 0, updated: 0, same: 0, removed: 0, photos: 0, details: '' }
  const perStore: string[] = []

  // 1) exclusões: junta as dos dois lados (fica a mais recente)
  const tombs = new Map<string, Tombstone>()
  for (const t of await tx.objectStore('deleted').getAll()) tombs.set(t.id, t)
  for (const t of data.deleted ?? []) {
    const cur = tombs.get(t.id)
    if (!cur || t.deleted_at > cur.deleted_at) { tombs.set(t.id, t); await tx.objectStore('deleted').put(t) }
  }

  // 2) categorias com o mesmo nome e tipo contam como a mesma (não repete)
  const localCats = await tx.objectStore('categories').getAll()
  const catKey = (c: Category) => `${c.kind}:${c.name.trim().toLowerCase()}`
  const catByName = new Map(localCats.map(c => [catKey(c), c.id]))

  const incoming: Record<DataStore, { id: string; created_at?: string; updated_at?: string }[]> = {
    profiles: data.profiles, transactions: data.transactions, goals: data.goals ?? [], categories: data.categories ?? [],
  }
  for (const s of STORES) {
    const store = tx.objectStore(s)
    let added = 0
    for (const rec of incoming[s]) {
      if (s === 'categories') {
        const same = catByName.get(catKey(rec as Category))
        if (same && same !== rec.id) { res.same++; continue }
      }
      const tomb = tombs.get(rec.id)
      if (tomb && tomb.deleted_at >= stampOf(rec)) continue
      const local = await store.get(rec.id)
      if (!local) { await store.put(rec as never); res.added++; added++ }
      else if (stampOf(rec) > stampOf(local)) { await store.put(rec as never); res.updated++ }
      else res.same++
    }
    if (added) perStore.push(`${added} ${LABEL[s][added === 1 ? 0 : 1]}`)
  }

  // 3) aplica exclusões vindas do arquivo a itens que ainda existem aqui
  for (const t of tombs.values()) {
    const store = tx.objectStore(t.store)
    const local = await store.get(t.id)
    if (local && stampOf(local) <= t.deleted_at) {
      await store.delete(t.id); res.removed++
      const rp = (local as Transaction).receipt_path
      if (t.store === 'transactions' && rp) await tx.objectStore('receipts').delete(rp)
    }
  }

  // 4) fotos: nunca mudam depois de salvas, então só entram as que faltam
  for (const r of photos) {
    if (!(await tx.objectStore('receipts').get(r.id))) { await tx.objectStore('receipts').put(r); res.photos++ }
  }

  // 5) perfil vazio criado automaticamente num aparelho novo some ao restaurar
  if (data.profiles.length) {
    const incomingIds = new Set(data.profiles.map(p => p.id))
    const allTx = await tx.objectStore('transactions').getAll(), allGoals = await tx.objectStore('goals').getAll()
    for (const p of await tx.objectStore('profiles').getAll()) {
      if (incomingIds.has(p.id) || p.updated_at) continue
      if (!allTx.some(t => t.profile_id === p.id) && !allGoals.some(g => g.profile_id === p.id)) await tx.objectStore('profiles').delete(p.id)
    }
  }

  await tx.done
  urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear()
  res.details = perStore.join(', ')
  return res
}
