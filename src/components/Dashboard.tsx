import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Camera, ChartNoAxesCombined, Check, CreditCard, Eye, EyeOff, FileUp, FlaskConical, Gauge, Lightbulb, Plus, Receipt, Store, Tags, Target, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import type { Transaction } from '../types'
import { balanceAt, byCategory, cents, inMonth, inYear, last12Months, money, monthsOfYear, plural, sum, todayLocal, totals, trimStart } from '../lib/finance'
import { buildColorMap, SERIES, withColors } from '../lib/categories'
import { budgetStatus } from '../lib/budgets'
import { dueLabel, upcomingBills } from '../lib/due'
import { monthInsights } from '../lib/insights'
import { useCategories } from '../lib/categoriesContext'
import { useFin } from '../lib/financeContext'
import { useFeedback } from './ui/Feedback'
import BudgetBar from './BudgetBar'
import Donut from './Donut'
import TxRow from './TxRow'

const FlowChart = lazy(() => import('./charts').then(m => ({ default: m.FlowChart })))
const CompareChart = lazy(() => import('./charts').then(m => ({ default: m.CompareChart })))

type Props = {
  /** Lançamentos já filtrados pela busca. */
  items: Transaction[]
  period: string
  mode: 'month' | 'year'
  onNew: () => void
  onReceipt: () => void
  onImport: () => void
  onEdit: (t: Transaction) => void
  onGo: (page: string) => void
  compact?: boolean
}
type Section = 'resumo' | 'fluxo' | 'categorias' | 'locais'
const SECTIONS: { id: Section; label: string }[] = [{ id: 'resumo', label: 'Resumo' }, { id: 'fluxo', label: 'Fluxo' }, { id: 'categorias', label: 'Categorias' }, { id: 'locais', label: 'Locais' }]
const HIDE = 'finora.hideBalance'

function Panel({ icon, title, text, action, className = '', children }: { icon: ReactNode; title: string; text: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return <article className={`panel glass ${className}`}><div className="panel-heading"><div><span className="panel-icon">{icon}</span><div><h2>{title}</h2><p>{text}</p></div></div>{action}</div>{children}</article>
}
const Legend = ({ keys }: { keys: (keyof typeof SERIES)[] }) => <div className="legend-inline">{keys.map(k => <span key={k}><i style={{ background: SERIES[k] }}/>{{ income: 'Receitas', expense: 'Despesas', profit: 'Resultado' }[k]}</span>)}</div>

export default function Dashboard(p: Props) {
  const { profile, items: all, budgets, cards, recurrences, loading, setPaid, payInvoice, startDemo } = useFin()
  const { act } = useFeedback()
  const { custom } = useCategories()
  const [tab, setTab] = useState<Section>('resumo')
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE) === '1')
  const today = todayLocal(), now = today.slice(0, 7), year = Number(p.period.slice(0, 4))
  const isMonth = p.mode === 'month', isNow = isMonth && p.period === now

  const visible = useMemo(() => p.items.filter(x => (isMonth ? inMonth(x, p.period) : inYear(x, year, now))), [p.items, p.period, isMonth, year, now])
  const sums = useMemo(() => totals(visible), [visible])
  // compra no cartão é paga pela fatura: não é uma conta a pagar solta
  const unpaid = useMemo(() => sum(visible.filter(x => x.kind === 'expense' && !x.is_paid && !x.card_id)), [visible])
  const onCard = useMemo(() => sum(visible.filter(x => x.kind === 'expense' && !x.is_paid && x.card_id)), [visible])
  const toReceive = useMemo(() => sum(visible.filter(x => x.kind === 'income' && !x.is_paid)), [visible])
  // o saldo e os avisos não mudam com a busca: valem para o perfil inteiro
  const accountNow = useMemo(() => balanceAt(profile?.opening_balance ?? 0, all, today), [profile?.opening_balance, all, today])
  const dues = useMemo(() => upcomingBills(all, cards, today, 10), [all, cards, today])
  const insights = useMemo(() => (isMonth ? monthInsights(all, p.period, today, recurrences, cards) : []), [all, isMonth, p.period, today, recurrences, cards])
  const limits = useMemo(() => (isMonth ? budgetStatus(budgets, all, p.period) : []), [budgets, all, isMonth, p.period])
  const goal = (profile?.monthly_goal ?? 0) * (isMonth ? 1 : 12)
  const goalPct = goal > 0 ? Math.max(0, (sums.income / goal) * 100) : 0

  const series = useMemo(() => trimStart(isMonth ? last12Months(p.items, p.period) : monthsOfYear(p.items, year, now)), [p.items, p.period, isMonth, year, now])
  const pie = (kind: 'income' | 'expense') => withColors(byCategory(visible, kind), buildColorMap(byCategory(p.items, kind).map(c => c.name), custom.filter(c => c.kind === kind)))
  const expenses = useMemo(() => pie('expense'), [visible, p.items, custom]) // eslint-disable-line react-hooks/exhaustive-deps
  const incomes = useMemo(() => pie('income'), [visible, p.items, custom]) // eslint-disable-line react-hooks/exhaustive-deps
  const merchants = useMemo(() => {
    const m = new Map<string, { value: number; count: number }>()
    for (const x of visible) if (x.kind === 'expense') { const k = (x.merchant || x.description).trim(), cur = m.get(k) ?? { value: 0, count: 0 }; m.set(k, { value: cur.value + cents(x.amount), count: cur.count + 1 }) }
    return [...m.entries()].map(([name, v]) => ({ name, value: v.value / 100, count: v.count })).sort((a, b) => b.value - a.value).slice(0, 6)
  }, [visible])
  const recent = useMemo(() => visible.filter(x => x.occurred_on <= today || p.period > now).slice(0, p.compact ? 5 : 7), [visible, today, now, p.period, p.compact])

  const empty = !loading && all.length === 0
  const when = isMonth ? 'no mês' : 'no ano'
  const on = (s: Section) => !p.compact || tab === s
  const chart = (node: ReactNode) => <div className="chart-wrap">{p.items.length === 0 ? <div className="empty-state"><ChartNoAxesCombined size={30}/><strong>Seu gráfico aparece aqui</strong><span>Adicione receitas e despesas para ver o fluxo.</span></div> : <Suspense fallback={null}>{node}</Suspense>}</div>
  const toggle = () => setHidden(v => { localStorage.setItem(HIDE, v ? '0' : '1'); return !v })

  if (empty) return <section className="onboard glass">
    <div><span className="eyebrow">COMECE AQUI</span><h2>Vamos organizar seu dinheiro</h2><p>Escolha como começar. Os gráficos se montam sozinhos.</p></div>
    <div className="onboard-actions">
      <button className="onboard-card" onClick={p.onReceipt}><Camera/><strong>Foto do comprovante</strong><span>O app lê valor, local, data e hora.</span></button>
      <button className="onboard-card" onClick={p.onImport}><FileUp/><strong>Importar extrato</strong><span>Arquivo CSV ou OFX do banco ou da fatura.</span></button>
      <button className="onboard-card" onClick={p.onNew}><Plus/><strong>Lançar à mão</strong><span>Receita, despesa, conta fixa ou parcelada.</span></button>
    </div>
    <ol className="steps">
      <li><button className="text-button" onClick={() => p.onGo('Configurações')}>Informe quanto tem na conta hoje</button> para o saldo bater com o do banco.</li>
      <li><button className="text-button" onClick={() => p.onGo('Contas')}>Cadastre as contas fixas</button>: aluguel, salário, internet. O app lança todo mês.</li>
      <li><button className="text-button" onClick={() => p.onGo('Cartões')}>Cadastre seu cartão</button> para acompanhar fatura e parcelas.</li>
    </ol>
    <button className="button secondary" onClick={() => void startDemo()}><FlaskConical size={15}/> Ver primeiro com dados de exemplo</button>
  </section>

  return <>
    {p.compact && <nav className="section-tabs" role="tablist" aria-label="Áreas do resumo">{SECTIONS.map(x => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'active' : ''} onClick={() => { setTab(x.id); window.scrollTo({ top: 0 }) }}>{x.label}</button>)}</nav>}

    {on('resumo') && <section className="stats-grid five">
      <article className="stat-card balance-card glass"><div className="stat-icon purple"><Wallet/></div><div className="stat-content"><span>Saldo em conta agora</span><strong className={!hidden && accountNow < 0 ? 'negative' : ''}>{hidden ? '••••••' : money(accountNow)}</strong><small className="muted">Saldo inicial + o que já foi pago e recebido</small></div><button className="visibility icon-button" onClick={toggle} aria-label={hidden ? 'Mostrar saldo' : 'Ocultar saldo'}>{hidden ? <EyeOff size={16}/> : <Eye size={16}/>}</button></article>
      <article className="stat-card glass"><div className="stat-icon income"><ArrowDownLeft/></div><div className="stat-content"><span>Receitas</span><strong>{money(sums.income)}</strong><small className="muted">{toReceive > 0 ? `${money(toReceive)} a receber` : `Entradas ${when}`}</small></div></article>
      <article className="stat-card glass"><div className="stat-icon expense"><ArrowUpRight/></div><div className="stat-content"><span>Despesas</span><strong>{money(sums.expense)}</strong><small className={unpaid ? 'warn' : 'muted'}>{[unpaid > 0 && `${money(unpaid)} a pagar`, onCard > 0 && `${money(onCard)} no cartão`].filter(Boolean).join(' · ') || (sums.expense ? 'Tudo pago' : `Saídas ${when}`)}</small></div></article>
      <article className="stat-card glass"><div className="stat-icon profit">{sums.balance < 0 ? <TrendingDown/> : <TrendingUp/>}</div><div className="stat-content"><span>Resultado {isMonth ? 'do mês' : 'do ano'}</span><strong className={sums.balance < 0 ? 'negative' : ''}>{money(sums.balance)}</strong><small className={sums.balance < 0 ? 'negative' : 'positive'}>{sums.balance < 0 ? 'Saiu mais do que entrou' : sums.balance > 0 ? 'Sobrou dinheiro' : 'Empatou'}</small></div></article>
      <article className="stat-card glass goal-card"><div className="stat-icon goal"><Target/></div><div className="stat-content"><span>Meta de receita</span>{goal ? <><strong>{money(goal)}</strong><div className="progress" role="progressbar" aria-label="Meta de receita" aria-valuenow={Math.round(Math.min(goalPct, 100))} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(goalPct, 100)}%` }}/></div><small className="muted">{goalPct.toFixed(0)}% alcançado</small></> : <button className="text-button left" onClick={() => p.onGo('Configurações')}>Definir meta</button>}</div></article>
    </section>}

    {on('resumo') && isMonth && (dues.length > 0 || insights.length > 0 || limits.length > 0) && <section className="focus-grid">
      {isNow && dues.length > 0 && <Panel icon={<CalendarClock size={19}/>} title="Vencimentos" text={`${plural(dues.length, 'conta', 'contas')} · ${money(sum(dues))}`} action={<button className="text-button" onClick={() => p.onGo('Contas')}>Ver todas</button>}>
        <ul className="due-list">{dues.slice(0, 3).map(d => <li key={d.key} className={d.days < 0 ? 'late' : d.days <= 3 ? 'soon' : ''}>
          <button className="due-main" onClick={() => (d.tx ? p.onEdit(d.tx) : p.onGo('Cartões'))}><span className="due-icon" aria-hidden="true">{d.card ? <CreditCard size={16}/> : <CalendarClock size={16}/>}</span><span className="due-text"><strong>{d.title}</strong><small>{dueLabel(d.days)}</small></span><b>{money(d.amount)}</b></button>
          <button className="icon-button" onClick={() => void act(`${d.title}: marcada como paga.`, d.tx ? setPaid(d.tx, true) : payInvoice(d.card!, d.invoice!.month))} aria-label={`Marcar ${d.title} como paga`}><Check size={16}/></button>
        </li>)}</ul>
      </Panel>}
      {insights.length > 0 && <Panel icon={<Lightbulb size={19}/>} title="Análise do mês" text="Feita no seu aparelho, com os seus lançamentos">
        <ul className="insight-list">{insights.slice(0, p.compact ? 3 : 4).map(i => <li key={i.id} className={i.tone}><strong>{i.title}</strong><span>{i.text}</span></li>)}</ul>
      </Panel>}
      {limits.length > 0 && <Panel icon={<Gauge size={19}/>} title="Limites do mês" text="Por categoria" action={<button className="text-button" onClick={() => p.onGo('Metas')}>Ver todos</button>}>
        <div className="budget-list">{limits.slice(0, 4).map(b => <BudgetBar key={b.budget.id} b={b}/>)}</div>
      </Panel>}
    </section>}

    {(on('fluxo') || on('categorias')) && <section className="content-grid">
      {on('fluxo') && <Panel className="chart-panel" icon={<ChartNoAxesCombined size={19}/>} title="Receitas e despesas" text={isMonth ? `Últimos ${series.length} meses` : `Meses de ${year}`} action={<Legend keys={['income', 'expense']}/>}>{chart(<FlowChart data={series} narrow={p.compact}/>)}</Panel>}
      {on('categorias') && <Panel className="category-panel" icon={<Tags size={19}/>} title="Despesas por categoria" text={`Distribuição ${when}`}><Donut data={expenses} emptyText="Sem despesas no período."/></Panel>}
    </section>}
    {(on('fluxo') || on('categorias')) && <section className="content-grid">
      {on('fluxo') && <Panel className="chart-panel" icon={<ChartNoAxesCombined size={19}/>} title="Mês a mês" text="O que entrou, o que saiu e o resultado" action={<Legend keys={['income', 'expense', 'profit']}/>}>{chart(<CompareChart data={series.slice(isMonth ? -6 : 0)} narrow={p.compact}/>)}</Panel>}
      {on('categorias') && <Panel className="category-panel" icon={<Tags size={19}/>} title="Receitas por categoria" text={`De onde veio o dinheiro ${when}`}><Donut data={incomes} emptyText="Sem receitas no período."/></Panel>}
    </section>}

    {(on('resumo') || on('locais')) && <section className="bottom-grid two">
      {on('resumo') && <Panel className="transactions-panel" icon={<Receipt size={19}/>} title="Últimas movimentações" text="Toque para abrir" action={<button className="text-button" onClick={() => p.onGo('Movimentações')}>Ver todas</button>}>
        {recent.length === 0 ? <div className="empty-state compact"><Wallet size={26}/><strong>Nada neste período</strong><button className="button secondary" onClick={p.onReceipt}><Camera size={15}/> Enviar comprovante</button></div> : <div className="transaction-list">{recent.map(t => <TxRow key={t.id} t={t} onClick={p.onEdit}/>)}</div>}
      </Panel>}
      {on('locais') && <Panel icon={<Store size={19}/>} title="Onde você mais gasta" text={`Estabelecimentos ${when}`}>
        {merchants.length === 0 ? <div className="empty-state compact"><Store size={26}/><span>Os locais aparecem aqui conforme você lança despesas.</span></div> :
          <div className="merchant-list">{merchants.map(m => <div className="merchant-row" key={m.name}><div><strong>{m.name}</strong><span>{money(m.value)} · {m.count}x</span></div><div className="bar"><i style={{ width: `${(m.value / merchants[0].value) * 100}%` }}/></div></div>)}</div>}
      </Panel>}
    </section>}
  </>
}
