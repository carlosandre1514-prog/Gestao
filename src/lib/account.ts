import type { PayMethod, PlanId } from '../../supabase/functions/_shared/plans.ts'

/**
 * Conta e assinatura. Só entra no app quando ele é compilado com as vendas ligadas (VITE_API_URL).
 * Por aqui passam o e-mail, o código de entrada e o plano. Lançamentos e fotos só saem do aparelho se a pessoa ligar a
 * cópia na nuvem (lib/cloud.ts), e aí já saem criptografados.
 */
const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, ''), KEY = import.meta.env.VITE_API_KEY ?? ''
const SESSION = 'finora.session', LICENSE = 'finora.license'
/** Chave da cópia na nuvem (lib/cloud.ts): some do aparelho quando a pessoa sai da conta. */
export const CLOUD = 'finora.cloud'
const BUSY = 'O servidor não respondeu direito. Tente de novo em alguns minutos.'

interface Session { access: string; refresh: string; until: number; email: string; uid?: string }
export class SignedOut extends Error { constructor() { super('Sua sessão terminou. Entre de novo com o seu e-mail.'); this.name = 'SignedOut' } }

const session = (): Session | null => { try { return JSON.parse(localStorage.getItem(SESSION) ?? 'null') } catch { return null } }
export const currentEmail = () => session()?.email ?? null
export const userId = () => session()?.uid ?? null
export const cachedLicense = () => localStorage.getItem(LICENSE)
export function keepLicense(token: string | null) { if (token) localStorage.setItem(LICENSE, token); else localStorage.removeItem(LICENSE) }

async function post(path: string, body: unknown, token?: string) {
  let r: Response
  try { r = await fetch(`${API}${path}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(20000) }) }
  catch { throw new Error('Sem conexão com a internet. Tente de novo quando voltar.') }
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) as Record<string, unknown> }
}
function keepSession(d: Record<string, unknown>, email?: string): Session {
  const user = d.user as { id?: string; email?: string } | undefined
  const s: Session = { access: String(d.access_token), refresh: String(d.refresh_token), until: Date.now() / 1000 + Number(d.expires_in ?? 3600), email: user?.email ?? email ?? '', uid: user?.id ?? session()?.uid }
  localStorage.setItem(SESSION, JSON.stringify(s))
  return s
}

/* ───────────── Entrar (sem senha: um código de 6 números por e-mail) ───────────── */
export const cleanEmail = (raw: string) => raw.trim().toLowerCase()
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)

export async function sendCode(email: string) {
  const r = await post('/auth/v1/otp', { email, create_user: true })
  if (r.status === 429) throw new Error('Já enviamos um código há pouco. Espere um minuto para pedir outro.')
  if (r.status >= 500) throw new Error(BUSY)
  if (!r.ok) throw new Error('Não consegui enviar para este e-mail. Confira se está certo.')
}
export async function enter(email: string, code: string) {
  const r = await post('/auth/v1/verify', { type: 'email', email, token: code })
  if (r.status === 429) throw new Error('Muitas tentativas. Espere alguns minutos e peça um código novo.')
  if (r.status >= 500) throw new Error(BUSY)
  if (!r.ok || !r.data.access_token) throw new Error('Código errado ou vencido. Confira ou peça outro.')
  keepSession(r.data, email)
}
export function leave() {
  const s = session()
  localStorage.removeItem(SESSION); localStorage.removeItem(CLOUD); keepLicense(null)
  if (s) void post('/auth/v1/logout?scope=local', {}, s.access).catch(() => {})
}

/** Renova a sessão uma aba de cada vez: usar duas vezes o mesmo código de renovação derruba a conta. */
async function accessToken() {
  const work = async () => {
    const s = session()
    if (!s) throw new SignedOut()
    if (s.until > Date.now() / 1000 + 60) return s.access
    const r = await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh })
    if (r.ok) return keepSession(r.data, s.email).access
    if (r.status >= 500 || r.status === 429) throw new Error(BUSY)
    localStorage.removeItem(SESSION)
    throw new SignedOut()
  }
  return navigator.locks ? navigator.locks.request('finora-session', work) as Promise<string> : work()
}

/* ───────────── Pedidos ao servidor de assinaturas ───────────── */
async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const r = await post('/functions/v1/conta', { action, ...extra }, await accessToken())
  if (r.status === 401) { localStorage.removeItem(SESSION); throw new SignedOut() }
  if (!r.ok) throw new Error(typeof r.data.error === 'string' ? r.data.error : BUSY)
  return r.data as T
}
/** Arquivos da cópia na nuvem. Devolve a resposta inteira porque o conteúdo é binário. */
export async function storage(method: string, path: string, body?: string | Uint8Array): Promise<Response> {
  const token = await accessToken(), json = typeof body === 'string'
  let r: Response
  try {
    r = await fetch(`${API}/storage/v1/object/${path}`, { method, body, cache: 'no-store', signal: AbortSignal.timeout?.(60000),
      headers: { apikey: KEY, Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': json ? 'application/json' : 'application/octet-stream' }), ...(!json && body && { 'x-upsert': 'true', 'cache-control': 'max-age=0' }) } })
  } catch { throw new Error('Sem conexão com a internet. A cópia continua sozinha quando ela voltar.') }
  if (r.ok) return r
  if (r.status === 401) { localStorage.removeItem(SESSION); throw new SignedOut() }
  throw new Error(r.status === 403 || r.status === 400 ? 'O servidor não aceitou a cópia. Confira se a assinatura está ativa.' : BUSY)
}
export const fetchLicense = () => call<{ license: string | null }>('situacao')
/** Devolve o endereço da tela de pagamento. O cartão é digitado lá, no provedor: o app nunca vê o número. */
export const subscribe = (plan: PlanId, method: PayMethod) => call<{ url: string }>('assinar', { plan, method })
export const cancelPlan = (refund: boolean) => call<{ license: string | null }>('cancelar', { refund })
export async function deleteAccount() { await call('excluir'); localStorage.removeItem(SESSION); localStorage.removeItem(CLOUD); keepLicense(null) }
