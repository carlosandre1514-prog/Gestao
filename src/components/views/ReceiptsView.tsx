import { useEffect, useMemo, useState } from 'react'
import { Camera } from 'lucide-react'
import type { Transaction } from '../../types'
import { fmtDate, money, plural, sum } from '../../lib/finance'
import { receiptUrl } from '../../lib/db'
import DigitalReceiptView from '../receipt/DigitalReceiptView'

const PAGE = 24

export default function ReceiptsView({ items, onEdit, onReceipt }: { items: Transaction[]; onEdit: (t: Transaction) => void; onReceipt: () => void }) {
  const list = useMemo(() => items.filter(t => t.receipt || t.receipt_path), [items])
  const [limit, setLimit] = useState(PAGE)
  const shown = list.slice(0, limit)
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    const photos = shown.filter(t => !t.receipt && t.receipt_path)
    void Promise.all(photos.map(async t => [t.id, await receiptUrl(t.receipt_path!)] as const)).then(pairs => {
      if (alive) setUrls(Object.fromEntries(pairs.filter(([, u]) => u)) as Record<string, string>)
    })
    return () => { alive = false }
  }, [shown.map(t => t.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  return <section className="panel glass">
    <div className="panel-heading spaced"><div><div><h2>Histórico de comprovantes</h2><p>{plural(list.length, 'comprovante', 'comprovantes')} · {money(sum(list))} no período</p></div></div><button className="button primary" onClick={onReceipt}><Camera size={16}/> <span>Enviar<span className="col-wide"> comprovante</span></span></button></div>
    {list.length === 0 ? <div className="empty-state compact"><Camera size={28}/><strong>Nenhum comprovante neste período</strong><span>Tire foto da nota fiscal ou do comprovante: o app lê cada informação e monta um comprovante digital que fica guardado aqui.</span></div> :
      <div className="receipt-shelf">{shown.map(t => <button key={t.id} className="shelf-item" onClick={() => onEdit(t)} aria-label={`Abrir comprovante de ${t.merchant ?? t.description}, ${money(t.amount)}`}>
        {t.receipt ? <DigitalReceiptView r={t.receipt} compact/> : <div className="receipt-img">{urls[t.id] ? <img src={urls[t.id]} alt="" loading="lazy"/> : <Camera/>}</div>}
        <div className="receipt-meta"><strong>{t.merchant || t.description}</strong><span>{fmtDate(t.occurred_on)}{t.occurred_time ? ` · ${t.occurred_time.slice(0, 5)}` : ''} · {t.category}</span><b className="negative">{money(Number(t.amount))}</b></div>
      </button>)}</div>}
    {list.length > limit && <button className="button secondary big" onClick={() => setLimit(n => n + PAGE)}>Mostrar mais ({list.length - limit})</button>}
  </section>
}
