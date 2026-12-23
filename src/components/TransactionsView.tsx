import { Fragment, useMemo, useState } from 'react'
import { Camera, CreditCard, Pin, Plus, Repeat2 } from 'lucide-react'
import type { Transaction } from '../types'
import { dayLabel, fmtDate, isPending, money, plural, settledBy, sum, todayLocal } from '../lib/finance'
import { METHOD_LABEL } from '../lib/categories'
import { useFin } from '../lib/financeContext'
import { useFeedback } from './ui/Feedback'
import TxRow from './TxRow'

type Tab = 'all' | 'income' | 'debit' | 'credit'
const TABS: [Tab, string, string][] = [['all', 'Tudo', 'Tudo'], ['income', 'Entradas', 'Entradas'], ['debit', 'Débito, Pix e dinheiro', 'À vista'], ['credit', 'Cartão de crédito', 'Crédito']]
const matchTab = (t: Transaction, tab: Tab) => tab === 'all' || (tab === 'income' ? t.kind === 'income' : t.kind === 'expense' && (t.method === 'credit') === (tab === 'credit'))
/** Quantos lançamentos entram na tela de cada vez: milhares de uma vez travam celulares simples. */
const PAGE = 60

type Props = { items: Transaction[]; periodLabel: string; onEdit: (t: Transaction) => void; onNew: () => void; compact?: boolean }

export default function TransactionsView({ items, periodLabel, onEdit, onNew, compact }: Props) {
  const { setPaid, cards } = useFin()
  const { act } = useFeedback()
  const [tab, setTab] = useState<Tab>('all')
  const [limit, setLimit] = useState(PAGE)
  const list = useMemo(() => items.filter(t => matchTab(t, tab)), [items, tab])
  const fixed = useMemo(() => list.filter(t => t.is_fixed), [list])
  const variable = useMemo(() => list.filter(t => !t.is_fixed), [list])
  const cardName = useMemo(() => new Map(cards.map(c => [c.id, c.name])), [cards])
  const net = (l: Transaction[]) => sum(l.filter(t => t.kind === 'income')) - sum(l.filter(t => t.kind === 'expense'))
  const spent = (l: Transaction[]) => (tab === 'all' ? l.filter(t => t.kind === 'expense') : l)
  // compra no cartão é paga pela fatura: só entra como "em aberto" na aba do próprio cartão
  const today = todayLocal()
  const open = spent(list).filter(t => (tab === 'credit' ? !t.is_paid : isPending(t, today)))

  /** O débito automático que ainda não caiu aparece desmarcado: marcar é dizer que já saiu. */
  const done = (t: Transaction) => settledBy(t, today)
  const toggle = (t: Transaction) => void act(done(t) ? `${t.description}: voltou para ${t.kind === 'income' ? 'a receber' : 'a pagar'}.` : `${t.description}: ${t.kind === 'income' ? 'recebido' : 'pago'}.`, setPaid(t, !done(t)))
  /** Compra no cartão é paga junto com a fatura, na tela Cartões. */
  const box = (t: Transaction) => t.card_id
    ? <span className={`on-card ${t.is_paid ? 'done' : ''}`} role="img" title={t.is_paid ? 'Fatura paga' : 'É paga junto com a fatura'} aria-label={t.is_paid ? 'Fatura paga' : 'É paga junto com a fatura'}><CreditCard size={17}/></span>
    : <input type="checkbox" checked={done(t)} onChange={() => toggle(t)} aria-label={`${t.description}: ${t.kind === 'income' ? 'recebido' : 'pago'}`}/>

  const table = (rows: Transaction[], what: string, byDay = false) => rows.length === 0 ? <p className="table-empty">Nenhum lançamento {what}.</p> : <>
    {compact ? <div className="tx-cards">{rows.slice(0, limit).map((t, i) => <Fragment key={t.id}>
      {byDay && t.occurred_on !== rows[i - 1]?.occurred_on && <h4 className="day-title">{dayLabel(t.occurred_on, today)}</h4>}
      <div className={`tx-card ${isPending(t, today) ? 'pending' : ''}`}>{t.card_id ? <span className="tx-check">{box(t)}</span> : <label className="tx-check">{box(t)}</label>}<TxRow t={t} onClick={onEdit} noDate={byDay}/></div>
    </Fragment>)}</div>
      : <div className="table-scroll"><table className="data-table">
        <thead><tr><th>{tab === 'income' ? 'Recebido' : 'Pago'}</th><th>Data</th><th>Descrição</th><th>Onde</th><th>Categoria</th><th>Forma</th><th className="num">Valor</th></tr></thead>
        <tbody>{rows.slice(0, limit).map(t => <tr key={t.id} className={`clickable ${isPending(t, today) ? 'pending' : ''}`} onClick={() => onEdit(t)}>
          <td onClick={e => e.stopPropagation()}>{box(t)}</td>
          <td>{fmtDate(t.occurred_on)}{t.occurred_time ? <span className="muted"> {t.occurred_time.slice(0, 5)}</span> : ''}</td>
          <td><button className="desc link" onClick={e => { e.stopPropagation(); onEdit(t) }}>{t.description}</button>{t.installment && <span className="tag">{t.installment.n}/{t.installment.of}</span>}{t.recurrence_id && <Repeat2 size={13} className="inline-icon" aria-label="conta fixa"/>}{(t.receipt_path || t.receipt) && <Camera size={13} className="inline-icon" aria-label="com comprovante"/>}</td>
          <td className="muted">{t.merchant ?? ''}</td><td><span className="cat-pill">{t.category}</span></td>
          <td className="muted">{t.kind === 'income' ? 'Entrada' : cardName.get(t.card_id ?? '') ?? METHOD_LABEL[t.method]}</td>
          <td className={`num ${t.kind === 'income' ? 'positive' : 'negative'}`}>{t.kind === 'income' ? '+' : '−'} {money(t.amount)}</td>
        </tr>)}</tbody>
      </table></div>}
    {rows.length > limit && <button className="button secondary big" onClick={() => setLimit(n => n + PAGE * 2)}>Mostrar mais ({rows.length - limit})</button>}
  </>

  return <section className="panel glass">
    <div className="tabs" role="tablist">{TABS.map(([k, label, short]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setLimit(PAGE) }}>{compact ? short : label}</button>)}</div>
    <div className="panel-heading spaced"><div><div><h2>{TABS.find(t => t[0] === tab)![1]}</h2><p>{periodLabel} · {plural(list.length, 'lançamento', 'lançamentos')}</p></div></div><button className="button secondary" onClick={onNew}><Plus size={15}/> Adicionar</button></div>
    <div className={`summary-cards ${compact ? 'mini' : ''}`}>
      <div className="summary-card"><span>{tab === 'all' ? 'Resultado' : 'Total'}</span><strong>{money(tab === 'all' ? net(list) : sum(list))}</strong></div>
      <div className="summary-card"><span>{tab === 'income' ? 'Receitas fixas' : 'Despesas fixas'}</span><strong>{money(sum(spent(fixed)))}</strong></div>
      <div className="summary-card"><span>{tab === 'income' ? 'A receber' : tab === 'credit' ? 'A pagar na fatura' : 'A pagar'}</span><strong className={open.length ? 'warn' : ''}>{money(sum(open))}</strong></div>
    </div>
    {fixed.length > 0 && <><h3 className="section-title"><Pin size={14}/> Contas fixas</h3>{table(fixed, 'fixo')}<h3 className="section-title">Outros lançamentos</h3></>}
    {table(variable, fixed.length ? 'além das contas fixas' : 'neste período', true)}
  </section>
}
