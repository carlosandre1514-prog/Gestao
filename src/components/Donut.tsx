import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { money, shortMoney } from '../lib/finance'

type Slice = { name: string; value: number; pct: number; color: string }

/** Rosca com legenda lateral (nome, valor, %) — a identidade nunca depende só da cor. */
export default function Donut({ data, emptyText }: { data: Slice[]; emptyText: string }) {
  if (!data.length) return <div className="category-empty"><div className="empty-ring"><span>—</span></div><span>{emptyText}</span></div>
  const total = data.reduce((s, d) => s + d.value, 0)
  return <div className="donut-wrap">
    <div className="donut-chart">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="92%" paddingAngle={data.length > 1 ? 1.5 : 0} stroke="#151020" strokeWidth={2} isAnimationActive={false}>
            {data.map(d => <Cell key={d.name} fill={d.color}/>)}
          </Pie>
          <Tooltip contentStyle={{ background: '#171321', border: '1px solid #49316D', borderRadius: 10, color: '#fff', fontSize: 12 }} itemStyle={{ color: '#f5f0ff' }} formatter={(v, n) => [`${money(Number(v))} (${((Number(v) / total) * 100).toFixed(0)}%)`, n]}/>
        </PieChart>
      </ResponsiveContainer>
      <div className="donut-center"><span>Total</span><strong title={money(total)}>{shortMoney(total)}</strong></div>
    </div>
    <ul className="legend-list">{data.map(d => <li key={d.name}><i style={{ background: d.color }}/><span>{d.name}</span><b>{money(d.value)}</b><em>{d.pct.toFixed(0)}%</em></li>)}</ul>
  </div>
}
