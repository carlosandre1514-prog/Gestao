import { useEffect, useState, type ReactNode } from 'react'
import { Download, GitMerge, ShieldAlert, ShieldCheck } from 'lucide-react'
import { changesSinceBackup, exportBackup, lastBackupAt, markBackupDone, mergeBackup, nowIso, PasswordNeeded, storageInfo, type MergeResult } from '../../lib/db'
import { plural } from '../../lib/finance'
import { shareOrDownload } from '../../lib/share'
import { useFin } from '../../lib/financeContext'
import { BRAND } from '../../brand'
import Modal from '../ui/Modal'

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

/* Backup de tudo, num arquivo só (fica no menu "Mais"). `cloud` é o painel da cópia automática, quando ela existe. */
export default function BackupView({ cloud }: { cloud?: ReactNode }) {
  const { refresh: refreshApp } = useFin()
  const [info, setInfo] = useState<{ persisted: boolean; usage: number; quota: number } | null>(null)
  const [changes, setChanges] = useState<Awaited<ReturnType<typeof changesSinceBackup>> | null>(null)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [merged, setMerged] = useState<MergeResult | null>(null)
  const [busy, setBusy] = useState('')
  const [last, setLast] = useState(lastBackupAt())
  const [protect, setProtect] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [locked, setLocked] = useState<{ file: File; error: string } | null>(null)
  const refresh = () => { void storageInfo().then(setInfo).catch(() => {}); void changesSinceBackup().then(setChanges).catch(() => {}) }
  useEffect(refresh, [])

  async function backup() {
    setMsg(''); setError(''); setMerged(null)
    if (protect && password.length < 8) { setError('Use uma senha com pelo menos 8 caracteres.'); return }
    if (protect && password !== again) { setError('As duas senhas estão diferentes.'); return }
    setBusy('backup')
    const startedAt = nowIso()
    try { await shareOrDownload(await exportBackup(protect ? password : undefined)); markBackupDone(startedAt); setLast(startedAt); setPassword(''); setAgain(''); setMsg('Backup feito. Pode apagar os arquivos antigos: este já tem tudo.'); refresh() }
    catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message) }
    setBusy('')
  }
  async function merge(file: File | undefined, pass?: string) {
    if (!file) return
    setBusy('merge'); setMsg(''); setError(''); setMerged(null)
    try { setMerged(await mergeBackup(file, pass)); setLocked(null); await refreshApp(); refresh() }
    catch (e) { if (e instanceof PasswordNeeded) setLocked({ file, error: pass ? e.message : '' }); else { setLocked(null); setError((e as Error).message) } }
    setBusy('')
  }
  const pending = changes ? changes.created + changes.updated + changes.removed : 0

  return <section className="backup-grid">
    {cloud}
    <article className="panel glass backup-main">
      <h2>Backup de todos os dados</h2>
      <p className="muted">Inclui <b>tudo</b>: perfis, lançamentos, contas fixas, cartões, limites, metas, categorias, comprovantes e fotos.</p>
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
      <label className="check"><input type="checkbox" checked={protect} onChange={e => { setProtect(e.target.checked); setError('') }}/> Proteger o arquivo com senha</label>
      {protect && <div className="password-box">
        <label>Senha<input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}/></label>
        <label>Repita a senha<input type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)}/></label>
        <small className="warn">Anote esta senha. Sem ela ninguém consegue abrir o arquivo, nem quem fez o app.</small>
      </div>}
      <button className="button primary big" onClick={() => void backup()} disabled={!!busy}><Download size={17}/> {busy === 'backup' ? 'Preparando…' : 'Fazer backup dos dados'}</button>
      {msg && <p className="positive small" role="status">{msg}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </article>

    <article className="panel glass">
      <h2>Juntar com um backup</h2>
      <p className="muted">Escolha um arquivo de backup (de outro aparelho ou de antes de reinstalar). O app <b>mescla</b> com o que já está aqui. Nada se repete.</p>
      <label className={`button secondary ${busy ? 'disabled' : ''}`}><GitMerge size={15}/> {busy === 'merge' ? 'Juntando…' : 'Escolher arquivo de backup'}<input type="file" hidden disabled={!!busy} onChange={e => { void merge(e.target.files?.[0]); e.target.value = '' }}/></label>
      {merged && <div className="merge-result" role="status">
        <strong>{merged.added + merged.updated + merged.removed + merged.photos ? 'Dados mesclados' : 'Tudo já estava em dia'}</strong>
        <span>{plural(merged.added, 'item acrescentado', 'itens acrescentados')}{merged.details ? ` (${merged.details})` : ''} · {plural(merged.updated, 'atualizado', 'atualizados')} · {plural(merged.same, 'já igual', 'já iguais')}{merged.removed ? ` · ${plural(merged.removed, 'excluído', 'excluídos')}` : ''}{merged.photos ? ` · ${plural(merged.photos, 'foto nova', 'fotos novas')}` : ''}</span>
      </div>}
    </article>

    <article className="panel glass help-panel">
      <h2>Como funciona</h2>
      <ul className="how-list">
        <li><b>Sem duplicar:</b> cada item tem identificação própria e a data da última alteração. Ao juntar, só o que é novo entra; se algo mudou, fica a versão mais recente.</li>
        <li><b>Exclusões respeitadas:</b> o que você apagou não volta ao juntar um backup antigo.</li>
        <li><b>Sempre completo:</b> cada backup é um arquivo novo com tudo atualizado. Guarde só o mais recente, fora do celular (Drive, e-mail ou computador).</li>
      </ul>
      {info && <div className={`storage-status ${info.persisted ? 'ok' : 'warn'}`}>
        {info.persisted ? <ShieldCheck size={18}/> : <ShieldAlert size={18}/>}
        <div><strong>{info.persisted ? 'Armazenamento protegido' : 'Armazenamento não protegido'}</strong>
          <span>{info.persisted ? 'O sistema não vai apagar estes dados por falta de espaço.' : 'Instale o app na tela inicial para o celular proteger os dados.'} Usando {mb(info.usage)}.</span></div>
      </div>}
      <p className="muted small">Desinstalar o {BRAND.name} ou limpar os dados do navegador apaga tudo deste aparelho. Por isso vale fazer backup de vez em quando.</p>
    </article>
    {locked && <PasswordPrompt error={locked.error} busy={busy === 'merge'} onClose={() => setLocked(null)} onOpen={p => void merge(locked.file, p)}/>}
  </section>
}

function PasswordPrompt({ error, busy, onOpen, onClose }: { error: string; busy: boolean; onOpen: (p: string) => void; onClose: () => void }) {
  const [p, setP] = useState('')
  return <Modal title="Backup protegido por senha" busy={busy} onClose={onClose} onSubmit={e => { e.preventDefault(); if (p) onOpen(p) }}>
    <label>Senha do arquivo<input autoFocus type="password" autoComplete="off" value={p} onChange={e => setP(e.target.value)}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy || !p}>{busy ? 'Abrindo…' : 'Abrir'}</button></div>
  </Modal>
}
