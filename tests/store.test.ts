import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Transaction, TransactionInput } from '../src/types'

/* Cada teste começa num aparelho zerado, em 23/12/2026. */
type Store = typeof import('../src/lib/store')
type Db = typeof import('../src/lib/db')
let S: Store, D: Db
async function boot() { vi.resetModules(); S = await import('../src/lib/store'); D = await import('../src/lib/db') }
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T12:00:00'))
  globalThis.indexedDB = new IDBFactory()
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) })
  vi.stubGlobal('BroadcastChannel', undefined)
  await boot()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const later = (min = 1) => vi.setSystemTime(new Date(Date.now() + min * 60000))

const input = (o: Partial<TransactionInput> = {}): TransactionInput => ({ kind: 'expense', description: 'Compra', amount: 100, category: 'Outros', occurred_on: '2026-12-20', occurred_time: null, method: 'pix', is_fixed: false, is_paid: true, merchant: null, receipt_path: null, receipt: null, source: 'manual', ...o })
const all = async (p = 'p1') => (await S.loadProfile(p)).items
const months = (l: Transaction[]) => l.map(t => t.occurred_on.slice(0, 7)).sort()

describe('contas fixas no banco', () => {
  it('cria até 3 meses à frente; abrir de novo não duplica', async () => {
    await S.createTransaction('p1', input({ description: 'Aluguel', occurred_on: '2026-12-10' }), { type: 'monthly', every: 1, auto_paid: false })
    expect(months(await all())).toEqual(['2026-12', '2027-01', '2027-02', '2027-03'])
    expect(months(await all())).toEqual(['2026-12', '2027-01', '2027-02', '2027-03'])
    expect((await all()).filter(t => t.is_paid)).toHaveLength(1) // só a deste mês, que já estava paga
  })
  it('meses depois, completa o que faltou sem a pessoa ter aberto o app', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), { type: 'monthly', every: 1, auto_paid: false })
    vi.setSystemTime(new Date('2027-06-02T12:00:00'))
    expect(months(await all())).toEqual(['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09'])
  })
  it('lançamento antigo que passa a se repetir não inventa os meses que já passaram', async () => {
    await S.createTransaction('p1', input({ description: 'Luz', occurred_on: '2026-09-10' }))
    const [t] = await all()
    await S.updateTransaction('p1', t.id, input({ description: 'Luz', occurred_on: '2026-09-10' }), 'one', { type: 'monthly', every: 1, auto_paid: false })
    expect(months(await all())).toEqual(['2026-09', '2026-12', '2027-01', '2027-02', '2027-03'])
    await S.createTransaction('p1', input({ description: 'IPVA', occurred_on: '2026-02-10' }), { type: 'monthly', every: 12, auto_paid: false })
    expect(months((await all()).filter(x => x.description === 'IPVA'))).toEqual(['2026-02', '2027-02'])
  })
  it('apagar só um mês não volta; apagar este e os próximos encerra a conta', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), { type: 'monthly', every: 1, auto_paid: false })
    const jan = (await all()).find(t => t.occurred_on.startsWith('2027-01'))!
    await S.deleteTransaction(jan)
    expect(months(await all())).toEqual(['2026-12', '2027-02', '2027-03'])
    await S.deleteTransaction((await all()).find(t => t.occurred_on.startsWith('2027-02'))!, 'next')
    vi.setSystemTime(new Date('2027-06-02T12:00:00'))
    expect(months(await all())).toEqual(['2026-12'])
  })
  it('conta que virou fixa numa edição: apagar aquele mês também não volta', async () => {
    await S.createTransaction('p1', input())
    const [t] = await all()
    await S.updateTransaction('p1', t.id, input(), 'one', { type: 'monthly', every: 1, auto_paid: false })
    await S.updateTransaction('p1', t.id, input({ description: 'Outro nome' }), 'one')
    expect(months(await all())).toHaveLength(4)
    await S.deleteTransaction((await all()).find(x => x.id === t.id)!)
    expect(months(await all())).toEqual(['2027-01', '2027-02', '2027-03'])
  })
  it('mudar este e os próximos altera a regra e não mexe no que já foi pago', async () => {
    await S.createTransaction('p1', input({ amount: 100, occurred_on: '2026-12-10' }), { type: 'monthly', every: 1, auto_paid: false })
    const jan = (await all()).find(t => t.occurred_on.startsWith('2027-01'))!
    await S.setPaid((await all()).find(t => t.occurred_on.startsWith('2027-02'))!, true)
    await S.updateTransaction('p1', jan.id, input({ amount: 130, occurred_on: '2027-01-31', is_paid: false, is_fixed: true }), 'next')
    vi.setSystemTime(new Date('2027-02-01T12:00:00'))
    const l = (await all()).sort((a, b) => a.occurred_on.localeCompare(b.occurred_on))
    expect(l.map(t => [t.occurred_on, t.amount])).toEqual([['2026-12-10', 100], ['2027-01-31', 130], ['2027-02-10', 100], ['2027-03-31', 130], ['2027-04-30', 130], ['2027-05-31', 130]])
  })
  it('parar de repetir mantém este mês', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), { type: 'monthly', every: 1, auto_paid: false })
    const undo = await S.stopRecurrence((await S.loadProfile('p1')).recurrences[0].id)
    expect(months(await all())).toEqual(['2026-12'])
    later(); await undo()
    expect(months(await all())).toEqual(['2026-12', '2027-01', '2027-02', '2027-03'])
  })
})

describe('dinheiro que já saiu e o que ainda vai sair', () => {
  const monthly = (auto_paid = false) => ({ type: 'monthly', every: 1, auto_paid }) as const
  const at = async (ym: string) => (await all()).find(t => t.occurred_on.startsWith(ym))!
  const data = ({ id: _i, profile_id: _p, created_at: _c, updated_at: _u, ...d }: Transaction): TransactionInput => d
  const line = async () => (await all()).sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)).map(t => [t.occurred_on, t.amount])
  const ruleId = async () => (await S.loadProfile('p1')).recurrences[0].id
  it('encerrar a conta fixa não apaga o mês que já foi pago adiantado', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), monthly())
    await S.setPaid(await at('2027-01'), true); await S.stopRecurrence(await ruleId())
    expect(months(await all())).toEqual(['2026-12', '2027-01'])
  })
  it('débito automático: o novo valor vale para os próximos, e encerrar tira os que ainda não saíram', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), monthly(true))
    const jan = await at('2027-01')
    await S.updateTransaction('p1', jan.id, { ...data(jan), amount: 120 }, 'next')
    expect(await line()).toEqual([['2026-12-10', 100], ['2027-01-10', 120], ['2027-02-10', 120], ['2027-03-10', 120]])
    expect((await all()).every(t => t.is_paid)).toBe(true)
    await S.stopRecurrence(await ruleId()); expect(months(await all())).toEqual(['2026-12'])
  })
  it('débito automático que passa para o cartão espera a fatura', async () => {
    const c = await S.saveCard('p1', { name: 'Roxinho', color: '#7b5cd6', limit: 0, closing_day: 3, due_day: 10 })
    await S.createTransaction('p1', input({ occurred_on: '2026-12-10' }), monthly(true))
    const jan = await at('2027-01')
    await S.updateTransaction('p1', jan.id, { ...data(jan), method: 'credit', card_id: c.id, invoice_month: '2027-02', is_paid: false }, 'next')
    expect((await all()).filter(t => t.occurred_on > '2027').map(t => [t.is_paid, t.invoice_month])).toEqual([[false, '2027-04'], [false, '2027-03'], [false, '2027-02']])
  })
  it('débito automático com a primeira data à frente sai do saldo só no dia', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-28', is_paid: true }), monthly(true))
    await S.createTransaction('p1', input({ description: 'Outra', occurred_on: '2026-12-29', is_paid: false }), monthly(true))
    expect((await all()).filter(t => t.occurred_on < '2027').map(t => [t.is_paid, t.paid_on ?? null])).toEqual([[true, null], [true, null]])
  })
  it('conta do dia 31 continua no dia 31 quando o valor muda em fevereiro', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-31', is_paid: false }), monthly())
    const feb = await at('2027-02'); expect(feb.occurred_on).toBe('2027-02-28')
    await S.updateTransaction('p1', feb.id, { ...data(feb), amount: 150 }, 'next')
    expect(await line()).toEqual([['2026-12-31', 100], ['2027-01-31', 100], ['2027-02-28', 150], ['2027-03-31', 150]])
    vi.setSystemTime(new Date('2027-02-01T12:00:00')); expect(await line()).toContainEqual(['2027-05-31', 150])
  })
  it('parcela do dia 31 também, e trocar o dia vale para as próximas', async () => {
    await S.createTransaction('p1', input({ amount: 400, occurred_on: '2026-12-31', is_paid: false }), { type: 'installments', plan: { count: 4, mode: 'total' } })
    const feb = await at('2027-02')
    await S.updateTransaction('p1', feb.id, { ...data(feb), amount: 90 }, 'next')
    expect(await line()).toEqual([['2026-12-31', 100], ['2027-01-31', 100], ['2027-02-28', 90], ['2027-03-31', 90]])
    await S.updateTransaction('p1', feb.id, { ...data(await at('2027-02')), occurred_on: '2027-02-15' }, 'next')
    expect((await line()).slice(2)).toEqual([['2027-02-15', 90], ['2027-03-15', 90]])
  })
  it('já pago com a data corrigida para a frente continua pago', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-20' }))
    const [t] = await all()
    await S.updateTransaction('p1', t.id, { ...data(t), occurred_on: '2026-12-30' })
    expect((await all())[0]).toMatchObject({ occurred_on: '2026-12-30', is_paid: true, paid_on: '2026-12-20' })
  })
  it('o extrato quita a fatura inteira, e dá para desfazer', async () => {
    const c = await S.saveCard('p1', { name: 'Roxinho', color: '#7b5cd6', limit: 0, closing_day: 3, due_day: 10 })
    for (const invoice_month of ['2026-12', '2026-12', '2027-01']) await S.createTransaction('p1', input({ method: 'credit', card_id: c.id, invoice_month, is_paid: false }))
    const undo = await S.importRows('p1', { create: [], settle: [], invoices: [{ card_id: c.id, month: '2026-12', day: '2026-12-09' }] })
    expect((await all()).map(t => [t.invoice_month, t.paid_on ?? null]).sort()).toEqual([['2026-12', '2026-12-09'], ['2026-12', '2026-12-09'], ['2027-01', null]])
    later(); await undo(); expect((await all()).some(t => t.is_paid)).toBe(false)
  })
  it('foto do comprovante numa conta em aberto: vale o dia do comprovante', async () => {
    await S.createTransaction('p1', input({ occurred_on: '2026-12-20', is_paid: false }))
    const [t] = await all()
    await S.updateTransaction('p1', t.id, { ...data(t), is_paid: true, paid_on: '2026-12-22' })
    expect((await all())[0]).toMatchObject({ is_paid: true, paid_on: '2026-12-22' })
  })
})

describe('cartão e parcelas no banco', () => {
  const newCard = () => S.saveCard('p1', { name: 'Roxinho', color: '#7b5cd6', limit: 3000, closing_day: 3, due_day: 10 })
  const buy = (card_id: string, o: Partial<TransactionInput> = {}) => input({ method: 'credit', card_id, invoice_month: '2027-01', is_paid: false, ...o })
  it('pagar a fatura quita só as compras dela, e dá para desfazer', async () => {
    const c = await newCard()
    await S.createTransaction('p1', buy(c.id, { amount: 300 }), { type: 'installments', plan: { count: 3, mode: 'total' } })
    await S.createTransaction('p1', buy(c.id, { amount: 50 }))
    const undo = await S.payInvoice(c, '2027-01')
    const paid = (await all()).filter(t => t.is_paid)
    expect(paid.map(t => t.amount).sort()).toEqual([100, 50]); expect(paid.every(t => t.paid_on === '2026-12-23')).toBe(true)
    later(); await undo()
    expect((await all()).some(t => t.is_paid)).toBe(false)
  })
  it('muda o valor desta parcela e das próximas; apagar todas tira a compra inteira', async () => {
    const c = await newCard()
    await S.createTransaction('p1', buy(c.id, { amount: 400 }), { type: 'installments', plan: { count: 4, mode: 'total' } })
    const second = (await all()).find(t => t.installment!.n === 2)!
    const { id: _a, profile_id: _b, created_at: _c, updated_at: _d, ...data } = second
    await S.updateTransaction('p1', second.id, { ...data, amount: 90 }, 'next')
    const l = (await all()).sort((a, b) => a.installment!.n - b.installment!.n)
    expect(l.map(t => t.amount)).toEqual([100, 90, 90, 90]); expect(l.map(t => t.invoice_month)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04'])
    const undo = await S.deleteTransaction(l[2], 'all')
    expect(await all()).toHaveLength(0)
    later(); await undo(); expect(await all()).toHaveLength(4)
  })
  it('mudar o fechamento leva as compras em aberto para a fatura certa; as pagas ficam', async () => {
    const c = await newCard()
    await S.createTransaction('p1', buy(c.id)); await S.createTransaction('p1', buy(c.id, { occurred_on: '2026-11-20', invoice_month: '2026-12', is_paid: true }))
    await S.saveCard('p1', { ...c, closing_day: 21, due_day: 28 }, c.id)
    expect((await all()).map(t => t.invoice_month)).toEqual(['2026-12', '2026-12'])
  })
  it('recusa cartão com dias inválidos', async () => { await expect(S.saveCard('p1', { name: 'X', color: '#fff', limit: 0, closing_day: 0, due_day: 5 })).rejects.toThrow(/1 a 31/) })
  it('apagar o cartão mantém as compras no histórico', async () => {
    const c = await newCard(); await S.createTransaction('p1', buy(c.id)); await S.deleteCard(c)
    expect((await all())[0]).toMatchObject({ card_id: null, invoice_month: null, amount: 100 })
  })
})

describe('desfazer', () => {
  it('traz de volta o lançamento e a foto', async () => {
    await S.createTransaction('p1', input(), undefined, new Blob(['foto'], { type: 'image/jpeg' }))
    const { receipt_path } = (await all())[0]
    expect(receipt_path).toBeTruthy()
    const undo = await S.deleteTransaction((await all())[0])
    expect(await all()).toHaveLength(0); expect(await (await D.db()).count('receipts')).toBe(0)
    later(); await undo()
    expect((await all())[0].receipt_path).toBe(receipt_path); expect(await (await D.db()).count('receipts')).toBe(1); expect(await (await D.db()).count('deleted')).toBe(0)
  })
  it('importação inteira pode ser desfeita, inclusive a conta marcada como paga', async () => {
    await S.createTransaction('p1', input({ description: 'Luz', is_paid: false }))
    const [luz] = await all()
    const undo = await S.importRows('p1', { create: [input({ source: 'import' }), input({ source: 'import' })], settle: [{ id: luz.id, day: '2026-12-22', ref: 'x', amount: 100 }] })
    expect(await all()).toHaveLength(3); expect((await all()).find(t => t.id === luz.id)).toMatchObject({ is_paid: true, paid_on: '2026-12-22' })
    later(); await undo()
    expect((await all()).map(t => [t.id, t.is_paid])).toEqual([[luz.id, false]])
  })
  it('juntar a foto a um lançamento que já existia: desfazer tira só a foto', async () => {
    await S.createTransaction('p1', input({ source: 'import', import_ref: 'x1' }))
    const [t] = await all(); later()
    const { id, profile_id: _p, created_at: _c, updated_at: _u, ...cur } = t
    const undo = await S.updateTransaction('p1', id, { ...cur, merchant: 'Padaria' }, 'one', undefined, new Blob(['foto']))
    expect((await all())[0]).toMatchObject({ id, merchant: 'Padaria', import_ref: 'x1' }); expect((await all())[0].receipt_path).toBeTruthy()
    later(); await undo(); expect((await all())[0]).toMatchObject({ id, merchant: null, receipt_path: null })
  })
  it('se o lançamento não entra, a foto também não fica ocupando espaço', async () => {
    await expect(S.createTransaction('p1', { ...input(), receipt: (() => 1) as never }, undefined, new Blob(['foto']))).rejects.toThrow()
    expect(await all()).toHaveLength(0); expect(await (await D.db()).count('receipts')).toBe(0)
  })
  it('se algo falha no meio, nada é gravado pela metade', async () => {
    await expect(S.importRows('p1', { create: [input(), { ...input(), receipt: (() => 1) as never }], settle: [] })).rejects.toThrow()
    expect(await all()).toHaveLength(0)
  })
})

describe('categorias, limites e perfis', () => {
  it('abrir duas vezes ao mesmo tempo cria um perfil só', async () => {
    const lists = await Promise.all([S.loadProfiles(), S.loadProfiles(), S.loadDemo().then(() => S.loadProfiles())])
    expect(new Set(lists.flat().filter(p => !p.demo).map(p => p.id)).size).toBe(1)
    expect((await S.loadProfiles()).filter(p => !p.demo)).toHaveLength(1)
  })
  it('renomear a categoria leva junto lançamentos, contas fixas e limites', async () => {
    await S.createProfile('Casa', 'casa'); const pid = (await S.loadProfiles()).find(p => p.name === 'Casa')!.id
    const c = await S.saveCategory({ name: 'Feira', kind: 'expense', color: '#0aac23' })
    await S.createTransaction(pid, input({ category: 'Feira' }), { type: 'monthly', every: 1, auto_paid: false }); await S.saveBudget(pid, 'Feira', 200)
    later(); await S.saveCategory({ ...c, name: 'Hortifruti' }, c.id)
    const d = await S.loadProfile(pid)
    expect(new Set(d.items.map(t => t.category))).toEqual(new Set(['Hortifruti'])); expect(d.recurrences[0].category).toBe('Hortifruti'); expect(d.budgets.map(b => b.category)).toEqual(['Hortifruti'])
    await expect(S.saveCategory({ name: 'hortifruti', kind: 'expense', color: '#fff' })).rejects.toThrow(/Já existe/)
  })
  it('categoria escrita sem acento é a que já existe no app', async () => {
    expect((await S.saveCategory({ name: ' alimentacao ', kind: 'expense', color: '#0aac23' })).name).toBe('Alimentação')
    expect((await S.saveCategory({ name: 'alimentacao', kind: 'income', color: '#0aac23' })).name).toBe('alimentacao')
  })
  it('juntar duas categorias que tinham limite soma os dois limites', async () => {
    await S.createProfile('Casa', 'casa'); const pid = (await S.loadProfiles()).find(p => p.name === 'Casa')!.id
    const c = await S.saveCategory({ name: 'Feira', kind: 'expense', color: '#0aac23' })
    await S.saveBudget(pid, 'Feira', 200.1); await S.saveBudget(pid, 'Mercado', 800.2)
    await S.saveCategory({ ...c, name: 'Mercado' }, c.id)
    expect((await S.loadProfile(pid)).budgets.map(b => [b.category, b.amount])).toEqual([['Mercado', 1000.3]])
  })
  it('demonstração não entra no backup nem deixa rastro ao sair', async () => {
    await S.loadProfiles(); await S.loadDemo()
    const demo = await S.loadProfile('demo')
    expect(demo.items.length).toBeGreaterThan(100); expect(demo.items.every(t => t.amount > 0 && t.occurred_on.length === 10)).toBe(true)
    expect((await S.loadProfiles()).map(p => !!p.demo)).toEqual([false, true])
    const file = JSON.parse(await (await D.exportBackup()).text())
    expect(file.profiles).toHaveLength(1); expect(file.transactions).toHaveLength(0); expect(file.cards).toHaveLength(0)
    await S.deleteProfile('demo')
    expect(await (await D.db()).count('deleted')).toBe(0); expect(await (await D.db()).count('transactions')).toBe(0)
  })
})

describe('backup entre dois aparelhos', () => {
  const otherDevice = async () => { globalThis.indexedDB = new IDBFactory(); await boot() }
  const seed = async () => {
    await (await D.db()).put('profiles', { id: 'p1', name: 'Pessoal', emoji: 'casa', opening_balance: 0, monthly_goal: 0, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' })
    const c = await S.saveCard('p1', { name: 'Roxinho', color: '#7b5cd6', limit: 3000, closing_day: 3, due_day: 10 })
    await S.createTransaction('p1', input({ description: 'Aluguel', occurred_on: '2026-12-10', is_paid: false }), { type: 'monthly', every: 1, auto_paid: false })
    await S.createTransaction('p1', input({ amount: 300, method: 'credit', card_id: c.id, invoice_month: '2027-01', is_paid: false }), { type: 'installments', plan: { count: 3, mode: 'total' } }, new Blob([new Uint8Array([1, 2, 255])], { type: 'image/png' }))
    await S.saveBudget('p1', 'Outros', 500)
  }
  it('leva tudo, com foto; juntar duas vezes não muda nada', async () => {
    await seed(); const file = await D.exportBackup()
    await otherDevice(); await S.loadProfiles()
    const r = await D.mergeBackup(file)
    expect(r.details).toBe('1 perfil, 4 lançamentos, 1 conta fixa, 1 cartão, 1 limite'); expect(r.photos).toBe(1)
    const d = await S.loadProfile('p1')
    expect([d.items.length, d.recurrences.length, d.cards.length, d.budgets.length]).toEqual([7, 1, 1, 1])
    const [photo] = await (await D.db()).getAll('receipts')
    expect([...new Uint8Array(await photo.blob.arrayBuffer())]).toEqual([1, 2, 255]); expect(photo.blob.type).toBe('image/png')
    expect(await D.mergeBackup(file)).toMatchObject({ added: 0, updated: 0, removed: 0, photos: 0 })
    expect((await S.loadProfiles()).map(p => p.id)).toEqual(['p1']) // o perfil vazio criado sozinho some
  })
  it('conta fixa criada nos dois aparelhos não duplica, e o "pago" de um não é desfeito pelo outro', async () => {
    await seed(); const start = await D.exportBackup()
    later(); await S.setPaid((await all()).find(t => t.occurred_on === '2027-01-10')!, true); const a = await D.exportBackup()
    await otherDevice(); later(60); await D.mergeBackup(start)
    vi.setSystemTime(new Date('2027-01-05T12:00:00')); expect((await all()).filter(t => t.recurrence_id)).toHaveLength(5) // o outro aparelho gerou abril sozinho
    await D.mergeBackup(a)
    const jan = (await all()).filter(t => t.occurred_on === '2027-01-10')
    expect(jan).toHaveLength(1); expect(jan[0].is_paid).toBe(true)
  })
  it('conta encerrada num aparelho some no outro', async () => {
    await seed(); const start = await D.exportBackup()
    later(); await S.stopRecurrence((await S.loadProfile('p1')).recurrences[0].id); const a = await D.exportBackup()
    await otherDevice(); await D.mergeBackup(start); await all(); await D.mergeBackup(a)
    expect((await all()).filter(t => t.recurrence_id)).toHaveLength(1)
  })
  it('com senha: ninguém lê o arquivo, senha errada avisa, senha certa abre', async () => {
    await seed(); const file = await D.exportBackup('uma senha boa')
    expect(file.name).toMatch(/\.finora$/); expect(await file.text()).not.toContain('Aluguel')
    await otherDevice()
    await expect(D.mergeBackup(file)).rejects.toThrow(/protegido por senha/); await expect(D.mergeBackup(file, 'errada')).rejects.toThrow(/incorreta/)
    expect((await D.mergeBackup(file, 'uma senha boa')).added).toBe(8)
  })
  it('recusa arquivo estranho sem mexer nos dados', async () => {
    await seed()
    for (const [body, msg] of [['oi', /inválido/], ['{"app":"outro"}', /não é um backup/], ['{"app":"finora","version":9,"profiles":[],"transactions":[]}', /versão mais nova/]] as const) await expect(D.mergeBackup(new Blob([body]))).rejects.toThrow(msg)
    expect(await all()).toHaveLength(7)
  })
})

describe('atualização do app que a pessoa já usa', () => {
  it('banco da versão 2 abre na versão 3 com tudo no lugar', async () => {
    const old = await openDB('finora', 2, { upgrade(d) { for (const s of ['profiles', 'receipts', 'categories', 'deleted']) d.createObjectStore(s, { keyPath: 'id' }); for (const s of ['transactions', 'goals']) d.createObjectStore(s, { keyPath: 'id' }).createIndex('by_profile', 'profile_id') } })
    const t = { id: 'antigo', profile_id: 'p1', ...input({ description: 'Aluguel', is_fixed: true, occurred_on: '2026-11-10' }), created_at: '2026-11-10T00:00:00.000Z' }
    await old.put('transactions', t); await old.put('categories', { id: 'c', name: 'Feira', kind: 'expense', color: '#fff', created_at: '' }); old.close()
    const d = await S.loadProfile('p1')
    expect(d.items).toEqual([t]) // nada criado nem alterado sozinho
    expect(await S.loadCategories()).toHaveLength(1); expect(d.recurrences).toEqual([])
  })
})
