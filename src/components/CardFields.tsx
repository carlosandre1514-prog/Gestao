import { useState } from 'react'
import { CreditCard, Plus } from 'lucide-react'
import { fmtDate, monthName, shiftMonth } from '../lib/finance'
import { invoiceDue, invoiceMonthFor } from '../lib/cards'
import { useFin } from '../lib/financeContext'
import CardModal from './CardModal'

const LAST = 'finora.lastCard'
export const lastCard = () => localStorage.getItem(LAST)
export const rememberCard = (id: string) => localStorage.setItem(LAST, id)

type Props = { date: string; cardId: string | null; invoice: string | null; onChange: (cardId: string | null, invoice: string | null) => void }

/** Qual cartão e em qual fatura a compra entra. O mês é calculado pelo fechamento, mas pode ser trocado. */
export default function CardFields({ date, cardId, invoice, onChange }: Props) {
  const { cards } = useFin()
  const [adding, setAdding] = useState(false)
  const card = cards.find(c => c.id === cardId)
  const auto = card && date ? invoiceMonthFor(date, card) : null
  const month = invoice ?? auto
  const options = auto ? [...new Set([-1, 0, 1, 2].map(n => shiftMonth(auto, n)).concat(month ?? []))].sort() : []

  return <div className="card-fields">
    <span className="field-label">Cartão</span>
    <div className="chip-row" role="radiogroup" aria-label="Cartão">
      {cards.map(c => <button type="button" key={c.id} role="radio" aria-checked={cardId === c.id} className={`chip ${cardId === c.id ? 'on' : ''}`} onClick={() => onChange(cardId === c.id ? null : c.id, null)}><i className="card-dot" style={{ background: c.color }}/>{c.name}</button>)}
      <button type="button" className="chip" onClick={() => setAdding(true)}><Plus size={13}/> {cards.length ? 'Outro cartão' : 'Cadastrar cartão'}</button>
    </div>
    {card && month ? <>
      <label>Entra na fatura de<select value={month} onChange={e => onChange(card.id, e.target.value === auto ? null : e.target.value)}>{options.map(m => <option key={m} value={m}>{monthName(m)} de {m.slice(0, 4)} (vence {fmtDate(invoiceDue(card, m))})</option>)}</select></label>
      <p className="hint"><CreditCard size={14}/> O saldo da conta só muda quando você pagar esta fatura.</p>
    </> : <p className="hint"><CreditCard size={14}/> {cards.length ? 'Sem cartão escolhido, a compra não entra em nenhuma fatura.' : 'Cadastre o cartão para acompanhar fatura, limite e parcelas.'}</p>}
    {adding && <CardModal onClose={() => setAdding(false)} onSaved={c => { rememberCard(c.id); onChange(c.id, null) }}/>}
  </div>
}
