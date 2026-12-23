import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { accessAt, isLocked, localDay, readLicense } from '../src/lib/license'
import { money } from '../src/lib/finance'
import { planNotice, statusText } from '../src/lib/planText'
import { accessEnd, signLicense, type License } from '../supabase/functions/_shared/license'
import { PLANS, TRIAL_DAYS } from '../supabase/functions/_shared/plans'
import { createServer } from '../supabase/functions/_shared/server'
import { conta } from '../supabase/functions/conta/handler'
import { backend, brToday, plusMonths, type Backend } from './backend'

let b: Backend, ana: string, n = 0
beforeAll(async () => { b = await backend() })
// cada teste usa uma conta nova: o banco é o mesmo, como na vida real
beforeEach(async () => { ana = await b.signUp(`pessoa${++n}@exemplo.com`); b.provider.down = false; b.provider.calls.length = 0; b.state.dbDown = false; b.state.now = () => new Date(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => vi.restoreAllMocks())

const lic = async (token = ana) => readLicense((await b.ask(token, 'situacao')).body.license ?? null, b.publicKey)
/** Escolhe o plano, paga e o aviso chega. */
async function buy(token = ana, plan = 'mensal', method = 'card') {
  const r = await b.ask(token, 'assinar', { plan, method }), chk = b.checkoutOf(r.body.url!), payment = b.pay(chk)
  expect((await b.notify(method === 'card' ? 'PAYMENT_CONFIRMED' : 'PAYMENT_RECEIVED', { payment })).text).toBe('aplicado')
  return { chk, payment }
}
/** Faz de conta que a assinatura começou há alguns dias. */
const age = (days: number) => b.pg.query(`update public.subscriptions set since = since - make_interval(days => $1) where user_id = $2`, [days, b.users.get(ana)!.id])
const today = brToday()

describe('assinar', () => {
  it('mensal no cartão: abre a tela de pagamento e libera quando o aviso chega', async () => {
    expect((await b.ask(ana, 'situacao')).body.license).toBeNull()
    const r = await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' }), chk = b.checkoutOf(r.body.url!)
    expect(r.status).toBe(200)
    expect(r.body.url).toMatch(/^https:\/\/sandbox\.asaas\.com\/checkoutSession\/show\?id=chk_/)
    expect(b.provider.checkouts.get(chk)).toMatchObject({
      billingTypes: ['CREDIT_CARD'], chargeTypes: ['RECURRENT'], subscription: { cycle: 'MONTHLY', nextDueDate: `${today} 00:00:00` },
      items: [{ name: 'Finora Mensal', quantity: 1, value: PLANS.mensal.price, imageBase64: 'iVBORw==' }], callback: { successUrl: 'https://app.test/?assinatura=ok' },
    })
    expect((await b.ask(ana, 'situacao')).body.license).toBeNull() // ainda não pagou
    const payment = b.pay(chk)
    expect((await b.notify('PAYMENT_CREATED', { payment })).text).toBe('ignorado')
    expect((await b.notify('PAYMENT_CONFIRMED', { payment })).text).toBe('aplicado')
    expect(await lic()).toMatchObject({ plan: 'mensal', until: plusMonths(today, 1), renews: true, pay_url: null, email: b.users.get(ana)!.email })
  })
  it('anual no Pix: 12 meses, sem renovar sozinho', async () => {
    const { chk } = await buy(ana, 'anual', 'pix')
    expect(b.provider.checkouts.get(chk)).toMatchObject({ billingTypes: ['PIX'], chargeTypes: ['DETACHED'] })
    expect(b.provider.checkouts.get(chk)).not.toHaveProperty('subscription')
    expect(await lic()).toMatchObject({ plan: 'anual', price: PLANS.anual.price, until: plusMonths(today, 12), renews: false })
  })
  it('tocar duas vezes devolve o mesmo link; depois de pago, não', async () => {
    const [x, y] = [await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' }), await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })]
    expect(y.body.url).toBe(x.body.url)
    expect((await b.ask(ana, 'assinar', { plan: 'anual', method: 'card' })).body.url).not.toBe(x.body.url)
    await b.notify('PAYMENT_CONFIRMED', { payment: b.pay(b.checkoutOf(x.body.url!)) })
    expect(await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })).toMatchObject({ status: 409, body: { error: 'Sua assinatura já está ativa.' } })
  })
  it('recusa plano inventado e forma de pagamento que o plano não aceita', async () => {
    for (const x of [{ plan: 'vitalicio', method: 'card' }, { plan: 'constructor', method: 'card' }, { plan: 'mensal', method: 'pix' }, { plan: 'mensal' }, {}]) expect((await b.ask(ana, 'assinar', x)).status).toBe(400)
    expect(b.provider.calls).toEqual([])
  })
  it('provedor fora do ar: avisa sem mostrar detalhe técnico', async () => {
    b.provider.down = true
    const r = await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })
    expect(r).toMatchObject({ status: 500, body: { error: 'O servidor não respondeu direito. Tente de novo em alguns minutos.' } })
  })
})

describe('avisos de pagamento', () => {
  it('só aceita com a senha combinada', async () => {
    const payment = b.pay(b.checkoutOf((await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })).body.url!))
    for (const token of [null, '', 'errada', 'x'.repeat(41)]) expect((await b.notify('PAYMENT_CONFIRMED', { payment }, { token })).status).toBe(401)
    expect(await lic()).toBeNull()
  })
  it('aviso repetido e "confirmado" seguido de "recebido" contam um pagamento só', async () => {
    const { payment } = await buy()
    expect((await b.notify('PAYMENT_CONFIRMED', { payment }, { id: 'evt_mesmo' })).text).toBe('aplicado')
    expect((await b.notify('PAYMENT_CONFIRMED', { payment }, { id: 'evt_mesmo' })).text).toBe('repetido')
    await b.notify('PAYMENT_RECEIVED', { payment })
    expect((await lic())!.until).toBe(plusMonths(today, 1))
  })
  it('renovação conta do vencimento, mesmo paga com atraso', async () => {
    const { chk } = await buy(), due = plusMonths(today, 1)
    await b.notify('PAYMENT_CONFIRMED', { payment: b.pay(chk, { due }) })
    expect((await lic())!.until).toBe(plusMonths(due, 1))
  })
  it('quem já assina continua no preço dele; se a cobrança mudar de valor, o app acompanha', async () => {
    const { chk } = await buy(), due = plusMonths(today, 1); expect((await lic())!.price).toBe(PLANS.mensal.price)
    await b.pg.exec(`update public.subscriptions set price = 24.9`); expect((await lic())!.price).toBe(24.9)
    await b.notify('PAYMENT_CONFIRMED', { payment: { ...b.pay(chk, { due }), value: 34.9 } })
    expect(await lic()).toMatchObject({ price: 34.9, until: plusMonths(due, 1) })
  })
  it('renovação chega pela assinatura quando o aviso não traz o checkout', async () => {
    const { chk } = await buy(), due = plusMonths(today, 1), { checkoutSession: _, ...payment } = b.pay(chk, { due })
    expect((await b.notify('PAYMENT_CONFIRMED', { payment })).text).toBe('aplicado')
    expect((await lic())!.until).toBe(plusMonths(due, 1))
  })
  it('cartão recusado na renovação: guarda o link para pagar e apaga quando paga', async () => {
    const { chk } = await buy(), p = b.pay(chk, { due: plusMonths(today, 1), status: 'OVERDUE' })
    await b.notify('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', { payment: p })
    expect((await lic())!.pay_url).toBe(p.invoiceUrl)
    await b.notify('PAYMENT_CONFIRMED', { payment: p })
    expect(await lic()).toMatchObject({ pay_url: null, until: plusMonths(p.dueDate, 1) })
  })
  it('pagamento que não é de ninguém é registrado e não trava a fila', async () => {
    expect(await b.notify('PAYMENT_CONFIRMED', { payment: { id: 'pay_solto', dueDate: today, value: 10 } })).toEqual({ status: 200, text: 'sem dono' })
    expect(console.error).toHaveBeenCalled()
  })
  it('contestação no cartão tira o acesso e encerra a cobrança; se a loja ganha, o tempo volta', async () => {
    const { payment } = await buy()
    await b.notify('PAYMENT_CHARGEBACK_REQUESTED', { payment })
    expect((await b.ask(ana, 'situacao')).body.license).toBeNull()
    expect(b.provider.subs.get(payment.subscription!)!.deleted).toBe(true)
    await b.notify('PAYMENT_RECEIVED', { payment })
    expect(await lic()).toMatchObject({ until: plusMonths(today, 1), renews: false })
  })
  it('banco fora do ar: responde erro para o provedor tentar de novo, e o pagamento não se perde', async () => {
    const payment = b.pay(b.checkoutOf((await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })).body.url!))
    b.state.dbDown = true; expect((await b.notify('PAYMENT_CONFIRMED', { payment }, { id: `evt_db${n}` })).status).toBe(500)
    b.state.dbDown = false; expect((await b.notify('PAYMENT_CONFIRMED', { payment }, { id: `evt_db${n}` })).text).toBe('aplicado')
    expect((await lic())!.renews).toBe(true)
  })
  it('aviso perdido: vencido, o app pergunta direto ao provedor', async () => {
    const { chk } = await buy(), late = new Date(Date.now() + 40 * 86400_000)
    b.pay(chk, { due: plusMonths(today, 1) }) // cobrou, mas o aviso nunca chegou
    b.state.now = () => late
    expect((await lic())!.until).toBe(plusMonths(plusMonths(today, 1), 1))
  })
  it('não guarda nome, CPF nem cartão que venham no aviso', async () => {
    const spy = vi.spyOn(b.server, 'apply'), payment = { ...b.pay(b.checkoutOf((await b.ask(ana, 'assinar', { plan: 'mensal', method: 'card' })).body.url!)), creditCard: { creditCardNumber: '1234' }, customerName: 'Fulana', cpfCnpj: '000' }
    await b.notify('PAYMENT_CONFIRMED', { payment })
    expect(Object.keys(spy.mock.calls[0][2].payment!).sort()).toEqual(['checkoutSession', 'dueDate', 'id', 'invoiceUrl', 'status', 'subscription', 'value'])
  })
})

describe('trocar de plano e cancelar', () => {
  it('do mensal para o anual: encerra o antigo e aproveita os dias que sobraram', async () => {
    const old = await buy(), next = await buy(ana, 'anual')
    expect(b.provider.subs.get(old.payment.subscription!)!.deleted).toBe(true)
    expect(b.provider.subs.get(next.payment.subscription!)!.deleted).toBe(false)
    expect(await lic()).toMatchObject({ plan: 'anual', renews: true, until: plusMonths(plusMonths(today, 1), 12) })
  })
  it('se o provedor falha ao encerrar o antigo, tenta de novo na próxima abertura do app', async () => {
    const old = await buy(), url = (await b.ask(ana, 'assinar', { plan: 'anual', method: 'pix' })).body.url!, payment = b.pay(b.checkoutOf(url))
    b.provider.down = true; expect((await b.notify('PAYMENT_RECEIVED', { payment })).status).toBe(200)
    expect(b.provider.subs.get(old.payment.subscription!)!.deleted).toBe(false)
    b.provider.down = false; await lic()
    expect(b.provider.subs.get(old.payment.subscription!)!.deleted).toBe(true)
  })
  it('a assinatura antiga ainda cobrou uma vez: o tempo é da pessoa e a troca não se desfaz', async () => {
    const old = await buy(); await buy(ana, 'anual')
    const before = (await lic())!.until
    b.provider.subs.get(old.payment.subscription!)!.deleted = false
    await b.notify('PAYMENT_CONFIRMED', { payment: b.pay(old.chk, { due: plusMonths(today, 1) }) })
    expect(await lic()).toMatchObject({ plan: 'anual', until: plusMonths(before, 1) })
    expect(b.provider.subs.get(old.payment.subscription!)!.deleted).toBe(true)
  })
  it('cancelar sem devolução: usa até o fim do período pago', async () => {
    const { payment } = await buy()
    const l = await readLicense((await b.ask(ana, 'cancelar')).body.license!, b.publicKey)
    expect(l).toMatchObject({ renews: false, until: plusMonths(today, 1) })
    expect(b.provider.subs.get(payment.subscription!)!.deleted).toBe(true)
    expect(b.provider.payments.get(payment.id)!.refunded).toBeUndefined()
    expect((await b.ask(ana, 'cancelar')).status).toBe(200) // de novo não dá erro
  })
  it('desistir em até 7 dias devolve tudo e encerra na hora', async () => {
    const { payment } = await buy(); await age(6)
    expect((await b.ask(ana, 'cancelar', { refund: true })).body.license).toBeNull()
    expect(b.provider.payments.get(payment.id)!.refunded).toBe(true)
    expect(b.provider.subs.get(payment.subscription!)!.deleted).toBe(true)
    await b.notify('PAYMENT_REFUNDED', { payment }); await b.notify('PAYMENT_RECEIVED', { payment }) // avisos atrasados não devolvem o acesso
    expect((await b.ask(ana, 'situacao')).body.license).toBeNull()
  })
  it('depois de 7 dias não devolve, mas cancelar continua funcionando', async () => {
    const { payment } = await buy(); await age(8)
    expect(await b.ask(ana, 'cancelar', { refund: true })).toMatchObject({ status: 409, body: { error: expect.stringContaining('7 dias') } })
    expect(b.provider.payments.get(payment.id)!.refunded).toBeUndefined()
    expect((await b.ask(ana, 'cancelar')).status).toBe(200)
  })
  it('devolução falhou no provedor: avisa, não corta o acesso e aceita tentar de novo', async () => {
    const { payment } = await buy()
    b.provider.down = true; expect((await b.ask(ana, 'cancelar', { refund: true })).status).toBe(502)
    b.provider.down = false; expect(await lic()).toMatchObject({ renews: true })
    expect((await b.ask(ana, 'cancelar', { refund: true })).body.license).toBeNull()
    expect(b.provider.payments.get(payment.id)!.refunded).toBe(true)
  })
  it('desistir da troca de plano devolve só o novo: o período antigo continua valendo', async () => {
    await buy(); await buy(ana, 'anual')
    const l = await readLicense((await b.ask(ana, 'cancelar', { refund: true })).body.license!, b.publicKey)
    expect(l).toMatchObject({ until: plusMonths(today, 1), renews: false })
  })
  it('cancelada no painel do provedor também para de renovar no app', async () => {
    const { payment } = await buy()
    await b.notify('SUBSCRIPTION_DELETED', { subscription: { id: payment.subscription } })
    expect((await lic())!.renews).toBe(false)
  })
  it('sem assinatura, cancelar explica', async () => expect((await b.ask(ana, 'cancelar')).status).toBe(404))
  it('excluir a conta para a cobrança e apaga tudo o que é da pessoa', async () => {
    const { payment } = await buy(), id = b.users.get(ana)!.id
    expect((await b.ask(ana, 'excluir')).body.ok).toBe(true)
    expect(b.provider.subs.get(payment.subscription!)!.deleted).toBe(true)
    for (const t of ['checkouts', 'subscriptions', 'payments']) expect((await b.pg.query(`select 1 from public.${t} where user_id = $1`, [id])).rows).toEqual([])
  })
  it('se a cobrança não parar, a conta não é excluída', async () => {
    await buy(); b.provider.down = true
    expect((await b.ask(ana, 'excluir')).status).toBe(500)
    b.provider.down = false; expect(await lic()).toMatchObject({ renews: true })
  })
})

describe('quem pode o quê', () => {
  it('sem sessão válida não passa nada', async () => {
    for (const t of [null, 'inventada']) for (const a of ['situacao', 'assinar', 'cancelar', 'excluir']) expect((await b.ask(t, a)).status).toBe(401)
  })
  it('uma pessoa não vê nem mexe na assinatura de outra', async () => {
    const { payment } = await buy(), bia = await b.signUp(`outra${n}@exemplo.com`)
    expect((await b.ask(bia, 'situacao')).body.license).toBeNull()
    expect((await b.ask(bia, 'cancelar', { refund: true })).status).toBe(404)
    expect(b.provider.payments.get(payment.id)!.refunded).toBeUndefined()
  })
  it('as tabelas e a função de pagamento não são acessíveis pela internet', async () => {
    await buy()
    for (const role of ['anon', 'authenticated']) {
      for (const t of ['checkouts', 'subscriptions', 'payments', 'payment_events']) await expect(b.as(role, `select * from public.${t}`)).rejects.toThrow(/permission denied/)
      await expect(b.as(role, `select public.apply_payment_event('{}')`)).rejects.toThrow(/permission denied/)
    }
  })
  it('cortesia: libera sem cobrar, dá para tirar e não atropela quem já assina', async () => {
    const give = async (mail: string, until: string) => (await b.pg.query<{ r: string }>('select public.give_access($1, $2) r', [mail, until])).rows[0].r
    const mail = b.users.get(ana)!.email
    expect(await give('ninguem@exemplo.com', '2099-12-31')).toContain('Não há conta')
    expect(await give(` ${mail.toUpperCase()} `, '2099-12-31')).toContain('31/12/2099')
    expect(await lic()).toMatchObject({ plan: 'cortesia', until: '2099-12-31', renews: false })
    expect((await b.ask(ana, 'cancelar', { refund: true })).status).toBe(404)
    await give(mail, '2020-01-01'); expect(isLocked(accessAt(new Date(), await lic(), '2020-01-01T10:00:00Z'))).toBe(true)
    const { payment } = await buy(); expect(await give(mail, '2099-12-31')).toContain('renova sozinha')
    expect(await lic()).toMatchObject({ plan: 'mensal', until: plusMonths(today, 1) }); expect(b.provider.subs.get(payment.subscription!)!.deleted).toBe(false)
    for (const role of ['anon', 'authenticated', 'service_role']) await expect(b.as(role, `select public.give_access('x', '2099-12-31')`)).rejects.toThrow(/permission denied/)
  })
  it('responde só para o endereço do app', async () => {
    const r = await conta(new Request('https://x.test', { method: 'OPTIONS' }), b.server)
    expect([r.status, r.headers.get('Access-Control-Allow-Origin')]).toEqual([204, 'https://app.test'])
    expect((await conta(new Request('https://x.test'), b.server)).status).toBe(405)
    expect((await b.ask(ana, 'apagar-tudo')).status).toBe(400)
  })
  it('registro de acesso: data, hora e IP por 6 meses, sem e-mail, mesmo depois de excluir a conta', async () => {
    const id = b.users.get(ana)!.id, log = async () => (await b.pg.query<{ action: string; ip: string; at: Date }>('select * from public.access_log where user_id = $1 order by id', [id])).rows
    await b.ask(ana, 'situacao'); await b.ask('inventada', 'situacao')
    expect(await log()).toMatchObject([{ action: 'situacao', ip: '203.0.113.7, 10.0.0.1' }])
    await b.pg.query(`insert into public.access_log (user_id, action, ip, at) values ($1, 'velho', '1.1.1.1', now() - interval '6 months 1 day'), ($1, 'no prazo', '1.1.1.1', now() - interval '5 months')`, [id])
    await b.ask(ana, 'excluir')
    const rows = await log()
    expect(rows.map(r => r.action).sort()).toEqual(['excluir', 'no prazo', 'situacao'])
    expect(JSON.stringify(rows)).not.toContain('@')
    for (const role of ['anon', 'authenticated', 'service_role']) await expect(b.as(role, 'select * from public.access_log')).rejects.toThrow(/permission denied/)
  })
  it('se o registro de acesso falhar, a pessoa continua atendida', async () => {
    await b.pg.exec('alter table public.access_log rename to guardada')
    try { expect((await b.ask(ana, 'situacao')).status).toBe(200) } finally { await b.pg.exec('alter table public.guardada rename to access_log') }
  })
  it('servidor sem configuração não sobe pela metade', () => {
    expect(() => createServer(k => ({ ...b.env, ASAAS_WEBHOOK_TOKEN: '' })[k])).toThrow('ASAAS_WEBHOOK_TOKEN')
  })
})

describe('no aparelho', () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00-03:00`)
  const make = (until: string, exp = accessEnd(until), over: Partial<License> = {}): License => ({ sub: '1', email: 'a@b.co', plan: 'mensal', price: 29.9, until, renews: true, since: '2027-01-01T00:00:00Z', pay_url: null, iat: 0, exp, ...over })

  it('comprovante alterado, trocado ou de outra chave não vale', async () => {
    const data = { sub: '1', email: 'a@b.co', plan: 'mensal', price: 29.9, until: '2027-02-10', renews: true, since: '2027-01-10T00:00:00Z', pay_url: null }
    const token = await signLicense(data, b.env.LICENSE_PRIVATE_KEY, at('2027-01-10')), [h, , s] = token.split('.')
    expect(await readLicense(token, b.publicKey)).toMatchObject(data)
    const forged = Buffer.from(JSON.stringify({ ...data, until: '2099-01-01', exp: 9e9 })).toString('base64url')
    for (const bad of [`${h}.${forged}.${s}`, `${h}.${forged}.`, token.slice(0, -4), 'x', '', null]) expect(await readLicense(bad, b.publicKey)).toBeNull()
    expect(await readLicense(token, (await backendKey()))).toBeNull()
  })
  it('o plano anual é confirmado com o servidor pelo menos a cada 35 dias', async () => {
    const l = (await readLicense(await signLicense(make('2028-01-10'), b.env.LICENSE_PRIVATE_KEY, at('2027-01-10')), b.publicKey))!
    expect((l.exp - l.iat) / 86400).toBe(35)
    expect(accessAt(at('2027-02-10'), l, null)).toMatchObject({ state: 'active' })
    const later = accessAt(at('2027-02-20'), l, null)
    expect(later.state).toBe('stale'); expect(isLocked(later)).toBe(true)
  })
  it('vencimento: vale o dia inteiro, depois há 5 dias de tolerância', () => {
    const l = make('2027-02-10')
    expect(accessAt(at('2027-02-10'), l, null)).toMatchObject({ state: 'active', left: 0 })
    expect(accessAt(at('2027-02-11'), l, null)).toMatchObject({ state: 'late', ends: '2027-02-15' })
    expect(accessAt(at('2027-02-15'), l, null).state).toBe('late')
    expect(accessAt(at('2027-02-16'), l, '2027-01-01T10:00:00Z').state).toBe('ended')
  })
  it('teste grátis: conta do primeiro lançamento, inclui o último dia e depois vira só consulta', () => {
    const first = '2027-01-10T15:00:00.000Z'
    expect(accessAt(at('2027-01-10'), null, null)).toEqual({ state: 'trial', left: TRIAL_DAYS, ends: null })
    expect(accessAt(at('2027-01-10'), null, first)).toEqual({ state: 'trial', left: 14, ends: '2027-01-24' })
    expect(accessAt(at('2027-01-24'), null, first)).toMatchObject({ state: 'trial', left: 0 })
    const over = accessAt(at('2027-01-25'), null, first)
    expect(over).toEqual({ state: 'ended', license: null }); expect(isLocked(over)).toBe(true)
  })
  it('quem já usava antes do lançamento ganha o teste inteiro; relógio atrasado não estica o prazo', () => {
    expect(accessAt(at('2027-03-05'), null, '2026-06-01T10:00:00Z', '2027-03-01')).toMatchObject({ state: 'trial', ends: '2027-03-15', left: 10 })
    expect(accessAt(at('2026-01-01'), null, '2027-01-10T10:00:00Z')).toMatchObject({ left: TRIAL_DAYS })
  })
  it('renovação de um ano inteiro é avisada uma semana antes, com o preço que a pessoa paga', () => {
    const yearly = (until: string, over = {}) => accessAt(at('2027-01-10'), make(until, undefined, { plan: 'anual', price: 249, ...over }), null)
    expect(planNotice(yearly('2027-01-17'), true)!.text).toBe(`Seu plano anual renova em 7 dias, por ${money(249)}.`)
    expect(planNotice(yearly('2027-01-10'), true)!.text).toContain('renova hoje')
    for (const quiet of [planNotice(yearly('2027-01-18'), true), planNotice(yearly('2027-01-17'), false), planNotice(yearly('2027-01-17', { plan: 'mensal' }), true)]) expect(quiet).toBeNull()
    expect(statusText(yearly('2027-01-17')).text).toBe(`Renova em 17/01/2027, por ${money(249)}.`)
  })
  it('desistiu dentro do teste: volta para os dias de teste que restavam', () => {
    expect(accessAt(at('2027-01-12'), null, '2027-01-10T10:00:00Z')).toMatchObject({ state: 'trial', left: 12 })
    expect(localDay(at('2027-01-12'))).toBe('2027-01-12')
  })
})
async function backendKey() {
  const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  return Buffer.from(await crypto.subtle.exportKey('raw', p.publicKey)).toString('base64url')
}
