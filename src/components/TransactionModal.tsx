import { useEffect, useState, type FormEvent } from 'react'
import { Image, Trash2, X } from 'lucide-react'
import type { PaymentMethod, Transaction, TransactionInput, TransactionKind } from '../types'
import { nowTimeLocal, parseAmount, todayLocal } from '../lib/finance'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, METHOD_LABEL } from '../lib/categories'
import { receiptUrl } from '../lib/db'

type Props = {
  initial?: Transaction | null
  defaults?: Partial<TransactionInput>
  onClose: () => void
  onSave: (data: TransactionInput, id?: string) => Promise<void>
  onDelete?: (tx: Transaction) => Promise<void>
}

export default function TransactionModal({ initial, defaults, onClose, onSave, onDelete }: Props) {
  const base = { ...defaults, ...initial }
  const [kind, setKind] = useState<TransactionKind>(base.kind ?? 'expense')
  const [description, setDescription] = useState(base.description ?? '')
  const [merchant, setMerchant] = useState(base.merchant ?? '')
  const [amount, setAmount] = useState(base.amount ? String(base.amount).replace('.', ',') : '')
  const [category, setCategory] = useState(base.category ?? 'Outros')
  const [date, setDate] = useState(base.occurred_on ?? todayLocal())
  const [time, setTime] = useState(base.occurred_time?.slice(0, 5) ?? (initial ? '' : nowTimeLocal()))
  const [method, setMethod] = useState<PaymentMethod>(base.method ?? 'debit')
  const [isFixed, setFixed] = useState(base.is_fixed ?? false)
  const [isPaid, setPaid] = useState(base.is_paid ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)

  useEffect(() => { if (initial?.receipt_path) void receiptUrl(initial.receipt_path).then(setPhoto) }, [initial?.receipt_path])
  const cats = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (!description.trim() || !Number.isFinite(value) || value <= 0) { setError('Informe uma descrição e um valor válido.'); return }
    setSaving(true); setError('')
    try {
      await onSave({
        kind, description: description.trim(), amount: Math.abs(value), category, occurred_on: date,
        occurred_time: time || null, method: kind === 'income' ? 'pix' : method, is_fixed: isFixed, is_paid: isPaid,
        merchant: merchant.trim() || null, receipt_path: base.receipt_path ?? null, receipt: base.receipt ?? null, source: base.source ?? 'manual',
      }, initial?.id)
      onClose()
    } catch (err) { setError((err as { message?: string })?.message ?? 'Não foi possível salvar.') }
    finally { setSaving(false) }
  }

  async function remove() {
    if (!initial || !onDelete || !confirm('Excluir este lançamento?')) return
    setSaving(true)
    try { await onDelete(initial); onClose() } catch (err) { setError((err as { message?: string })?.message ?? 'Erro ao excluir.'); setSaving(false) }
  }

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <form className="modal glass" onSubmit={submit}>
      <div className="modal-head"><div><span className="eyebrow">{initial ? 'EDITAR' : 'NOVA MOVIMENTAÇÃO'}</span><h2>{initial ? 'Editar lançamento' : 'Adicionar lançamento'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>
      {photo && <a className="receipt-thumb" href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="Comprovante"/><span><Image size={14}/> Ver comprovante</span></a>}
      <div className="kind-switch"><button type="button" className={kind === 'income' ? 'active income' : ''} onClick={() => { setKind('income'); setCategory('Outros') }}>Receita</button><button type="button" className={kind === 'expense' ? 'active expense' : ''} onClick={() => { setKind('expense'); setCategory('Outros') }}>Despesa</button></div>
      <label>Descrição<input autoFocus={!initial} value={description} onChange={e => setDescription(e.target.value)} placeholder="Ex.: almoço, salário, mercado..." /></label>
      <div className="form-row">
        <label>Valor (R$)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" /></label>
        <label>{kind === 'income' ? 'Origem' : 'Onde foi gasto'}<input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder={kind === 'income' ? 'Ex.: empresa, cliente' : 'Ex.: Padaria Central'} /></label>
      </div>
      <div className="form-row three">
        <label>Data<input type="date" value={date} onChange={e => setDate(e.target.value)} required /></label>
        <label>Hora<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        <label>Categoria<select value={category} onChange={e => setCategory(e.target.value)}>{[...new Set([...cats, category])].map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      {kind === 'expense' && <div className="chip-row" role="radiogroup" aria-label="Forma de pagamento">{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map(m => <button type="button" key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}</div>}
      <div className="check-row">
        <label className="check"><input type="checkbox" checked={isFixed} onChange={e => setFixed(e.target.checked)}/> {kind === 'income' ? 'Entrada fixa (todo mês)' : 'Despesa fixa (todo mês)'}</label>
        <label className="check"><input type="checkbox" checked={isPaid} onChange={e => setPaid(e.target.checked)}/> {kind === 'income' ? 'Recebido' : 'Pago'}</label>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions">{initial && onDelete && <button type="button" className="button ghost danger" onClick={remove} disabled={saving}><Trash2 size={15}/> Excluir</button>}<span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</button></div>
    </form>
  </div>
}
