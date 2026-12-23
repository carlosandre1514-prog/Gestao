import { useEffect, useState, type FormEvent } from 'react'
import { FileSpreadsheet, FlaskConical, LifeBuoy, Scale, Smartphone, Trash2 } from 'lucide-react'
import { BRAND } from '../../brand'
import { amountStr, currentMonthLocal, parseAmount, plural } from '../../lib/finance'
import { toCsv } from '../../lib/exporters'
import { shareOrDownload } from '../../lib/share'
import { useFin } from '../../lib/financeContext'
import { useFeedback } from '../ui/Feedback'
import BalanceModal from '../BalanceModal'
import Modal from '../ui/Modal'
import ProfileIcon, { IconPicker } from '../ProfileIcon'

export default function SettingsView({ onInstall }: { onInstall: (() => void) | null }) {
  const { profile, profiles, items, cards, updateProfile, deleteProfile, startDemo, leaveDemo } = useFin()
  const { ask, toast } = useFeedback()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('carteira')
  const [opening, setOpening] = useState('')
  const [goal, setGoal] = useState('')
  const [error, setError] = useState('')
  const [licenses, setLicenses] = useState(false)
  const [adjust, setAdjust] = useState(false)
  useEffect(() => { setName(profile?.name ?? ''); setEmoji(profile?.emoji ?? 'carteira'); setGoal(amountStr(profile?.monthly_goal)) }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setOpening(amountStr(profile?.opening_balance)), [profile?.id, profile?.opening_balance])
  if (!profile) return null
  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const o = parseAmount(opening || '0'), g = parseAmount(goal || '0')
    if (!name.trim() || !Number.isFinite(o) || !Number.isFinite(g) || g < 0) { setError('Confira os valores.'); return }
    try { await updateProfile(profile!.id, { name: name.trim(), emoji, opening_balance: o, monthly_goal: g }); toast('Perfil salvo.') } catch (err) { setError((err as Error).message) }
  }
  async function remove() {
    if (!(await ask({ title: `Excluir o perfil ${profile!.name}?`, body: `${plural(items.length, 'lançamento será apagado', 'lançamentos serão apagados')}, com fotos, cartões, contas fixas, limites e metas deste perfil. Isso não pode ser desfeito. Se tiver dúvida, faça um backup antes.`, choices: [{ id: 'ok', label: 'Excluir perfil e tudo dele', tone: 'danger' }] }))) return
    try { await deleteProfile(profile!.id); toast('Perfil excluído.') } catch (err) { setError((err as Error).message) }
  }
  async function sheet() {
    try { await shareOrDownload(new File([toCsv(items, cards)], `${BRAND.name.toLowerCase()}-completo-${currentMonthLocal()}.csv`, { type: 'text/csv' })) }
    catch (e) { if ((e as Error).name !== 'AbortError') toast({ text: 'Não consegui gerar a planilha.', tone: 'error' }) }
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)

  return <section className="settings-grid">
    <form className="panel glass settings-form" onSubmit={e => void save(e)}>
      <h2 className="with-icon"><span className="profile-badge"><ProfileIcon name={profile.emoji} size={16}/></span>Perfil {profile.name}</h2>
      <label>Nome<input value={name} onChange={e => setName(e.target.value)} maxLength={40}/></label>
      <div><span className="field-label">Ícone</span><IconPicker value={emoji} onChange={setEmoji}/></div>
      <label>Saldo inicial em conta (R$)<input inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} placeholder="0,00"/><small className="muted">Quanto havia na conta antes do primeiro lançamento. Entra no "Saldo em conta agora".</small></label>
      <button type="button" className="text-button" onClick={() => setAdjust(true)}>Não sabe esse valor? Acerte pelo saldo do banco</button>
      <label>Meta de receita do mês (R$)<input inputMode="decimal" value={goal} onChange={e => setGoal(e.target.value)} placeholder="Opcional"/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="inline-actions">{!profile.demo && profiles.filter(p => !p.demo).length > 1 && <button type="button" className="button ghost danger" onClick={() => void remove()}><Trash2 size={14}/> Excluir perfil</button>}<button className="button primary">Salvar</button></div>
    </form>
    <article className="panel glass settings-form">
      <h2>O app</h2>
      {!standalone && <div className="setting-line"><Smartphone size={18}/><div><strong>Instalar no celular</strong><span>{onInstall ? 'Abre em tela cheia, funciona sem internet e protege os dados.' : isIos ? 'No Safari: toque em Compartilhar e depois em "Adicionar à Tela de Início".' : 'No menu do navegador, escolha "Instalar app" ou "Adicionar à tela inicial".'}</span></div>{onInstall && <button type="button" className="button secondary" onClick={onInstall}>Instalar</button>}</div>}
      <div className="setting-line"><FileSpreadsheet size={18}/><div><strong>Levar os dados para uma planilha</strong><span>Todos os lançamentos deste perfil, para Excel ou Google Planilhas.</span></div><button type="button" className="button secondary" onClick={() => void sheet()} disabled={!items.length}>Exportar</button></div>
      <div className="setting-line"><FlaskConical size={18}/><div><strong>Dados de exemplo</strong><span>Um perfil fictício para conhecer os recursos. Não se mistura com os seus dados.</span></div><button type="button" className="button secondary" onClick={() => void (profile.demo ? leaveDemo() : startDemo())}>{profile.demo ? 'Sair do exemplo' : 'Ver exemplo'}</button></div>
      {__COMPANY__ && <div className="setting-line"><LifeBuoy size={18}/><div><strong>Atendimento</strong><span>{__COMPANY__.email}. Veja também os <a href={`${import.meta.env.BASE_URL}termos/`} target="_blank" rel="noopener">termos de uso</a> e a <a href={`${import.meta.env.BASE_URL}privacidade/`} target="_blank" rel="noopener">privacidade</a>.</span></div><a className="button secondary" href={`mailto:${__COMPANY__.email}`}>Escrever</a></div>}
      <div className="setting-line"><Scale size={18}/><div><strong>Licenças</strong><span>Componentes de terceiros usados no app.</span></div><button type="button" className="button secondary" onClick={() => setLicenses(true)}>Ver</button></div>
    </article>
    {licenses && <Licenses onClose={() => setLicenses(false)}/>}
    {adjust && <BalanceModal onClose={() => setAdjust(false)}/>}
  </section>
}

function Licenses({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('Carregando…')
  useEffect(() => { fetch(`${import.meta.env.BASE_URL}licencas.txt`).then(r => (r.ok ? r.text() : Promise.reject())).then(setText).catch(() => setText('Não foi possível abrir agora. Conecte-se à internet e tente de novo.')) }, [])
  return <Modal title="Licenças de terceiros" className="wide" onClose={onClose}><pre className="licenses" tabIndex={0}>{text}</pre></Modal>
}
