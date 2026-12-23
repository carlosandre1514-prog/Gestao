import { guessCategory, type Suggest } from './categories'
import { normText, parseAmount, parseDate, round2 } from './finance'
import type { RowMatch } from './dedupe'
import type { PaymentMethod, TransactionKind } from '../types'

export type DocType = 'bank' | 'card'

export interface ImportRow {
  id: number
  selected: boolean
  occurred_on: string
  description: string
  amount: number
  kind: TransactionKind
  method: PaymentMethod
  category: string
  /** Identificador que o banco dá ao lançamento (FITID do OFX ou coluna "Identificador"). */
  ref: string | null
  /** Parcela informada na fatura ("3/10"). */
  installment?: { n: number; of: number }
  /** Pagamento da fatura do cartão no extrato da conta. */
  cardBill?: boolean
  /** O que a pessoa precisa saber desta linha (por que veio desmarcada, por exemplo). */
  note?: string
  /** Lançamento que já existe no app e parece ser o mesmo. */
  match?: RowMatch
}

/** "LOJA X - Parcela 3/10", "LOJA X 03/10", "PARC 3 DE 10" → { n: 3, of: 10 } */
export function installmentIn(s: string) {
  const m = /parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})(?!\d)/i.exec(s) ?? /(?:^|\s)\(?(\d{1,2})\/(\d{1,2})\)?\s*$/.exec(s)
  const n = Number(m?.[1]), of = Number(m?.[2])
  return n >= 1 && of >= 2 && n <= of && of <= 48 ? { n, of } : undefined
}

/** Divide uma linha CSV respeitando aspas. */
function splitCsvLine(line: string, sep: string) {
  const out: string[] = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++ } else quoted = !quoted }
    else if (c === sep && !quoted) { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map(s => s.trim())
}

function detectSep(lines: string[]) {
  const count = (sep: string) => Math.max(...lines.slice(0, 25).map(l => splitCsvLine(l, sep).length))
  return [';', '\t', '|', ','].map(s => [s, count(s)] as const).sort((a, b) => b[1] - a[1])[0][0]
}

/** "Débito (R$)" → "debito" */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)|r\$/g, '').replace(/\s+/g, ' ').trim()
/** Acha a coluna na ordem de preferência dos nomes; o nome exato ganha do parecido. */
const findCol = (header: string[], names: string[]) => {
  const h = header.map(norm)
  for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i }
  for (const n of names) { const i = h.findIndex(x => x.includes(n)); if (i >= 0) return i }
  return -1
}
const DATE = ['data lancamento', 'data da compra', 'data de compra', 'data', 'date', 'release_date']
const AMOUNT = ['valor', 'amount', 'value', 'quantia', 'transaction_net_amount', 'montante']
const DEBIT = ['debito', 'debitos', 'saida', 'saidas'], CREDIT = ['credito', 'creditos', 'entrada', 'entradas']
const DESC = ['descricao', 'historico', 'title', 'titulo', 'description', 'estabelecimento', 'lancamento', 'memo', 'transaction_type', 'detalhes']
const REF = ['identificador', 'id da transacao', 'id transacao', 'reference_id', 'fitid']

interface RawRow { date: string; description: string; amount: number; ref: string | null }
/** Linhas de saldo do extrato não são movimentação. */
const isBalanceLine = (s: string) => /^\s*(saldo|sdo)\b|saldo (anterior|do dia|final|inicial|total|dispon)/i.test(s)

export function parseCsv(text: string): RawRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length === 0) return []
  const sep = detectSep(lines)
  const rows = lines.map(l => splitCsvLine(l, sep))

  // Procura um cabeçalho (alguns bancos colocam o nome, a agência e o período antes dele).
  const isHeader = (r: string[]) => r.length > 1 && findCol(r, DATE) >= 0 && !r.some(c => parseDate(c)) && (findCol(r, AMOUNT) >= 0 || findCol(r, DEBIT) >= 0)
  const headerIdx = rows.slice(0, 40).findIndex(isHeader)
  let dateCol: number, descCol: number, amountCol: number, debitCol = -1, creditCol = -1, refCol = -1
  if (headerIdx >= 0) {
    const h = rows[headerIdx]
    dateCol = findCol(h, DATE); descCol = findCol(h, DESC); amountCol = findCol(h, AMOUNT)
    debitCol = findCol(h, DEBIT); creditCol = findCol(h, CREDIT); refCol = findCol(h, REF)
    if (debitCol >= 0 && creditCol >= 0) amountCol = -1
    if (descCol === dateCol) descCol = h.findIndex((x, i) => i !== dateCol && DESC.some(n => norm(x).includes(n)))
  } else {
    // Sem cabeçalho: descobre pelas células da primeira linha com data e valor.
    const first = rows.find(r => r.some(c => parseDate(c)) && r.some(c => !parseDate(c) && /\d[.,]\d{2}\s*[-+DC]?$/i.test(c)))
    if (!first) throw new Error('Não encontrei colunas de data e valor neste arquivo.')
    dateCol = first.findIndex(c => parseDate(c) !== null)
    amountCol = first.findIndex((c, i) => i !== dateCol && /\d[.,]\d{2}\s*[-+DC]?$/i.test(c) && Number.isFinite(parseAmount(c.replace(/\s*[DC]$/i, ''))))
    descCol = first.findIndex((c, i) => i !== dateCol && i !== amountCol && /[a-zà-ú]{3}/i.test(c))
  }

  // Alguns bancos escrevem "123,45 D" (débito) e "123,45 C" (crédito) em vez do sinal.
  const signed = (raw: string) => {
    const dc = /([DC])\s*$/i.exec(raw)?.[1]?.toUpperCase()
    const v = parseAmount(raw.replace(/\s*[DC]\s*$/i, ''))
    return dc === 'D' ? -Math.abs(v) : dc === 'C' ? Math.abs(v) : v
  }
  const out: RawRow[] = []
  for (const r of rows.slice(headerIdx + 1)) {
    const date = parseDate(r[dateCol] ?? '')
    let amount = amountCol >= 0 ? signed(r[amountCol] ?? '') : NaN
    if (!Number.isFinite(amount) && (debitCol >= 0 || creditCol >= 0)) {
      const d = debitCol >= 0 ? parseAmount(r[debitCol] ?? '') : NaN, c = creditCol >= 0 ? parseAmount(r[creditCol] ?? '') : NaN
      amount = Number.isFinite(c) && c !== 0 ? Math.abs(c) : Number.isFinite(d) ? -Math.abs(d) : NaN
    }
    if (!date || !Number.isFinite(amount) || amount === 0) continue
    const description = (descCol >= 0 ? r[descCol] : '') || r.filter((_, i) => ![dateCol, amountCol, debitCol, creditCol, refCol].includes(i)).join(' ').trim() || 'Lançamento'
    if (isBalanceLine(description)) continue
    out.push({ date, description: description.slice(0, 140), amount: round2(amount), ref: (refCol >= 0 && r[refCol]) || null })
  }
  return out
}

export function parseOfx(text: string): RawRow[] {
  const out: RawRow[] = []
  const tag = (b: string, t: string) => b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? ''
  const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
  const account = tag(text, 'ACCTID')
  const seen = new Map<string, number>()
  for (const b of text.split(/<STMTTRN>/i).slice(1)) {
    const date = parseDate(tag(b, 'DTPOSTED'))
    const amount = parseAmount(tag(b, 'TRNAMT'))
    const description = unescape(tag(b, 'MEMO') || tag(b, 'NAME')) || 'Lançamento'
    if (!date || !Number.isFinite(amount) || amount === 0 || isBalanceLine(description)) continue
    const fitid = tag(b, 'FITID')
    // Há bancos que repetem o mesmo FITID no arquivo: a posição entra na conta para não descartar um lançamento real.
    const key = `${fitid}|${date}|${amount}`, n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    out.push({ date, description: description.slice(0, 140), amount: round2(amount), ref: fitid ? `${account}|${key}${n > 1 ? `#${n}` : ''}` : null })
  }
  return out
}

/** Como a pessoa controla o cartão no app: com cartão cadastrado, só lançando compras no crédito, ou não controla. */
export type CardUse = 'cards' | 'loose' | 'none'
const BILL_NOTE: Record<CardUse, string> = {
  cards: 'Pagamento de fatura: as compras já contam uma a uma. Marque a fatura como paga em Cartões',
  loose: 'Pagamento de fatura: as compras já contam uma a uma',
  none: 'Pagamento de fatura: entra como um gasto só, porque você não lança as compras do cartão',
}
/** Pagamento da fatura do cartão no extrato? "Fatura Vivo" é conta de telefone, "cartório" não é cartão e compra no débito também não. */
export function isCardBill(description: string) {
  const s = normText(description)
  if (/\bcompra\b|cartao (de )?deb/.test(s)) return false
  if (/\b(pagamento|pgto|pagto|pag|fatura|fat)\b.*\bcart(ao|oes)?\b/.test(s)) return true
  return /\b(pagamento|pgto|pagto|pag|deb|debito)\b.*\bfat(ura)?\b|\bfatura paga\b/.test(s) && guessCategory(description) === 'Outros'
}
/** Pagamento da fatura anterior, dentro da própria fatura. Sem o sinal de crédito, só quando o texto não deixa dúvida: "SumUp Pagamentos" é loja. */
const isOldPayment = (description: string, credit: boolean) => {
  const s = normText(description)
  return credit ? /pagamento|pgto|pagto/.test(s) && !/estorno|devolu|reembolso/.test(s) : /\b(pagamento|pgto|pagto)\b.*\b(fatura|recebido|efetuado|on ?line)\b/.test(s)
}

/**
 * Extrato (conta): valor negativo = saída (despesa no débito/Pix), positivo = entrada.
 * Fatura (cartão): valor positivo = compra no crédito; negativo = estorno; o pagamento da fatura anterior vem desmarcado.
 */
export function toImportRows(raw: RawRow[], doc: DocType, defaultCategory: string, suggest: Suggest = (t, k) => guessCategory(t.join(' '), k), cardUse: CardUse = 'cards'): ImportRow[] {
  // Em alguns bancos a fatura vem com as compras negativas: se quase tudo é negativo, o sinal está invertido.
  const flip = doc === 'card' && raw.length > 2 && raw.filter(r => r.amount < 0).length / raw.length > 0.7
  return raw.map((r, id) => {
    const isPix = /pix/i.test(r.description)
    if (doc === 'card') {
      const isCredit = (flip ? -r.amount : r.amount) < 0
      const isPayment = isOldPayment(r.description, isCredit)
      return {
        id, selected: !isPayment, occurred_on: r.date, description: r.description, amount: Math.abs(r.amount), ref: r.ref,
        kind: isCredit ? 'income' : 'expense', method: 'credit', installment: isCredit ? undefined : installmentIn(r.description),
        note: isPayment ? 'Pagamento da fatura anterior' : undefined,
        category: isCredit ? 'Reembolso' : defaultCategory !== 'Automática' ? defaultCategory : suggest([r.description]),
      }
    }
    const kind: TransactionKind = r.amount < 0 ? 'expense' : 'income'
    const cardBill = kind === 'expense' && isCardBill(r.description)
    return {
      id, selected: !cardBill || cardUse === 'none', cardBill, occurred_on: r.date, description: r.description, amount: Math.abs(r.amount), kind, ref: r.ref,
      method: isPix ? 'pix' : 'debit', note: cardBill ? BILL_NOTE[cardUse] : undefined,
      category: defaultCategory !== 'Automática' ? defaultCategory : suggest([r.description], kind),
    }
  })
}

export function decodeText(buf: ArrayBuffer) {
  // Alguns bancos exportam em Latin-1; se o UTF-8 gerar caracteres inválidos, tenta de novo.
  const text = new TextDecoder('utf-8').decode(buf)
  return text.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : text
}

export async function readStatementFile(file: File, doc: DocType, defaultCategory: string, suggest?: Suggest, cardUse?: CardUse) {
  const buf = await file.arrayBuffer()
  const head = new Uint8Array(buf.slice(0, 4))
  if (head[0] === 0x25 && head[1] === 0x50) throw new Error('Este arquivo é um PDF. Baixe o extrato em OFX ou CSV no app do banco.')
  if ((head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf)) throw new Error('Este arquivo é uma planilha do Excel. Abra e salve como CSV, ou baixe em OFX no app do banco.')
  const text = decodeText(buf)
  const isOfx = /\.ofx$/i.test(file.name) || /<OFX>/i.test(text)
  const raw = isOfx ? parseOfx(text) : parseCsv(text)
  if (raw.length === 0) throw new Error('Nenhum lançamento reconhecido no arquivo.')
  return toImportRows(raw, doc, defaultCategory, suggest, cardUse)
}
