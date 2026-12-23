/** Dígito verificador (módulo 11) do CNPJ e da chave da nota. Letra vale o código dela menos 48: A = 17, B = 18... */
export function mod11(s: string) {
  let sum = 0
  for (let i = s.length - 1, w = 2; i >= 0; i--, w = w === 9 ? 2 : w + 1) sum += (s.charCodeAt(i) - 48) * w
  const r = sum % 11
  return r < 2 ? 0 : 11 - r
}
const bare = (text: string) => text.toUpperCase().replace(/[^A-Z\d]/g, '')

/** CNPJ de verdade? Desde 31/07/2026 os novos podem ter letras nas 12 primeiras posições. */
export function validCnpj(text: string) {
  const s = bare(text), base = s.slice(0, 12)
  return /^[A-Z\d]{12}\d{2}$/.test(s) && !/^(.)\1+$/.test(s) && s.slice(12) === `${mod11(base)}${mod11(`${base}${mod11(base)}`)}`
}
export const maskCnpj = (text: string) => bare(text).replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5')
