import { useMemo, useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, CreditCard, FileUp, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import type { Card, Transaction } from '../types'
import { bestBuyDay, canClose, currentInvoice, INVOICE_LABEL, invoiceOf, usedLimit } from '../lib/cards'
import { dueLabel } from '../lib/due'
import { daysBetween, fmtDate, money, monthName, plural, shiftMonth, todayLocal } from '../lib/finance'
import { useFin } from '../lib/financeContext'
import { useFeedback } from './ui/Feedback'
import CardModal from './CardModal'
import TxRow from './TxRow'

type Props = { onEdit: (t: Transaction) => void; onNew: (cardId: string) => void; onImport: (cardId: string) => void }

export default function CardsView({ onEdit, onNew, onImport }: Props) {
  const { cards, items, payInvoice, reopenInvoice, deleteCard } = useFin()
  const { ask, act } = useFeedback()
  const [selected, setSelected] = useState<string | null>(null)
  const [month, setMonth] = useState<string | null>(null)
  const [editing, setEditing] = useState<Card | 'new' | null>(null)
  const today = todayLocal()
  const card = cards.find(c => c.id === selected) ?? cards[0]
  const invoice = useMemo(() => { if (!card) return null; const cur = currentInvoice(card, items, today); return month && month !== cur.month ? invoiceOf(card, items, month, today) : cur }, [card, items, today, month])
  const move = (n: number) => setMonth(shiftMonth(invoice!.month, n))

  async function remove(c: Card) {
    const count = items.filter(t => t.card_id === c.id).length
    if (await ask({ title: `Excluir o cartão ${c.name}?`, body: count ? `${plural(count, 'compra continua', 'compras continuam')} no histórico, sem cartão. As que ainda não foram pagas passam a aparecer em Contas.` : undefined, choices: [{ id: 'ok', label: 'Excluir cartão', tone: 'danger' }] })) { await act('Cartão excluído.', deleteCard(c)); setSelected(null) }
  }

  if (!cards.length) return <section className="panel glass">
    <div className="empty-state"><CreditCard size={30}/><strong>Cadastre seu primeiro cartão</strong><span>O app separa as compras por fatura, mostra quanto do limite está usado e já lança as parcelas dos próximos meses.</span><button className="button primary" onClick={() => setEditing('new')}><Plus size={16}/> Novo cartão</button></div>
    {editing && <CardModal onClose={() => setEditing(null)}/>}
  </section>

  return <>
    <div className="card-rail">
      {cards.map(c => { const inv = currentInvoice(c, items, today), used = usedLimit(c, items, today), pct = c.limit ? Math.min(100, (used / c.limit) * 100) : 0
        return <button key={c.id} className={`credit-card ${c.id === card.id ? 'on' : ''}`} style={{ '--card': c.color } as React.CSSProperties} onClick={() => { setSelected(c.id); setMonth(null) }} aria-pressed={c.id === card.id}>
          <span className="cc-top"><strong>{c.name}</strong><CreditCard size={18}/></span>
          <span className="cc-value"><small>Fatura de {monthName(inv.month)}</small><b>{money(inv.status === 'paga' ? inv.total : inv.open)}</b></span>
          {c.limit > 0 ? <span className="cc-limit"><i><em style={{ width: `${pct}%` }}/></i><small>{money(Math.max(0, c.limit - used))} livre de {money(c.limit)}</small></span> : <span className="cc-limit"><small>{money(used)} em aberto no total</small></span>}
        </button> })}
      <button className="credit-card add" onClick={() => setEditing('new')}><Plus size={20}/> Novo cartão</button>
    </div>

    {invoice && <section className="panel glass">
      <div className="invoice-nav"><button className="icon-button" onClick={() => move(-1)} aria-label="Fatura anterior"><ChevronLeft size={17}/></button>
        <div><h2>Fatura de {monthName(invoice.month)} de {invoice.month.slice(0, 4)}</h2><span className={`status ${invoice.status}`}>{invoice.status === 'fechada' && invoice.open <= 0 ? 'Fechada, nada a pagar' : INVOICE_LABEL[invoice.status]}</span></div>
        <button className="icon-button" onClick={() => move(1)} aria-label="Próxima fatura"><ChevronRight size={17}/></button></div>
      <div className="invoice-facts">
        <div><span>Total</span><strong>{money(invoice.total)}</strong></div>
        <div><span>Fecha</span><strong>{fmtDate(invoice.closing)}</strong></div>
        <div><span>Vence</span><strong>{fmtDate(invoice.due)}</strong>{invoice.open > 0 && daysBetween(today, invoice.due) <= 15 && <small className={invoice.status === 'vencida' ? 'negative' : 'warn'}>{dueLabel(daysBetween(today, invoice.due))}</small>}</div>
      </div>
      {canClose(invoice, today) && (invoice.open > 0
        ? <button className="button primary big" onClick={() => void act(`Fatura de ${monthName(invoice.month)} paga: ${money(invoice.open)} saíram do saldo.`, payInvoice(card, invoice.month))}><CheckCircle2 size={17}/> Marcar fatura como paga ({money(invoice.open)})</button>
        : <button className="button primary big" onClick={() => void act(`Fatura de ${monthName(invoice.month)} encerrada${invoice.open ? `: ${money(-invoice.open)} de crédito entraram no saldo` : ''}.`, payInvoice(card, invoice.month))}><CheckCircle2 size={17}/> Encerrar fatura{invoice.open ? ` (crédito de ${money(-invoice.open)})` : ''}</button>)}
      {invoice.status === 'paga' && <button className="text-button left" onClick={() => void act('Fatura reaberta.', reopenInvoice(card, invoice.month))}><Undo2 size={13}/> Desfazer pagamento</button>}
      <div className="invoice-actions">
        <button className="button secondary" onClick={() => onNew(card.id)}><Plus size={15}/> Compra</button>
        <button className="button secondary" onClick={() => onImport(card.id)}><FileUp size={15}/> Importar fatura</button>
        <span className="spacer"/>
        <button className="icon-button" onClick={() => setEditing(card)} aria-label={`Editar cartão ${card.name}`}><Pencil size={15}/></button>
        <button className="icon-button" onClick={() => void remove(card)} aria-label={`Excluir cartão ${card.name}`}><Trash2 size={15}/></button>
      </div>
      {invoice.items.length ? <div className="transaction-list">{invoice.items.map(t => <TxRow key={t.id} t={t} onClick={() => onEdit(t)}/>)}</div> : <p className="table-empty">Nenhuma compra nesta fatura.</p>}
      <p className="muted small">Melhor dia para comprar: a partir de {fmtDate(bestBuyDay(card, today))}, quando a compra já vai para a fatura seguinte.</p>
    </section>}
    {editing && <CardModal card={editing === 'new' ? null : editing} onClose={() => setEditing(null)}/>}
  </>
}
