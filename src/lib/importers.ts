import { guessCategory } from './categories'
import { parseAmount, parseDate } from './finance'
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
  const sample = lines.slice(0, 5).join('\n')
  const counts = [';', ',', '\t', '|'].map(s => [s, sample.split(s).length] as const)
  return counts.sort((a, b) => b[1] - a[1])[0][0]
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const findCol = (header: string[], names: string[]) => header.findIndex(h => names.some(n => norm(h) === n || norm(h).includes(n)))

interface RawRow { date: string; description: string; amount: number }

export function parseCsv(text: string): RawRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  if (lines.length === 0) return []
  const sep = detectSep(lines)
  const rows = lines.map(l => splitCsvLine(l, sep))

  // Procura um cabeçalho nas primeiras linhas (alguns bancos colocam informações antes).
  let headerIdx = rows.findIndex(r => findCol(r, ['data', 'date']) >= 0 && findCol(r, ['valor', 'amount', 'value', 'quantia']) >= 0)
  let dateCol: number, descCol: number, amountCol: number, debitCol = -1, creditCol = -1
  if (headerIdx >= 0) {
    const h = rows[headerIdx]
    dateCol = findCol(h, ['data lancamento', 'data', 'date'])
    descCol = findCol(h, ['descricao', 'historico', 'title', 'description', 'estabelecimento', 'lancamento', 'memo'])
    amountCol = findCol(h, ['valor', 'amount', 'value', 'quantia'])
    debitCol = h.findIndex(x => ['debito', 'saida', 'saidas'].includes(norm(x)))
    creditCol = h.findIndex(x => ['credito', 'entrada', 'entradas'].includes(norm(x)))
  } else {
    // Sem cabeçalho: adivinha pela primeira linha com data e valor.
    headerIdx = -1
    const first = rows[0]
    dateCol = first.findIndex(c => parseDate(c) !== null)
    amountCol = first.findIndex((c, i) => i !== dateCol && Number.isFinite(parseAmount(c)))
    descCol = first.findIndex((_, i) => i !== dateCol && i !== amountCol)
  }
  if (dateCol < 0 || (amountCol < 0 && debitCol < 0)) throw new Error('Não encontrei colunas de data e valor neste CSV.')

  const out: RawRow[] = []
  for (const r of rows.slice(headerIdx + 1)) {
    const date = parseDate(r[dateCol] ?? '')
    let amount = amountCol >= 0 ? parseAmount(r[amountCol] ?? '') : NaN
    if (!Number.isFinite(amount) && debitCol >= 0) {
      const d = parseAmount(r[debitCol] ?? ''), c = creditCol >= 0 ? parseAmount(r[creditCol] ?? '') : NaN
      amount = Number.isFinite(c) && c !== 0 ? Math.abs(c) : Number.isFinite(d) ? -Math.abs(d) : NaN
    }
    if (!date || !Number.isFinite(amount) || amount === 0) continue
    const description = (descCol >= 0 ? r[descCol] : '') || r.filter((_, i) => i !== dateCol && i !== amountCol).join(' ') || 'Lançamento'
    out.push({ date, description: description.slice(0, 140), amount })
  }
  return out
}

export function parseOfx(text: string): RawRow[] {
  const out: RawRow[] = []
  const blocks = text.split(/<STMTTRN>/i).slice(1)
  const tag = (b: string, t: string) => b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? ''
  for (const b of blocks) {
    const date = parseDate(tag(b, 'DTPOSTED'))
    const amount = Number(tag(b, 'TRNAMT').replace(',', '.'))
    const description = tag(b, 'MEMO') || tag(b, 'NAME') || 'Lançamento'
    if (date && Number.isFinite(amount) && amount !== 0) out.push({ date, description: description.slice(0, 140), amount })
  }
  return out
}

/**
 * Extrato (conta): valor negativo = saída (despesa no débito/Pix), positivo = entrada.
 * Fatura (cartão): valor positivo = compra no crédito; negativo = pagamento/estorno (vem desmarcado).
 */
export function toImportRows(raw: RawRow[], doc: DocType, defaultCategory: string): ImportRow[] {
  return raw.map((r, id) => {
    const isPix = /pix/i.test(r.description)
    if (doc === 'card') {
      const isCredit = r.amount < 0
      return {
        id, selected: !isCredit, occurred_on: r.date, description: r.description, amount: Math.abs(r.amount),
        kind: isCredit ? 'income' : 'expense', method: 'credit',
        category: isCredit ? 'Reembolso' : defaultCategory !== 'Automática' ? defaultCategory : guessCategory(r.description),
      }
    }
    const kind: TransactionKind = r.amount < 0 ? 'expense' : 'income'
    const isCardBill = /pagamento de fatura|pgto fatura|fatura cart/i.test(r.description)
    return {
      id, selected: !isCardBill, occurred_on: r.date, description: r.description, amount: Math.abs(r.amount), kind,
      method: isPix ? 'pix' : 'debit',
      category: defaultCategory !== 'Automática' ? defaultCategory : guessCategory(r.description, kind),
    }
  })
}

export async function readStatementFile(file: File, doc: DocType, defaultCategory: string) {
  const buf = await file.arrayBuffer()
  // Alguns bancos exportam em Latin-1; se o UTF-8 gerar caracteres inválidos, tenta de novo.
  let text = new TextDecoder('utf-8').decode(buf)
  if (text.includes('\uFFFD')) text = new TextDecoder('iso-8859-1').decode(buf)
  const isOfx = /\.ofx$/i.test(file.name) || /<OFX>/i.test(text)
  const raw = isOfx ? parseOfx(text) : parseCsv(text)
  if (raw.length === 0) throw new Error('Nenhum lançamento reconhecido no arquivo.')
  return toImportRows(raw, doc, defaultCategory)
}
