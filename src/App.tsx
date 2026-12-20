import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LayoutDashboard, ArrowLeftRight, Camera, Target, ChartNoAxesCombined, Settings, Search, Plus, Menu, X,
  CircleAlert, RefreshCw, FileUp, ChevronLeft, ChevronRight, ChevronDown, Check, Download, Smartphone, Ellipsis, ReceiptText,
} from 'lucide-react'
import { exportBackup, lastBackupAt, markBackupDone } from './lib/db'
import { currentMonthLocal, inMonth, inYear, monthLabel, shiftMonth } from './lib/finance'
import { useFinance } from './lib/useFinance'
import { useIsMobile } from './lib/useIsMobile'
import type { Transaction, TransactionInput } from './types'
import TransactionModal from './components/TransactionModal'
import ReceiptModal from './components/ReceiptModal'
import ImportModal from './components/ImportModal'
import ProfileModal from './components/ProfileModal'
import ProfileIcon from './components/ProfileIcon'
import Dashboard from './components/Dashboard'
import TransactionsView from './components/TransactionsView'
import { GoalsView, ReceiptsView, ReportView, SettingsView, shareOrDownload } from './components/OtherViews'

type InstallPrompt = Event & { prompt: () => Promise<void> }

const nav = [
  ['Dashboard', LayoutDashboard], ['Movimentações', ArrowLeftRight], ['Comprovantes', Camera],
  ['Metas', Target], ['Relatórios', ChartNoAxesCombined], ['Configurações', Settings],
] as const
type Page = (typeof nav)[number][0]

const TITLES: Record<Page, string> = {
  Dashboard: 'Seu financeiro, em um só lugar.', Movimentações: 'Entradas e despesas', Comprovantes: 'Seus comprovantes',
  Metas: 'Metas', Relatórios: 'Relatório e PDF', Configurações: 'Configurações do perfil',
}
// Títulos curtos para a tela do celular.
const MOBILE_TITLES: Record<Page, string> = {
  Dashboard: 'Visão geral', Movimentações: 'Movimentações', Comprovantes: 'Comprovantes',
  Metas: 'Metas', Relatórios: 'Relatório', Configurações: 'Configurações',
}
const MORE_PAGES: Page[] = ['Metas', 'Relatórios', 'Configurações']

type Modal = { type: 'tx'; tx?: Transaction | null; defaults?: Partial<TransactionInput> } | { type: 'receipt'; tx?: Transaction | null } | { type: 'import' } | { type: 'profile' } | null

export default function App() {
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null)
  const [backupDismissed, setBackupDismissed] = useState(false)
  const [modal, setModal] = useState<Modal>(null)
  const [active, setActive] = useState<Page>('Dashboard')
  const [period, setPeriod] = useState(currentMonthLocal())
  const [mode, setMode] = useState<'month' | 'year'>('month')
  const [search, setSearch] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const isMobile = useIsMobile()
  const [showBalance, setShowBalance] = useState(true)
  const [profileMenu, setProfileMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // Botão "Instalar app" (Android/Chrome). No iPhone: Compartilhar → Adicionar à Tela de Início.
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e as InstallPrompt) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setProfileMenu(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const fin = useFinance()
  const year = Number(period.slice(0, 4))

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return fin.items.filter(x => (mode === 'month' ? inMonth(x, period) : inYear(x, year)) && (!q || `${x.description} ${x.category} ${x.merchant ?? ''}`.toLowerCase().includes(q)))
  }, [fin.items, period, mode, year, search])
  const searchedAll = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? fin.items.filter(x => `${x.description} ${x.category} ${x.merchant ?? ''}`.toLowerCase().includes(q)) : fin.items
  }, [fin.items, search])

  const periodLabel = mode === 'month' ? monthLabel(period) : `Ano de ${year}`
  const error = fin.error
  const last = lastBackupAt()
  const needsBackup = !backupDismissed && fin.items.length >= 15 && (!last || Date.now() - new Date(last).getTime() > 30 * 864e5)
  async function quickBackup() {
    try { await shareOrDownload(await exportBackup()); markBackupDone(); setBackupDismissed(true) } catch { /* cancelado */ }
  }
  const go = (page: string) => { setActive(page as Page); setMobileNav(false); setMoreOpen(false); window.scrollTo({ top: 0 }) }
  useEffect(() => { if (!isMobile) { setMoreOpen(false); setSearchOpen(false) } else setMobileNav(false) }, [isMobile])
  // Botão "voltar" do Android fecha o menu "Mais" em vez de sair do app.
  useEffect(() => {
    if (!moreOpen) return
    history.pushState({ finoraSheet: true }, '')
    const close = () => setMoreOpen(false)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('popstate', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('popstate', close)
      if (history.state?.finoraSheet) history.back()
    }
  }, [moreOpen])
  const showPeriod = active !== 'Configurações' && active !== 'Metas'
  const openReceipt = () => setModal({ type: 'receipt' })
  // Gasto com comprovante abre o comprovante digital; os demais abrem o formulário comum.
  const openTx = (tx: Transaction) => setModal(tx.receipt || tx.receipt_path ? { type: 'receipt', tx } : { type: 'tx', tx })

  return <div className={`app-shell ${isMobile ? 'is-mobile' : ''}`}>
    {!isMobile && <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
      <div className="brand"><div className="brand-mark"><ChartNoAxesCombined size={27}/></div><div><strong>FINORA</strong><span>Gestão Financeira</span></div><button className="mobile-close icon-button" onClick={() => setMobileNav(false)} aria-label="Fechar menu"><X/></button></div>
      <nav>{nav.map(([label, Icon]) => <button key={label} className={`nav-item ${active === label ? 'selected' : ''}`} onClick={() => go(label)}><Icon size={18}/><span>{label}</span></button>)}</nav>
      <div className="upgrade-card"><Camera size={25}/><strong>Comprou algo?</strong><p>Tire uma foto do comprovante e o Finora lança o gasto para você.</p><button className="button primary" onClick={() => { openReceipt(); setMobileNav(false) }}>Enviar comprovante</button></div>
      <div className="sidebar-foot">Finora • seus dados pertencem a você</div>
    </aside>}
    {mobileNav && !isMobile && <div className="nav-scrim" onClick={() => setMobileNav(false)} />}

    <main className="main">
      <header className="topbar">
        {isMobile ? <div className="m-brand"><div className="brand-mark"><ChartNoAxesCombined size={18}/></div><div><strong>{MOBILE_TITLES[active]}</strong><span>{showPeriod ? periodLabel : fin.profile?.name ?? 'Finora'}</span></div></div>
          : <button className="mobile-menu icon-button" onClick={() => setMobileNav(true)} aria-label="Abrir menu"><Menu/></button>}
        <div className={`search-box ${isMobile && !searchOpen ? 'collapsed' : ''}`}><Search size={18}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por descrição, local ou categoria..." /></div>
        <div className="top-actions">
          {isMobile && <button className={`icon-button ${searchOpen || search ? 'on' : ''}`} onClick={() => { if (searchOpen) setSearch(''); setSearchOpen(v => !v) }} aria-label={searchOpen ? 'Fechar busca' : 'Buscar'}>{searchOpen ? <X size={18}/> : <Search size={18}/>}</button>}
          {installPrompt && !isMobile && <button className="button secondary install-btn" onClick={() => { void installPrompt.prompt(); setInstallPrompt(null) }}><Smartphone size={15}/> Instalar app</button>}
          <div className="profile-switch" ref={menuRef}>
            <button className="profile" onClick={() => setProfileMenu(v => !v)} aria-haspopup="menu" aria-expanded={profileMenu}>
              <div className="avatar"><ProfileIcon name={fin.profile?.emoji} size={18}/></div><div><strong>{fin.profile?.name ?? 'Minha conta'}</strong><span><i/> Perfil financeiro</span></div><ChevronDown size={15}/>
            </button>
            {profileMenu && <div className="menu glass" role="menu">
              {fin.profiles.map(p => <button key={p.id} role="menuitem" onClick={() => { void fin.switchProfile(p.id); setProfileMenu(false) }}><ProfileIcon name={p.emoji} size={15}/>{p.name}{p.id === fin.profile?.id && <Check size={14}/>}</button>)}
              <hr/>
              <button role="menuitem" onClick={() => { setModal({ type: 'profile' }); setProfileMenu(false) }}><Plus size={14}/> Novo perfil financeiro</button>
              <button role="menuitem" onClick={() => { go('Configurações'); setProfileMenu(false) }}><Settings size={14}/> Gerenciar perfil</button>
            </div>}
          </div>
        </div>
      </header>

      {isMobile && searchOpen && <div className="m-search search-box"><Search size={17}/><input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar descrição, local ou categoria"/></div>}

      <section className={`welcome-row ${isMobile ? 'compact' : ''}`}>
        {!isMobile && <div><span className="eyebrow">{fin.profile ? fin.profile.name.toUpperCase() : 'VISÃO GERAL'}</span><h1>{TITLES[active]}</h1><p>{active === 'Configurações' || active === 'Metas' ? 'Ajuste seu perfil financeiro.' : `Período: ${periodLabel}`}</p></div>}
        <div className="toolbar">
          {showPeriod && <>
            <div className="seg" role="group" aria-label="Visão"><button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>Mensal</button><button className={mode === 'year' ? 'on' : ''} onClick={() => setMode('year')}>Anual</button></div>
            <div className="period-nav">
              <button className="icon-button" onClick={() => setPeriod(p => shiftMonth(p, mode === 'month' ? -1 : -12))} aria-label="Anterior"><ChevronLeft size={16}/></button>
              {mode === 'month' ? <input type="month" value={period} onChange={e => e.target.value && setPeriod(e.target.value)} aria-label="Mês"/> : <span className="year-label">{year}</span>}
              <button className="icon-button" onClick={() => setPeriod(p => shiftMonth(p, mode === 'month' ? 1 : 12))} aria-label="Próximo"><ChevronRight size={16}/></button>
            </div>
          </>}
          {!isMobile && <>
            <button className="button secondary hide-sm" onClick={() => setModal({ type: 'import' })}><FileUp size={16}/> Importar</button>
            <button className="button secondary" onClick={openReceipt}><Camera size={16}/> Comprovante</button>
            <button className="button primary add-button" onClick={() => setModal({ type: 'tx' })}><Plus size={17}/> Lançamento</button>
          </>}
        </div>
      </section>

      {needsBackup && (!isMobile || active === 'Dashboard') && <div className="notice"><Download size={18}/><div><strong>Que tal fazer um backup?</strong><span>{last ? 'Seu último backup tem mais de 30 dias.' : 'Você ainda não fez nenhum backup.'} Os dados ficam só neste aparelho — guarde uma cópia por segurança.</span></div><button className="button secondary" onClick={() => void quickBackup()}>Fazer backup</button><button className="icon-button" onClick={() => setBackupDismissed(true)} aria-label="Agora não"><X size={15}/></button></div>}
      {error && <div className="notice error"><CircleAlert size={18}/><div><strong>Algo deu errado.</strong><span>{error}</span></div><button className="icon-button" onClick={() => { fin.setError(''); void fin.reload() }} aria-label="Tentar de novo"><RefreshCw size={17}/></button></div>}
      {search && <div className="notice neutral"><Search size={16}/><div><span>{visibleItems.length} resultado(s) para “{search}” no período · {searchedAll.length} no total</span></div><button className="text-button" onClick={() => setSearch('')}>Limpar</button></div>}

      {active === 'Dashboard' && <Dashboard items={searchedAll} profile={fin.profile} period={period} mode={mode} loading={fin.loading} showBalance={showBalance} onToggleBalance={() => setShowBalance(v => !v)} onNew={() => setModal({ type: 'tx' })} onReceipt={openReceipt} onImport={() => setModal({ type: 'import' })} onEdit={openTx} onGo={go} compact={isMobile}/>}
      {active === 'Movimentações' && <TransactionsView items={visibleItems} periodLabel={periodLabel} onEdit={openTx} onTogglePaid={tx => void fin.togglePaid(tx)} onNew={() => setModal({ type: 'tx' })} compact={isMobile}/>}
      {active === 'Comprovantes' && <ReceiptsView items={visibleItems} onEdit={openTx} onReceipt={openReceipt}/>}
      {active === 'Metas' && <GoalsView goals={fin.goals} onSave={fin.saveGoal} onDelete={fin.deleteGoal}/>}
      {active === 'Relatórios' && <ReportView items={visibleItems} profile={fin.profile} periodLabel={periodLabel}/>}
      {active === 'Configurações' && <SettingsView profile={fin.profile} canDelete={fin.profiles.length > 1} onUpdate={patch => fin.updateProfile(fin.profile!.id, patch)} onDelete={() => fin.deleteProfile(fin.profile!.id)}/>}

      {!isMobile && <footer className="footer"><span>FINORA • Gestão Financeira</span><span>Seus dados pertencem a você.</span></footer>}
    </main>

    {isMobile && <nav className="tabbar" aria-label="Navegação principal">
      <button className={active === 'Dashboard' ? 'on' : ''} onClick={() => go('Dashboard')} aria-current={active === 'Dashboard' ? 'page' : undefined}><LayoutDashboard size={21}/><span>Início</span></button>
      <button className={active === 'Movimentações' ? 'on' : ''} onClick={() => go('Movimentações')} aria-current={active === 'Movimentações' ? 'page' : undefined}><ArrowLeftRight size={21}/><span>Lançamentos</span></button>
      <button className="tab-camera" onClick={openReceipt} aria-label="Fotografar comprovante"><span><Camera size={24}/></span></button>
      <button className={active === 'Comprovantes' ? 'on' : ''} onClick={() => go('Comprovantes')} aria-current={active === 'Comprovantes' ? 'page' : undefined}><ReceiptText size={21}/><span>Comprovantes</span></button>
      <button className={MORE_PAGES.includes(active) || moreOpen ? 'on' : ''} onClick={() => setMoreOpen(v => !v)} aria-expanded={moreOpen} aria-haspopup="dialog"><Ellipsis size={21}/><span>Mais</span></button>
    </nav>}

    {isMobile && moreOpen && <>
      <div className="sheet-scrim" onClick={() => setMoreOpen(false)}/>
      <div className="sheet" role="dialog" aria-label="Mais opções">
        <i className="sheet-handle"/>
        <span className="sheet-label">Registrar</span>
        <div className="sheet-actions">
          <button onClick={() => { setMoreOpen(false); setModal({ type: 'tx' }) }}><span><Plus size={20}/></span>Novo lançamento</button>
          <button onClick={() => { setMoreOpen(false); setModal({ type: 'import' }) }}><span><FileUp size={20}/></span>Importar extrato</button>
          <button onClick={() => { setMoreOpen(false); openReceipt() }}><span><Camera size={20}/></span>Foto do comprovante</button>
        </div>
        <span className="sheet-label">Áreas</span>
        <div className="sheet-list">
          {nav.filter(([l]) => MORE_PAGES.includes(l)).map(([label, Icon]) => <button key={label} className={active === label ? 'on' : ''} onClick={() => go(label)}><Icon size={19}/><span>{label}</span><ChevronRight size={16}/></button>)}
          {installPrompt && <button onClick={() => { void installPrompt.prompt(); setInstallPrompt(null); setMoreOpen(false) }}><Smartphone size={19}/><span>Instalar app</span><ChevronRight size={16}/></button>}
        </div>
      </div>
    </>}

    {modal?.type === 'tx' && <TransactionModal initial={modal.tx} defaults={modal.defaults} onClose={() => setModal(null)} onSave={fin.saveTransaction} onDelete={fin.deleteTransaction}/>}
    {modal?.type === 'receipt' && <ReceiptModal existing={modal.tx} onClose={() => setModal(null)} onSave={fin.saveTransaction} onDelete={fin.deleteTransaction}/>}
    {modal?.type === 'import' && <ImportModal onClose={() => setModal(null)} onImport={fin.insertMany}/>}
    {modal?.type === 'profile' && <ProfileModal onClose={() => setModal(null)} onCreate={fin.createProfile}/>}
  </div>
}
