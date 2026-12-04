import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import type { TransactionKind } from '../types'
import { parseAmount, todayLocal } from '../lib/finance'

type Props = { onClose: () => void; onSave: (data: { kind: TransactionKind; description: string; amount: number; category: string; occurred_on: string }) => Promise<void> }

export default function TransactionModal({ onClose, onSave }: Props) {
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Geral')
  const [date, setDate] = useState(todayLocal())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (!description.trim() || !Number.isFinite(value) || value <= 0) { setError('Informe uma descrição e um valor válido.'); return }
    setSaving(true); setError('')
    try { await onSave({ kind, description: description.trim(), amount: value, category, occurred_on: date }); onClose() }
    catch (err) { setError((err as { message?: string })?.message ?? 'Não foi possível salvar.'); }
    finally { setSaving(false) }
  }

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <form className="modal glass" onSubmit={submit}>
      <div className="modal-head"><div><span className="eyebrow">NOVA MOVIMENTAÇÃO</span><h2>Adicionar lançamento</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={19}/></button></div>
      <div className="kind-switch"><button type="button" className={kind === 'income' ? 'active income' : ''} onClick={() => setKind('income')}>Receita</button><button type="button" className={kind === 'expense' ? 'active expense' : ''} onClick={() => setKind('expense')}>Despesa</button></div>
      <label>Descrição<input autoFocus value={description} onChange={e => setDescription(e.target.value)} placeholder="Ex.: pagamento, mercado..." /></label>
      <label>Valor (R$)<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" /></label>
      <div className="form-row"><label>Categoria<input value={category} onChange={e => setCategory(e.target.value)} placeholder="Ex.: Alimentação" /></label><label>Data<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions"><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar lançamento'}</button></div>
    </form>
  </div>
}