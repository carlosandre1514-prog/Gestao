/**
 * Criptografia do backup com senha: AES-GCM de 256 bits, com a chave tirada da senha (PBKDF2-SHA256).
 * Usa só o que já vem no navegador. Sem a senha, ninguém abre o arquivo — nem quem fez o app.
 */
const MAGIC = new TextEncoder().encode('FINORA-ENC1\n')
const ITERATIONS = 600_000

export const isEncrypted = (b: Uint8Array) => b.length > MAGIC.length + 28 && MAGIC.every((v, i) => b[i] === v)

async function keyFrom(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function encryptBytes(data: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, await keyFrom(password, salt), data))
  const out = new Uint8Array(MAGIC.length + 28 + body.length)
  out.set(MAGIC); out.set(salt, MAGIC.length); out.set(iv, MAGIC.length + 16); out.set(body, MAGIC.length + 28)
  return out
}

/** Lança erro se a senha estiver errada ou se o arquivo tiver sido alterado. */
export async function decryptBytes(file: Uint8Array, password: string): Promise<Uint8Array> {
  const at = MAGIC.length
  const salt = file.slice(at, at + 16), iv = file.slice(at + 16, at + 28)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, await keyFrom(password, salt), file.slice(at + 28)))
}
