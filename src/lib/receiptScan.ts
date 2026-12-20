import { parseAmount, parseDate } from './finance'
import type { DigitalReceipt, ReceiptItem } from '../types'

/**
 * Lê o texto de um cupom fiscal / NFC-e / comprovante de maquininha / Pix (vindo do OCR)
 * e separa cada informação: estabelecimento, CNPJ, endereço, itens, totais, pagamento etc.
 * O OCR erra; por isso tudo isso é mostrado para conferência e pode ser corrigido.
 */

const MONEY_RE = /(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})(?![\d%])/g
const moneyIn = (s: string) => [...s.matchAll(MONEY_RE)].map(m => parseAmount(m[1])).filter(Number.isFinite)
const lastMoney = (s: string) => { const v = moneyIn(s); return v.length ? v[v.length - 1] : NaN }
const clean = (s: string) => s.replace(/[|_~`´^]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
const round2 = (n: number) => Math.round(n * 100) / 100

const RE = {
  cnpj: /\b(\d{2}[.\s]?\d{3}[.\s]?\d{3}\s?[/|]\s?\d{4}\s?-?\s?\d{2})\b/,
  address: /\b(RUA|R\.|AV\.?|AVENIDA|ROD\.?|RODOVIA|ESTRADA|PRA[CÇ]A|ALAMEDA|TRAV\.?|TRAVESSA|QUADRA|QD|SETOR|LOTE)\b/i,
  headerNoise: /CNPJ|CPF|\bI\.?E\.?\b|INSCR|\bIM\b|TELEFONE|\bTEL\b|FONE|CEP|SITE|WWW|HTTP|\.COM/i,
  docTitle: /(DOCUMENTO AUXILIAR DA NOTA FISCAL[^\n]*|NFC-?E|NOTA FISCAL[^\n]*|CUPOM FISCAL[^\n]*|EXTRATO[^\n]*CF-?E[^\n]*|COMPROVANTE[^\n]*|RECIBO[^\n]*)/i,
  docNumber: /(?:N[º°oO.]?\s*(?:DA\s+NOTA)?|NUMERO|NÚMERO|COO|EXTRATO\s+N[º°oO]?|NSU|DOC(?:UMENTO)?|AUT(?:ORIZA[ÇC][AÃ]O)?)\s*[:.]?\s*(\d{3,12})/i,
  total: /(VALOR\s+(TOTAL|PAGO|A\s+PAGAR|DA\s+COMPRA|DO\s+PIX|TRANSFERIDO|DA\s+TRANSA[ÇC][AÃ]O))|(^|\s)TOTAL(\s|:|R\$|$)/i,
  notTotal: /SUB\s?-?TOTAL|TROCO|QTD|QUANT|ITENS|TRIBUTO|IMPOSTO|LEI\s?12|APROX|FEDERAL|ESTADUAL/i,
  subtotal: /SUB\s?-?TOTAL/i,
  discount: /DESCONTO|DESC\.|ABATIMENTO/i,
  change: /TROCO/i,
  paid: /VALOR\s+PAGO|VALOR\s+RECEBIDO|DINHEIRO|CART[AÃ]O|CR[EÉ]DITO|D[EÉ]BITO|\bPIX\b|VALE|TICKET/i,
  qtyPrice: /(\d+(?:[.,]\d{1,3})?)\s*(UN|UND|UNID|KG|G|GR|LT|L|ML|PC|PCT|CX|M|DZ)?\s*[xX*×]\s*(\d{1,3}(?:\.\d{3})*,\d{2,3}|\d+[.,]\d{2,3})/,
  stopItems: /SUB\s?-?TOTAL|^TOTAL|VALOR\s+TOTAL|QTD\.?\s*TOTAL|FORMA\s+(DE\s+)?PAG|VALOR\s+A\s+PAGAR|DESCONTO\s+TOTAL/i,
  itemHeader: /C[OÓ]D(IGO)?.*DESC|DESCRI[ÇC][AÃ]O.*(QTD|QTDE|VL|VALOR)|ITEM\s+C[OÓ]D/i,
  skipItem: /CNPJ|CPF|CONSUMIDOR|DATA|HORA|EMISS|PROTOCOLO|CHAVE|CONSULT|SEFAZ|TRIBUT|OBRIGADO|VOLTE|CAIXA|OPERADOR|VENDEDOR|SERIE|SÉRIE/i,
}

function guessMerchant(lines: string[]) {
  // Nome fantasia costuma ser a primeira linha "de texto" do topo; razão social traz LTDA/ME/S.A./EIRELI.
  const top = lines.slice(0, 10)
  const acquirer = /^(STONE|CIELO|REDE|GETNET|PAGSEGURO|PAGBANK|SUMUP|MERCADO\s?PAGO|TON|SAFRAPAY|INFINITEPAY|VIA\s+(DO\s+)?(CLIENTE|ESTABELECIMENTO)|COMPROVANTE.*|PIX\s+ENVIADO|TRANSFER[EÊ]NCIA.*)$/i
  const isName = (l: string) => !acquirer.test(l) && l.replace(/[^A-Za-zÀ-ú]/g, '').length >= 3 && !RE.headerNoise.test(l) && !RE.address.test(l) && !RE.docTitle.test(l) && !/^\d/.test(l) && !/\d{2}\/\d{2}\/\d{2}/.test(l)
  const names = top.filter(isName)
  const legal = names.find(l => /\b(LTDA|EIRELI|S\.?\s?A\.?|\bME\b|EPP|COM[EÉ]RCIO|IND[UÚ]STRIA)\b/i.test(l)) ?? ''
  const fantasy = names.find(l => l !== legal) ?? legal
  return { merchant: clean(fantasy).slice(0, 60), legal_name: legal && legal !== fantasy ? clean(legal).slice(0, 80) : '' }
}

function guessAddress(lines: string[]) {
  const i = lines.slice(0, 14).findIndex(l => RE.address.test(l))
  if (i < 0) return ''
  const parts = [lines[i]]
  const next = lines[i + 1]
  if (next && !RE.headerNoise.test(next) && !RE.docTitle.test(next) && /[A-Za-z]/.test(next) && next.length < 60 && !moneyIn(next).length) parts.push(next)
  return clean(parts.join(' - ')).slice(0, 120)
}

/** Remove código do item e código de barras do começo da linha ("001 7891234567890 ARROZ" → "ARROZ"). */
const stripCodes = (s: string) => clean(s.replace(/^\s*\d{1,4}\s+/, '').replace(/^\s*\d{6,14}\s+/, '').replace(/^\s*\d{1,4}\s+/, ''))

function parseItems(lines: string[]): ReceiptItem[] {
  const start = Math.max(0, lines.findIndex(l => RE.itemHeader.test(l)) + 1)
  let end = lines.findIndex((l, i) => i >= start && RE.stopItems.test(l))
  if (end < 0) end = lines.length
  const items: ReceiptItem[] = []
  let pendingDesc = ''
  for (let i = start; i < end; i++) {
    const line = lines[i]
    if (RE.skipItem.test(line) || RE.docTitle.test(line) || RE.cnpj.test(line) || RE.address.test(line)) { pendingDesc = ''; continue }
    const values = moneyIn(line)
    const qp = line.match(RE.qtyPrice)
    if (!values.length) {
      // Linha só com descrição: o preço vem na linha de baixo (formato em duas linhas).
      if (/[A-Za-zÀ-ú]{3,}/.test(line)) pendingDesc = stripCodes(line)
      continue
    }
    let description = stripCodes(qp ? line.slice(0, qp.index) : line.replace(MONEY_RE, ' '))
    description = description.replace(/\b(UN|UND|KG|LT|PC|CX)\b\s*$/i, '').replace(/[\s\-–:.]+$/, '').trim()
    if (description.replace(/[^A-Za-zÀ-ú]/g, '').length < 2) description = pendingDesc
    if (!description) continue
    const total = values[values.length - 1]
    let qty = 1, unit = 'UN', unit_price = total
    if (qp) {
      qty = Number(qp[1].replace(',', '.')) || 1
      unit = (qp[2] || 'UN').toUpperCase()
      unit_price = parseAmount(qp[3])
    } else if (values.length >= 2) {
      unit_price = values[values.length - 2]
      const q = round2(total / unit_price)
      if (Number.isFinite(q) && q > 0 && q < 1000) qty = q
    }
    if (!(total > 0) || total > 100000) continue
    items.push({ description: description.slice(0, 60), qty, unit, unit_price: round2(unit_price), total: round2(total) })
    pendingDesc = ''
  }
  return items
}

function findValue(lines: string[], test: RegExp, exclude?: RegExp, fromEnd = true) {
  const list = fromEnd ? [...lines].reverse() : lines
  for (let i = 0; i < list.length; i++) {
    const l = list[i]
    if (!test.test(l) || (exclude && exclude.test(l))) continue
    let v = lastMoney(l)
    // O valor às vezes cai na linha seguinte.
    if (!Number.isFinite(v)) { const nxt = fromEnd ? list[i - 1] : list[i + 1]; if (nxt) v = lastMoney(nxt) }
    if (Number.isFinite(v)) return v
  }
  return NaN
}

export function parseDigitalReceipt(text: string): DigitalReceipt {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean)
  const upper = text.toUpperCase()
  let { merchant, legal_name } = guessMerchant(lines)

  const cnpjRaw = text.match(RE.cnpj)?.[1]?.replace(/\D/g, '') ?? ''
  const cnpj = cnpjRaw.length === 14 ? cnpjRaw.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : ''

  const docLine = text.match(RE.docTitle)?.[1] ?? ''
  const doc_type = /NFC-?E|NOTA FISCAL DE CONSUMIDOR|DOCUMENTO AUXILIAR/i.test(docLine) ? 'NFC-e — Nota Fiscal de Consumidor Eletrônica'
    : /CF-?E|SAT/i.test(upper) ? 'CF-e SAT — Cupom Fiscal Eletrônico'
    : /CUPOM FISCAL/i.test(docLine) ? 'Cupom Fiscal'
    : /PIX/i.test(upper) ? 'Comprovante de Pix'
    : /VIA\s+(DO\s+)?(CLIENTE|ESTABELECIMENTO)|CIELO|REDE|STONE|GETNET|PAGSEGURO|SUMUP|MERCADO\s?PAGO/i.test(upper) ? 'Comprovante de cartão'
    : /RECIBO/i.test(docLine) ? 'Recibo' : 'Comprovante de compra'
  const doc_number = text.match(RE.docNumber)?.[1] ?? ''

  const dateMatch = text.match(/(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})/)
  const date = (dateMatch && parseDate(dateMatch[0])) || ''
  const timeMatch = text.match(/\b([01]\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?\b/)
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : ''

  // Pix / transferência: "onde foi gasto" é quem recebeu.
  if (/\bPIX\b|TRANSFER[EÊ]NCIA/i.test(upper)) {
    const i = lines.findIndex(l => /^(DESTINO|PARA|RECEBEDOR|FAVORECIDO|QUEM RECEBEU|DADOS DO RECEBEDOR)\b/i.test(l))
    const nameLine = i >= 0 ? lines.slice(i, i + 4).find(l => /^NOME\b/i.test(l)) ?? lines[i + 1] : undefined
    const name = nameLine?.replace(/^(NOME|PARA|DESTINO|RECEBEDOR|FAVORECIDO)\s*:?\s*/i, '')
    if (name && /[A-Za-zÀ-ú]{3,}/.test(name)) { merchant = clean(name).slice(0, 60); legal_name = '' }
  }

  // Comprovante de cartão e Pix não trazem lista de produtos.
  const items = /cartão|Pix/.test(doc_type) ? [] : parseItems(lines)
  const itemsSum = round2(items.reduce((s, i) => s + i.total, 0))

  let total = findValue(lines, RE.total, RE.notTotal)
  const subtotalRead = findValue(lines, RE.subtotal)
  const discountRead = findValue(lines, RE.discount, /TOTAL\s+DE\s+TRIBUT/i)
  const changeRead = findValue(lines, RE.change)
  if (!Number.isFinite(total)) {
    total = Number.isFinite(subtotalRead) ? subtotalRead - (Number.isFinite(discountRead) ? discountRead : 0) : itemsSum
  }
  if (!(total > 0)) {
    const all = moneyIn(text).filter(n => n < 100000)
    total = all.length ? Math.max(...all) : 0
  }
  const subtotal = Number.isFinite(subtotalRead) ? subtotalRead : itemsSum > 0 ? itemsSum : total
  const discount = Number.isFinite(discountRead) ? Math.abs(discountRead) : Math.max(0, round2(subtotal - total))
  const change = Number.isFinite(changeRead) ? changeRead : 0

  const payment_method: DigitalReceipt['payment_method'] = /\bPIX\b/.test(upper) ? 'pix' : /CR[EÉ]DITO/.test(upper) ? 'credit' : /D[EÉ]BITO/.test(upper) ? 'debit' : /DINHEIRO/.test(upper) ? 'cash' : 'unknown'
  const brand = upper.match(/\b(VISA|MASTER(?:CARD)?|ELO|HIPERCARD|AMEX|AMERICAN EXPRESS|HIPER|CABAL)\b/)?.[1] ?? ''
  const cardEnd = upper.match(/(?:\*{2,}|X{2,}|FINAL\s*)\s*(\d{4})\b/)?.[1] ?? ''
  const installments = upper.match(/(\d{1,2})\s*X\s*(?:DE|SEM JUROS|S\/\s*JUROS)/)?.[1]
  const payment_detail = [brand, cardEnd && `final ${cardEnd}`, installments && Number(installments) > 1 && `${installments}x`].filter(Boolean).join(' · ')

  const paidRead = findValue(lines, /VALOR\s+PAGO|VALOR\s+RECEBIDO|DINHEIRO/i)
  const amount_paid = Number.isFinite(paidRead) && paidRead >= total ? paidRead : round2(total + change)

  // Chave de acesso: 44 dígitos, às vezes quebrada em várias linhas logo abaixo de "CHAVE DE ACESSO".
  let keyDigits = text.replace(/[^\d\n]/g, ' ').match(/(\d[\d ]{50,70}\d)/g)?.map(k => k.replace(/\D/g, '')).find(k => k.length === 44) ?? ''
  const keyAt = lines.findIndex(l => /CHAVE\s+DE\s+ACESSO/i.test(l))
  if (!keyDigits && keyAt >= 0) {
    let acc = (lines[keyAt].split(/ACESSO/i)[1] ?? '').replace(/\D/g, '')
    for (const l of lines.slice(keyAt + 1, keyAt + 5)) {
      if (acc.length >= 44) break
      const only = l.replace(/\s/g, '')
      if (!/^\d{4,}$/.test(only)) break
      acc += only
    }
    if (acc.length === 44) keyDigits = acc
  }

  return {
    merchant, legal_name, cnpj, address: guessAddress(lines), doc_type, doc_number, date, time,
    items, subtotal: round2(subtotal), discount: round2(discount), total: round2(total),
    payment_method, payment_detail, amount_paid, change: round2(change), access_key: keyDigits, raw_text: text.trim(),
  }
}

/** Quão completa ficou a leitura — orienta a pessoa a conferir. */
export function receiptConfidence(r: DigitalReceipt): 'alta' | 'media' | 'baixa' {
  const itemsOk = r.items.length > 0 && Math.abs(r.items.reduce((s, i) => s + i.total, 0) - r.discount - r.total) < 0.05
  const score = [r.total > 0, !!r.merchant, !!r.date, !!r.time, itemsOk, !!r.cnpj].filter(Boolean).length
  return score >= 5 ? 'alta' : score >= 3 ? 'media' : 'baixa'
}

export const emptyReceipt = (): DigitalReceipt => ({
  merchant: '', legal_name: '', cnpj: '', address: '', doc_type: 'Comprovante de compra', doc_number: '', date: '', time: '',
  items: [], subtotal: 0, discount: 0, total: 0, payment_method: 'unknown', payment_detail: '', amount_paid: 0, change: 0, access_key: '', raw_text: '',
})
