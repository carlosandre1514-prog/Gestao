import { addDays, cents, isDate, parseAmount, parseDate, round2, todayLocal } from './finance'
import { maskCnpj, mod11, validCnpj } from './cnpj'
import type { DigitalReceipt, ReceiptItem } from '../types'

/**
 * Lê o texto de um cupom fiscal / NFC-e / comprovante de maquininha / Pix (vindo do OCR)
 * e separa cada informação: estabelecimento, CNPJ, endereço, itens, totais, pagamento etc.
 * O OCR erra; por isso tudo isso é mostrado para conferência e pode ser corrigido.
 * As buscas usam uma cópia do texto em maiúsculas e sem acento (`plain`); o que aparece para a pessoa sai do original.
 */

const MONEY_RE = /(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})(?![\d%])/g
const moneyIn = (s: string) => [...s.matchAll(MONEY_RE)].map(m => parseAmount(m[1])).filter(Number.isFinite)
const lastMoney = (s: string) => { const v = moneyIn(s); return v.length ? v[v.length - 1] : NaN }
const clean = (s: string) => s.replace(/[|_~`´^]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
/** Tira pontuação solta das pontas ("- LOJA )" → "LOJA"). */
const trimJunk = (s: string) => clean(s).replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '').replace(/^\)|(?<!\([^)]*)\)$/g, '').trim()
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

const RE = {
  /** Só números (aceita espaço no lugar de ponto) ou o formato novo, com letras. */
  cnpj: /\b(\d{2}[.\s]?\d{3}[.\s]?\d{3}\s?[/|]\s?\d{4}\s?-?\s?\d{2}|[A-Z\d]{2}\.[A-Z\d]{3}\.[A-Z\d]{3}\/[A-Z\d]{4}-\d{2})\b/,
  address: /\b(RUA|R\.|AV\.?|AVENIDA|ROD\.?|RODOVIA|ESTRADA|PRACA|ALAMEDA|TRAV\.?|TRAVESSA|QUADRA|QD|SETOR|LOTE)\b/,
  headerNoise: /CNPJ|CPF|\bI\.?E\.?\b|INSCR|\bIM\b|TELEFONE|\bTEL\b|FONE|CEP|SITE|WWW|HTTP|\.COM/,
  docTitle: /(DOCUMENTO AUXILIAR|NFC-?E|NOTA FISCAL|CUPOM FISCAL|EXTRATO.*CF-?E|COMPROVANTE|RECIBO)/,
  docNumber: /(?:\bN[ºO°.]?\s*(?:DA\s+NOTA)?|NUMERO|COO|EXTRATO\s+N[ºO°]?|NSU|DOC(?:UMENTO)?|AUT(?:ORIZACAO)?)\s*[:.]?\s*(\d{3,12})\b/,
  payable: /A PAGAR|(VALOR|TOTAL) (PAGO|DA COMPRA|DO PIX|TRANSFERIDO|DA TRANSACAO|APROVADO|DA VENDA)/,
  total: /\bTOTA[L1I]\b|^VALOR\b/,
  notTotal: /SUB ?-?TOTA|TROCO|QTD|QUANT|ITENS|TRIBUT|IMPOSTO|LEI ?12|APROX|FEDERAL|ESTADUAL|DESCONTO|UNIT|PAGO$/,
  subtotal: /SUB ?-?TOTA/,
  discount: /DESCONTO|DESC\.|ABATIMENTO/,
  change: /TROCO/,
  payment: /DINHEIRO|CARTAO|CREDITO|DEBITO|\bPIX\b|VALE|TICKET/,
  qtyPrice: /(\d+(?:[.,]\d{1,3})?)\s*(UN|UND|UNID|KG|K6|G|GR|LT|L|ML|PC|PCT|CX|M|DZ)?\s*[X*×]\s*(\d{1,3}(?:\.\d{3})*,\d{2,3}|\d+[.,]\d{2,3})/,
  stopItems: /SUB ?-?TOTA|^TOTA[L1I]|VALOR TOTA|QTD\.? *TOTA|(QTD|TOTA[L1I]).*ITENS|FORMA (DE )?PAG|A PAGAR|DESCONTO TOTAL/,
  itemHeader: /COD(IGO)?.*DESC|DESCRICAO.*(QTD|QTDE|VL|VALOR)|ITEM COD/,
  skipItem: /CNPJ|CPF|CONSUMIDOR|DATA|HORA|EMISS|PROTOCOLO|CHAVE|CONSULT|SEFAZ|TRIBUT|OBRIGADO|VOLTE|CAIXA|OPERADOR|VENDEDOR|SERIE/,
  acquirer: /^(STONE|CIELO|REDE|GETNET|PAGSEGURO|PAGBANK|SUMUP|MERCADO ?PAGO|TON|SAFRAPAY|INFINITEPAY|(VIA|1A VIA|2A VIA).*|COMPROVANTE.*|PIX.*|TRANSFERENCIA.*|(VISA|MASTERCARD|MASTER|ELO|HIPERCARD|AMEX)\b.*|(CREDITO|DEBITO)\b.*)$/,
}
/** Linha do cupom: o texto como veio e a cópia para busca. */
interface Line { raw: string; p: string }
const letters = (s: string) => s.replace(/[^A-Za-zÀ-ú]/g, '').length

function guessMerchant(lines: Line[]) {
  // O nome fica logo acima do CNPJ; sem CNPJ, é a primeira linha "de texto" do topo. Razão social traz LTDA/ME/S.A./EIRELI.
  const at = lines.slice(0, 14).findIndex(l => RE.cnpj.test(l.p))
  const top = at > 0 ? lines.slice(Math.max(0, at - 5), at) : lines.slice(0, 10)
  const isName = ({ p }: Line) => !RE.acquirer.test(p) && letters(p) >= 3 && !RE.headerNoise.test(p) && !RE.address.test(p) && !RE.docTitle.test(p) && !/^\d/.test(p) && !/\d{2}\/\d{2}\/\d{2}/.test(p) && !moneyIn(p).length
  const names = top.filter(isName)
  const legal = names.find(l => /\b(LTDA|EIRELI|S\.?\s?A\.?|ME|EPP|COMERCIO|INDUSTRIA)\b/.test(l.p))
  const fantasy = names.find(l => l !== legal) ?? legal
  return { merchant: trimJunk(fantasy?.raw ?? '').slice(0, 60), legal_name: legal && legal !== fantasy ? trimJunk(legal.raw).slice(0, 80) : '' }
}

function guessAddress(lines: Line[]) {
  const i = lines.slice(0, 14).findIndex(l => RE.address.test(l.p))
  if (i < 0) return ''
  const parts = [lines[i].raw], next = lines[i + 1]
  if (next && !RE.headerNoise.test(next.p) && !RE.docTitle.test(next.p) && /[A-Z]/.test(next.p) && next.p.length < 60 && !moneyIn(next.p).length) parts.push(next.raw)
  return trimJunk(parts.join(' - ')).slice(0, 120)
}

/** Remove código do item e código de barras do começo da linha ("001 7891234567890 ARROZ" → "ARROZ"). */
const stripCodes = (s: string) => clean(s.replace(/^\s*\d{1,4}\s+/, '').replace(/^\s*[\dODI]{6,14}\s+/, '').replace(/^\s*\d{1,4}\s+/, ''))

function parseItems(lines: Line[]): ReceiptItem[] {
  const start = Math.max(0, lines.findIndex(l => RE.itemHeader.test(l.p)) + 1)
  let end = lines.findIndex((l, i) => i >= start && RE.stopItems.test(l.p))
  if (end < 0) end = lines.length
  const items: ReceiptItem[] = []
  let pending = ''
  for (const { raw, p } of lines.slice(start, end)) {
    if (RE.skipItem.test(p) || RE.docTitle.test(p) || RE.cnpj.test(p) || RE.address.test(p)) { pending = ''; continue }
    const values = moneyIn(p), qp = p.match(RE.qtyPrice)
    if (!values.length) {
      // Linha só com descrição: o preço vem na linha de baixo (formato em duas linhas).
      if (/[A-Z]{3,}/.test(p)) pending = stripCodes(raw)
      continue
    }
    let description = stripCodes(qp ? raw.slice(0, qp.index) : raw.replace(MONEY_RE, ' '))
    description = trimJunk(description.replace(/\b(UN|UND|KG|LT|PC|CX)\b\s*$/i, ''))
    if (letters(description) < 2) description = pending
    if (!description) continue
    const total = values[values.length - 1]
    let qty = 1, unit = 'UN', unit_price = total
    if (qp) { qty = Number(qp[1].replace(',', '.')) || 1; unit = (qp[2] || 'UN').replace('K6', 'KG'); unit_price = parseAmount(qp[3]) }
    else if (values.length >= 2) {
      unit_price = values[values.length - 2]
      const q = round2(total / unit_price)
      if (Number.isFinite(q) && q > 0 && q < 1000) qty = q
    }
    if (!(total > 0) || total > 100000) continue
    items.push({ description: description.slice(0, 60), qty, unit, unit_price: round2(unit_price), total: round2(total) })
    pending = ''
  }
  return items
}

const sumItems = (items: { total: number }[]) => items.reduce((s, i) => s + cents(i.total), 0)
/**
 * Conserta valores mal lidos usando a própria conta do cupom: quantidade × preço tem que dar o valor do item,
 * e a soma dos itens tem que dar o total. Só mexe quando a conta fecha no centavo.
 */
export function repairItems(items: ReceiptItem[], target: number): ReceiptItem[] {
  const goal = cents(target)
  if (!items.length || goal <= 0 || sumItems(items) === goal) return items
  const byQty = items.map(i => round2(i.qty * i.unit_price)), odd = items.map((_, i) => i).filter(i => byQty[i] > 0 && Math.abs(byQty[i] - items[i].total) > 0.011)
  if (!odd.length || odd.length > 8) return items
  const use = (mask: number) => items.map((it, i) => (odd.includes(i) && mask & (1 << odd.indexOf(i)) ? { ...it, total: byQty[i] } : it))
  const masks = Array.from({ length: 1 << odd.length }, (_, m) => m).sort((a, b) => b.toString(2).replace(/0/g, '').length - a.toString(2).replace(/0/g, '').length)
  for (const m of masks) { const list = use(m); if (sumItems(list) === goal) return list }
  // sobrou um item ilegível: o valor dele é o que falta para fechar o total (e a quantidade tem que fazer sentido)
  for (const m of masks) for (const i of odd) {
    if (m & (1 << odd.indexOf(i))) continue
    const list = use(m), rest = (goal - (sumItems(list) - cents(list[i].total))) / 100, qty = Math.round((rest / list[i].unit_price) * 1000) / 1000
    const whole = !/^(KG|G|GR|L|LT|ML|M)$/.test(list[i].unit)
    if (rest > 0 && qty > 0 && qty < 1000 && (!whole || Number.isInteger(qty)) && Math.abs(round2(qty * list[i].unit_price) - rest) < 0.011) return list.map((it, j) => (j === i ? { ...it, qty, total: rest } : it))
  }
  return items
}

function findValue(lines: Line[], test: RegExp, exclude?: RegExp) {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!test.test(lines[i].p) || exclude?.test(lines[i].p)) continue
    let v = lastMoney(lines[i].p)
    // O valor às vezes cai na linha seguinte.
    if (!Number.isFinite(v) && lines[i + 1] && !/[A-Z]{4,}/.test(lines[i + 1].p)) v = lastMoney(lines[i + 1].p)
    if (Number.isFinite(v)) return v
  }
  return NaN
}

const MONTHS = 'JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ'
/** Data da compra. Comprovante nunca é do futuro: ano que não faz sentido ("2076") vira o ano mais recente possível. */
function findDate(text: string, today: string) {
  const all: string[] = []
  for (const m of text.matchAll(/(?<!\d)(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})(?!\d)/g)) all.push(`${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`)
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})[ /]*(?:DE )?(${MONTHS})[A-Z]*\\.?[ /]*(?:DE )?(\\d{4})`, 'g'))) all.push(`${m[3]}-${String(MONTHS.split('|').indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`)
  const limit = addDays(today, 1), old = `${Number(today.slice(0, 4)) - 6}-01-01`
  const good = all.find(d => isDate(d) && d <= limit && d >= old)
  if (good) return good
  for (const d of all) for (const y of [0, 1]) { const fixed = `${Number(today.slice(0, 4)) - y}${d.slice(4)}`; if (isDate(fixed) && fixed <= limit) return fixed }
  return ''
}

/** Chave de acesso da nota: 44 posições; só o CNPJ de quem vendeu, no meio, pode ter letras. */
const KEY = /\d{6}[A-Z\d]{12}\d{26}/
/** Dígito verificador da chave (evita usar uma chave lida errado). */
export const validKey = (key: string) => key.length === 44 && KEY.test(key) && Number(key[43]) === mod11(key.slice(0, 43))
/** Chave de acesso dentro do QR Code da nota fiscal. */
export const keyFromQr = (qr: string) => qr.match(KEY)?.[0] ?? ''

export function parseDigitalReceipt(text: string, opts: { today?: string; qr?: string } = {}): DigitalReceipt {
  const today = opts.today ?? todayLocal()
  const lines: Line[] = text.split(/\r?\n/).map(clean).filter(Boolean).map(raw => ({ raw, p: plain(raw) }))
  const upper = plain(text)
  let { merchant, legal_name } = guessMerchant(lines)

  // Chave de acesso: 44 dígitos (do QR Code, quando deu para ler), às vezes quebrada em várias linhas.
  let access_key = keyFromQr(opts.qr ?? '')
  if (!access_key) access_key = text.replace(/[^\d\n]/g, ' ').match(/(\d[\d ]{50,70}\d)/g)?.map(k => k.replace(/\D/g, '')).find(k => k.length === 44) ?? ''
  const keyAt = lines.findIndex(l => /CHAVE\s+DE\s+ACESSO|DE ACESSO/.test(l.p))
  if (!access_key && keyAt >= 0) {
    let acc = (lines[keyAt].p.split('ACESSO')[1] ?? '').replace(/\D/g, '')
    for (const l of lines.slice(keyAt + 1, keyAt + 6)) {
      if (acc.length >= 44) break
      const only = l.p.replace(/[^\dA-Z]/g, '')
      if (!/^\d{2,}$/.test(only)) break
      acc += only
    }
    if (acc.length === 44) access_key = acc
    // loja com CNPJ de letras: junta as linhas e fica só com uma chave que confere
    if (!access_key) { const all = lines.slice(keyAt, keyAt + 6).map(l => l.p).join('').split('ACESSO').pop()!.replace(/[^\dA-Z]/g, ''); access_key = [...all.matchAll(new RegExp(`(?=(${KEY.source}))`, 'g'))].map(m => m[1]).find(validKey) ?? '' }
  }
  const trusted = validKey(access_key)

  const cnpjRead = trusted ? access_key.slice(6, 20) : upper.match(RE.cnpj)?.[1] ?? ''
  const cnpj = validCnpj(cnpjRead) ? maskCnpj(cnpjRead) : '' // melhor sem CNPJ do que com um lido errado

  const doc_type = /NFC-?E|NOTA FISCAL DE CONSUMIDOR|DOCUMENTO AUXILIAR/.test(upper) || (trusted && access_key.slice(20, 22) === '65') ? 'NFC-e: Nota Fiscal de Consumidor Eletrônica'
    : /CF-?E\b|\bSAT\b/.test(upper) ? 'CF-e SAT: Cupom Fiscal Eletrônico'
    : /CUPOM FISCAL/.test(upper) ? 'Cupom Fiscal'
    : /\bPIX\b/.test(upper) ? 'Comprovante de Pix'
    : /VIA (DO )?(CLIENTE|ESTABELECIMENTO)|\b(CIELO|REDE|STONE|GETNET|PAGSEGURO|SUMUP|MERCADO ?PAGO)\b/.test(upper) ? 'Comprovante de cartão'
    : /\bRECIBO\b/.test(upper) ? 'Recibo' : 'Comprovante de compra'
  const doc_number = trusted ? String(Number(access_key.slice(25, 34))) : lines.filter(l => !RE.cnpj.test(l.p)).map(l => l.p.match(RE.docNumber)?.[1]).find(Boolean) ?? ''

  let date = findDate(upper, today)
  // a chave da nota traz o ano e o mês da compra: corrige mês ou ano mal lido
  if (trusted && date && `20${access_key.slice(2, 4)}-${access_key.slice(4, 6)}` !== date.slice(0, 7)) { const fixed = parseDate(`20${access_key.slice(2, 4)}-${access_key.slice(4, 6)}-${date.slice(8)}`); if (fixed) date = fixed }
  const timeMatch = upper.match(/(?<![\d:])([01]\d|2[0-3])[:H]([0-5]\d)(?:[:M][0-5]\d)?(?!\d)/)
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : ''

  // Pix / transferência: "onde foi gasto" é quem recebeu.
  if (/\bPIX\b|TRANSFERENCIA/.test(upper)) {
    const i = lines.findIndex(l => /^(DESTINO|PARA|RECEBEDOR|FAVORECIDO|QUEM RECEBEU|DADOS DO RECEBEDOR|DADOS DE QUEM RECEBEU)\b/.test(l.p))
    const same = i >= 0 ? lines[i].raw.replace(/^(destino|para|recebedor|favorecido|quem recebeu)\s*:?\s*/i, '') : ''
    const name = i >= 0 ? (lines.slice(i, i + 4).find(l => /^NOME\b/.test(l.p))?.raw.replace(/^nome\s*:?\s*/i, '') || (letters(same) >= 3 && !/^dados/i.test(lines[i].raw) ? same : lines[i + 1]?.raw)) : ''
    if (name && letters(name) >= 3) { merchant = trimJunk(name).slice(0, 60); legal_name = '' }
  }

  // Comprovante de cartão e Pix não trazem lista de produtos.
  let items = /cartão|Pix/.test(doc_type) ? [] : parseItems(lines)

  /* Quanto foi pago: vários lugares do cupom dizem isso. Ganha o valor que mais lugares confirmam. */
  const payable = findValue(lines, RE.payable, /APROX|TRIBUT/), printed = findValue(lines, RE.total, RE.notTotal), subtotalRead = findValue(lines, RE.subtotal)
  const discountRead = Math.abs(findValue(lines, RE.discount, /TRIBUT/)), changeRead = findValue(lines, RE.change), paidLine = findValue(lines, RE.payment, /TRIBUT|DESCONTO|PARCEL/)
  const off = Number.isFinite(discountRead) ? discountRead : 0, back = Number.isFinite(changeRead) ? changeRead : 0
  const votes = new Map<number, number>()
  const vote = (v: number, weight: number) => { if (v > 0 && v < 1e6) votes.set(cents(v), (votes.get(cents(v)) ?? 0) + weight) }
  vote(payable, 3); vote(printed, 2.1); vote(paidLine - back, 2); vote(subtotalRead - off, 2)
  if (off) vote(printed - off, 1.5)
  if (items.length > 1) vote(sumItems(items) / 100 - off, 1.9)
  let total = ([...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0) / 100
  if (!total) total = Math.max(0, ...moneyIn(upper).filter(n => n < 100000))
  items = repairItems(items, round2(total + off))

  const itemsSum = sumItems(items) / 100
  const subtotal = Number.isFinite(subtotalRead) ? subtotalRead : itemsSum || total
  const discount = off || Math.max(0, round2(subtotal - total))

  const payment_method: DigitalReceipt['payment_method'] = /\bPIX\b/.test(upper) ? 'pix' : /CREDITO/.test(upper) ? 'credit' : /DEBITO/.test(upper) ? 'debit' : /DINHEIRO/.test(upper) ? 'cash' : 'unknown'
  const brand = upper.match(/\b(VISA|MASTER(?:CARD)?|ELO|HIPERCARD|AMEX|AMERICAN EXPRESS|HIPER|CABAL)\b/)?.[1] ?? ''
  const cardEnd = upper.match(/(?:\*{2,}|X{2,}|FINAL\s*)\s*(\d{4})\b/)?.[1] ?? ''
  const parcels = Number(upper.match(/(\d{1,2})\s*X\s*(?:DE\b|SEM JUROS|S\/\s*JUROS|R\$)/)?.[1] ?? upper.match(/PARC\w*[^\d\n]{0,14}(\d{1,2})\s*X?\b(?![/,.]\d)/)?.[1] ?? 0)
  const payment_detail = [brand, cardEnd && `final ${cardEnd}`, payment_method === 'credit' && parcels > 1 && parcels <= 24 && `${parcels}x`].filter(Boolean).join(' · ')

  return {
    merchant, legal_name, cnpj, address: guessAddress(lines), doc_type, doc_number, date, time,
    items, subtotal: round2(subtotal), discount: round2(discount), total: round2(total),
    payment_method, payment_detail, amount_paid: round2(total + back), change: round2(back), access_key, raw_text: text.trim(),
  }
}

/** Quantas informações importantes saíram certas (0 a 6). */
export function receiptScore(r: DigitalReceipt) {
  const itemsOk = r.items.length > 0 && Math.abs(r.items.reduce((s, i) => s + i.total, 0) - r.discount - r.total) < 0.05
  return [r.total > 0, !!r.merchant, !!r.date, !!r.time, itemsOk, !!r.cnpj].filter(Boolean).length
}
/** Quão completa ficou a leitura — orienta a pessoa a conferir. */
export function receiptConfidence(r: DigitalReceipt): 'alta' | 'media' | 'baixa' {
  const score = receiptScore(r)
  return score >= 5 ? 'alta' : score >= 3 ? 'media' : 'baixa'
}

export const emptyReceipt = (): DigitalReceipt => ({
  merchant: '', legal_name: '', cnpj: '', address: '', doc_type: 'Comprovante de compra', doc_number: '', date: '', time: '',
  items: [], subtotal: 0, discount: 0, total: 0, payment_method: 'unknown', payment_detail: '', amount_paid: 0, change: 0, access_key: '', raw_text: '',
})
