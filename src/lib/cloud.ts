import { CLOUD as KEY, currentEmail, storage, userId } from './account'
import { announceChange, db, mergeData, nowIso, parseBackup, snapshot, type BackupFile } from './db'

/**
 * Cópia na nuvem: opcional, para assinantes, ligada pela pessoa.
 * Tudo é criptografado AQUI, com um código que só existe nos aparelhos dela. O servidor guarda arquivos que não consegue abrir.
 *
 * Cada aparelho grava só o arquivo dele (dados/<aparelho>.bin) e junta os dos outros. Como ninguém escreve no arquivo
 * alheio, dois aparelhos usados ao mesmo tempo nunca apagam o trabalho um do outro. As fotos vão uma a uma, uma vez só.
 */
const BUCKET = 'copias', DAY = 86400_000
interface State { uid: string; code: string; device: string; /** versão já juntada de cada arquivo dos outros aparelhos */ seen: Record<string, string>; /** resumo do que já foi enviado */ sent: string; at: string | null }
interface Entry { name: string; id: string | null; updated_at: string }

const read = (): State | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const write = (s: State) => localStorage.setItem(KEY, JSON.stringify(s))
/** A cópia está ligada neste aparelho, para a conta que está aberta? */
export function linked() { const s = read(); return s && s.uid === userId() ? { code: showCode(s.code), at: s.at } : null }
export const unlink = () => localStorage.removeItem(KEY)

/* ───────────── Código e criptografia ───────────── */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // sem I, L, O e U, que confundem
/** Código novo: 20 letras e números sorteados (100 bits). Não dá para adivinhar nem testando por séculos. */
export const newCode = () => showCode(Array.from(crypto.getRandomValues(new Uint8Array(20)), b => LETTERS[b & 31]).join(''))
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '')
export const showCode = (code: string) => cleanCode(code).match(/.{1,4}/g)?.join('-') ?? ''
export const isCode = (raw: string) => { const c = cleanCode(raw); return c.length === 20 && [...c].every(l => LETTERS.includes(l)) }
export class WrongCode extends Error { constructor() { super('Este código não abre a cópia desta conta. Confira e tente de novo.'); this.name = 'WrongCode' } }

const MAGIC = new TextEncoder().encode('FINORA-NUVEM1\n'), utf8 = new TextEncoder()
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }
export async function cloudKey(code: string, uid: string) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(cleanCode(code)), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('finora-nuvem'), info: utf8.encode(uid) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
/** O nome do arquivo entra na conferência: ninguém consegue trocar um arquivo por outro sem o app perceber. */
export async function seal(key: CryptoKey, name: string, data: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return join(MAGIC, iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: join(MAGIC, utf8.encode(name)) }, key, data)))
}
export async function unseal(key: CryptoKey, name: string, file: Uint8Array) {
  if (file.length < MAGIC.length + 28 || !MAGIC.every((v, i) => file[i] === v)) throw new Error('A cópia na nuvem foi feita por outra versão do app. Atualize o app e tente de novo.')
  const at = MAGIC.length
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: file.slice(at, at + 12), additionalData: join(MAGIC, utf8.encode(name)) }, key, file.slice(at + 12))) } catch { throw new WrongCode() }
}
/** Os dados viram menos de um quinto do tamanho antes de sair do aparelho. O primeiro byte diz se foram compactados. */
async function squeeze(data: Uint8Array, stream: CompressionStream | DecompressionStream) { return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer()) }
const pack = async (d: Uint8Array) => (typeof CompressionStream === 'undefined' ? join(new Uint8Array([0]), d) : join(new Uint8Array([1]), await squeeze(d, new CompressionStream('gzip'))))
const unpack = async (d: Uint8Array) => (d[0] ? squeeze(d.slice(1), new DecompressionStream('gzip')) : d.slice(1))
const digest = async (d: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', d)), b => b.toString(16).padStart(2, '0')).join('')

/* ───────────── Arquivos ───────────── */
async function list(folder: string) {
  const all: Entry[] = []
  for (let offset = 0; ; offset += 1000) {
    const page = await (await storage('POST', `list/${BUCKET}`, JSON.stringify({ prefix: `${userId()}/${folder}`, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }))).json() as Entry[]
    all.push(...page.filter(e => e.id))
    if (page.length < 1000) return all
  }
}
const path = (name: string) => `${BUCKET}/${userId()}/${name}`
const get = async (name: string, version: string) => new Uint8Array(await (await storage('GET', `authenticated/${path(name)}?v=${encodeURIComponent(version)}`)).arrayBuffer())
const put = (name: string, data: Uint8Array) => storage('POST', path(name), data)
async function remove(names: string[]) { for (let i = 0; i < names.length; i += 500) await storage('DELETE', BUCKET, JSON.stringify({ prefixes: names.slice(i, i + 500).map(n => `${userId()}/${n}`) })) }

/* ───────────── Ligar, copiar, apagar ───────────── */
/** Já existe cópia nesta conta? (Então o código certo é o dos outros aparelhos.) */
export const hasCopy = async () => (await list('dados')).length > 0
export async function link(code: string) {
  const uid = userId()!, key = await cloudKey(code, uid)
  // confere o código com o arquivo mais novo antes de guardar
  const newest = (await list('dados')).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
  if (newest) await unseal(key, `dados/${newest.name}`, await get(`dados/${newest.name}`, newest.updated_at))
  write({ uid, code: cleanCode(code), device: crypto.randomUUID(), seen: {}, sent: '', at: null })
}
export async function eraseCopy() {
  for (const folder of ['dados', 'fotos']) await remove((await list(folder)).map(e => `${folder}/${e.name}`))
  unlink()
}

export interface SyncResult { changed: boolean; /** fotos enviadas e recebidas */ photos: number }
let running: Promise<SyncResult> | null = null
/** Junta o que há nos outros aparelhos e envia o que mudou neste. `push` = false só traz (plano terminado). */
export function sync(push: boolean, progress: (done: number, total: number) => void = () => {}) {
  running ??= (navigator.locks ? navigator.locks.request('finora-cloud', () => work(push, progress)) as Promise<SyncResult> : work(push, progress)).finally(() => { running = null })
  return running
}
async function work(push: boolean, progress: (done: number, total: number) => void): Promise<SyncResult> {
  const s = read()
  if (!s || s.uid !== userId() || !currentEmail()) return { changed: false, photos: 0 }
  const key = await cloudKey(s.code, s.uid), own = `${s.device}.bin`, res: SyncResult = { changed: false, photos: 0 }
  const save = () => { if (read()?.device === s.device) write(s) } // desligou no meio do caminho: não liga de novo

  // 1) junta os outros aparelhos
  const files = await list('dados')
  for (const f of files) if (f.name !== own && s.seen[f.name] !== f.updated_at) {
    const data = parseBackup(await unpack(await unseal(key, `dados/${f.name}`, await get(`dados/${f.name}`, f.updated_at)))) as BackupFile
    const r = await mergeData(data)
    if (r.added + r.updated + r.removed) res.changed = true
    s.seen[f.name] = f.updated_at; save()
  }
  // 2) envia a situação deste aparelho, se mudou
  if (push) {
    const data = utf8.encode(JSON.stringify(await snapshot())), sum = await digest(data)
    if (sum !== s.sent || !files.some(f => f.name === own)) { await put(`dados/${own}`, await seal(key, `dados/${own}`, await pack(data))); s.sent = sum; save() }
    // aparelhos parados há 3 meses: tudo deles já está no nosso arquivo
    const stale = files.filter(f => f.name !== own && s.seen[f.name] === f.updated_at && Date.now() - Date.parse(f.updated_at) > 90 * DAY)
    if (stale.length) { await remove(stale.map(f => `dados/${f.name}`)); for (const f of stale) delete s.seen[f.name]; save() }
  }
  // 3) fotos: envia as que faltam lá e traz as que faltam aqui
  const d = await db(), remote = new Map((await list('fotos')).map(e => [e.name.replace(/\.bin$/, ''), e]))
  const demo = new Set((await d.getAll('profiles')).filter(p => p.demo).map(p => p.id))
  const wanted = new Set((await d.getAll('transactions')).filter(t => t.receipt_path && !demo.has(t.profile_id ?? '')).map(t => t.receipt_path!))
  const here = new Set(await d.getAllKeys('receipts'))
  const up = push ? [...wanted].filter(id => here.has(id) && !remote.has(id)) : [], down = [...wanted].filter(id => !here.has(id) && remote.has(id))
  for (const id of up) {
    progress(res.photos, up.length + down.length)
    const r = await d.get('receipts', id)
    if (r) await put(`fotos/${id}.bin`, await seal(key, `fotos/${id}`, join(utf8.encode(`${r.blob.type || 'image/jpeg'}\n`), new Uint8Array(await r.blob.arrayBuffer()))))
    res.photos++
  }
  for (const id of down) {
    progress(res.photos, up.length + down.length)
    const file = await unseal(key, `fotos/${id}`, await get(`fotos/${id}.bin`, remote.get(id)!.updated_at)).catch(e => { if (e instanceof WrongCode) return null; throw e })
    if (!file) continue // foto danificada: os dados já conferiram com o código, então não vale parar tudo por causa dela
    const end = file.indexOf(10), type = new TextDecoder().decode(file.slice(0, end))
    await d.put('receipts', { id, blob: new Blob([file.slice(end + 1)], { type: /^image\/(jpeg|png|webp|gif|heic)$/.test(type) ? type : 'image/jpeg' }), created_at: remote.get(id)!.updated_at })
    res.photos++; res.changed = true
  }
  // foto de lançamento excluído sai da nuvem depois de um dia (antes disso pode ser de um aparelho que ainda está enviando)
  const orphan = push ? [...remote].filter(([id, e]) => !wanted.has(id) && Date.now() - Date.parse(e.updated_at) > DAY).map(([id]) => `fotos/${id}.bin`) : []
  if (orphan.length) await remove(orphan)

  s.at = nowIso(); save()
  if (res.photos) announceChange()
  return res
}
