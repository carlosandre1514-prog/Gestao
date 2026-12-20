import { useState } from 'react'
import { Camera, CheckCircle2, Pin } from 'lucide-react'
import type { Transaction } from '../types'
import { fmtDate, money, parseLocalDate } from '../lib/finance'
import { METHOD_LABEL } from '../lib/categories'
import TxRow from './TxRow'

type Tab = 'income' | 'debit' | 'credit'
const TABS: [Tab, string][] = [['income', 'Entradas'], ['debit', 'Despesas no débito / Pix'], ['credit', 'Despesas no crédito']]
const SHORT: Record<Tab, string> = { income: 'Entradas', debit: 'Débito / Pix', credit: 'Crédito' }

const matchTab = (t: Transaction, tab: Tab) => (tab === 'income' ? t.kind === 'income' : t.kind === 'expense' && (tab === 'credit' ? t.method === 'credit' : t.method !== 'credit'))

type Props = { items: Transaction[]; periodLabel: string; onEdit: (t: Transaction) => void; onTogglePaid: (t: Transaction) => void; onNew: () => void; compact?: boolean }

export default function TransactionsView({ items, periodLabel, onEdit, onTogglePaid, onNew, compact }: Props) {
  const [tab, setTab] = useState<Tab>('debit')
  const list = items.filter(t => matchTab(t, tab))
  const fixed = list.filter(t => t.is_fixed)
  const variable = list.filter(t => !t.is_fixed)
  const total = (l: Transaction[]) => l.reduce((s, t) => s + Number(t.amount), 0)
  const paid = (l: Transaction[]) => total(l.filter(t => t.is_paid))
  const counts = Object.fromEntries(TABS.map(([k]) => [k, items.filter(t => matchTab(t, k)).length]))
  const paidWord = tab === 'income' ? 'recebidas' : 'pagas'

  const table = (rows: Transaction[], isFixed: boolean) => rows.length === 0
    ? <p className="table-empty">Nenhum lançamento {isFixed ? 'fixo' : 'variável'}.</p>
    : compact ? <div className="tx-cards">{rows.map(t => <div key={t.id} className={`tx-card ${t.is_paid ? '' : 'pending'}`}>
        <label className="tx-check" title={tab === 'income' ? 'Recebido' : 'Pago'}><input type="checkbox" checked={t.is_paid} onChange={() => onTogglePaid(t)} aria-label={tab === 'income' ? 'Recebido' : 'Pago'}/></label>
        <TxRow t={t} onClick={() => onEdit(t)}/>
      </div>)}</div>
    : <div className="table-scroll"><table className="data-table">
      <thead><tr><th title={tab === 'income' ? 'Recebido' : 'Pago'}>{tab === 'income' ? 'Rec.' : 'Pago'}</th><th>{isFixed ? 'Vence' : 'Data'}</th><th>Hora</th><th>Descrição</th><th>Onde</th><th>Categoria</th>{tab !== 'income' && <th>Forma</th>}<th className="num">Valor</th></tr></thead>
      <tbody>{rows.map(t => <tr key={t.id} className={`clickable ${t.is_paid ? '' : 'pending'}`} onClick={() => onEdit(t)}>
        <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={t.is_paid} onChange={() => onTogglePaid(t)} aria-label="Pago"/></td>
        <td>{isFixed ? `dia ${parseLocalDate(t.occurred_on).getDate()}` : fmtDate(t.occurred_on)}</td>
        <td className="muted">{t.occurred_time?.slice(0, 5) ?? '—'}</td>
        <td><span className="desc">{t.description}</span>{t.is_fixed && <span className="tag">fixa</span>}{t.receipt_path && <Camera size={13} className="inline-icon" aria-label="com comprovante"/>}</td>
        <td className="muted">{t.merchant ?? '—'}</td>
        <td><span className="cat-pill">{t.category}</span></td>
        {tab !== 'income' && <td className="muted">{METHOD_LABEL[t.method]}</td>}
        <td className={`num ${t.kind === 'income' ? 'positive' : 'negative'}`}>{money(Number(t.amount))}</td>
      </tr>)}</tbody>
    </table></div>

  const summary = <div className={`summary-cards ${compact ? 'mini' : ''}`}>
      <div className="summary-card"><span>Fixas {paidWord} {fixed.length > 0 && fixed.every(t => t.is_paid) && <CheckCircle2 size={14} className="positive"/>}</span><strong>{money(paid(fixed))}</strong><small>de {money(total(fixed))} previsto</small></div>
      <div className="summary-card"><span>Variáveis</span><strong>{money(total(variable))}</strong><small>{variable.length} lançamento(s)</small></div>
      <div className="summary-card"><span>Total da aba</span><strong>{money(total(list))}</strong><small>{money(total(list) - paid(list))} {tab === 'income' ? 'a receber' : 'a pagar'}</small></div>
    </div>

  return <section className="panel glass">
    <div className="tabs" role="tablist">{TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{compact ? SHORT[k] : label}<span className="count">{counts[k]}</span></button>)}</div>
    <div className="panel-heading spaced"><div><div><h2>{TABS.find(t => t[0] === tab)![1]}</h2><p>{periodLabel} · {list.length} lançamento(s)</p></div></div><button className="button secondary" onClick={onNew}>Adicionar</button></div>
    {compact && summary}
    <h3 className="section-title"><Pin size={14}/> {tab === 'income' ? 'Entradas fixas' : 'Despesas fixas'}</h3>
    {table(fixed, true)}
    <h3 className="section-title">{tab === 'income' ? 'Entradas variáveis' : 'Despesas variáveis'}</h3>
    {table(variable, false)}
    {!compact && summary}
  </section>
}
