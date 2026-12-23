import { useMemo, useState } from 'react'
import { CheckCircle2, Copy, FileUp, Pencil } from 'lucide-react'
import type { PaymentMethod, TransactionInput, TransactionKind } from '../types'
import { readStatementFile, type CardUse, type DocType, type ImportRow } from '../lib/importers'
import { matchRows, type RowMatch } from '../lib/dedupe'
import { categorySuggester } from '../lib/categories'
import { useCategories } from '../lib/categoriesContext'
import { dateInInvoice, invoiceDue, invoiceMonthFor, invoicePaidOn, openInvoices } from '../lib/cards'
import { fmtDate, fmtDay, isDate, money, monthName, plural, shiftMonth, sum, todayLocal } from '../lib/finance'
import type { ImportPlan } from '../lib/store'
import { useFin } from '../lib/financeContext'
import { useIsMobile } from '../lib/useIsMobile'
import CardModal from './CardModal'
import { rememberCard } from './CardFields'
import Modal from './ui/Modal'
import NumInput from './ui/NumInput'
import { useFeedback } from './ui/Feedback'

type RowType = 'income' | 'debit' | 'credit' | 'pix'
const rowType = (r: ImportRow): RowType => (r.kind === 'income' ? 'income' : r.method === 'credit' ? 'credit' : r.method === 'pix' ? 'pix' : 'debit')
const TYPES: Record<DocType, [RowType, string][]> = { bank: [['income', 'Entrada'], ['debit', 'Saída no débito'], ['pix', 'Saída por Pix'], ['credit', 'Saída no crédito']], card: [['credit', 'Compra'], ['income', 'Estorno']] }
const fromType = (t: RowType, doc: DocType): { kind: TransactionKind; method: PaymentMethod } => (t === 'income' ? { kind: 'income', method: doc === 'card' ? 'credit' : 'pix' } : { kind: 'expense', method: t })
const matchText = (m: RowMatch) => ({ same: 'Já importado antes', similar: `Parece com "${m.label}" de ${fmtDate(m.date)}`, settle: `Marca "${m.label}" como paga`, invoice: `Marca a ${m.label}, que vence em ${fmtDate(m.date)}, como paga` })[m.type]
/** Linhas que quitam algo que já está no app, em vez de criar um lançamento. */
const settling = (r: ImportRow) => r.match?.type === 'settle' || r.match?.type === 'invoice'
const PAGE = 60

export default function ImportModal({ cardId: startCard, onClose }: { cardId?: string; onClose: () => void }) {
  const { items, cards, importRows } = useFin()
  const { act } = useFeedback()
  const { list } = useCategories()
  const allCats = [...new Set([...list('expense'), ...list('income')])]
  const [doc, setDoc] = useState<DocType>(startCard ? 'card' : 'bank')
  const [cardId, setCardId] = useState<string | null>(startCard ?? (cards.length === 1 ? cards[0].id : null))
  const [addingCard, setAddingCard] = useState(false)
  const [month, setMonth] = useState<string | null>(null)
  const [paid, setPaid] = useState(false)
  const [defaultCat, setDefaultCat] = useState('Automática')
  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [limit, setLimit] = useState(PAGE)
  /** No celular cada linha é um resumo; tocar no lápis abre os campos dela. */
  const isMobile = useIsMobile()
  const [open, setOpen] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const card = doc === 'card' ? cards.find(c => c.id === cardId) : undefined
  const today = todayLocal()

  const selected = useMemo(() => rows?.filter(r => r.selected) ?? [], [rows])
  const repeated = rows?.filter(r => r.match && !settling(r)).length ?? 0
  const settles = selected.filter(settling).length
  const upd = (id: number, patch: Partial<ImportRow>) => setRows(rs => rs!.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const bulk = (patch: Partial<ImportRow>) => setRows(rs => rs!.map(r => (r.selected ? { ...r, ...patch } : r)))

  async function read(f: File | null) {
    if (doc === 'card' && !card) { setError('Escolha o cartão desta fatura.'); return }
    if (!f) { setError('Escolha um arquivo CSV ou OFX.'); return }
    setBusy(true); setError('')
    try {
      const cardUse: CardUse = cards.length ? 'cards' : items.some(t => t.kind === 'expense' && t.method === 'credit') ? 'loose' : 'none'
      const raw = await readStatementFile(f, doc, defaultCat, categorySuggester(items), cardUse)
      const last = raw.map(r => r.occurred_on).sort().pop()!, m = card ? invoiceMonthFor(last, card) : null
      setMonth(m); setPaid(!!m && !!card && invoiceDue(card, m) < today)
      setRows(matchRows(raw, items, { cardId: card?.id, invoiceMonth: m, invoices: card ? [] : openInvoices(cards, items, today) }))
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  /** Outra fatura: compara de novo, porque as parcelas são reconhecidas pelo mês dela. */
  function changeMonth(m: string) {
    setMonth(m); setPaid(invoiceDue(card!, m) < today)
    setRows(rs => matchRows(rs!.map(r => ({ ...r, selected: r.match ? !r.note : r.selected, match: undefined })), items, { cardId: card!.id, invoiceMonth: m }))
  }

  async function confirm() {
    if (selected.some(r => !isDate(r.occurred_on))) { setError('Há uma linha marcada sem data. Confira antes de importar.'); return }
    if (selected.some(r => !(r.amount > 0))) { setError('Há uma linha marcada sem valor. Confira antes de importar.'); return }
    setBusy(true); setError('')
    const plan: ImportPlan & { invoices: NonNullable<ImportPlan['invoices']> } = { create: [], settle: [], invoices: [] }
    for (const r of selected) {
      if (r.match?.invoice) { plan.invoices.push({ card_id: r.match.invoice.card.id, month: r.match.invoice.month, day: r.occurred_on }); continue }
      if (r.match?.type === 'settle') { plan.settle.push({ id: r.match.id, day: r.occurred_on, ref: r.ref, amount: r.amount }); continue }
      const row: TransactionInput = {
        kind: r.kind, method: r.method, description: r.description.trim() || 'Lançamento', amount: r.amount, category: r.category, installment: r.installment ?? null,
        occurred_on: card && month && r.installment ? dateInInvoice(r.occurred_on, card, month) : r.occurred_on, occurred_time: null, is_fixed: false,
        is_paid: card ? paid : true, paid_on: card && month && paid ? invoicePaidOn(card, month, today) : null, merchant: null, receipt_path: null, source: 'import', import_ref: r.ref, card_id: card?.id ?? null, invoice_month: card ? month : null,
      }
      plan.create.push(row)
    }
    const text = [plan.create.length && plural(plan.create.length, 'lançamento importado', 'lançamentos importados'), plan.settle.length && plural(plan.settle.length, 'conta marcada como paga', 'contas marcadas como pagas'), plan.invoices.length && plural(plan.invoices.length, 'fatura marcada como paga', 'faturas marcadas como pagas')].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' e $1')
    if (card) rememberCard(card.id)
    if (await act(`${text}.`, importRows(plan))) onClose(); else setBusy(false)
  }

  if (!rows) return <Modal eyebrow="IMPORTAR" title="Importar extrato ou fatura" busy={busy} onClose={onClose}>
    <div className="kind-switch" role="radiogroup" aria-label="Tipo do documento">
      <button type="button" role="radio" aria-checked={doc === 'bank'} className={doc === 'bank' ? 'active' : ''} onClick={() => { setDoc('bank'); setError('') }}>Extrato da conta</button>
      <button type="button" role="radio" aria-checked={doc === 'card'} className={doc === 'card' ? 'active' : ''} onClick={() => { setDoc('card'); setError('') }}>Fatura do cartão</button>
    </div>
    {doc === 'card' && <div><span className="field-label">De qual cartão?</span><div className="chip-row" role="radiogroup" aria-label="Cartão">
      {cards.map(c => <button type="button" key={c.id} role="radio" aria-checked={cardId === c.id} className={`chip ${cardId === c.id ? 'on' : ''}`} onClick={() => { setCardId(c.id); setError('') }}><i className="card-dot" style={{ background: c.color }}/>{c.name}</button>)}
      <button type="button" className="chip" onClick={() => setAddingCard(true)}>+ {cards.length ? 'Outro cartão' : 'Cadastrar cartão'}</button>
    </div></div>}
    <label>Categoria<select value={defaultCat} onChange={e => setDefaultCat(e.target.value)}><option>Automática</option>{allCats.map(c => <option key={c}>{c}</option>)}</select></label>
    <label className="file-drop"><FileUp size={22}/><span>{busy ? 'Lendo...' : file ? file.name : 'Escolher arquivo CSV ou OFX'}</span><input type="file" className="sr-only" onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) void read(f); e.target.value = '' }}/></label>
    <p className="hint"><CheckCircle2 size={14}/> Pode importar o mesmo período de novo: o app reconhece o que já entrou e não duplica.</p>
    <details className="help-box"><summary>Onde baixo o arquivo no meu banco?</summary>
      <p>No app ou no site do banco, abra o extrato ou a fatura e procure por "Exportar", "Salvar" ou "Baixar". Escolha <b>OFX</b> (às vezes chamado de "Money") ou <b>CSV</b>. PDF não funciona.</p>
      <p>Alguns bancos só oferecem isso pelo computador. Nesse caso, mande o arquivo para o celular por e-mail ou WhatsApp.</p>
    </details>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button>{file && <button type="button" className="button primary" onClick={() => void read(file)} disabled={busy}>Continuar</button>}</div>
    {addingCard && <CardModal onClose={() => setAddingCard(false)} onSaved={c => { setCardId(c.id); setError('') }}/>}
  </Modal>

  const allOn = selected.length === rows.length
  return <Modal eyebrow="IMPORTAR" title="Confira antes de importar" className="wide" busy={busy} onClose={onClose}>
    <div className="import-facts">
      <span><b>{rows.length}</b> no arquivo</span>
      {repeated > 0 && <span className="warn"><Copy size={13}/> <b>{repeated}</b> {repeated === 1 ? 'repetido, desmarcado' : 'repetidos, desmarcados'}</span>}
      {settles > 0 && <span className="positive"><CheckCircle2 size={13}/> <b>{settles}</b> {settles === 1 ? 'conta será marcada como paga' : 'contas serão marcadas como pagas'}</span>}
    </div>
    {card && month && <div className="form-row">
      <label>Fatura de {card.name}<select value={month} onChange={e => changeMonth(e.target.value)}>{[-3, -2, -1, 0, 1, 2].map(n => shiftMonth(month, n)).map(m => <option key={m} value={m}>{monthName(m)} de {m.slice(0, 4)} (vence {fmtDate(invoiceDue(card, m))})</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)}/> Esta fatura já foi paga</label>
    </div>}
    <div className="bulk-bar">
      <label className="check"><input type="checkbox" checked={allOn} onChange={e => setRows(rs => rs!.map(r => ({ ...r, selected: e.target.checked })))}/> {allOn ? 'Desmarcar tudo' : 'Marcar tudo'}</label>
      <select aria-label="Trocar o tipo das linhas marcadas" value="" onChange={e => e.target.value && bulk(fromType(e.target.value as RowType, doc))}><option value="">Trocar tipo das marcadas</option>{TYPES[doc].map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select>
      <select aria-label="Trocar a categoria das linhas marcadas" value="" onChange={e => e.target.value && bulk({ category: e.target.value })}><option value="">Trocar categoria das marcadas</option>{allCats.map(c => <option key={c}>{c}</option>)}</select>
    </div>
    <div className="import-rows">{rows.slice(0, limit).map(r => isMobile && open !== r.id ? <div key={r.id} className={`import-row short ${r.selected ? '' : 'off'}`}>
      <input type="checkbox" checked={r.selected} onChange={e => upd(r.id, { selected: e.target.checked })} aria-label={`Importar ${r.description}`}/>
      <div className="ir-text"><strong>{r.description}</strong><span>{fmtDay(r.occurred_on)} · {r.category}{r.installment ? ` · parcela ${r.installment.n}/${r.installment.of}` : ''}</span></div>
      <b className={`ir-amount ${r.kind === 'income' ? 'positive' : 'negative'}`}>{r.kind === 'income' ? '+' : '−'} {money(r.amount)}</b>
      <button type="button" className="icon-button" onClick={() => setOpen(r.id)} aria-label={`Editar ${r.description}`}><Pencil size={15}/></button>
      {(r.match || r.note) && <small className={`ir-note ${r.match?.type ?? 'note'}`}>{r.match ? matchText(r.match) : r.note}</small>}
    </div> : <div key={r.id} className={`import-row ${r.selected ? '' : 'off'}`}>
      <input type="checkbox" checked={r.selected} onChange={e => upd(r.id, { selected: e.target.checked })} aria-label={`Importar ${r.description}`}/>
      <input className="ir-desc" value={r.description} onChange={e => upd(r.id, { description: e.target.value })} aria-label="Descrição"/>
      <NumInput className={`ir-amount ${r.kind === 'income' ? 'positive' : 'negative'}`} value={r.amount} onChange={v => upd(r.id, { amount: v })} aria-label="Valor"/>
      <input className="ir-date" type="date" value={r.occurred_on} onChange={e => upd(r.id, { occurred_on: e.target.value })} aria-label="Data"/>
      <select className="ir-type" value={rowType(r)} onChange={e => upd(r.id, fromType(e.target.value as RowType, doc))} aria-label="Tipo">{TYPES[doc].map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select>
      <select className="ir-cat" value={r.category} onChange={e => upd(r.id, { category: e.target.value })} aria-label="Categoria">{[...new Set([...allCats, r.category])].map(c => <option key={c}>{c}</option>)}</select>
      {(r.match || r.note) && <small className={`ir-note ${r.match?.type ?? 'note'}`}>{r.match ? matchText(r.match) : r.note}</small>}
    </div>)}</div>
    {rows.length > limit && <button type="button" className="button secondary big" onClick={() => setLimit(n => n + PAGE * 2)}>Mostrar mais ({rows.length - limit})</button>}
    <div className="import-summary"><span>Entradas: <b className="positive">{money(sum(selected.filter(r => r.kind === 'income')))}</b></span><span>Saídas: <b className="negative">{money(sum(selected.filter(r => r.kind === 'expense')))}</b></span></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions sticky"><button type="button" className="button ghost" onClick={() => { setRows(null); setFile(null); setLimit(PAGE); setOpen(null) }} disabled={busy}>Voltar</button><span className="spacer"/><button type="button" className="button primary" onClick={() => void confirm()} disabled={busy || !selected.length}>{busy ? 'Importando...' : `Importar ${selected.length}`}</button></div>
  </Modal>
}
