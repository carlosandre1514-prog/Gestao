import { GRACE_DAYS } from './plans.ts'

/** O "comprovante" da assinatura: assinado pelo servidor, conferido no aparelho até sem internet. */
export interface License {
  sub: string; email: string; plan: string
  /** Quanto esta pessoa paga por período. */
  price: number
  /** Último dia pago (AAAA-MM-DD). */
  until: string
  /** Cobra sozinho no próximo vencimento. */
  renews: boolean
  /** Começo do contrato (conta o prazo para desistir). */
  since: string
  /** Cobrança que não passou: link para pagar. */
  pay_url: string | null
  iat: number; exp: number
}

/** Mesmo com o ano inteiro pago, o app confere com o servidor de tempos em tempos (por causa de estornos). */
const OFFLINE_DAYS = 35
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const text = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))

/** Fim do último dia de tolerância, no horário de Brasília. */
export const accessEnd = (until: string) => Date.parse(`${until}T23:59:59-03:00`) / 1000 + GRACE_DAYS * 86400

export async function signLicense(data: Omit<License, 'iat' | 'exp'>, privateKey: string, now: Date) {
  const iat = Math.floor(now.getTime() / 1000)
  const body: License = { ...data, iat, exp: Math.min(accessEnd(data.until), iat + OFFLINE_DAYS * 86400) }
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(privateKey), c => c.charCodeAt(0)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const head = `${b64url(text({ alg: 'ES256', typ: 'JWT' }))}.${b64url(text(body))}`
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head))
  return `${head}.${b64url(new Uint8Array(sig))}`
}
