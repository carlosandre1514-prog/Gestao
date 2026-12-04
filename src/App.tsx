import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  LayoutDashboard, ArrowLeftRight, Wallet, CreditCard, Tags, PiggyBank, Target, ChartNoAxesCombined,
  Settings, Bell, Search, Plus, ArrowDownLeft, ArrowUpRight, Crown, Menu, X, CircleAlert, RefreshCw, LogOut
} from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { currentMonthLocal, expensesByCategory, money, monthlySeries, totals } from './lib/finance'
import type { Transaction } from './types'
import TransactionModal from './components/TransactionModal'
import Auth from './components/Auth'

const nav = [
  ['Dashboard', LayoutDashboard], ['Movimentações', ArrowLeftRight], ['Contas', Wallet],
  ['Cartões', CreditCard], ['Categorias', Tags], ['Orçamentos', PiggyBank],
  ['Metas', Target], ['Relatórios', ChartNoAxesCombined], ['Configurações', Settings],
] as const

export default function App() {
  const [items, setItems] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(false)
  const [active, setActive] = useState('Dashboard')
  const [month, setMonth] = useState(currentMonthLocal())
  const [search, setSearch] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [showBalance, setShowBalance] = useState(true)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [authReady, setAuthReady] = useState(!supabase)
  const [recovery, setRecovery] = useState(false)

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => { setUserEmail(data.session?.user.email ?? null); setAuthReady(true) })
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setUserEmail(session?.user.email ?? null)
      setAuthReady(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const load = useCallback(async () => {
    if (!supabase) { setLoading(false); return }
    setLoading(true); setError('')
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) { setItems([]); setLoading(false); return }
    const { data, error: queryError } = await supabase.from('transactions').select('*').order('occurred_on', { ascending: false }).order('created_at', { ascending: false })
    if (queryError) setError(queryError.message)
    else setItems((data ?? []) as Transaction[])
    setLoading(false)
  }, [])

  useEffect(() => { if (authReady) void load() }, [load, authReady, userEmail])

  const visibleItems = useMemo(() => {
    const [year, m] = month.split('-').map(Number)
    return items.filter(x => {
      const d = new Date(`${x.occurred_on}T12:00:00`)
      const inMonth = d.getFullYear() === year && d.getMonth() + 1 === m
      const matches = `${x.description} ${x.category}`.toLowerCase().includes(search.toLowerCase())
      return inMonth && matches
    })
  }, [items, month, search])
  const sums = totals(visibleItems)
  const chart = monthlySeries(items, Number(month.slice(0, 4)))
  const recent = visibleItems.slice(0, 6)
  const categories = expensesByCategory(visibleItems)

  async function saveTransaction(data: { kind: 'income' | 'expense'; description: string; amount: number; category: string; occurred_on: string }) {
    if (!supabase) throw new Error('Configure o Supabase antes de cadastrar movimentações.')
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) throw new Error('É necessário entrar em uma conta para salvar.')
    const { error: insertError } = await supabase.from('transactions').insert({ ...data, user_id: auth.user.id })
    if (insertError) throw insertError
    await load()
  }

  const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00`))
  const configMissing = !isSupabaseConfigured
  const signOut = () => { void supabase?.auth.signOut(); setItems([]) }

  if (supabase && !authReady) return <div className="auth-screen"><div className="empty-state">Carregando...</div></div>
  if (supabase && (!userEmail || recovery)) return <Auth recovery={recovery} onRecovered={() => setRecovery(false)} />

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
      <div className="brand"><div className="brand-mark"><ChartNoAxesCombined size={27}/></div><div><strong>FINORA</strong><span>Gestão Financeira</span></div><button className="mobile-close icon-button" onClick={() => setMobileNav(false)}><X/></button></div>
      <nav>{nav.map(([label, Icon]) => <button key={label} className={`nav-item ${active === label ? 'selected' : ''}`} onClick={() => { setActive(label); setMobileNav(false) }}><Icon size={18}/><span>{label}</span></button>)}</nav>
      <div className="upgrade-card"><Crown size={25}/><strong>Finora Pro</strong><p>Mais controle e recursos para sua organização financeira.</p><button className="button primary" onClick={() => setActive('Planos')}>Conhecer planos</button></div>
      <div className="sidebar-foot">Finora • versão inicial</div>
    </aside>
    {mobileNav && <div className="nav-scrim" onClick={() => setMobileNav(false)} />}
    <main className="main">
      <header className="topbar"><button className="mobile-menu icon-button" onClick={() => setMobileNav(true)}><Menu/></button><div className="search-box"><Search size={18}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por movimentações, categorias..." /></div><div className="top-actions"><button className="icon-button notification" aria-label="Notificações"><Bell size={19}/></button><div className="profile"><div className="avatar">{(userEmail ?? 'F')[0].toUpperCase()}</div><div><strong>{userEmail ?? 'Minha conta'}</strong><span><i/> Área financeira</span></div>{userEmail && <button className="icon-button" aria-label="Sair" title="Sair" onClick={signOut}><LogOut size={17}/></button>}</div></div></header>

      <section className="welcome-row"><div><span className="eyebrow">VISÃO GERAL</span><h1>{active === 'Dashboard' ? 'Seu financeiro, em um só lugar.' : active}</h1><p>Acompanhe suas finanças com clareza e controle.</p></div><div className="toolbar"><label className="month-picker"><span>Período</span><input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label><button className="button primary add-button" onClick={() => setModal(true)}><Plus size={17}/> Novo lançamento</button></div></section>

      {configMissing && <div className="notice"><CircleAlert size={18}/><div><strong>Conecte seu Supabase para começar.</strong><span>Configure as variáveis do arquivo .env conforme o README. Nenhum dado fictício será exibido.</span></div></div>}
      {!configMissing && !loading && !error && <div className="notice neutral"><CircleAlert size={18}/><div><strong>Dados da sua conta</strong><span>O dashboard só mostra lançamentos salvos no seu usuário.</span></div></div>}
      {error && <div className="notice error"><CircleAlert size={18}/><div><strong>Não foi possível carregar os dados.</strong><span>{error}</span></div><button className="icon-button" onClick={() => void load()}><RefreshCw size={17}/></button></div>}

      {active === 'Dashboard' ? <>
      <section className="stats-grid">
        <article className="stat-card balance-card glass"><div className="stat-icon purple"><Wallet/></div><div className="stat-content"><span>Saldo do período</span><strong>{showBalance ? money(sums.balance) : '••••••••'}</strong><small className="muted">Receitas menos despesas</small></div><button className="visibility" onClick={() => setShowBalance(v => !v)}>{showBalance ? 'Ocultar' : 'Mostrar'}</button></article>
        <article className="stat-card glass"><div className="stat-icon income"><ArrowDownLeft/></div><div className="stat-content"><span>Receitas</span><strong>{money(sums.income)}</strong><small className="positive">Entradas no período</small></div></article>
        <article className="stat-card glass"><div className="stat-icon expense"><ArrowUpRight/></div><div className="stat-content"><span>Despesas</span><strong>{money(sums.expense)}</strong><small className="negative">Saídas no período</small></div></article>
      </section>

      <section className="content-grid">
        <article className="panel glass chart-panel"><div className="panel-heading"><div><span className="panel-icon"><ChartNoAxesCombined size={19}/></span><div><h2>Fluxo financeiro</h2><p>Receitas e despesas por mês • {monthLabel}</p></div></div><span className="live-tag">Dados reais</span></div>
          <div className="chart-wrap">{loading ? <div className="empty-state">Carregando movimentações...</div> : visibleItems.length === 0 ? <div className="empty-state"><ChartNoAxesCombined size={30}/><strong>Seu gráfico aparecerá aqui</strong><span>Adicione receitas e despesas para visualizar seu fluxo financeiro.</span><button className="button secondary" onClick={() => setModal(true)}>Adicionar primeiro lançamento</button></div> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ top: 12, right: 8, left: -18, bottom: 0 }}><defs><linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#9B4DFF" stopOpacity={0.35}/><stop offset="100%" stopColor="#9B4DFF" stopOpacity={0}/></linearGradient><linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#F05A91" stopOpacity={0.2}/><stop offset="100%" stopColor="#F05A91" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#292334" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="month" stroke="#8B849B" tickLine={false} axisLine={false}/><YAxis stroke="#8B849B" tickLine={false} axisLine={false} tickFormatter={v => `R$${v}`}/><Tooltip contentStyle={{ background: '#171321', border: '1px solid #49316D', borderRadius: 12, color: '#fff' }} formatter={(v) => money(Number(v))}/><Area type="monotone" dataKey="income" name="Receitas" stroke="#A855F7" strokeWidth={2.5} fill="url(#incomeFill)"/><Area type="monotone" dataKey="expense" name="Despesas" stroke="#E65B91" strokeWidth={2.5} fill="url(#expenseFill)"/></AreaChart></ResponsiveContainer>}</div>
        </article>
        <article className="panel glass category-panel"><div className="panel-heading"><div><span className="panel-icon"><Tags size={19}/></span><div><h2>Despesas por categoria</h2><p>Distribuição do período</p></div></div></div>{categories.length === 0 ? <div className="category-empty"><div className="empty-ring"><span>—</span></div><strong>Sem despesas registradas</strong><span>As categorias serão calculadas automaticamente a partir dos seus lançamentos.</span></div> : <div className="category-list">{categories.slice(0, 6).map(c => <div className="category-row" key={c.name}><div><strong>{c.name}</strong><span>{money(c.value)} · {c.pct.toFixed(0)}%</span></div><div className="bar"><i style={{ width: `${c.pct}%` }}/></div></div>)}</div>}</article>
      </section>

      <section className="bottom-grid">
        <article className="panel glass transactions-panel"><div className="panel-heading"><div><span className="panel-icon"><ArrowLeftRight size={19}/></span><div><h2>Últimas movimentações</h2><p>Seus lançamentos mais recentes</p></div></div><button className="text-button" onClick={() => setActive('Movimentações')}>Ver todas →</button></div>
          {loading ? <div className="empty-state compact">Carregando...</div> : recent.length === 0 ? <div className="empty-state compact"><Wallet size={26}/><strong>Nenhuma movimentação ainda</strong><span>Quando você cadastrar um lançamento, ele aparecerá aqui.</span><button className="button secondary" onClick={() => setModal(true)}>Adicionar movimentação</button></div> : <div className="transaction-list">{recent.map(item => <div className="transaction-row" key={item.id}><div className={`transaction-symbol ${item.kind}`}>{item.kind === 'income' ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</div><div className="transaction-info"><strong>{item.description}</strong><span>{item.category} · {new Date(`${item.occurred_on}T12:00:00`).toLocaleDateString('pt-BR')}</span></div><strong className={item.kind === 'income' ? 'positive' : 'negative'}>{item.kind === 'income' ? '+' : '−'} {money(Number(item.amount))}</strong></div>)}</div>}
        </article>
        <article className="panel glass goals-panel"><div className="panel-heading"><div><span className="panel-icon"><Target size={19}/></span><div><h2>Metas financeiras</h2><p>Seus objetivos</p></div></div></div><div className="goal-empty"><Target size={30}/><strong>Defina sua primeira meta</strong><span>Crie objetivos e acompanhe seu progresso conforme sua vida financeira evolui.</span><button className="button secondary" onClick={() => setActive('Metas')}>Criar meta</button></div></article>
        <article className="panel glass quick-panel"><div className="panel-heading"><div><span className="panel-icon"><Plus size={19}/></span><div><h2>Acesso rápido</h2><p>Atalhos do Finora</p></div></div></div><div className="quick-grid"><button onClick={() => { setModal(true) }}><span><Plus/></span>Receita / despesa</button><button onClick={() => setActive('Relatórios')}><span><ChartNoAxesCombined/></span>Relatórios</button><button onClick={() => setActive('Contas')}><span><Wallet/></span>Contas</button><button onClick={() => setActive('Configurações')}><span><Settings/></span>Ajustes</button></div></article>
      </section>
      </> : active === 'Movimentações' ? <section className="panel glass transactions-panel"><div className="panel-heading"><div><span className="panel-icon"><ArrowLeftRight size={19}/></span><div><h2>Movimentações</h2><p>{visibleItems.length} lançamento(s) em {monthLabel}</p></div></div></div>
        {visibleItems.length === 0 ? <div className="empty-state compact"><Wallet size={26}/><strong>Nenhuma movimentação neste período</strong><button className="button secondary" onClick={() => setModal(true)}>Adicionar movimentação</button></div> : <div className="transaction-list">{visibleItems.map(item => <div className="transaction-row" key={item.id}><div className={`transaction-symbol ${item.kind}`}>{item.kind === 'income' ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</div><div className="transaction-info"><strong>{item.description}</strong><span>{item.category} · {new Date(`${item.occurred_on}T12:00:00`).toLocaleDateString('pt-BR')}</span></div><strong className={item.kind === 'income' ? 'positive' : 'negative'}>{item.kind === 'income' ? '+' : '−'} {money(Number(item.amount))}</strong></div>)}</div>}
      </section> : <section className="panel glass"><div className="empty-state compact"><Settings size={26}/><strong>{active} — em breve</strong><span>Esta área ainda será implementada.</span><button className="button secondary" onClick={() => setActive('Dashboard')}>Voltar ao dashboard</button></div></section>}
      <footer className="footer"><span>FINORA • Gestão Financeira</span><span>Seus dados pertencem a você.</span></footer>
    </main>
    {modal && <TransactionModal onClose={() => setModal(false)} onSave={saveTransaction}/>}
  </div>
}