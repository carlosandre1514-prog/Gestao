import { memo } from 'react'
import { ArrowDownLeft, ArrowUpRight, Camera, Repeat2 } from 'lucide-react'
import type { Transaction } from '../types'
import { fmtDay, money, settledBy, todayLocal } from '../lib/finance'
import { METHOD_LABEL } from '../lib/categories'

function TxRow({ t, onClick, noDate }: { t: Transaction; onClick: (t: Transaction) => void; /** A lista já mostra o dia num título. */ noDate?: boolean }) {
  const income = t.kind === 'income'
  const when = [!noDate && fmtDay(t.occurred_on), t.occurred_time?.slice(0, 5)].filter(Boolean).join(' ')
  const open = t.card_id || settledBy(t, todayLocal()) ? '' : t.is_paid ? (income ? 'entra sozinho no dia' : 'débito automático') : income ? 'a receber' : 'a pagar'
  return <button className="transaction-row" onClick={() => onClick(t)}>
    <div className={`transaction-symbol ${t.kind}`} aria-hidden="true">{income ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</div>
    <div className="transaction-info">
      <strong>{t.merchant || t.description}{t.installment && <em className="tag">{t.installment.n}/{t.installment.of}</em>}{t.recurrence_id && <Repeat2 size={12} className="inline-icon" aria-label="conta fixa"/>}{(t.receipt_path || t.receipt) && <Camera size={12} className="inline-icon" aria-label="com comprovante"/>}</strong>
      <span>{[t.category, when, !income && METHOD_LABEL[t.method], open].filter(Boolean).join(' · ')}</span>
    </div>
    <strong className={income ? 'positive' : 'negative'}>{income ? '+' : '−'} {money(Number(t.amount))}</strong>
  </button>
}
export default memo(TxRow)
