import { useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDownLeft, ArrowUpRight, Camera, ChartNoAxesCombined, FileUp, Plus, Receipt, Store, Tags, Target, TrendingUp, Wallet } from 'lucide-react'
import type { FinanceProfile, Transaction } from '../types'
import { byCategory, fmtDate, inMonth, inYear, last12Months, money, monthsOfYear, shortMoney, todayLocal, totals } from '../lib/finance'
import { buildColorMap, SERIES, withColors } from '../lib/categories'
import Donut from './Donut'
import { useCategories } from '../lib/categoriesContext'
import TxRow from './TxRow'

type Props = {
  items: Transaction[]
  profile: FinanceProfile | null
  period: string
  mode: 'month' | 'year'
  loading: boolean
  showBalance: boolean
  onToggleBalance: () => void
  onNew: () => void
  onReceipt: () => void
  onImport: () => void
  onEdit: (t: Transaction) => void
  onGo: (page: string) => void
  compact?: boolean
}

export type DashSection = 'resumo' | 'fluxo' | 'categorias' | 'locais'
const SECTIONS: { id: DashSection; label: string }[] = [
  { id: 'resumo', label: 'Resumo' }, { id: 'fluxo', label: 'Fluxo' }, { id: 'categorias', label: 'Categorias' }, { id: 'locais', label: 'Locais' },
]

const tooltipStyle = { background: '#171321', border: '1px solid #49316D', borderRadius: 10, color: '#fff', fontSize: 12 }
const axis = { stroke: '#8B849B', tickLine: false, axisLine: false, fontSize: 11 } as const

export default function Dashboard(p: Props) {
  const year = Number(p.period.slice(0, 4))
  const visible = useMemo(() => p.items.filter(x => (p.mode === 'month' ? inMonth(x, p.period) : inYear(x, year))), [p.items, p.period, p.mode, year])
  const sums = totals(visible)
  const unpaid = visible.filter(x => x.kind === 'expense' && !x.is_paid).reduce((s, x) => s + Number(x.amount), 0)
  const today = todayLocal()
  const accountNow = (p.profile?.opening_balance ?? 0) + totals(p.items.filter(x => x.is_paid && x.occurred_on <= today)).balance
  const goal = (p.profile?.monthly_goal ?? 0) * (p.mode === 'year' ? 12 : 1)
  const goalPct = goal > 0 ? Math.max(0, (sums.income / goal) * 100) : 0

  const series = p.mode === 'month' ? last12Months(p.items, p.period) : monthsOfYear(p.items, year)
  const { custom } = useCategories()
  const expColors = useMemo(() => buildColorMap(byCategory(p.items, 'expense').map(c => c.name), custom.filter(c => c.kind === 'expense')), [p.items, custom])
  const incColors = useMemo(() => buildColorMap(byCategory(p.items, 'income').map(c => c.name), custom.filter(c => c.kind === 'income')), [p.items, custom])
  const expenses = withColors(byCategory(visible, 'expense'), expColors)
  const incomes = withColors(byCategory(visible, 'income'), incColors)

  const merchants = useMemo(() => {
    const m = new Map<string, { value: number; count: number }>()
    for (const x of visible) if (x.kind === 'expense') {
      const k = (x.merchant || x.description).trim()
      const cur = m.get(k) ?? { value: 0, count: 0 }
      m.set(k, { value: cur.value + Number(x.amount), count: cur.count + 1 })
    }
    return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value).slice(0, 6)
  }, [visible])
  const maxMerchant = merchants[0]?.value ?? 1
  const recent = visible.slice(0, 7)
  const empty = !p.loading && p.items.length === 0
  const periodText = p.mode === 'month' ? 'no mês' : 'no ano'
  const [tab, setTab] = useState<DashSection>('resumo')
  const on = (s: DashSection) => !p.compact || tab === s

  return <>
    {p.compact && <nav className="section-tabs" role="tablist" aria-label="Áreas do dashboard">{SECTIONS.map(x => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'active' : ''} onClick={() => { setTab(x.id); window.scrollTo({ top: 0 }) }}>{x.label}</button>)}</nav>}

    {on('resumo') && empty && <section className="onboard glass">
      <div><span className="eyebrow">COMECE AQUI</span><h2>Seu dashboard ainda está vazio</h2><p>Escolha como quer registrar seus gastos — os gráficos se montam sozinhos.</p></div>
      <div className="onboard-actions">
        <button className="onboard-card" onClick={p.onReceipt}><Camera/><strong>Foto do comprovante</strong><span>Tire a foto e o sistema lê valor, local, data e hora.</span></button>
        <button className="onboard-card" onClick={p.onImport}><FileUp/><strong>Importar extrato</strong><span>CSV ou OFX do seu banco ou fatura do cartão.</span></button>
        <button className="onboard-card" onClick={p.onNew}><Plus/><strong>Lançamento manual</strong><span>Receitas e despesas, fixas ou variáveis.</span></button>
      </div>
    </section>}

    {on('resumo') && <section className="stats-grid five">
      <article className="stat-card balance-card glass"><div className="stat-icon purple"><Wallet/></div><div className="stat-content"><span>Saldo em conta agora</span><strong>{p.showBalance ? money(accountNow) : '••••••'}</strong><small className="muted">Saldo inicial + lançamentos pagos</small></div><button className="visibility" onClick={p.onToggleBalance}>{p.showBalance ? 'Ocultar' : 'Mostrar'}</button></article>
      <article className="stat-card glass"><div className="stat-icon income"><ArrowDownLeft/></div><div className="stat-content"><span>Receitas</span><strong>{money(sums.income)}</strong><small className="muted">Entradas {periodText}</small></div></article>
      <article className="stat-card glass"><div className="stat-icon expense"><ArrowUpRight/></div><div className="stat-content"><span>Despesas</span><strong>{money(sums.expense)}</strong><small className={unpaid ? 'warn' : 'muted'}>{unpaid ? `${money(unpaid)} a pagar` : 'Tudo pago'}</small></div></article>
      <article className="stat-card glass"><div className="stat-icon profit"><TrendingUp/></div><div className="stat-content"><span>Lucro</span><strong className={sums.balance < 0 ? 'negative' : ''}>{money(sums.balance)}</strong><small className={sums.balance < 0 ? 'negative' : 'positive'}>{sums.balance < 0 ? 'Resultado negativo' : 'Resultado positivo'}</small></div></article>
      <article className="stat-card glass goal-card"><div className="stat-icon goal"><Target/></div><div className="stat-content"><span>Meta de receita {p.mode === 'month' ? 'do mês' : 'do ano'}</span><strong>{goal ? money(goal) : '—'}</strong>{goal ? <><div className="progress" role="progressbar" aria-valuenow={Math.round(goalPct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(goalPct, 100)}%` }}/></div><small className="muted">{goalPct.toFixed(0)}% da meta</small></> : <button className="text-button left" onClick={() => p.onGo('Configurações')}>Definir meta</button>}</div></article>
    </section>}

    {(on('fluxo') || on('categorias')) && <section className="content-grid">
      {on('fluxo') && <article className="panel glass chart-panel">
        <div className="panel-heading"><div><span className="panel-icon"><ChartNoAxesCombined size={19}/></span><div><h2>Receitas × Despesas</h2><p>{p.mode === 'month' ? 'Últimos 12 meses' : `Meses de ${year}`}</p></div></div><div className="legend-inline"><span><i style={{ background: SERIES.income }}/>Receitas</span><span><i style={{ background: SERIES.expense }}/>Despesas</span></div></div>
        <div className="chart-wrap">{p.items.length === 0 ? <div className="empty-state"><ChartNoAxesCombined size={30}/><strong>Seu gráfico aparecerá aqui</strong><span>Adicione receitas e despesas para visualizar seu fluxo.</span></div> :
          <ResponsiveContainer width="100%" height="100%"><AreaChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
            <defs><linearGradient id="gInc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES.income} stopOpacity={0.28}/><stop offset="100%" stopColor={SERIES.income} stopOpacity={0}/></linearGradient><linearGradient id="gExp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES.expense} stopOpacity={0.22}/><stop offset="100%" stopColor={SERIES.expense} stopOpacity={0}/></linearGradient></defs>
            <CartesianGrid stroke="#292334" strokeDasharray="3 5" vertical={false}/>
            <XAxis dataKey="month" {...axis}/><YAxis {...axis} width={62} tickFormatter={v => shortMoney(Number(v))}/>
            <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: '#6b5a87', strokeDasharray: '3 3' }} formatter={v => money(Number(v))}/>
            <Area type="monotone" dataKey="income" name="Receitas" stroke={SERIES.income} strokeWidth={2} fill="url(#gInc)" dot={false} activeDot={{ r: 4, stroke: '#151020', strokeWidth: 2 }}/>
            <Area type="monotone" dataKey="expense" name="Despesas" stroke={SERIES.expense} strokeWidth={2} fill="url(#gExp)" dot={false} activeDot={{ r: 4, stroke: '#151020', strokeWidth: 2 }}/>
          </AreaChart></ResponsiveContainer>}</div>
      </article>}
      {on('categorias') && <article className="panel glass category-panel"><div className="panel-heading"><div><span className="panel-icon"><Tags size={19}/></span><div><h2>Despesas por categoria</h2><p>Distribuição {periodText}</p></div></div></div><Donut data={expenses} emptyText="Sem despesas no período."/></article>}
    </section>}

    {(on('fluxo') || on('categorias')) && <section className="content-grid">
      {on('fluxo') && <article className="panel glass chart-panel">
        <div className="panel-heading"><div><span className="panel-icon"><ChartNoAxesCombined size={19}/></span><div><h2>Comparativo mensal</h2><p>Receitas, despesas e lucro</p></div></div><div className="legend-inline"><span><i style={{ background: SERIES.income }}/>Receitas</span><span><i style={{ background: SERIES.expense }}/>Despesas</span><span><i style={{ background: SERIES.profit }}/>Lucro</span></div></div>
        <div className="chart-wrap">{p.items.length === 0 ? <div className="empty-state"><span>Sem dados ainda.</span></div> :
          <ResponsiveContainer width="100%" height="100%"><BarChart data={series.slice(p.mode === 'month' ? -6 : 0)} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid stroke="#292334" strokeDasharray="3 5" vertical={false}/>
            <XAxis dataKey="month" {...axis}/><YAxis {...axis} width={62} tickFormatter={v => shortMoney(Number(v))}/>
            <ReferenceLine y={0} stroke="#4a4058"/>
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(155,77,255,.08)' }} formatter={v => money(Number(v))}/>
            <Bar dataKey="income" name="Receitas" fill={SERIES.income} radius={[4, 4, 0, 0]} maxBarSize={18}/>
            <Bar dataKey="expense" name="Despesas" fill={SERIES.expense} radius={[4, 4, 0, 0]} maxBarSize={18}/>
            <Bar dataKey="profit" name="Lucro" fill={SERIES.profit} radius={[4, 4, 0, 0]} maxBarSize={18}/>
          </BarChart></ResponsiveContainer>}</div>
      </article>}
      {on('categorias') && <article className="panel glass category-panel"><div className="panel-heading"><div><span className="panel-icon"><Tags size={19}/></span><div><h2>Entradas por categoria</h2><p>Origem das receitas {periodText}</p></div></div></div><Donut data={incomes} emptyText="Sem receitas no período."/></article>}
    </section>}

    {(on('resumo') || on('locais')) && <section className="bottom-grid">
      {on('resumo') && <article className="panel glass transactions-panel"><div className="panel-heading"><div><span className="panel-icon"><Receipt size={19}/></span><div><h2>Últimas movimentações</h2><p>Toque para editar</p></div></div><button className="text-button" onClick={() => p.onGo('Movimentações')}>Ver todas</button></div>
        {recent.length === 0 ? <div className="empty-state compact"><Wallet size={26}/><strong>Nada neste período</strong><button className="button secondary" onClick={p.onReceipt}><Camera size={15}/> Enviar comprovante</button></div> : <div className="transaction-list">{recent.map(t => <TxRow key={t.id} t={t} onClick={() => p.onEdit(t)}/>)}</div>}
      </article>}
      {on('locais') && <article className="panel glass"><div className="panel-heading"><div><span className="panel-icon"><Store size={19}/></span><div><h2>Onde você mais gasta</h2><p>Estabelecimentos {periodText}</p></div></div></div>
        {merchants.length === 0 ? <div className="empty-state compact"><Store size={26}/><span>Os locais aparecem aqui conforme você envia comprovantes.</span></div> :
          <div className="merchant-list">{merchants.map(m => <div className="merchant-row" key={m.name}><div><strong>{m.name}</strong><span>{money(m.value)} · {m.count}x</span></div><div className="bar"><i style={{ width: `${(m.value / maxMerchant) * 100}%` }}/></div></div>)}</div>}
      </article>}
      {!p.compact && <article className="panel glass quick-panel"><div className="panel-heading"><div><span className="panel-icon"><Plus size={19}/></span><div><h2>Acesso rápido</h2><p>Registrar em segundos</p></div></div></div>
        <div className="quick-grid"><button onClick={p.onReceipt}><span><Camera/></span>Foto do comprovante</button><button onClick={p.onImport}><span><FileUp/></span>Importar extrato</button><button onClick={p.onNew}><span><Plus/></span>Receita / despesa</button><button onClick={() => p.onGo('Relatórios')}><span><ChartNoAxesCombined/></span>PDF do mês</button></div>
        {recent[0] && <p className="last-update">Último lançamento: {fmtDate(recent[0].occurred_on)}</p>}
      </article>}
    </section>}
  </>
}
