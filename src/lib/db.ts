import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Budget, Card, Category, FinanceProfile, Goal, Recurrence, Transaction } from '../types'
import { decryptBytes, encryptBytes, isEncrypted } from './crypto'

/**
 * Banco de dados local (IndexedDB) — tudo fica guardado no próprio aparelho, inclusive as fotos.
 * Nada é enviado para a internet.
 */
interface ReceiptRecord { id: string; blob: Blob; created_at: string }
export type DataStore = 'profiles' | 'transactions' | 'goals' | 'categories' | 'recurrences' | 'cards' | 'budgets'
/** Marca de exclusão: impede que um backup antigo "ressuscite" algo que você apagou. */
export interface Tombstone { id: string; store: DataStore; deleted_at: string }
interface FinoraDB extends DBSchema {
  profiles: { key: string; value: FinanceProfile }
  transactions: { key: string; value: Transaction; indexes: { by_profile: string } }
  goals: { key: string; value: Goal; indexes: { by_profile: string } }
  receipts: { key: string; value: ReceiptRecord }
  categories: { key: string; value: Category }
  deleted: { key: string; value: Tombstone }
  recurrences: { key: string; value: Recurrence; indexes: { by_profile: string } }
  cards: { key: string; value: Card; indexes: { by_profile: string } }
  budgets: { key: string; value: Budget; indexes: { by_profile: string } }
}
export type AppDB = IDBPDatabase<FinoraDB>

/* ───────────── Várias abas abertas ao mesmo tempo ───────────── */
type DbEvent = 'changed' | 'blocked' | 'outdated'
const listeners = new Set<(e: DbEvent) => void>()
/** changed = outra aba gravou algo · blocked = aba antiga impede a atualização · outdated = esta aba ficou velha */
export function onDbEvent(fn: (e: DbEvent) => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
const emit = (e: DbEvent) => listeners.forEach(f => f(e))
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('finora') : null
channel?.addEventListener('message', () => emit('changed'))
/** Avisa as outras abas que os dados mudaram. */
export const announceChange = () => channel?.postMessage('changed')

export const DB_VERSION = 3
let dbPromise: Promise<AppDB> | null = null
export function db() {
  dbPromise ??= openDB<FinoraDB>('finora', DB_VERSION, {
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
      if (oldVersion < 3) {
        d.createObjectStore('recurrences', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
        d.createObjectStore('cards', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
        d.createObjectStore('budgets', { keyPath: 'id' }).createIndex('by_profile', 'profile_id')
      }
    },
    blocked: () => emit('blocked'),
    // outra aba abriu uma versão mais nova do app: libera o banco para ela não travar
    blocking: (_cur, _next, event) => { (event.target as IDBDatabase).close(); dbPromise = null; emit('outdated') },
    terminated: () => { dbPromise = null },
  }).catch(e => { dbPromise = null; throw e })
  return dbPromise
}

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()
/** Data da última alteração de um registro (registros antigos não tinham updated_at). */
export const stampOf = (r: { updated_at?: string; created_at?: string }) => r.updated_at ?? r.created_at ?? ''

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
/** Mensagem que a pessoa entende quando o aparelho não deixa gravar. */
export function storageError(e: unknown) {
  const name = (e as { name?: string })?.name
  if (name === 'QuotaExceededError') return 'O celular está sem espaço livre. Libere espaço e tente de novo — nada do que já estava salvo foi perdido.'
  if (name === 'InvalidStateError' || name === 'SecurityError') return 'O navegador bloqueou o armazenamento. Se estiver em aba anônima, abra o app em uma aba normal.'
  return (e as Error)?.message || 'Não foi possível salvar.'
}

/* ───────────── Fotos ───────────── */
const urlCache = new Map<string, string>()
export async function receiptUrl(id: string) {
  if (urlCache.has(id)) return urlCache.get(id)!
  const rec = await (await db()).get('receipts', id)
  if (!rec) return null
  const url = URL.createObjectURL(rec.blob)
  urlCache.set(id, url)
  return url
}
export function forgetReceiptUrl(id: string) {
  const url = urlCache.get(id)
  if (url) { URL.revokeObjectURL(url); urlCache.delete(id) }
}

/* ───────────── Backup ───────────── */
const BACKUP_KEY = 'finora.lastBackup'
export const lastBackupAt = () => localStorage.getItem(BACKUP_KEY)
export function markBackupDone(at = nowIso()) { localStorage.setItem(BACKUP_KEY, at) }

const blobToB64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${b.type || 'image/jpeg'};base64,${btoa(bin)}`
}
function b64ToBlob(dataUrl: string) {
  const m = /^data:([^;,]*)(?:;[^,]*)?,(.*)$/s.exec(dataUrl)
  if (!m) throw new Error('Uma das fotos do arquivo está corrompida.')
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  // só imagem: um arquivo adulterado não consegue abrir outro tipo de conteúdo dentro do app
  return new Blob([bytes], { type: /^image\/(jpeg|png|webp|gif|heic)$/.test(m[1]) ? m[1] : 'image/jpeg' })
}

type Row = { id: string; profile_id?: string | null; created_at?: string; updated_at?: string }
export interface BackupFile {
  app: 'finora'; version: 1 | 2 | 3; exported_at: string
  profiles: FinanceProfile[]; transactions: Transaction[]; goals: Goal[]
  categories?: Category[]; recurrences?: Recurrence[]; cards?: Card[]; budgets?: Budget[]; deleted?: Tombstone[]
  receipts: { id: string; created_at: string; data: string }[]
}

export const STORES: DataStore[] = ['profiles', 'transactions', 'goals', 'categories', 'recurrences', 'cards', 'budgets']
const LABEL: Record<DataStore, [string, string]> = {
  profiles: ['perfil', 'perfis'], transactions: ['lançamento', 'lançamentos'], goals: ['meta', 'metas'], categories: ['categoria', 'categorias'],
  recurrences: ['conta fixa', 'contas fixas'], cards: ['cartão', 'cartões'], budgets: ['limite', 'limites'],
}

/** Tudo o que é da pessoa — o perfil de demonstração fica de fora. */
async function ownData() {
  const d = await db()
  const demo = new Set((await d.getAll('profiles')).filter(p => p.demo).map(p => p.id))
  const data = {} as Record<DataStore, Row[]>
  for (const s of STORES) data[s] = ((await d.getAll(s)) as Row[]).filter(r => !demo.has(s === 'profiles' ? r.id : r.profile_id ?? ''))
  return data
}

/** Tudo menos as fotos, sempre na mesma ordem: sem mudança nos dados, o texto sai igual. */
export async function snapshot() {
  const data = await ownData()
  return { app: 'finora' as const, version: 3 as const, exported_at: '', ...data, deleted: await (await db()).getAll('deleted'), receipts: [] as BackupFile['receipts'] }
}

/** O que mudou neste aparelho desde o último backup (novos, alterados e excluídos). */
export async function changesSinceBackup() {
  const d = await db(), data = await ownData()
  const since = lastBackupAt() ?? ''
  const out = { created: 0, updated: 0, removed: 0, total: 0, photos: 0 }
  for (const s of STORES) for (const r of data[s]) {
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
 * (todos os perfis, lançamentos, contas fixas, cartões, limites, metas, categorias, comprovantes e fotos).
 * Cada item leva um id fixo e a data da última alteração — assim, ao restaurar,
 * o app mescla em vez de duplicar. Com senha, o arquivo sai criptografado.
 */
export async function exportBackup(password?: string): Promise<File> {
  const receipts: BackupFile['receipts'] = []
  for (const r of await (await db()).getAll('receipts')) receipts.push({ id: r.id, created_at: r.created_at, data: await blobToB64(r.blob) })
  const body = JSON.stringify({ ...await snapshot(), exported_at: nowIso(), receipts })
  const stamp = new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD no fuso do aparelho
  if (!password) return new File([body], `finora-backup-${stamp}.json`, { type: 'application/json' })
  return new File([await encryptBytes(new TextEncoder().encode(body), password)], `finora-backup-${stamp}-com-senha.finora`, { type: 'application/octet-stream' })
}

export interface MergeResult { added: number; updated: number; same: number; removed: number; photos: number; details: string }
export class PasswordNeeded extends Error { constructor(msg = 'Este backup está protegido por senha.') { super(msg); this.name = 'PasswordNeeded' } }

async function readBackup(file: Blob, password?: string): Promise<BackupFile> {
  let bytes = new Uint8Array(await file.arrayBuffer())
  if (isEncrypted(bytes)) {
    if (!password) throw new PasswordNeeded()
    try { bytes = await decryptBytes(bytes, password) } catch { throw new PasswordNeeded('Senha incorreta.') }
  }
  return parseBackup(bytes)
}
export function parseBackup(bytes: Uint8Array): BackupFile {
  let data: BackupFile
  try { data = JSON.parse(new TextDecoder().decode(bytes)) } catch { throw new Error('Arquivo inválido.') }
  if (data?.app !== 'finora' || !Array.isArray(data.profiles) || !Array.isArray(data.transactions)) throw new Error('Este arquivo não é um backup do Finora.')
  if (data.version > 3) throw new Error('Este backup foi feito por uma versão mais nova do app. Atualize o app e tente de novo.')
  return data
}

/**
 * Mescla um arquivo de backup com os dados do aparelho, sem duplicar:
 * - item que não existe aqui → é acrescentado;
 * - item que existe nos dois → fica a versão alterada por último;
 * - item igual → nada muda;
 * - item excluído (em qualquer um dos lados) depois da última alteração → continua excluído.
 */
export const mergeBackup = async (file: Blob, password?: string) => mergeData(await readBackup(file, password))
export async function mergeData(data: BackupFile): Promise<MergeResult> {
  const valid = (r: Row) => r && typeof r.id === 'string' && r.id.length > 0
  const photos = (data.receipts ?? []).filter(valid).map(r => ({ id: r.id, created_at: r.created_at, blob: b64ToBlob(r.data) }))

  const d = await db()
  const tx = d.transaction([...STORES, 'deleted', 'receipts'], 'readwrite')
  const res: MergeResult = { added: 0, updated: 0, same: 0, removed: 0, photos: 0, details: '' }
  const perStore: string[] = []

  // 1) exclusões: junta as dos dois lados (fica a mais recente)
  const tombs = new Map<string, Tombstone>()
  for (const t of await tx.objectStore('deleted').getAll()) tombs.set(t.id, t)
  for (const t of (data.deleted ?? []).filter(t => valid(t) && STORES.includes(t.store))) {
    const cur = tombs.get(t.id)
    if (!cur || t.deleted_at > cur.deleted_at) { tombs.set(t.id, t); await tx.objectStore('deleted').put(t) }
  }

  // 2) categorias com o mesmo nome e tipo contam como a mesma (não repete)
  const catKey = (c: Category) => `${c.kind}:${c.name.trim().toLowerCase()}`
  const catByName = new Map((await tx.objectStore('categories').getAll()).map(c => [catKey(c), c.id]))

  const incoming: Record<DataStore, Row[]> = {
    profiles: data.profiles, transactions: data.transactions, goals: data.goals ?? [], categories: data.categories ?? [],
    recurrences: data.recurrences ?? [], cards: data.cards ?? [], budgets: data.budgets ?? [],
  }
  for (const s of STORES) {
    const store = tx.objectStore(s)
    let added = 0
    for (const rec of incoming[s].filter(valid)) {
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

  // 4) fotos: nunca mudam depois de salvas, então só entram as que faltam (e que algum lançamento ainda usa)
  const wanted = new Set((await tx.objectStore('transactions').getAll()).map(t => t.receipt_path).filter(Boolean))
  for (const r of photos) if (wanted.has(r.id) && !(await tx.objectStore('receipts').get(r.id))) { await tx.objectStore('receipts').put(r); res.photos++ }

  // 5) perfil vazio criado automaticamente num aparelho novo some ao restaurar
  if (data.profiles.length) {
    const incomingIds = new Set(data.profiles.map(p => p.id))
    const busy = new Set<string | null | undefined>()
    for (const s of STORES) if (s !== 'profiles' && s !== 'categories') for (const r of (await tx.objectStore(s).getAll()) as Row[]) busy.add(r.profile_id)
    for (const p of await tx.objectStore('profiles').getAll()) if (!incomingIds.has(p.id) && !p.updated_at && !p.demo && !busy.has(p.id)) await tx.objectStore('profiles').delete(p.id)
  }

  await tx.done
  urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear()
  res.details = perStore.join(', ')
  announceChange()
  return res
}
