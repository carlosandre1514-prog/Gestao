import { useEffect, useState, type FormEvent } from 'react'
import { Camera, Download, GitMerge, Pencil, Plus, Printer, ShieldCheck, ShieldAlert, Target, Trash2 } from 'lucide-react'
import type { Category, FinanceProfile, Goal, Transaction, TransactionKind } from '../types'
import { byCategory, fmtDate, money, parseAmount, totals } from '../lib/finance'
import { buildColorMap, EXPENSE_CATEGORIES, INCOME_CATEGORIES, METHOD_LABEL, OTHER_COLOR } from '../lib/categories'
import CategoryModal from './CategoryModal'
import { changesSinceBackup, exportBackup, lastBackupAt, markBackupDone, mergeBackup, nowIso, receiptUrl, storageInfo, type MergeResult } from '../lib/db'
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
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/* ───────────── Backup (fica no menu "Mais") ───────────── */
export function BackupView() {
  const [info, setInfo] = useState<{ persisted: boolean; usage: number; quota: number } | null>(null)
  const [changes, setChanges] = useState<Awaited<ReturnType<typeof changesSinceBackup>> | null>(null)
  const [msg, setMsg] = useState('')
  const [merged, setMerged] = useState<MergeResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState(lastBackupAt())
  const refresh = () => { void storageInfo().then(setInfo); void changesSinceBackup().then(setChanges) }
  useEffect(refresh, [])

  async function backup() {
    setBusy(true); setMsg(''); setMerged(null)
    const startedAt = nowIso()
    try { await shareOrDownload(await exportBackup()); markBackupDone(startedAt); setLast(startedAt); setMsg('Backup feito. Pode apagar os arquivos de backup antigos: este já tem tudo.'); refresh() }
    catch (e) { if ((e as Error).name !== 'AbortError') setMsg((e as Error).message) }
    setBusy(false)
  }
  async function merge(file: File | undefined) {
    if (!file) return
    setBusy(true); setMsg(''); setMerged(null)
    try { setMerged(await mergeBackup(file)); refresh() }
    catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  const pending = changes ? changes.created + changes.updated + changes.removed : 0

  return <section className="backup-grid">
    <article className="panel glass backup-main">
      <h2>Backup de todos os dados</h2>
      <p className="muted">Inclui <b>tudo</b> do app: todos os perfis, lançamentos, metas, categorias, comprovantes digitais e as fotos.</p>

      <div className="backup-status">
        <div><span>Último backup</span><strong>{last ? new Date(last).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Nunca'}</strong></div>
        <div><span>Mudanças desde então</span><strong className={pending ? 'warn' : 'positive'}>{changes ? (pending ? plural(pending, 'mudança', 'mudanças') : 'Nenhuma') : '…'}</strong></div>
      </div>
      {changes && pending > 0 && <ul className="change-list">
        {changes.created > 0 && <li><i className="dot new"/>{plural(changes.created, 'item novo', 'itens novos')}</li>}
        {changes.updated > 0 && <li><i className="dot upd"/>{plural(changes.updated, 'item alterado', 'itens alterados')}</li>}
        {changes.removed > 0 && <li><i className="dot del"/>{plural(changes.removed, 'item excluído', 'itens excluídos')}</li>}
      </ul>}
      {changes && <small className="muted">No total: {plural(changes.total, 'registro', 'registros')} e {plural(changes.photos, 'foto', 'fotos')}.</small>}

      <button className="button primary big" onClick={() => void backup()} disabled={busy}><Download size={17}/> {busy ? 'Aguarde…' : 'Fazer backup dos dados'}</button>
      {msg && <p className="muted small">{msg}</p>}
    </article>

    <article className="panel glass">
      <h2>Juntar com um backup</h2>
      <p className="muted">Escolha um arquivo de backup (de outro aparelho ou de antes de reinstalar). O app <b>mescla</b> com o que já está aqui — nada é apagado nem repetido.</p>
      <label className={`button secondary ${busy ? 'disabled' : ''}`}><GitMerge size={15}/> Escolher arquivo de backup<input type="file" accept="application/json,.json" hidden onChange={e => { void merge(e.target.files?.[0]); e.target.value = '' }}/></label>
      {merged && <div className="merge-result">
        <strong>{merged.added + merged.updated + merged.removed + merged.photos ? 'Dados mesclados' : 'Tudo já estava em dia'}</strong>
        <span>{plural(merged.added, 'item acrescentado', 'itens acrescentados')}{merged.details ? ` (${merged.details})` : ''} · {plural(merged.updated, 'atualizado', 'atualizados')} · {plural(merged.same, 'já igual', 'já iguais')}{merged.removed ? ` · ${plural(merged.removed, 'excluído', 'excluídos')}` : ''}{merged.photos ? ` · ${plural(merged.photos, 'foto nova', 'fotos novas')}` : ''}</span>
        <button className="button secondary" onClick={() => location.reload()}>Ver os dados</button>
      </div>}
    </article>

    <article className="panel glass help-panel">
      <h2>Como funciona</h2>
      <ul className="how-list">
        <li><b>Sem duplicar:</b> cada lançamento tem uma identificação própria e a data da última alteração. Ao juntar backups, o que já existe é comparado e só o que é novo entra; se algo mudou, fica a versão mais recente.</li>
        <li><b>Exclusões respeitadas:</b> o que você apagou não volta ao juntar um backup antigo.</li>
        <li><b>Sempre a versão completa:</b> o celular não deixa o app editar um arquivo já salvo, então cada backup é um arquivo novo com tudo atualizado. Guarde só o mais recente.</li>
      </ul>
      {info && <div className={`storage-status ${info.persisted ? 'ok' : 'warn'}`}>
        {info.persisted ? <ShieldCheck size={18}/> : <ShieldAlert size={18}/>}
        <div><strong>{info.persisted ? 'Armazenamento protegido' : 'Armazenamento não protegido'}</strong>
          <span>{info.persisted ? 'O sistema não vai apagar estes dados por falta de espaço.' : 'Instale o app na tela inicial para o celular proteger os dados.'} Usando {mb(info.usage)}.</span></div>
      </div>}
      <p className="muted small">Os dados ficam só neste aparelho. Desinstalar o app ou limpar os dados do navegador apaga tudo — por isso vale fazer backup de vez em quando.</p>
    </article>
  </section>
}

/* ───────────── Categorias ───────────── */
export function CategoriesView({ items, custom, onDelete }: { items: Transaction[]; custom: Category[]; onDelete: (c: Category) => Promise<void> }) {
  const [editing, setEditing] = useState<{ cat?: Category | null; kind: TransactionKind } | null>(null)
  const count = (name: string, kind: TransactionKind) => items.filter(t => t.kind === kind && t.category === name).length

  const block = (kind: TransactionKind) => {
    const mine = custom.filter(c => c.kind === kind)
    const defaults = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
    const ranked = [...defaults].sort((a, b) => count(b, kind) - count(a, kind)).filter(n => count(n, kind) > 0)
    const auto = buildColorMap(ranked, mine)
    return <article className="panel glass cat-block">
      <div className="panel-heading"><div><div><h2>{kind === 'income' ? 'Categorias de receita' : 'Categorias de despesa'}</h2><p>{mine.length ? plural(mine.length, 'criada por você', 'criadas por você') : 'Nenhuma criada por você ainda'}</p></div></div>
        <button className="button secondary" onClick={() => setEditing({ kind })}><Plus size={15}/> Nova</button></div>
      {mine.length > 0 && <div className="cat-list">{mine.map(c => <div className="cat-item" key={c.id}>
        <i style={{ background: c.color }}/><div><strong>{c.name}</strong><span>{plural(count(c.name, kind), 'lançamento', 'lançamentos')} neste perfil</span></div>
        <button className="icon-button" onClick={() => setEditing({ cat: c, kind })} aria-label={`Editar ${c.name}`}><Pencil size={15}/></button>
        <button className="icon-button" onClick={() => { const n = count(c.name, kind); if (confirm(`Excluir a categoria "${c.name}"?${n ? `\n\n${n} lançamento(s) continuam com esse nome, mas aparecem em "Outras" nos gráficos.` : ''}`)) void onDelete(c) }} aria-label={`Excluir ${c.name}`}><Trash2 size={15}/></button>
      </div>)}</div>}
      <span className="field-label">Padrão do app</span>
      <div className="cat-chips">{defaults.map(n => <span key={n} className="cat-chip"><i style={{ background: auto.get(n) ?? OTHER_COLOR }}/>{n}</span>)}</div>
    </article>
  }

  return <section className="cat-grid">
    {block('expense')}
    {block('income')}
    <p className="muted small cat-note">As categorias padrão recebem cores automáticas conforme o uso; as que ficam cinza aparecem como “Outras” nos gráficos. As suas sempre aparecem com a cor que você escolheu.</p>
    {editing && <CategoryModal initial={editing.cat} kind={editing.kind} onClose={() => setEditing(null)}/>}
  </section>
}
