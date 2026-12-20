import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { FinanceProfile, Goal, Transaction } from '../types'

/**
 * Banco de dados local (IndexedDB) — tudo fica guardado no próprio aparelho, inclusive as fotos.
 * Nada é enviado para a internet.
 */
interface ReceiptRecord { id: string; blob: Blob; created_at: string }
interface FinoraDB extends DBSchema {
  profiles: { key: string; value: FinanceProfile }
  transactions: { key: string; value: Transaction; indexes: { by_profile: string } }
  goals: { key: string; value: Goal; indexes: { by_profile: string } }
  receipts: { key: string; value: ReceiptRecord }
}

let dbPromise: Promise<IDBPDatabase<FinoraDB>> | null = null
export function db() {
  dbPromise ??= openDB<FinoraDB>('finora', 1, {
    upgrade(d) {
      d.createObjectStore('profiles', { keyPath: 'id' })
      d.createObjectStore('transactions', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
      d.createObjectStore('goals', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
      d.createObjectStore('receipts', { keyPath: 'id' })
    },
  })
  return dbPromise
}

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()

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

const blobToB64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b) })
const b64ToBlob = async (dataUrl: string) => (await fetch(dataUrl)).blob()

interface BackupFile {
  app: 'finora'; version: 1; exported_at: string
  profiles: FinanceProfile[]; transactions: Transaction[]; goals: Goal[]
  receipts: { id: string; created_at: string; data: string }[]
}

/** Gera um arquivo com TODOS os dados e fotos, para guardar fora do celular se quiser. */
export async function exportBackup(): Promise<File> {
  const d = await db()
  const [profiles, transactions, goals, receipts] = await Promise.all([d.getAll('profiles'), d.getAll('transactions'), d.getAll('goals'), d.getAll('receipts')])
  const body: BackupFile = {
    app: 'finora', version: 1, exported_at: nowIso(), profiles, transactions, goals,
    receipts: await Promise.all(receipts.map(async r => ({ id: r.id, created_at: r.created_at, data: await blobToB64(r.blob) }))),
  }
  const stamp = new Date().toISOString().slice(0, 10)
  return new File([JSON.stringify(body)], `finora-backup-${stamp}.json`, { type: 'application/json' })
}
export function markBackupDone() { localStorage.setItem(BACKUP_KEY, nowIso()) }

/** Restaura um backup, substituindo tudo o que existe no aparelho. */
export async function importBackup(file: File) {
  let data: BackupFile
  try { data = JSON.parse(await file.text()) } catch { throw new Error('Arquivo inválido.') }
  if (data?.app !== 'finora' || !Array.isArray(data.profiles) || !Array.isArray(data.transactions)) throw new Error('Este arquivo não é um backup do Finora.')
  const receipts = await Promise.all((data.receipts ?? []).map(async r => ({ id: r.id, created_at: r.created_at, blob: await b64ToBlob(r.data) })))
  const d = await db()
  const tx = d.transaction(['profiles', 'transactions', 'goals', 'receipts'], 'readwrite')
  await Promise.all([tx.objectStore('profiles').clear(), tx.objectStore('transactions').clear(), tx.objectStore('goals').clear(), tx.objectStore('receipts').clear()])
  for (const p of data.profiles) await tx.objectStore('profiles').put(p)
  for (const t of data.transactions) await tx.objectStore('transactions').put(t)
  for (const g of data.goals ?? []) await tx.objectStore('goals').put(g)
  for (const r of receipts) await tx.objectStore('receipts').put(r)
  await tx.done
  urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear()
  return { profiles: data.profiles.length, transactions: data.transactions.length }
}
