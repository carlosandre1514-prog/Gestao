import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TransactionInput } from '../src/types'
import { cleanCode, isCode, newCode } from '../src/lib/cloud'
import { backend, brToday, plusMonths, type Backend } from './backend'

/* Vários aparelhos da mesma pessoa, cada um com o próprio banco, conversando com o mesmo servidor. */
type Cloud = typeof import('../src/lib/cloud')
type Store = typeof import('../src/lib/store')
type Db = typeof import('../src/lib/db')
let b: Backend, email = '', n = 0
beforeAll(async () => { b = await backend(); vi.stubEnv('VITE_API_URL', 'https://banco.test'); vi.stubEnv('VITE_API_KEY', 'sb_publishable_teste') })
beforeEach(async () => { email = `nuvem${++n}@exemplo.com`; await b.signUp(email); await subscribe(1); b.state.dbDown = false })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

/** Deixa a conta com o plano pago até daqui a tantos meses (negativo = já venceu). */
const uid = (mail = email) => b.users.get(`sessao-${mail}`)!.id
async function subscribe(months: number, mail = email) { await b.pg.query('select public.give_access($1, $2)', [mail, months > 0 ? plusMonths(brToday(), months) : '2020-01-01']) }

/** Um aparelho: devolve uma função que roda qualquer coisa "dentro" dele. */
async function device(mail = email) {
  const mem = new Map<string, string>([['finora.session', JSON.stringify({ access: `sessao-${mail}`, refresh: 'r', until: Date.now() / 1000 + 9e6, email: mail, uid: uid(mail) })]]), idb = new IDBFactory()
  const enter = () => {
    globalThis.indexedDB = idb
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) })
    vi.stubGlobal('BroadcastChannel', undefined); vi.stubGlobal('fetch', b.fetch); vi.stubGlobal('navigator', {})
  }
  enter(); vi.resetModules()
  const S: Store = await import('../src/lib/store'), D: Db = await import('../src/lib/db'), C: Cloud = await import('../src/lib/cloud')
  const pid = (await S.loadProfiles())[0].id
  const api = {
    mem, pid,
    run: <T>(f: (m: { S: Store; D: Db; C: Cloud }) => Promise<T>) => { enter(); return f({ S, D, C }) },
    sync: (push = true) => api.run(({ C }) => C.sync(push)),
    link: (code: string) => api.run(({ C }) => C.link(code)),
    names: () => api.run(async ({ D }) => (await (await D.db()).getAll('transactions')).map(t => t.description).sort()),
    add: (description: string, photo?: Blob) => api.run(async ({ S }) => { const p = (await S.loadProfiles())[0].id; await S.createTransaction(p, input({ description }), { type: 'once' }, photo); return (await S.loadProfile(p)).items.find(t => t.description === description)! }),
  }
  return api
}
const input = (o: Partial<TransactionInput>): TransactionInput => ({ kind: 'expense', description: 'x', amount: 10, category: 'Outros', occurred_on: '2026-12-20', occurred_time: null, method: 'pix', is_fixed: false, is_paid: true, merchant: null, receipt_path: null, receipt: null, source: 'manual', ...o })
const mine = () => [...b.files].filter(([k]) => k.startsWith(uid()))
const wait = () => new Promise(r => setTimeout(r, 3))

describe('cópia na nuvem', () => {
  it('celular novo recebe tudo, inclusive as fotos', async () => {
    const a = await device(), code = newCode(), photo = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3])], { type: 'image/jpeg' })
    await a.add('Mercado', photo); await a.add('Farmácia')
    await a.link(code); expect(await a.sync()).toEqual({ changed: false, photos: 1 })
    const c = await device(); await c.link(code.toLowerCase().replace(/-/g, ' ')); expect(await c.sync()).toEqual({ changed: true, photos: 1 })
    expect(await c.names()).toEqual(['Farmácia', 'Mercado'])
    const got = await c.run(async ({ D }) => (await (await D.db()).getAll('receipts'))[0])
    expect([got.blob.type, [...new Uint8Array(await got.blob.arrayBuffer())]]).toEqual(['image/jpeg', [0xff, 0xd8, 1, 2, 3]])
    expect(await c.run(async ({ S }) => (await S.loadProfiles()).length)).toBe(1) // o perfil vazio criado sozinho some
  })
  it('o servidor não consegue ler nada', async () => {
    const a = await device(); await a.add('Remédio secreto', new Blob(['imagem-secreta'])); await a.link(newCode()); await a.sync()
    expect(mine()).toHaveLength(2)
    for (const [name, bytes] of mine()) { const text = Buffer.from(bytes).toString('latin1'); expect(text.startsWith('FINORA-NUVEM1')).toBe(true); expect(text).not.toMatch(/secret|Rem|profile|transactions/); expect(name).not.toMatch(/Rem/) }
    expect(JSON.stringify([...b.provider.calls])).not.toContain(cleanCode(JSON.parse(a.mem.get('finora.cloud')!).code))
  })
  it('dois aparelhos mexendo ao mesmo tempo: ninguém perde nada', async () => {
    const a = await device(), code = newCode(); await a.add('Base'); await a.link(code); await a.sync()
    const c = await device(); await c.link(code); await c.sync()
    await a.add('Do celular'); await c.add('Do computador')
    await Promise.resolve(); await a.sync(); await c.sync(); await a.sync()
    expect(await a.names()).toEqual(['Base', 'Do celular', 'Do computador']); expect(await c.names()).toEqual(await a.names())
  })
  it('exclusão e edição passam para o outro aparelho; desfazer também', async () => {
    const a = await device(), code = newCode(), x = await a.add('Apagar'), y = await a.add('Editar'); await a.link(code); await a.sync()
    const c = await device(); await c.link(code); await c.sync(); await wait()
    const undo = await c.run(({ S }) => S.deleteTransaction(x)); await c.run(({ S }) => S.updateTransaction(c.pid, y.id, input({ description: 'Editado' }))); await c.sync()
    await a.sync(); expect(await a.names()).toEqual(['Editado'])
    await wait(); await c.run(() => undo()); await c.sync(); await a.sync(); await c.sync()
    expect(await a.names()).toEqual(['Apagar', 'Editado']); expect(await c.names()).toEqual(['Apagar', 'Editado'])
  })
  it('sem mudança, não envia de novo', async () => {
    const a = await device(); await a.add('Um', new Blob(['f'])); await a.link(newCode()); await a.sync()
    const before = mine().map(([k, v]) => [k, v]), stamps = await b.pg.query('select max(updated_at) m from storage.objects where name like $1', [`${uid()}%`])
    await a.sync(); expect(mine()).toEqual(before); expect((await b.pg.query('select max(updated_at) m from storage.objects where name like $1', [`${uid()}%`])).rows).toEqual(stamps.rows)
  })
  it('código errado não liga e não mexe em nada', async () => {
    const a = await device(); await a.add('Um'); await a.link(newCode()); await a.sync()
    const c = await device(); await c.add('Dois')
    await expect(c.link(newCode())).rejects.toThrow('não abre a cópia'); expect(c.mem.has('finora.cloud')).toBe(false); expect(await c.names()).toEqual(['Dois'])
    expect(await c.run(({ C }) => C.hasCopy())).toBe(true)
  })
  it('arquivo trocado ou alterado no servidor é recusado', async () => {
    const a = await device(), code = newCode(); await a.add('Um', new Blob(['aaa'])); await a.add('Dois', new Blob(['bbb'])); await a.link(code); await a.sync()
    const photos = mine().filter(([k]) => k.includes('/fotos/')); b.files.set(photos[0][0], photos[1][1])
    // foto trocada: fica de fora, e o resto chega
    const c = await device(); await c.link(code); expect(await c.sync()).toEqual({ changed: true, photos: 1 }); expect(await c.names()).toEqual(['Dois', 'Um'])
    expect(await c.run(async ({ D }) => (await D.db()).count('receipts'))).toBe(1)
    for (const [k, v] of mine()) if (k.includes('/dados/')) { const bad = v.slice(); bad[60] ^= 1; b.files.set(k, bad) }
    await expect((await device()).link(code)).rejects.toThrow('não abre a cópia')
  })
  it('plano terminado: não envia mais, mas a pessoa ainda busca os dados e pode apagar', async () => {
    const a = await device(), code = newCode(); await a.add('Um'); await a.link(code); await a.sync()
    await subscribe(-1); await a.add('Depois'); await expect(a.sync()).rejects.toThrow('assinatura')
    const c = await device(); await c.link(code); await c.sync(false); expect(await c.names()).toEqual(['Um'])
    await c.run(({ C }) => C.eraseCopy()); expect(mine()).toEqual([]); expect(await c.names()).toEqual(['Um'])
  })
  it('exemplo não vai para a nuvem; foto de lançamento excluído sai depois de um dia', async () => {
    const a = await device(); await a.run(({ S }) => S.loadDemo()); const x = await a.add('Com foto', new Blob(['f'])); const code = newCode(); await a.link(code); await a.sync()
    const c = await device(); await c.link(code); await c.sync(); expect(await c.names()).toEqual(['Com foto']); await wait()
    await a.run(({ S }) => S.deleteTransaction(x)); await a.sync(); expect(mine().filter(([k]) => k.includes('/fotos/'))).toHaveLength(1)
    await b.pg.query(`update storage.objects set updated_at = now() - interval '2 days' where name like $1`, [`${uid()}/fotos/%`]); await a.sync()
    expect(mine().filter(([k]) => k.includes('/fotos/'))).toHaveLength(0)
  })
  it('aparelho parado há 3 meses: o arquivo dele sai, os dados ficam', async () => {
    const a = await device(), code = newCode(); await a.add('Antigo'); await a.link(code); await a.sync()
    const c = await device(); await c.link(code)
    await b.pg.query(`update storage.objects set updated_at = now() - interval '100 days' where name like $1`, [`${uid()}/dados/%`]); await c.sync()
    expect(mine()).toHaveLength(1); const d = await device(); await d.link(code); await d.sync(); expect(await d.names()).toEqual(['Antigo'])
    await a.add('Voltou'); await a.sync(); await d.sync(); expect(await d.names()).toEqual(['Antigo', 'Voltou'])
  })
  it('desligar no meio da cópia não liga de novo; outra conta no aparelho não mistura', async () => {
    const a = await device(); await a.add('Um'); await a.link(newCode())
    const going = a.sync(); a.mem.delete('finora.cloud'); await going; expect(a.mem.has('finora.cloud')).toBe(false)
    await a.link(newCode()).catch(() => {}); const other = `outra${n}@exemplo.com`; await b.signUp(other); await subscribe(1, other)
    a.mem.set('finora.session', JSON.stringify({ access: `sessao-${other}`, refresh: 'r', until: 9e9, email: other, uid: uid(other) }))
    expect(await a.sync()).toEqual({ changed: false, photos: 0 }); expect([...b.files.keys()].filter(k => k.startsWith(uid(other)))).toEqual([])
  })
  it('excluir a conta apaga a cópia', async () => {
    const a = await device(); await a.add('Um', new Blob(['f'])); await a.link(newCode()); await a.sync(); expect(mine()).toHaveLength(2)
    const id = uid(), token = `sessao-${email}`; expect((await b.ask(token, 'excluir')).body.ok).toBe(true)
    expect([...b.files.keys()].filter(k => k.startsWith(id))).toEqual([]); expect(await a.names()).toEqual(['Um'])
  })
})

describe('quem alcança os arquivos', () => {
  const q = (role: string, sql: string, id = '') => b.as(role, sql, [], id)
  it('ninguém vê nem grava na pasta de outra pessoa; sem plano não grava', async () => {
    const a = await device(); await a.add('Um'); await a.link(newCode()); await a.sync()
    await b.signUp(`curiosa${n}@exemplo.com`); const spy = uid(`curiosa${n}@exemplo.com`)
    expect(await q('authenticated', 'select * from storage.objects', spy)).toEqual([]); expect(await q('anon', 'select * from storage.objects')).toEqual([])
    expect(await q('authenticated', `delete from storage.objects where name like '${uid()}%' returning 1`, spy)).toEqual([])
    const add = (folder: string, who: string) => q('authenticated', `insert into storage.objects (bucket_id, name) values ('copias', '${folder}/dados/x.bin')`, who)
    await expect(add(uid(), spy)).rejects.toThrow(/row-level security/); await expect(add(spy, spy)).rejects.toThrow(/row-level security/) // sem plano
    await subscribe(1, `curiosa${n}@exemplo.com`); await expect(add(spy, spy)).resolves.toEqual([]); await expect(add(uid(), spy)).rejects.toThrow(/row-level security/)
    await expect(q('anon', 'select public.can_store()')).rejects.toThrow(/permission denied/)
    await b.pg.query(`update storage.objects set metadata = '{"size": 2147483648}' where name = '${spy}/dados/x.bin'`)
    await expect(q('authenticated', `insert into storage.objects (bucket_id, name) values ('copias', '${spy}/dados/y.bin')`, spy)).rejects.toThrow(/row-level security/) // passou de 2 GB
  })
  it('código: 20 letras sem as que confundem, aceita digitado de qualquer jeito', () => {
    const codes = Array.from({ length: 200 }, newCode)
    expect(new Set(codes).size).toBe(200); expect(codes.every(isCode)).toBe(true); expect(codes[0]).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(cleanCode(' oOiL-1234 ')).toBe('00111234'); expect(isCode('abc')).toBe(false); expect(isCode('U'.repeat(20))).toBe(false)
  })
})
