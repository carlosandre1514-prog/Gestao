import { useEffect, useState, type FormEvent } from 'react'
import { Camera, Download, Printer, ShieldCheck, ShieldAlert, Target, Trash2, Upload } from 'lucide-react'
import type { FinanceProfile, Goal, Transaction } from '../types'
import { byCategory, fmtDate, money, parseAmount, totals } from '../lib/finance'
import { METHOD_LABEL } from '../lib/categories'
import { exportBackup, importBackup, lastBackupAt, markBackupDone, receiptUrl, storageInfo } from '../lib/db'
import ProfileIcon, { IconPicker } from './ProfileIcon'
import DigitalReceiptView from './receipt/DigitalReceiptView'

/* ───────────── Comprovantes ───────────── */
export function ReceiptsView({ items, onEdit, onReceipt }: { items: Transaction[]; onEdit: (t: Transaction) => void; onReceipt: () => void }) {
  const list = items.filter(t => t.receipt || t.receipt_path)
  const total = list.reduce((s, t) => s + Number(t.amount), 0)
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    const photos = list.filter(t => !t.receipt && t.receipt_path)
    void Promise.all(photos.map(async t => [t.id, await receiptUrl(t.receipt_path!)] as const)).then(pairs => {
      if (alive) setUrls(Object.fromEntries(pairs.filter(([, u]) => u)) as Record<string, string>)
    })
    return () => { alive = false }
  }, [list.map(t => t.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps

  return <section className="panel glass">
    <div className="panel-heading spaced"><div><div><h2>Histórico de comprovantes</h2><p>{list.length} comprovante(s) · {money(total)} no período · toque para abrir</p></div></div><button className="button primary" onClick={onReceipt}><Camera size={16}/> Enviar comprovante</button></div>
    {list.length === 0 ? <div className="empty-state compact"><Camera size={28}/><strong>Nenhum comprovante neste período</strong><span>Tire foto da nota fiscal ou do comprovante: o app lê cada informação e monta um comprovante digital que fica guardado aqui.</span></div> :
      <div className="receipt-shelf">{list.map(t => <button key={t.id} className="shelf-item" onClick={() => onEdit(t)} aria-label={`Abrir comprovante de ${t.merchant ?? t.description}`}>
        {t.receipt ? <DigitalReceiptView r={t.receipt} compact/> : <div className="receipt-img">{urls[t.id] ? <img src={urls[t.id]} alt="" loading="lazy"/> : <Camera/>}</div>}
        <div className="receipt-meta"><strong>{t.merchant || t.description}</strong><span>{fmtDate(t.occurred_on)}{t.occurred_time ? ` · ${t.occurred_time.slice(0, 5)}` : ''} · {t.category}</span><b className="negative">{money(Number(t.amount))}</b></div>
      </button>)}</div>}
  </section>
}

/* ───────────── Metas ───────────── */
export function GoalsView({ goals, onSave, onDelete }: { goals: Goal[]; onSave: (d: { name: string; target: number; saved: number; deadline: string | null }, id?: string) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [editing, setEditing] = useState<Goal | 'new' | null>(null)
  const [deposit, setDeposit] = useState<Record<string, string>>({})
  const [error, setError] = useState('')

  async function addDeposit(g: Goal) {
    const v = parseAmount(deposit[g.id] ?? '')
    if (!Number.isFinite(v) || v === 0) return
    try { await onSave({ name: g.name, target: Number(g.target), saved: Math.max(0, Number(g.saved) + v), deadline: g.deadline }, g.id); setDeposit(d => ({ ...d, [g.id]: '' })) } catch (e) { setError((e as Error).message) }
  }

  return <section className="panel glass">
    <div className="panel-heading spaced"><div><div><h2>Metas financeiras</h2><p>Reserve dinheiro para seus objetivos</p></div></div><button className="button primary" onClick={() => setEditing('new')}>Nova meta</button></div>
    {error && <p className="form-error">{error}</p>}
    {goals.length === 0 && !editing && <div className="empty-state compact"><Target size={28}/><strong>Defina sua primeira meta</strong><span>Ex.: reserva de emergência, viagem, troca de notebook.</span></div>}
    {editing && <GoalForm goal={editing === 'new' ? null : editing} onCancel={() => setEditing(null)} onSave={async (d, id) => { await onSave(d, id); setEditing(null) }}/>}
    <div className="goal-grid">{goals.map(g => {
      const pct = Math.min(100, (Number(g.saved) / Number(g.target)) * 100)
      return <article key={g.id} className="goal-card-item">
        <div className="goal-top"><strong>{g.name}</strong><button className="text-button" onClick={() => setEditing(g)}>Editar</button></div>
        <div className="goal-values"><b>{money(Number(g.saved))}</b><span>de {money(Number(g.target))}</span></div>
        <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }}/></div>
        <small className="muted">{pct.toFixed(0)}% {g.deadline ? `· até ${fmtDate(g.deadline)}` : ''}</small>
        <div className="goal-deposit"><input inputMode="decimal" placeholder="Guardar R$ (ou -R$ para retirar)" value={deposit[g.id] ?? ''} onChange={e => setDeposit(d => ({ ...d, [g.id]: e.target.value }))}/><button className="button secondary" onClick={() => void addDeposit(g)}>OK</button></div>
        <button className="text-button danger" onClick={() => { if (confirm('Excluir meta?')) void onDelete(g.id) }}><Trash2 size={12}/> Excluir</button>
      </article>
    })}</div>
  </section>
}

function GoalForm({ goal, onSave, onCancel }: { goal: Goal | null; onSave: (d: { name: string; target: number; saved: number; deadline: string | null }, id?: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(goal ? String(goal.target).replace('.', ',') : '')
  const [saved, setSaved] = useState(goal ? String(goal.saved).replace('.', ',') : '0')
  const [deadline, setDeadline] = useState(goal?.deadline ?? '')
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const t = parseAmount(target), s = parseAmount(saved || '0')
    if (!name.trim() || !(t > 0) || !(s >= 0)) { setError('Preencha nome e valores válidos.'); return }
    try { await onSave({ name: name.trim(), target: t, saved: s, deadline: deadline || null }, goal?.id) } catch (err) { setError((err as Error).message) }
  }
  return <form className="inline-form" onSubmit={submit}>
    <label>Nome<input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Reserva de emergência"/></label>
    <label>Valor alvo (R$)<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)}/></label>
    <label>Já guardado (R$)<input inputMode="decimal" value={saved} onChange={e => setSaved(e.target.value)}/></label>
    <label>Prazo<input type="date" value={deadline} onChange={e => setDeadline(e.target.value)}/></label>
    <div className="inline-actions">{error && <span className="form-error">{error}</span>}<button type="button" className="button ghost" onClick={onCancel}>Cancelar</button><button className="button primary">Salvar meta</button></div>
  </form>
}

/* ───────────── Relatório / PDF do mês ───────────── */
export function ReportView({ items, profile, periodLabel }: { items: Transaction[]; profile: FinanceProfile | null; periodLabel: string }) {
  const t = totals(items)
  const exp = byCategory(items, 'expense')
  const inc = byCategory(items, 'income')
  const sorted = [...items].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || (a.occurred_time ?? '').localeCompare(b.occurred_time ?? ''))
  return <section className="panel glass report">
    <div className="panel-heading spaced no-print"><div><div><h2>Relatório do período</h2><p>Gere um PDF para guardar ou enviar ao contador</p></div></div><button className="button primary" onClick={() => window.print()}><Printer size={16}/> Gerar PDF</button></div>
    <div className="print-area">
      <header className="report-head"><h1>{profile?.name ?? 'Finora'} — {periodLabel}</h1><p>Relatório gerado em {new Date().toLocaleString('pt-BR')}</p></header>
      <div className="report-kpis"><div><span>Receitas</span><b>{money(t.income)}</b></div><div><span>Despesas</span><b>{money(t.expense)}</b></div><div><span>Lucro</span><b className={t.balance < 0 ? 'negative' : 'positive'}>{money(t.balance)}</b></div><div><span>Lançamentos</span><b>{items.length}</b></div></div>
      <div className="report-cols">
        <table className="data-table"><thead><tr><th>Despesas por categoria</th><th className="num">Valor</th><th className="num">%</th></tr></thead><tbody>{exp.map(c => <tr key={c.name}><td>{c.name}</td><td className="num">{money(c.value)}</td><td className="num">{c.pct.toFixed(1)}%</td></tr>)}{!exp.length && <tr><td colSpan={3} className="muted">—</td></tr>}</tbody></table>
        <table className="data-table"><thead><tr><th>Receitas por categoria</th><th className="num">Valor</th><th className="num">%</th></tr></thead><tbody>{inc.map(c => <tr key={c.name}><td>{c.name}</td><td className="num">{money(c.value)}</td><td className="num">{c.pct.toFixed(1)}%</td></tr>)}{!inc.length && <tr><td colSpan={3} className="muted">—</td></tr>}</tbody></table>
      </div>
      <table className="data-table full"><thead><tr><th>Data</th><th>Hora</th><th>Descrição</th><th>Onde</th><th>Categoria</th><th>Forma</th><th className="num">Valor</th></tr></thead>
        <tbody>{sorted.map(x => <tr key={x.id}><td>{fmtDate(x.occurred_on)}</td><td>{x.occurred_time?.slice(0, 5) ?? ''}</td><td>{x.description}{x.is_fixed ? ' (fixa)' : ''}</td><td>{x.merchant ?? ''}</td><td>{x.category}</td><td>{x.kind === 'income' ? 'Entrada' : METHOD_LABEL[x.method]}</td><td className={`num ${x.kind === 'income' ? 'positive' : 'negative'}`}>{x.kind === 'income' ? '+' : '−'} {money(Number(x.amount))}</td></tr>)}</tbody>
      </table>
    </div>
  </section>
}

/* ───────────── Configurações ───────────── */
export function SettingsView({ profile, onUpdate, onDelete, canDelete }: { profile: FinanceProfile | null; onUpdate: (patch: Partial<FinanceProfile>) => Promise<void>; onDelete: () => Promise<void>; canDelete: boolean }) {
  const [name, setName] = useState(profile?.name ?? '')
  const [emoji, setEmoji] = useState(profile?.emoji ?? 'carteira')
  const [opening, setOpening] = useState(String(profile?.opening_balance ?? 0).replace('.', ','))
  const [goal, setGoal] = useState(String(profile?.monthly_goal ?? 0).replace('.', ','))
  const [msg, setMsg] = useState('')
  useEffect(() => { setName(profile?.name ?? ''); setEmoji(profile?.emoji ?? 'carteira'); setOpening(String(profile?.opening_balance ?? 0).replace('.', ',')); setGoal(String(profile?.monthly_goal ?? 0).replace('.', ',')) }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!profile) return null
  async function save(e: FormEvent) {
    e.preventDefault()
    const o = parseAmount(opening || '0'), g = parseAmount(goal || '0')
    if (!name.trim() || !Number.isFinite(o) || !Number.isFinite(g) || g < 0) { setMsg('Confira os valores.'); return }
    try { await onUpdate({ name: name.trim(), emoji, opening_balance: o, monthly_goal: g }); setMsg('Salvo.') } catch (err) { setMsg((err as Error).message) }
  }
  return <section className="settings-grid">
    <form className="panel glass settings-form" onSubmit={save}>
      <h2 className="with-icon"><span className="profile-badge"><ProfileIcon name={profile.emoji} size={16}/></span>Perfil “{profile.name}”</h2>
      <label>Nome<input value={name} onChange={e => setName(e.target.value)}/></label>
      <div><span className="field-label">Ícone</span><IconPicker value={emoji} onChange={setEmoji}/></div>
      <label>Saldo inicial em conta (R$)<input inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)}/><small className="muted">Quanto havia na conta antes do primeiro lançamento. Usado em “Saldo em conta agora”.</small></label>
      <label>Meta de receita do mês (R$)<input inputMode="decimal" value={goal} onChange={e => setGoal(e.target.value)}/></label>
      <div className="inline-actions">{msg && <span className="muted">{msg}</span>}{canDelete && <button type="button" className="button ghost danger" onClick={() => { if (confirm(`Excluir o perfil "${profile.name}" e TODOS os lançamentos dele?`)) void onDelete() }}><Trash2 size={14}/> Excluir perfil</button>}<button className="button primary">Salvar</button></div>
    </form>
    <DataPanel/>
  </section>
}

/* ───────────── Seus dados: armazenamento local e backup ───────────── */
export async function shareOrDownload(file: File) {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: 'Backup do Finora' }); return } catch (e) { if ((e as Error).name === 'AbortError') throw e }
  }
  const url = URL.createObjectURL(file)
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

function DataPanel() {
  const [info, setInfo] = useState<{ persisted: boolean; usage: number; quota: number } | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState(lastBackupAt())
  useEffect(() => { void storageInfo().then(setInfo) }, [])

  async function backup() {
    setBusy(true); setMsg('')
    try { await shareOrDownload(await exportBackup()); markBackupDone(); setLast(lastBackupAt()); setMsg('Backup gerado.') }
    catch (e) { if ((e as Error).name !== 'AbortError') setMsg((e as Error).message) }
    setBusy(false)
  }
  async function restore(file: File | undefined) {
    if (!file || !confirm('Restaurar este backup? Os dados atuais do aparelho serão substituídos pelos do arquivo.')) return
    setBusy(true); setMsg('')
    try { const r = await importBackup(file); alert(`Backup restaurado: ${r.transactions} lançamentos em ${r.profiles} perfil(is).`); location.reload() }
    catch (e) { setMsg((e as Error).message); setBusy(false) }
  }

  return <article className="panel glass help-panel">
    <h2>Seus dados</h2>
    <p>Tudo — lançamentos, metas e fotos dos comprovantes — fica salvo <b>só neste aparelho</b>, no banco interno do app. Nada é enviado para a internet, e o app funciona sem conexão.</p>
    {info && <div className={`storage-status ${info.persisted ? 'ok' : 'warn'}`}>
      {info.persisted ? <ShieldCheck size={18}/> : <ShieldAlert size={18}/>}
      <div><strong>{info.persisted ? 'Armazenamento protegido' : 'Armazenamento não protegido'}</strong>
        <span>{info.persisted ? 'O sistema não vai apagar estes dados por falta de espaço.' : 'Instale o app na tela inicial para o celular proteger os dados.'} Usando {mb(info.usage)}.</span></div>
    </div>}
    <p className="muted small">Atenção: desinstalar o app ou limpar os dados do navegador apaga tudo. Por isso, faça um backup de vez em quando e guarde o arquivo onde quiser.</p>
    <div className="data-actions">
      <button className="button primary" onClick={() => void backup()} disabled={busy}><Download size={15}/> Fazer backup</button>
      <label className={`button secondary ${busy ? 'disabled' : ''}`}><Upload size={15}/> Restaurar backup<input type="file" accept="application/json,.json" hidden onChange={e => void restore(e.target.files?.[0])}/></label>
    </div>
    <span className="muted small">{last ? `Último backup: ${new Date(last).toLocaleString('pt-BR')}` : 'Nenhum backup feito ainda.'}</span>
    {msg && <span className="muted small">{msg}</span>}
  </article>
}
