import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight, BadgeCheck, CalendarClock, Camera, ChartNoAxesCombined, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CreditCard, DatabaseBackup, Ellipsis,
  FileUp, FlaskConical, LayoutDashboard, Plus, ReceiptText, RefreshCw, Search, Settings, Smartphone, Tags, Target, X, type LucideIcon,
} from 'lucide-react'
import { BRAND } from './brand'
import { amountSearch, currentMonthLocal, inMonth, inYear, monthLabel, monthName, normText, plural, shiftMonth } from './lib/finance'
import { useFinance } from './lib/useFinance'
import { FinanceProvider } from './lib/financeContext'
import { useIsMobile } from './lib/useIsMobile'
import { CategoriesProvider } from './lib/categoriesContext'
import { useBack } from './lib/backStack'
import { registerApp, warmUpReader } from './lib/updates'
import { useAccess } from './lib/useAccess'
import { useCloud } from './lib/useCloud'
import { lockText, planNotice, planTag } from './lib/planText'
import { changesSinceBackup, lastBackupAt } from './lib/db'
import type { Transaction, TransactionInput } from './types'
import type { Repeat } from './lib/store'
import { useFeedback } from './components/ui/Feedback'
import MonthPicker from './components/ui/MonthPicker'
import ErrorBoundary from './components/ErrorBoundary'
import TransactionModal from './components/TransactionModal'
import ProfileIcon from './components/ProfileIcon'
import Dashboard from './components/Dashboard'
import TransactionsView from './components/TransactionsView'

const ReceiptModal = lazy(() => import('./components/ReceiptModal'))
const ImportModal = lazy(() => import('./components/ImportModal'))
const ProfileModal = lazy(() => import('./components/ProfileModal'))
const CardsView = lazy(() => import('./components/CardsView'))
const BillsView = lazy(() => import('./components/views/BillsView'))
const GoalsView = lazy(() => import('./components/views/GoalsView'))
const ReceiptsView = lazy(() => import('./components/views/ReceiptsView'))
const ReportView = lazy(() => import('./components/views/ReportView'))
const CategoriesView = lazy(() => import('./components/views/CategoriesView'))
const BackupView = lazy(() => import('./components/views/BackupView'))
const SettingsView = lazy(() => import('./components/views/SettingsView'))
const PlanView = __SALES__ ? lazy(() => import('./components/views/PlanView')) : null
const CloudPanel = __SALES__ ? lazy(() => import('./components/views/CloudPanel')) : null

const LOGO = `${import.meta.env.BASE_URL}favicon-64.png`

type InstallPrompt = Event & { prompt: () => Promise<void> }
type Page = 'Dashboard' | 'Movimentações' | 'Contas' | 'Cartões' | 'Metas' | 'Comprovantes' | 'Categorias' | 'Relatórios' | 'Backup' | 'Assinatura' | 'Configurações'
interface PageInfo { icon: LucideIcon; nav: string; title: string; short: string; text?: string; /** Mostra o seletor de mês e a busca. */ period?: boolean }

const PAGES: Record<Page, PageInfo> = {
  Dashboard: { icon: LayoutDashboard, nav: 'Início', title: 'Seu financeiro, em um só lugar', short: 'Visão geral', period: true },
  Movimentações: { icon: ArrowLeftRight, nav: 'Lançamentos', title: 'Lançamentos', short: 'Lançamentos', period: true },
  Contas: { icon: CalendarClock, nav: 'Contas', title: 'Contas', short: 'Contas', text: 'O que vence nos próximos dias e o que se repete todo mês.' },
  Cartões: { icon: CreditCard, nav: 'Cartões', title: 'Cartões', short: 'Cartões', text: 'Faturas, limite e parcelas.' },
  Metas: { icon: Target, nav: 'Limites e metas', title: 'Limites e metas', short: 'Limites e metas', text: 'Quanto gastar por categoria e o que você quer juntar.' },
  Comprovantes: { icon: ReceiptText, nav: 'Comprovantes', title: 'Comprovantes', short: 'Comprovantes', period: true },
  Categorias: { icon: Tags, nav: 'Categorias', title: 'Categorias', short: 'Categorias', text: 'Valem para todos os perfis.' },
  Relatórios: { icon: ChartNoAxesCombined, nav: 'Relatório', title: 'Relatório', short: 'Relatório', period: true },
  Backup: { icon: DatabaseBackup, nav: 'Backup', title: 'Backup dos dados', short: 'Backup', text: 'Uma cópia de tudo, para guardar fora do aparelho.' },
  Assinatura: { icon: BadgeCheck, nav: 'Assinatura', title: 'Assinatura', short: 'Assinatura', text: 'Seu plano e sua conta.' },
  Configurações: { icon: Settings, nav: 'Configurações', title: 'Configurações', short: 'Configurações', text: 'Perfil, saldo inicial e o app.' },
}
const NAV = (Object.keys(PAGES) as Page[]).filter(p => __SALES__ || p !== 'Assinatura')
/** No celular, estas ficam no menu "Mais"; as outras têm lugar fixo na barra de baixo. */
const MORE = (['Comprovantes', 'Metas', 'Categorias', 'Relatórios', 'Backup', 'Assinatura', 'Configurações'] as Page[]).filter(p => NAV.includes(p))

type Dialog =
  | { type: 'tx'; tx?: Transaction | null; defaults?: Partial<TransactionInput>; repeat?: Repeat['type'] }
  | { type: 'receipt'; tx?: Transaction | null; shared?: Blob | null }
  | { type: 'import'; cardId?: string }
  | { type: 'profile' }
  | null

/** Imagem que chegou pelo "compartilhar" do celular (guardada pelo service worker). */
async function takeShared() {
  const cache = await caches.open('finora-compartilhado'), key = new URL(`${import.meta.env.BASE_URL}compartilhado`, location.origin).href
  const hit = await cache.match(key)
  if (hit) await cache.delete(key)
  return hit ? hit.blob() : null
}
let registered = false

export default function App() {
  const lock = useRef('')
  const fin = useFinance(lock)
  const plan = useAccess(fin.items, !!fin.profile?.demo)
  const cloud = useCloud(plan, fin.rev, fin.refresh)
  lock.current = __SALES__ && plan.locked ? lockText(plan.access) : ''
  const { toast } = useFeedback()
  const isMobile = useIsMobile()
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [active, setActive] = useState<Page>('Dashboard')
  const [period, setPeriod] = useState(currentMonthLocal())
  const [mode, setMode] = useState<'month' | 'year'>('month')
  const [search, setSearch] = useState('')
  const [everywhere, setEverywhere] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [profileMenu, setProfileMenu] = useState(false)
  const [pending, setPending] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)
  const started = useRef(false)
  const page = PAGES[active], year = Number(period.slice(0, 4)), now = currentMonthLocal()
  const periodLabel = mode === 'month' ? monthLabel(period) : `Ano de ${year}${now.startsWith(String(year)) && !now.endsWith('-12') ? `, até ${monthName(now)}` : ''}`

  const go = (to: string) => { setActive(to as Page); setMoreOpen(false); setProfileMenu(false); window.scrollTo({ top: 0 }) }
  useBack(active !== 'Dashboard', () => go('Dashboard'))
  useBack(moreOpen, () => setMoreOpen(false))
  useBack(profileMenu, () => setProfileMenu(false))

  /* ───────────── Abertura do app ───────────── */
  useEffect(() => {
    if (registered) return
    registered = true
    registerApp(() => toast({ text: 'Versão nova pronta.', tone: 'info', ms: 60000, action: { label: 'Atualizar', run: () => location.reload() } }))
  }, [toast])
  useEffect(() => {
    // "Instalar app" (Android e computador). No iPhone é pelo menu Compartilhar.
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e as InstallPrompt) }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt); window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  const ready = !!fin.profile
  useEffect(() => {
    if (!ready || started.current) return
    started.current = true
    document.documentElement.dataset.ready = '1'
    // atalhos do ícone, imagem compartilhada e link de demonstração
    const q = new URLSearchParams(location.search), action = q.get('acao')
    if (location.search) history.replaceState(history.state, '', location.pathname)
    if (q.has('demo')) void fin.startDemo()
    if (action === 'novo') openNew()
    if (action === 'foto') openReceipt()
    if (__SALES__ && q.has('assinatura')) { plan.returned(q.get('assinatura') === 'ok'); go('Assinatura') } // voltou da tela de pagamento
    if (action === 'compartilhado') void takeShared().then(shared => setDialog({ type: 'receipt', shared })).catch(() => setDialog({ type: 'receipt' }))
    // com o app já aberto, deixa o leitor de comprovantes pronto para funcionar sem internet (só de quem usa de verdade)
    const lite = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    if (!lite && (fin.items.length > 0 || matchMedia('(display-mode: standalone)').matches)) setTimeout(() => void warmUpReader().catch(() => {}), 8000)
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ───────────── Navegação ───────────── */
  useEffect(() => { if (mode === 'month') fin.lookAhead(period) }, [period, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!profileMenu && !moreOpen) return
    const out = (e: Event) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setProfileMenu(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setProfileMenu(false); setMoreOpen(false) } }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key) }
  }, [profileMenu, moreOpen])
  useEffect(() => { if (!isMobile) { setMoreOpen(false); setSearchOpen(false) } }, [isMobile])
  // o lembrete de backup aparece só dentro do menu "Mais", ao lado do próprio backup
  useEffect(() => {
    if (!moreOpen) return
    void changesSinceBackup().then(c => { const n = c.created + c.updated + c.removed; setPending(n && c.total > 5 ? (lastBackupAt() ? plural(n, 'mudança nova', 'mudanças novas') : 'nunca feito') : '') }).catch(() => {})
  }, [moreOpen])

  /* ───────────── Busca ───────────── */
  const query = useDeferredValue(normText(search))
  const found = useMemo(() => {
    if (!query) return fin.items
    return fin.items.filter(x => normText(`${x.description} ${x.category} ${x.merchant ?? ''} ${amountSearch(x.amount)}`).includes(query))
  }, [fin.items, query])
  const inPeriod = useMemo(() => found.filter(x => (mode === 'month' ? inMonth(x, period) : inYear(x, year, now))), [found, mode, period, year, now])
  const visible = query && everywhere ? found : inPeriod
  const clearSearch = () => { setSearch(''); setEverywhere(false); setSearchOpen(false) }
  const searchField = (autoFocus = false) => <><Search size={18} aria-hidden="true"/><input type="search" autoFocus={autoFocus} value={search} onChange={e => { setSearch(e.target.value); if (!e.target.value) setEverywhere(false) }} placeholder="Buscar por nome, local, categoria ou valor" aria-label="Buscar lançamentos"/></>

  /* ───────────── Janelas ───────────── */
  /** Teste ou plano terminado: em vez do formulário, mostra os planos. */
  const open = (d: Dialog) => { if (plan.locked && !fin.profile?.demo) go('Assinatura'); else setDialog(d) }
  const openNew = (defaults?: Partial<TransactionInput>, repeat?: Repeat['type']) => open({ type: 'tx', defaults, repeat })
  const openReceipt = () => open({ type: 'receipt' })
  const openImport = (cardId?: string) => open({ type: 'import', cardId })
  /** Gasto com comprovante abre o papel digital; os demais abrem o formulário comum. */
  const openTx = (tx: Transaction) => setDialog(tx.receipt || tx.receipt_path ? { type: 'receipt', tx } : { type: 'tx', tx })
  const closeDialog = () => setDialog(null)
  const install = installPrompt ? () => { void installPrompt.prompt(); setInstallPrompt(null); setMoreOpen(false) } : null

  if (!fin.profile) return <div className="boot"><img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={84} height={84}/><strong>{BRAND.name}</strong>
    {fin.tabs === 'blocked' ? <p>O app está aberto em outra aba com uma versão antiga. Feche as outras abas para continuar.</p>
      : fin.error ? <><p>{fin.error}</p><button onClick={() => void fin.reload()}>Tentar de novo</button></> : <p>Abrindo…</p>}
  </div>

  const own = fin.profiles.filter(p => !p.demo)
  const note = !__SALES__ || active === 'Assinatura' || fin.profile.demo ? null : planNotice(plan.access, active === 'Dashboard'), tag = __SALES__ ? planTag(plan.access) : ''
  const navButton = (id: Page) => { const { icon: Icon, nav } = PAGES[id]; return <button key={id} className={`nav-item ${active === id ? 'selected' : ''}`} onClick={() => go(id)} aria-current={active === id ? 'page' : undefined}><Icon size={18}/><span>{nav}</span></button> }
  const tab = (id: Page, on = active === id) => { const { icon: Icon, nav } = PAGES[id]; return <button className={on ? 'on' : ''} onClick={() => go(id)} aria-current={on ? 'page' : undefined}><Icon size={21}/><span>{nav}</span></button> }

  return <FinanceProvider fin={fin}><CategoriesProvider custom={fin.categories} save={fin.saveCategory}><div className={`app-shell ${isMobile ? 'is-mobile' : ''}`}>
    {!isMobile && <aside className="sidebar">
      <div className="brand"><img className="brand-logo" src={LOGO} alt="" width={40} height={40}/><div><strong>{BRAND.name}</strong><span>{BRAND.tagline}</span></div></div>
      <nav aria-label="Navegação principal">{NAV.map(navButton)}</nav>
      <div className="upgrade-card"><Camera size={25}/><strong>Comprou algo?</strong><p>Fotografe o comprovante e o gasto entra sozinho.</p><button className="button primary" onClick={openReceipt}>Enviar comprovante</button></div>
    </aside>}

    <main className="main">
      <header className="topbar">
        {isMobile && <div className="m-brand"><img className="brand-logo sm" src={LOGO} alt="" width={34} height={34}/><div><h1>{page.short}</h1><span>{page.period ? periodLabel : fin.profile.name}</span></div></div>}
        {!isMobile && page.period && <div className="search-box">{searchField()}</div>}
        <div className="top-actions">
          {isMobile && page.period && <button className={`icon-button ${searchOpen || search ? 'on' : ''}`} onClick={() => (searchOpen || search ? clearSearch() : setSearchOpen(true))} aria-label={searchOpen || search ? 'Fechar busca' : 'Buscar'}>{searchOpen || search ? <X size={18}/> : <Search size={18}/>}</button>}
          {install && !isMobile && <button className="button secondary install-btn" onClick={install}><Smartphone size={15}/> Instalar app</button>}
          <div className="profile-switch" ref={menuRef}>
            <button className="profile" onClick={() => setProfileMenu(v => !v)} aria-haspopup="menu" aria-expanded={profileMenu} aria-label={`Perfil ${fin.profile.name}. Trocar de perfil`}>
              <span className="avatar"><ProfileIcon name={fin.profile.emoji} size={18}/></span>{!isMobile && <strong>{fin.profile.name}</strong>}<ChevronDown size={15}/>
            </button>
            {profileMenu && <div className="menu glass" role="menu">
              {fin.profiles.map(p => <button key={p.id} role="menuitem" onClick={() => { void fin.switchProfile(p.id); setProfileMenu(false) }}><ProfileIcon name={p.emoji} size={15}/>{p.name}{p.id === fin.profile?.id && <Check size={14}/>}</button>)}
              <hr/>
              <button role="menuitem" onClick={() => { setDialog({ type: 'profile' }); setProfileMenu(false) }}><Plus size={14}/> Novo perfil</button>
              <button role="menuitem" onClick={() => go('Configurações')}><Settings size={14}/> Ajustar este perfil</button>
            </div>}
          </div>
        </div>
      </header>
      {isMobile && page.period && (searchOpen || search) && <div className="m-search search-box">{searchField(true)}</div>}

      {(!isMobile || page.period) && <section className="welcome-row">
        {!isMobile && <div><span className="eyebrow">{fin.profile.name}</span><h1>{page.title}</h1><p>{page.period ? periodLabel : page.text}</p></div>}
        <div className="toolbar">
          {page.period && <>
            <div className="seg" role="group" aria-label="Visão"><button aria-pressed={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>Mês</button><button aria-pressed={mode === 'year'} className={mode === 'year' ? 'on' : ''} onClick={() => setMode('year')}>Ano</button></div>
            <div className="period-nav">
              <button className="icon-button" onClick={() => setPeriod(p => shiftMonth(p, mode === 'month' ? -1 : -12))} aria-label={mode === 'month' ? 'Mês anterior' : 'Ano anterior'}><ChevronLeft size={16}/></button>
              {mode === 'month' ? <MonthPicker value={period} onChange={setPeriod}/> : <span className="year-label">{year}</span>}
              <button className="icon-button" onClick={() => setPeriod(p => shiftMonth(p, mode === 'month' ? 1 : 12))} aria-label={mode === 'month' ? 'Próximo mês' : 'Próximo ano'}><ChevronRight size={16}/></button>
            </div>
          </>}
          {!isMobile && <>
            <button className="button secondary" onClick={() => openImport()}><FileUp size={16}/> Importar</button>
            <button className="button secondary" onClick={openReceipt}><Camera size={16}/> Comprovante</button>
            <button className="button primary" onClick={() => openNew()}><Plus size={17}/> Lançamento</button>
          </>}
        </div>
      </section>}
      {isMobile && (active === 'Contas' || active === 'Cartões') && <nav className="section-tabs" aria-label="Contas e cartões">{(['Contas', 'Cartões'] as Page[]).map(id => <button key={id} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => go(id)}>{id === 'Contas' ? 'A vencer e fixas' : 'Cartões e faturas'}</button>)}</nav>}

      {fin.profile.demo && <div className="notice neutral demo"><FlaskConical size={16}/><div><span>Você está vendo <b>dados de exemplo</b>.{!isMobile && ' Mexa à vontade: nada aqui se mistura com os seus.'}</span></div><button className={isMobile ? 'text-button' : 'button secondary'} onClick={() => void fin.leaveDemo()}>{isMobile ? 'Sair' : 'Sair do exemplo'}</button></div>}
      {note && <div className={`notice ${note.tone}`} role="status"><BadgeCheck size={16}/><div><span>{note.text}</span></div><button className={isMobile ? 'text-button' : 'button secondary'} onClick={() => go('Assinatura')}>{note.action}</button></div>}
      {fin.tabs && <div className="notice error" role="alert"><CircleAlert size={18}/><div><span>{fin.tabs === 'blocked' ? 'O app está aberto em outra aba com uma versão antiga. Feche as outras abas.' : 'Esta aba ficou com uma versão antiga do app.'}</span></div>{fin.tabs === 'outdated' && <button className="button secondary" onClick={() => location.reload()}>Recarregar</button>}</div>}
      {fin.error && <div className="notice error" role="alert"><CircleAlert size={18}/><div><span>{fin.error}</span></div><button className="icon-button" onClick={() => void fin.reload()} aria-label="Tentar de novo"><RefreshCw size={17}/></button></div>}
      {query && page.period && <div className="notice neutral" role="status"><Search size={16}/><div><span>{everywhere ? plural(found.length, 'resultado em todo o histórico', 'resultados em todo o histórico') : `${plural(inPeriod.length, 'resultado', 'resultados')} neste período${found.length > inPeriod.length ? `, ${found.length} no total` : ''}`}</span></div>
        {!everywhere && found.length > inPeriod.length && <button className="text-button" onClick={() => { setEverywhere(true); if (active !== 'Comprovantes') setActive('Movimentações') }}>Ver todos</button>}{!isMobile && <button className="text-button" onClick={clearSearch}>Limpar</button>}</div>}

      <ErrorBoundary area key={active}><Suspense fallback={<div className="page-wait" aria-hidden="true"/>}>
        {active === 'Dashboard' && <Dashboard items={found} period={period} mode={mode} onNew={() => openNew()} onReceipt={openReceipt} onImport={() => openImport()} onEdit={openTx} onGo={go} compact={isMobile}/>}
        {active === 'Movimentações' && <TransactionsView items={visible} periodLabel={query && everywhere ? 'Todo o histórico' : periodLabel} onEdit={openTx} onNew={() => openNew()} compact={isMobile}/>}
        {active === 'Contas' && <BillsView onEdit={openTx} onNewFixed={() => openNew({ is_paid: false }, 'monthly')} onCards={() => go('Cartões')}/>}
        {active === 'Cartões' && <CardsView onEdit={openTx} onNew={card_id => openNew({ kind: 'expense', method: 'credit', card_id })} onImport={openImport}/>}
        {active === 'Metas' && <GoalsView/>}
        {active === 'Comprovantes' && <ReceiptsView items={visible} onEdit={openTx} onReceipt={openReceipt}/>}
        {active === 'Relatórios' && <ReportView items={visible} periodLabel={periodLabel} fileTag={mode === 'month' ? period : String(year)}/>}
        {active === 'Categorias' && <CategoriesView/>}
        {active === 'Backup' && <BackupView cloud={CloudPanel && <CloudPanel cloud={cloud} plan={plan} onPlans={() => go('Assinatura')}/>}/>}
        {PlanView && active === 'Assinatura' && <PlanView plan={plan} cloud={cloud}/>}
        {active === 'Configurações' && <SettingsView onInstall={install}/>}
      </Suspense></ErrorBoundary>
    </main>

    {isMobile && <nav className="tabbar" aria-label="Navegação principal">
      {tab('Dashboard')}{tab('Movimentações')}
      <button className="tab-camera" onClick={openReceipt} aria-label="Fotografar comprovante"><span><Camera size={24}/></span></button>
      {tab('Contas', active === 'Contas' || active === 'Cartões')}
      <button className={MORE.includes(active) || moreOpen ? 'on' : ''} onClick={() => setMoreOpen(v => !v)} aria-expanded={moreOpen} aria-haspopup="dialog"><Ellipsis size={21}/><span>Mais</span></button>
    </nav>}
    {isMobile && moreOpen && <>
      <div className="sheet-scrim" onClick={() => setMoreOpen(false)}/>
      <div className="sheet" role="dialog" aria-label="Mais opções">
        <i className="sheet-handle"/>
        <div className="sheet-actions">
          <button onClick={() => { setMoreOpen(false); openNew() }}><span><Plus size={20}/></span>Novo lançamento</button>
          <button onClick={() => { setMoreOpen(false); openImport() }}><span><FileUp size={20}/></span>Importar extrato</button>
          <button onClick={() => { setMoreOpen(false); openReceipt() }}><span><Camera size={20}/></span>Foto do comprovante</button>
        </div>
        <div className="sheet-list">
          {MORE.map(id => { const { icon: Icon, nav } = PAGES[id]; return <button key={id} className={active === id ? 'on' : ''} onClick={() => go(id)}><Icon size={19}/><span>{id === 'Backup' ? 'Fazer backup dos dados' : nav}</span>{id === 'Backup' && (cloud.on ? cloud.error && <em>conferir</em> : pending && <em>{pending}</em>)}{id === 'Assinatura' && tag && <em>{tag}</em>}<ChevronRight size={16}/></button> })}
          {install && <button onClick={install}><Smartphone size={19}/><span>Instalar no celular</span><ChevronRight size={16}/></button>}
          {own.length > 0 && fin.profile.demo && <button onClick={() => { setMoreOpen(false); void fin.leaveDemo() }}><FlaskConical size={19}/><span>Sair do exemplo</span><ChevronRight size={16}/></button>}
        </div>
      </div>
    </>}

    <Suspense fallback={null}>
      {dialog?.type === 'tx' && <TransactionModal key={dialog.tx?.id ?? 'novo'} initial={dialog.tx} defaults={dialog.defaults} repeat={dialog.repeat} onClose={closeDialog}/>}
      {dialog?.type === 'receipt' && <ReceiptModal key={dialog.tx?.id ?? 'nova'} existing={dialog.tx} shared={dialog.shared} onClose={closeDialog} onEditTx={tx => setDialog({ type: 'tx', tx })}/>}
      {dialog?.type === 'import' && <ImportModal cardId={dialog.cardId} onClose={closeDialog}/>}
      {dialog?.type === 'profile' && <ProfileModal onClose={closeDialog}/>}
    </Suspense>
  </div></CategoriesProvider></FinanceProvider>
}
