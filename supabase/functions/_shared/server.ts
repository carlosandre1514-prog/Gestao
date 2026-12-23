import { PLANS, type PayMethod, type PlanId } from './plans.ts'

/** Ligações com o banco (Supabase) e com o provedor de pagamento (Asaas). Sem bibliotecas: só `fetch`. */

export interface Env {
  SUPABASE_URL: string
  /** Chaves secretas do projeto, no formato novo do Supabase: {"default":"sb_secret_..."}. */
  SUPABASE_SECRET_KEYS: string
  /** Endereço do app, com a barra no fim. */
  APP_URL: string
  APP_NAME: string
  /** https://api.asaas.com ou, para testes, https://api-sandbox.asaas.com */
  ASAAS_URL: string
  ASAAS_API_KEY: string
  ASAAS_WEBHOOK_TOKEN: string
  LICENSE_PRIVATE_KEY: string
}
const NAMES: (keyof Env)[] = ['SUPABASE_URL', 'SUPABASE_SECRET_KEYS', 'APP_URL', 'APP_NAME', 'ASAAS_URL', 'ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN', 'LICENSE_PRIVATE_KEY']

export interface Subscription {
  user_id: string; plan: PlanId; price: number; checkout_id: string; paid_until: string | null; provider_id: string | null
  renews: boolean; since: string; pay_url: string | null; replaced_id: string | null
}
export interface ProviderPayment { id: string; status: string; dueDate: string; invoiceUrl?: string; value?: number; subscription?: string; checkoutSession?: string }

/** Recusa com um motivo que a pessoa entende (vai para a tela do app). */
export class Refuse extends Error { constructor(public status: number, message: string) { super(message) } }

export type Server = ReturnType<typeof createServer>
export function createServer(read: (name: string) => string | undefined, deps: { fetch?: typeof fetch; now?: () => Date } = {}) {
  const missing = NAMES.filter(n => !read(n))
  if (missing.length) throw new Error(`Faltam configurações no servidor: ${missing.join(', ')}`)
  const env = Object.fromEntries(NAMES.map(n => [n, read(n)!.trim()])) as unknown as Env
  const go = deps.fetch ?? fetch, now = deps.now ?? (() => new Date())
  const secret = (JSON.parse(env.SUPABASE_SECRET_KEYS) as Record<string, string>).default

  async function supabase<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    const r = await go(`${env.SUPABASE_URL}${path}`, { method: init.method ?? 'GET', headers: { apikey: secret, 'Content-Type': 'application/json', ...init.headers }, body: init.body === undefined ? undefined : JSON.stringify(init.body) })
    const text = await r.text()
    if (!r.ok) throw new Error(`Supabase ${init.method ?? 'GET'} ${path.split('?')[0]}: ${r.status} ${text.slice(0, 300)}`)
    return (text ? JSON.parse(text) : null) as T
  }
  async function asaas<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const r = await go(`${env.ASAAS_URL}/v3${path}`, {
      method: init.method ?? 'GET', headers: { access_token: env.ASAAS_API_KEY, 'Content-Type': 'application/json', 'User-Agent': `${env.APP_NAME}/1.0` },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    const text = await r.text()
    if (!r.ok) { const e = new Error(`Asaas ${init.method ?? 'GET'} ${path}: ${r.status} ${text.slice(0, 300)}`) as Error & { status: number }; e.status = r.status; throw e }
    return (text ? JSON.parse(text) : null) as T
  }

  /** Hoje no Brasil (AAAA-MM-DD). */
  const today = () => new Date(now().getTime() - 3 * 3600_000).toISOString().slice(0, 10)
  let picture = ''
  /** O ícone do app aparece na tela de pagamento. */
  async function icon() {
    if (!picture) try {
      const bytes = new Uint8Array(await (await go(`${env.APP_URL}favicon-64.png`)).arrayBuffer())
      if (bytes[0] === 0x89 && bytes[1] === 0x50) picture = btoa(String.fromCharCode(...bytes))
    } catch { /* sem o ícone o pagamento continua */ }
    return picture
  }

  return {
    env, now, today,
    /** Quem está chamando? Confere a sessão com o servidor de contas. */
    async user(req: Request) {
      const token = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '')?.[1]
      const u = token ? await supabase<{ id?: string; email?: string }>('/auth/v1/user', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null) : null
      if (!u?.id || !u.email) throw new Refuse(401, 'Sua sessão terminou. Entre de novo com o seu e-mail.')
      return { id: u.id, email: u.email }
    },
    /** Registro de acesso que a lei pede (data, hora e IP). Se falhar, o pedido da pessoa continua. */
    log: (userId: string, action: string, req: Request) => supabase('/rest/v1/access_log', { method: 'POST', body: { user_id: userId, action: action.slice(0, 20), ip: (req.headers.get('x-forwarded-for') ?? '').slice(0, 200) }, headers: { Prefer: 'return=minimal' } }).catch(e => console.error(e)),
    /** Apaga a conta e, antes, a cópia na nuvem: o servidor de contas recusa apagar quem ainda tem arquivos. */
    async deleteUser(id: string) {
      for (const folder of ['dados', 'fotos']) for (;;) {
        const files = await supabase<{ name: string; id: string | null }[]>('/storage/v1/object/list/copias', { method: 'POST', body: { prefix: `${id}/${folder}`, limit: 500, offset: 0 } })
        if (!files.length) break
        await supabase('/storage/v1/object/copias', { method: 'DELETE', body: { prefixes: files.map(f => `${id}/${folder}/${f.name}`) } })
      }
      await supabase(`/auth/v1/admin/users/${id}`, { method: 'DELETE' })
    },
    select: <T>(table: string, query: string) => supabase<T[]>(`/rest/v1/${table}?${query}`),
    insert: (table: string, row: unknown) => supabase(`/rest/v1/${table}`, { method: 'POST', body: row, headers: { Prefer: 'return=minimal' } }),
    update: (table: string, query: string, patch: unknown) => supabase(`/rest/v1/${table}?${query}`, { method: 'PATCH', body: patch, headers: { Prefer: 'return=minimal' } }),
    subscription: async (userId: string) => (await supabase<Subscription[]>(`/rest/v1/subscriptions?user_id=eq.${userId}&select=*`))[0] as Subscription | undefined,
    /** Aplica um aviso de pagamento (do provedor ou criado aqui). Repetir o mesmo id não muda nada. */
    apply: (id: string, event: string, data: { payment?: Partial<ProviderPayment>; subscription?: { id: string } }) => supabase<string>('/rest/v1/rpc/apply_payment_event', { method: 'POST', body: { e: { id, event, ...data } } }),

    async createCheckout(planId: PlanId, method: PayMethod) {
      const plan = PLANS[planId], back = (r: string) => `${env.APP_URL}?assinatura=${r}`, image = await icon()
      const c = await asaas<{ id: string; link?: string | null }>('/checkouts', { method: 'POST', body: {
        billingTypes: [method === 'pix' ? 'PIX' : 'CREDIT_CARD'], chargeTypes: [method === 'pix' ? 'DETACHED' : 'RECURRENT'], minutesToExpire: 60,
        callback: { successUrl: back('ok'), cancelUrl: back('voltou'), expiredUrl: back('voltou') },
        items: [{ name: `${env.APP_NAME} ${plan.name}`.slice(0, 30), description: method === 'pix' ? `Acesso por ${plan.months} meses. Não renova sozinho.` : `Renova a cada ${plan.months === 1 ? 'mês' : 'ano'}. Cancele quando quiser.`, quantity: 1, value: plan.price, ...(image && { imageBase64: image }) }],
        ...(method === 'card' && { subscription: { cycle: plan.cycle, nextDueDate: `${today()} 00:00:00` } }),
      } })
      const site = env.ASAAS_URL.includes('sandbox') ? 'https://sandbox.asaas.com' : 'https://asaas.com'
      return { id: c.id, url: c.link || `${site}/checkoutSession/show?id=${encodeURIComponent(c.id)}` }
    },
    refund: (paymentId: string) => asaas(`/payments/${encodeURIComponent(paymentId)}/refund`, { method: 'POST', body: { description: 'Desistência dentro de 7 dias' } }),
    subscriptionPayments: async (id: string) => (await asaas<{ data: ProviderPayment[] }>(`/subscriptions/${encodeURIComponent(id)}/payments?limit=20`)).data ?? [],
    /** Para de cobrar. Se ela já não existe lá, o objetivo está cumprido. */
    cancelSubscription: (id: string) => asaas(`/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch((e: Error & { status?: number }) => { if (e.status !== 404) throw e }),
  }
}

/** Trocou de plano: encerra no provedor a assinatura antiga, para ninguém pagar duas. O que falhar fica para a próxima vez. */
export async function settleReplaced(s: Server, query = 'replaced_id=not.is.null') {
  for (const old of await s.select<Pick<Subscription, 'user_id' | 'replaced_id'>>('subscriptions', `${query}&select=user_id,replaced_id&limit=5`)) {
    if (!old.replaced_id) continue
    await s.cancelSubscription(old.replaced_id)
    await s.update('subscriptions', `user_id=eq.${old.user_id}&replaced_id=eq.${encodeURIComponent(old.replaced_id)}`, { replaced_id: null })
  }
}
