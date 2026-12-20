import { ArrowDownLeft, ArrowUpRight, Camera } from 'lucide-react'
import type { Transaction } from '../types'
import { fmtDate, money } from '../lib/finance'
import { METHOD_LABEL } from '../lib/categories'

export default function TxRow({ t, onClick }: { t: Transaction; onClick: () => void }) {
  const when = `${fmtDate(t.occurred_on)}${t.occurred_time ? ` · ${t.occurred_time.slice(0, 5)}` : ''}`
  return <button className="transaction-row" onClick={onClick}>
    <div className={`transaction-symbol ${t.kind}`}>{t.kind === 'income' ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</div>
    <div className="transaction-info">
      <strong>{t.merchant || t.description}{t.receipt_path && <Camera size={12} className="inline-icon" aria-label="com comprovante"/>}</strong>
      <span>{t.category} · {when}{t.kind === 'expense' ? ` · ${METHOD_LABEL[t.method]}` : ''}{!t.is_paid ? ' · a pagar' : ''}</span>
    </div>
    <strong className={t.kind === 'income' ? 'positive' : 'negative'}>{t.kind === 'income' ? '+' : '−'} {money(Number(t.amount))}</strong>
  </button>
}
