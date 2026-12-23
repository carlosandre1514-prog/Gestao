import { PLANS, REFUND_DAYS, type PayMethod, type PlanId } from '../_shared/plans.ts'
import { signLicense } from '../_shared/license.ts'
import { Refuse, settleReplaced, type Server, type Subscription } from '../_shared/server.ts'

type User = { id: string; email: string }
interface Body { action?: string; plan?: PlanId; method?: PayMethod; refund?: boolean }

const licenseOf = (s: Server, user: User, sub?: Subscription) => (!sub?.paid_until ? null : signLicense(
  { sub: user.id, email: user.email, plan: sub.plan, price: Number(sub.price), until: sub.paid_until, renews: sub.renews, since: sub.since, pay_url: sub.pay_url }, s.env.LICENSE_PRIVATE_KEY, s.now()))

/** Situação da assinatura. Se o vencimento passou, confere direto no provedor: um aviso perdido não pode bloquear quem pagou. */
async function status(s: Server, user: User) {
  let sub = await s.subscription(user.id)
  if (sub?.replaced_id) await settleReplaced(s, `user_id=eq.${user.id}&replaced_id=not.is.null`).catch(e => console.error(e))
  if (sub?.renews && sub.provider_id && (sub.paid_until ?? '') < s.today()) {
    try {
      for (const p of await s.subscriptionPayments(sub.provider_id)) {
        const payment = { ...p, subscription: sub.provider_id, checkoutSession: sub.checkout_id }
        if (p.status === 'CONFIRMED' || p.status === 'RECEIVED') await s.apply(`app:pago:${p.id}`, 'PAYMENT_CONFIRMED', { payment })
        else if (p.status === 'OVERDUE') await s.apply(`app:aberto:${p.id}`, 'PAYMENT_OVERDUE', { payment })
      }
      sub = await s.subscription(user.id)
    } catch (e) { console.error(e) } // provedor fora do ar: vale o que está no banco
  }
  return { license: await licenseOf(s, user, sub) }
}

async function subscribe(s: Server, user: User, b: Body) {
  const plan = b.plan && Object.hasOwn(PLANS, b.plan) ? PLANS[b.plan] : null
  if (!plan || !b.method || !plan.methods.includes(b.method)) throw new Refuse(400, 'Escolha um plano e a forma de pagamento.')
  const sub = await s.subscription(user.id)
  if (sub?.renews && sub.plan === b.plan && (sub.paid_until ?? '') >= s.today()) throw new Refuse(409, 'Sua assinatura já está ativa.')
  // tocou duas vezes ou voltou para tentar de novo: o mesmo link, para não abrir duas cobranças
  const since = new Date(s.now().getTime() - 50 * 60_000).toISOString()
  const [open] = await s.select<{ url: string }>('checkouts', `user_id=eq.${user.id}&plan=eq.${b.plan}&method=eq.${b.method}&value=eq.${plan.price}&paid_at=is.null&created_at=gt.${since}&select=url&order=created_at.desc&limit=1`)
  if (open) return { url: open.url }
  const c = await s.createCheckout(b.plan!, b.method)
  await s.insert('checkouts', { id: c.id, user_id: user.id, plan: b.plan, months: plan.months, method: b.method, value: plan.price, url: c.url })
  return { url: c.url }
}

/** Para de renovar. Dentro de 7 dias, a pessoa pode também receber tudo de volta. */
async function cancel(s: Server, user: User, refund: boolean) {
  const sub = await s.subscription(user.id)
  if (!sub || !Object.hasOwn(PLANS, sub.plan)) throw new Refuse(404, 'Não encontrei assinatura nesta conta.')
  if (refund) {
    if (s.now().getTime() - Date.parse(sub.since) > REFUND_DAYS * 86400_000) throw new Refuse(409, `O prazo de ${REFUND_DAYS} dias para receber de volta já passou.`)
    for (const p of await s.select<{ id: string }>('payments', `checkout_id=eq.${encodeURIComponent(sub.checkout_id)}&status=eq.paid&select=id`)) {
      try { await s.refund(p.id) } catch (e) { console.error(e); throw new Refuse(502, 'Não consegui devolver o dinheiro agora. Tente de novo em alguns minutos ou fale com o atendimento: seu prazo está garantido.') }
      await s.apply(`app:devolvido:${p.id}`, 'PAYMENT_REFUNDED', { payment: { id: p.id } })
    }
  }
  await stopCharging(s, sub)
  return { license: await licenseOf(s, user, await s.subscription(user.id)) }
}
async function stopCharging(s: Server, sub?: Subscription) {
  if (!sub?.renews || !sub.provider_id) return
  await s.cancelSubscription(sub.provider_id)
  await s.apply(`app:cancelado:${sub.provider_id}`, 'SUBSCRIPTION_DELETED', { subscription: { id: sub.provider_id } })
}

export async function conta(req: Request, s: Server): Promise<Response> {
  const cors = { 'Access-Control-Allow-Origin': new URL(s.env.APP_URL).origin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
  const reply = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    const user = await s.user(req), body = await req.json().catch(() => ({})) as Body
    await s.log(user.id, String(body.action ?? ''), req)
    switch (body.action) {
      case 'situacao': return reply(await status(s, user))
      case 'assinar': return reply(await subscribe(s, user, body))
      case 'cancelar': return reply(await cancel(s, user, body.refund === true))
      case 'excluir': await settleReplaced(s, `user_id=eq.${user.id}&replaced_id=not.is.null`); await stopCharging(s, await s.subscription(user.id)); await s.deleteUser(user.id); return reply({ ok: true })
      default: return reply({ error: 'Pedido desconhecido.' }, 400)
    }
  } catch (e) {
    if (e instanceof Refuse) return reply({ error: e.message }, e.status)
    console.error(e) // o detalhe fica só no registro do servidor
    return reply({ error: 'O servidor não respondeu direito. Tente de novo em alguns minutos.' }, 500)
  }
}
