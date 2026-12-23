import { lazy, Suspense } from 'react'
import { money, shortMoney } from '../lib/finance'
import type { Slice } from './charts'

const DonutChart = lazy(() => import('./charts').then(m => ({ default: m.DonutChart })))

/** Rosca com legenda lateral (nome, valor, %) — a identidade nunca depende só da cor. */
export default function Donut({ data, emptyText }: { data: Slice[]; emptyText: string }) {
  if (!data.length) return <div className="category-empty"><div className="empty-ring"/><span>{emptyText}</span></div>
  const total = data.reduce((s, d) => s + d.value, 0)
  return <div className="donut-wrap">
    <div className="donut-chart" aria-hidden="true">
      <Suspense fallback={null}><DonutChart data={data}/></Suspense>
      <div className="donut-center"><span>Total</span><strong title={money(total)}>{shortMoney(total)}</strong></div>
    </div>
    <ul className="legend-list">{data.map(d => <li key={d.name}><i style={{ background: d.color }}/><span>{d.name}</span><b>{money(d.value)}</b><em>{d.pct.toFixed(0)}%</em></li>)}</ul>
  </div>
}
