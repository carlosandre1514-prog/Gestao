import { GRACE_DAYS, SALES_SINCE, TRIAL_DAYS } from '../../supabase/functions/_shared/plans.ts'
import { accessEnd, type License } from '../../supabase/functions/_shared/license.ts'
import { addDays, daysBetween } from './finance'

export type { License }
export type Access =
  /** Vendas desligadas: o app inteiro liberado, sem conta nem aviso. */
  | { state: 'off' }
  /** Teste grátis. Antes do primeiro lançamento o prazo ainda não corre (ends = null). */
  | { state: 'trial'; left: number; ends: string | null }
  | { state: 'active'; license: License; left: number }
  /** Venceu há poucos dias: continua liberado até `ends`, para dar tempo de o pagamento passar. */
  | { state: 'late'; license: License; ends: string }
  /** O plano está pago, mas o app não fala com o servidor há mais de um mês. */
  | { state: 'stale'; license: License }
  /** Teste ou plano terminou: só consulta, exportação e backup. */
  | { state: 'ended'; license: License | null }

const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
export const localDay = (d: Date) => d.toLocaleDateString('sv-SE') // AAAA-MM-DD no fuso do aparelho

/** Confere a assinatura digital do servidor, sem precisar de internet. Texto alterado ou de outra chave vira null. */
export async function readLicense(token: string | null, publicKey: string): Promise<License | null> {
  try {
    const [head, body, sig] = token!.split('.')
    const key = await crypto.subtle.importKey('raw', unb64(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(sig), new TextEncoder().encode(`${head}.${body}`))
    return ok ? JSON.parse(new TextDecoder().decode(unb64(body))) as License : null
  } catch { return null }
}

/** O que a pessoa pode fazer agora. `firstUse` é a data do primeiro lançamento dela. */
export function accessAt(now: Date, license: License | null, firstUse: string | null, since = SALES_SINCE): Access {
  const t = now.getTime() / 1000, today = localDay(now)
  if (license) {
    if (t <= license.exp) return today <= license.until ? { state: 'active', license, left: daysBetween(today, license.until) } : { state: 'late', license, ends: addDays(license.until, GRACE_DAYS) }
    if (t <= accessEnd(license.until)) return { state: 'stale', license }
  }
  if (!firstUse) return license ? { state: 'ended', license } : { state: 'trial', left: TRIAL_DAYS, ends: null }
  const first = localDay(new Date(firstUse)), ends = addDays(since && since > first ? since : first, TRIAL_DAYS)
  const left = daysBetween(today, ends)
  return left >= 0 ? { state: 'trial', left: Math.min(left, TRIAL_DAYS), ends } : { state: 'ended', license }
}
/** Nestes casos o app só mostra e exporta: não grava nada novo. */
export const isLocked = (a: Access) => a.state === 'ended' || a.state === 'stale'
