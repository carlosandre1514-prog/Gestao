import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money, shortMoney } from '../lib/finance'
import { SERIES } from '../lib/categories'

/* Gráficos num pedaço separado do app: só baixam quando a pessoa abre uma tela que usa. */
export type MonthPoint = { key: string; month: string; income: number; expense: number; profit: number }
export type Slice = { name: string; value: number; pct: number; color: string }

const tooltipStyle = { background: '#171321', border: '1px solid #49316D', borderRadius: 10, color: '#fff', fontSize: 13 }
const axis = { stroke: '#a69bb8', tickLine: false, axisLine: false, fontSize: 12 } as const
const dot = { r: 4, stroke: '#151020', strokeWidth: 2 }
/** Meses em intervalos iguais, sempre com o último; o ano só aparece no primeiro e em janeiro. */
function months(data: MonthPoint[], narrow?: boolean) {
  const step = narrow && data.length > 7 ? 2 : 1
  const ticks = data.filter((_, i) => (data.length - 1 - i) % step === 0).map(d => d.month)
  return { ...axis, ticks, interval: 0, tickFormatter: (v: string) => (v === ticks[0] || v.startsWith('jan') ? v : v.slice(0, 3)) } as const
}

export function FlowChart({ data, narrow }: { data: MonthPoint[]; narrow?: boolean }) {
  return <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
    <defs>{(['income', 'expense'] as const).map(k => <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES[k]} stopOpacity={0.25}/><stop offset="100%" stopColor={SERIES[k]} stopOpacity={0}/></linearGradient>)}</defs>
    <CartesianGrid stroke="#292334" strokeDasharray="3 5" vertical={false}/>
    <XAxis dataKey="month" {...months(data, narrow)}/><YAxis {...axis} width={66} tickFormatter={v => shortMoney(Number(v))}/>
    <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: '#6b5a87', strokeDasharray: '3 3' }} formatter={v => money(Number(v))}/>
    <Area isAnimationActive={false} type="monotone" dataKey="income" name="Receitas" stroke={SERIES.income} strokeWidth={2} fill="url(#g-income)" dot={false} activeDot={dot}/>
    <Area isAnimationActive={false} type="monotone" dataKey="expense" name="Despesas" stroke={SERIES.expense} strokeWidth={2} fill="url(#g-expense)" dot={false} activeDot={dot}/>
  </AreaChart></ResponsiveContainer>
}

export function CompareChart({ data, narrow }: { data: MonthPoint[]; narrow?: boolean }) {
  return <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
    <CartesianGrid stroke="#292334" strokeDasharray="3 5" vertical={false}/>
    <XAxis dataKey="month" {...months(data, narrow)}/><YAxis {...axis} width={66} tickFormatter={v => shortMoney(Number(v))}/>
    <ReferenceLine y={0} stroke="#4a4058"/>
    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(155,77,255,.08)' }} formatter={v => money(Number(v))}/>
    {([['income', 'Receitas'], ['expense', 'Despesas'], ['profit', 'Resultado']] as const).map(([k, name]) => <Bar key={k} isAnimationActive={false} dataKey={k} name={name} fill={SERIES[k]} radius={[4, 4, 0, 0]} maxBarSize={18}/>)}
  </BarChart></ResponsiveContainer>
}

export function DonutChart({ data }: { data: Slice[] }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  return <ResponsiveContainer width="100%" height="100%"><PieChart accessibilityLayer={false}>
    <Pie rootTabIndex={-1} data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="92%" paddingAngle={data.length > 1 ? 1.5 : 0} stroke="#151020" strokeWidth={2} isAnimationActive={false}>{data.map(d => <Cell key={d.name} fill={d.color}/>)}</Pie>
    <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#f5f0ff' }} formatter={(v, n) => [`${money(Number(v))} (${((Number(v) / total) * 100).toFixed(0)}%)`, n]}/>
  </PieChart></ResponsiveContainer>
}
