import { useState } from 'react'
import { Check } from 'lucide-react'
import type { Card } from '../types'
import { CATEGORY_PALETTE } from '../lib/categories'
import { amountStr, parseAmount } from '../lib/finance'
import { useFin } from '../lib/financeContext'
import Modal from './ui/Modal'

const COLORS = ['#7b5cd6', '#338ced', '#12a5b8', '#00a888', '#e76624', '#e5484d', '#d6409f', '#9aa4b2']
const colorName = (c: string) => CATEGORY_PALETTE.find(p => p.color === c)?.name ?? c

export default function CardModal({ card, onClose, onSaved }: { card?: Card | null; onClose: () => void; onSaved?: (c: Card) => void }) {
  const { saveCard } = useFin()
  const [name, setName] = useState(card?.name ?? '')
  const [color, setColor] = useState(card?.color ?? COLORS[0])
  const [limit, setLimit] = useState(amountStr(card?.limit))
  const [closing, setClosing] = useState(String(card?.closing_day ?? ''))
  const [due, setDue] = useState(String(card?.due_day ?? ''))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true); setError('')
    try { const c = await saveCard({ name, color, limit: limit ? parseAmount(limit) : 0, closing_day: Number(closing), due_day: Number(due) }, card?.id); onSaved?.(c); onClose() }
    catch (e) { setError((e as Error).message); setSaving(false) }
  }
  return <Modal top eyebrow="CARTÃO DE CRÉDITO" title={card ? 'Editar cartão' : 'Novo cartão'} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    <label>Nome do cartão<input autoFocus={!card} value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Roxinho, Cartão da loja" maxLength={40}/></label>
    <div className="form-row">
      <label>Dia do fechamento<input inputMode="numeric" value={closing} onChange={e => setClosing(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Ex.: 3"/></label>
      <label>Dia do vencimento<input inputMode="numeric" value={due} onChange={e => setDue(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Ex.: 10"/></label>
    </div>
    <p className="modal-sub">Os dois dias aparecem na fatura ou no app do banco. Não informe o número do cartão: o app não precisa dele.</p>
    <label>Limite total (R$)<input inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} placeholder="Opcional"/></label>
    <div><span className="field-label">Cor</span><div className="card-colors" role="radiogroup" aria-label="Cor">{COLORS.map(c => <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={colorName(c)} className={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)}>{color === c && <Check size={16}/>}</button>)}</div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar cartão'}</button></div>
  </Modal>
}
