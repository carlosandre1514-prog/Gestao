import { useMemo, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import type { PaymentMethod, TransactionInput, TransactionKind } from '../types'
import { readStatementFile, type DocType, type ImportRow } from '../lib/importers'
import { METHOD_LABEL } from '../lib/categories'
import { useCategories } from '../lib/categoriesContext'
import { fmtDate, money } from '../lib/finance'

type Props = { onClose: () => void; onImport: (rows: TransactionInput[]) => Promise<void> }
type RowType = 'income' | 'debit' | 'credit' | 'pix'
const rowType = (r: ImportRow): RowType => (r.kind === 'income' ? 'income' : r.method === 'credit' ? 'credit' : r.method === 'pix' ? 'pix' : 'debit')
const fromType = (t: RowType): { kind: TransactionKind; method: PaymentMethod } => (t === 'income' ? { kind: 'income', method: 'pix' } : { kind: 'expense', method: t })
const TYPE_LABEL: Record<RowType, string> = { income: 'Entrada', debit: 'Despesa débito', credit: 'Despesa crédito', pix: 'Despesa Pix' }

export default function ImportModal({ onClose, onImport }: Props) {
  const { list } = useCategories()
  const ALL_CATS = [...new Set([...list('expense'), ...list('income')])]
  const [doc, setDoc] = useState<DocType>('bank')
  const [defaultCat, setDefaultCat] = useState('Automática')
  const [file, setFile] = useState<File | null>(null)
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [bulkType, setBulkType] = useState<RowType>('debit')
  const [bulkCat, setBulkCat] = useState('Outros')

  const selected = useMemo(() => rows?.filter(r => r.selected) ?? [], [rows])
  const upd = (id: number, patch: Partial<ImportRow>) => setRows(rs => rs!.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const bulk = (patch: Partial<ImportRow>) => setRows(rs => rs!.map(r => (r.selected ? { ...r, ...patch } : r)))

  async function read() {
    if (!file) { setError('Escolha um arquivo CSV ou OFX.'); return }
    setBusy(true); setError('')
    try { setRows(await readStatementFile(file, doc, defaultCat)) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  async function confirm() {
    if (!selected.length) return
    setBusy(true); setError('')
    try {
      await onImport(selected.map(r => ({
        kind: r.kind, method: r.method, description: r.description, amount: r.amount, category: r.category,
        occurred_on: r.occurred_on, occurred_time: null, is_fixed: false, is_paid: true, merchant: null, receipt_path: null, source: 'import',
      })))
      onClose()
    } catch (e) { setError((e as { message?: string }).message ?? 'Falha ao importar.'); setBusy(false) }
  }

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && !busy && onClose()}>
    <div className={`modal glass ${rows ? 'wide' : ''}`}>
      <div className="modal-head"><div><span className="eyebrow">IMPORTAR</span><h2>{rows ? `Revisar lançamentos (${rows.length})` : 'Importar fatura ou extrato'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>

      {!rows ? <>
        <p className="modal-sub"><b>Recomendação:</b> exporte do app do seu banco em <b>CSV</b> ou <b>OFX</b>. Na próxima tela você revisa e pode editar data, descrição, tipo, categoria e valor de cada linha antes de importar.</p>
        <label>Tipo do documento<select value={doc} onChange={e => setDoc(e.target.value as DocType)}><option value="bank">Extrato bancário (débito / Pix)</option><option value="card">Fatura de cartão de crédito</option></select></label>
        <label>Categoria padrão<select value={defaultCat} onChange={e => setDefaultCat(e.target.value)}><option>Automática</option>{ALL_CATS.map(c => <option key={c}>{c}</option>)}</select></label>
        <label className="file-drop"><FileUp size={22}/><span>{file ? file.name : 'Escolher arquivo (.csv ou .ofx)'}</span><input type="file" accept=".csv,.ofx,.txt,text/csv" hidden onChange={e => setFile(e.target.files?.[0] ?? null)}/></label>
        <div className="help-box">
          <strong>Onde baixar o arquivo:</strong>
          <ul><li><b>Nubank</b> (app): conta ou fatura → ⋮ → Exportar CSV/OFX</li><li><b>Inter</b>: Extrato → Exportar (CSV ou OFX)</li><li><b>Itaú, Bradesco, Santander, BB, Caixa</b>: extrato → salvar em OFX (Money) ou CSV/Excel → CSV</li></ul>
          <span>Reconhece separadores <code>,</code> <code>;</code> e tab; datas DD/MM/AAAA ou AAAA-MM-DD; valores brasileiros (1.234,56) ou americanos (1234.56).</span>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions"><span className="spacer"/><button className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" onClick={() => void read()} disabled={busy}>{busy ? 'Lendo...' : 'Continuar'}</button></div>
      </> : <>
        <p className="modal-sub">Identificamos entradas e saídas pelo sinal do valor; ajuste o tipo e a categoria de cada linha. Só as linhas marcadas serão importadas.</p>
        <div className="bulk-bar">
          <button className="button ghost" onClick={() => setRows(rs => rs!.map(r => ({ ...r, selected: true })))}>Marcar todos</button>
          <button className="button ghost" onClick={() => setRows(rs => rs!.map(r => ({ ...r, selected: false })))}>Desmarcar todos</button>
          <span className="bulk-label">Em massa (linhas marcadas):</span>
          <select value={bulkType} onChange={e => setBulkType(e.target.value as RowType)}>{(Object.keys(TYPE_LABEL) as RowType[]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select>
          <button className="button secondary" onClick={() => bulk(fromType(bulkType))}>Aplicar tipo</button>
          <select value={bulkCat} onChange={e => setBulkCat(e.target.value)}>{ALL_CATS.map(c => <option key={c}>{c}</option>)}</select>
          <button className="button secondary" onClick={() => bulk({ category: bulkCat })}>Aplicar categoria</button>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th/><th>Data</th><th>Descrição</th><th>Tipo</th><th>Categoria</th><th className="num">Valor</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.id} className={r.selected ? '' : 'off'}>
              <td><input type="checkbox" checked={r.selected} onChange={e => upd(r.id, { selected: e.target.checked })} aria-label="Importar linha"/></td>
              <td><input type="date" value={r.occurred_on} onChange={e => upd(r.id, { occurred_on: e.target.value })}/></td>
              <td><input value={r.description} onChange={e => upd(r.id, { description: e.target.value })}/></td>
              <td><select value={rowType(r)} onChange={e => upd(r.id, fromType(e.target.value as RowType))}>{(Object.keys(TYPE_LABEL) as RowType[]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></td>
              <td><select value={r.category} onChange={e => upd(r.id, { category: e.target.value })}>{[...new Set([...ALL_CATS, r.category])].map(c => <option key={c}>{c}</option>)}</select></td>
              <td className="num"><input className="num" type="number" step="0.01" min="0" value={r.amount} onChange={e => upd(r.id, { amount: Math.abs(Number(e.target.value) || 0) })}/></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="import-summary"><span>{selected.length} selecionados</span><span>Entradas: <b>{money(selected.filter(r => r.kind === 'income').reduce((s, r) => s + r.amount, 0))}</b></span><span>Saídas: <b>{money(selected.filter(r => r.kind === 'expense').reduce((s, r) => s + r.amount, 0))}</b></span>{selected[0] && <span>{fmtDate(selected[selected.length - 1].occurred_on)} – {fmtDate(selected[0].occurred_on)}</span>}<span className="muted">Métodos: {[...new Set(selected.map(r => METHOD_LABEL[r.method]))].join(', ')}</span></div>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions"><button className="button ghost" onClick={() => setRows(null)}>Voltar</button><span className="spacer"/><button className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" onClick={() => void confirm()} disabled={busy || !selected.length}>{busy ? 'Importando...' : `Importar selecionados (${selected.length})`}</button></div>
      </>}
    </div>
  </div>
}
