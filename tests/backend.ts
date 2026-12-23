import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type ProviderPayment } from '../supabase/functions/_shared/server.ts'
import { conta } from '../supabase/functions/conta/handler.ts'
import { pagamentos } from '../supabase/functions/pagamentos/handler.ts'

/** Servidor de mentira para os testes: banco Postgres de verdade (na memória) com as nossas regras, e um provedor de pagamento simulado. */
const b64 = (b: ArrayBuffer) => Buffer.from(b).toString('base64')
export const TOKEN = 'senha-combinada-com-o-provedor-1234567890'
export const brToday = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
/** Mesma conta que o banco faz: 31/01 + 1 mês = 28/02. */
export function plusMonths(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}

export async function backend(over: Record<string, string> = {}) {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique not null);
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`)
  for (const f of readdirSync('supabase/migrations').sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'))

  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://banco.test', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_teste"}', APP_URL: 'https://app.test/', APP_NAME: 'Finora',
    ASAAS_URL: 'https://api-sandbox.asaas.com', ASAAS_API_KEY: '$aact_teste', ASAAS_WEBHOOK_TOKEN: TOKEN,
    LICENSE_PRIVATE_KEY: b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey)), ...over,
  }

  const users = new Map<string, { id: string; email: string }>()
  const provider = { checkouts: new Map<string, Record<string, unknown>>(), subs: new Map<string, { deleted: boolean; checkout: string }>(), payments: new Map<string, ProviderPayment & { refunded?: boolean }>(), calls: [] as string[], down: false, link: null as null | ((id: string) => string) }
  const state = { now: () => new Date(), dbDown: false }
  let n = 0

  /** Uma consulta como o servidor faria pela internet: no papel dele, e não como dono do banco. */
  const as = <T>(role: string, sql: string, params: unknown[] = []) => pg.transaction(async t => { await t.exec(`set local role ${role}`); return (await t.query<T>(sql, params)).rows })
  const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status })

  async function rest(method: string, url: URL, body: Record<string, unknown> | null) {
    if (state.dbDown) return json({ message: 'fora do ar' }, 503)
    const table = url.pathname.slice('/rest/v1/'.length)
    if (table === 'rpc/apply_payment_event') return json((await as<{ r: string }>('service_role', 'select public.apply_payment_event($1::jsonb) r', [JSON.stringify(body!.e)]))[0].r)
    const params: unknown[] = [], where: string[] = []
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit'].includes(k)) continue
      if (v === 'is.null') where.push(`${k} is null`)
      else if (v === 'not.is.null') where.push(`${k} is not null`)
      else { const [, op, value] = /^(eq|gt)\.(.*)$/s.exec(v)!; params.push(value); where.push(`${k} ${op === 'eq' ? '=' : '>'} $${params.length}`) }
    }
    const cond = where.length ? ` where ${where.join(' and ')}` : '', q = url.searchParams
    if (method === 'GET') return json((await as<{ j: unknown }>('service_role', `select row_to_json(t) j from (select ${q.get('select') ?? '*'} from public.${table}${cond}${q.get('order') ? ` order by ${q.get('order')!.replace('.', ' ')}` : ''}${q.get('limit') ? ` limit ${Number(q.get('limit'))}` : ''}) t`, params)).map(r => r.j))
    const cols = Object.keys(body!), vals = Object.values(body!)
    if (method === 'POST') await as('service_role', `insert into public.${table} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, vals)
    if (method === 'PATCH') await as('service_role', `update public.${table} set ${cols.map((c, i) => `${c} = $${params.length + i + 1}`).join(',')}${cond}`, [...params, ...vals])
    return json(null, 204)
  }
  function asaas(method: string, path: string, body: Record<string, unknown> | null, headers: Headers) {
    provider.calls.push(`${method} ${path}`)
    if (provider.down) return json({ errors: [{ description: 'instável' }] }, 500)
    if (headers.get('access_token') !== env.ASAAS_API_KEY || !headers.get('User-Agent')) return json({ errors: [{ code: 'access_token_not_found' }] }, 401)
    if (path === '/checkouts') { const id = `chk_${++n}`; provider.checkouts.set(id, body!); return json({ id, link: provider.link?.(id) ?? null }) }
    let m = /^\/subscriptions\/(\w+)$/.exec(path)
    if (m) { const s = provider.subs.get(m[1]); if (!s || s.deleted) return json({ errors: [] }, 404); s.deleted = true; return json({ deleted: true, id: m[1] }) }
    if ((m = /^\/subscriptions\/(\w+)\/payments$/.exec(path))) return json({ data: [...provider.payments.values()].filter(p => p.subscription === m![1]) })
    if ((m = /^\/payments\/(\w+)\/refund$/.exec(path))) { const p = provider.payments.get(m[1]); if (!p || p.refunded) return json({ errors: [] }, 400); p.refunded = true; return json({ id: p.id, status: 'REFUNDED' }) }
    return json({}, 404)
  }

  const fake: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method ?? 'GET', headers = new Headers(init.headers), body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null
    if (url.origin === new URL(env.APP_URL).origin) return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
    if (url.origin === new URL(env.ASAAS_URL).origin) return asaas(method, url.pathname.replace(/^\/v3/, '') + (url.pathname.endsWith('payments') ? '' : url.search), body, headers)
    if (headers.get('apikey') !== 'sb_secret_teste') return json({ message: 'Invalid API key' }, 401)
    if (url.pathname === '/auth/v1/user') { const u = users.get(headers.get('Authorization')?.slice(7) ?? ''); return u ? json(u) : json({ msg: 'invalid JWT' }, 401) }
    if (url.pathname.startsWith('/auth/v1/admin/users/')) { const id = url.pathname.split('/').pop()!; await pg.query('delete from auth.users where id = $1', [id]); for (const [t, u] of users) if (u.id === id) users.delete(t); return json({}) }
    return rest(method, url, body)
  }
  const server = createServer(k => env[k], { fetch: fake, now: () => state.now() })

  return {
    pg, as, env, publicKey, provider, state, users, server, fetch: fake,
    /** Cria uma conta e devolve a chave de sessão dela. */
    async signUp(email: string) {
      const token = `sessao-${email}`, { rows } = await pg.query<{ id: string }>('insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id', [email])
      users.set(token, { id: rows[0].id, email })
      return token
    },
    /** Pedido do app à função "conta". */
    async ask(token: string | null, action: string, extra: Record<string, unknown> = {}) {
      const r = await conta(new Request('https://banco.test/functions/v1/conta', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ action, ...extra }) }), server)
      return { status: r.status, headers: r.headers, body: await r.json() as { license?: string | null; url?: string; error?: string; ok?: boolean } }
    },
    /** A pessoa paga na tela do provedor. Devolve a cobrança. */
    pay(checkout: string, opts: { due?: string; status?: string } = {}) {
      const body = provider.checkouts.get(checkout)!, card = (body.chargeTypes as string[])[0] === 'RECURRENT'
      let sub = [...provider.subs].find(([, s]) => s.checkout === checkout)?.[0]
      if (card && !sub) { sub = `sub_${++n}`; provider.subs.set(sub, { deleted: false, checkout }) }
      const p: ProviderPayment = { id: `pay_${++n}`, status: opts.status ?? (card ? 'CONFIRMED' : 'RECEIVED'), dueDate: opts.due ?? brToday(), value: (body.items as { value: number }[])[0].value, invoiceUrl: `https://sandbox.asaas.com/i/${n}`, checkoutSession: checkout, ...(sub && { subscription: sub }) }
      provider.payments.set(p.id, p)
      return p
    },
    /** Aviso do provedor à função "pagamentos". */
    async notify(event: string, data: Record<string, unknown>, opts: { token?: string | null; id?: string } = {}) {
      const token = opts.token === undefined ? TOKEN : opts.token
      const r = await pagamentos(new Request('https://banco.test/functions/v1/pagamentos', { method: 'POST', headers: token ? { 'asaas-access-token': token } : {}, body: JSON.stringify({ id: opts.id ?? `evt_${++n}`, event, dateCreated: '2026-12-23 10:00:00', ...data }) }), server)
      return { status: r.status, text: await r.text() }
    },
    checkoutOf: (url: string) => new URL(url).searchParams.get('id')!,
  }
}
export type Backend = Awaited<ReturnType<typeof backend>>
