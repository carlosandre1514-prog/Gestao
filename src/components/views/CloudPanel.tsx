import { useEffect, useState } from 'react'
import { CloudUpload, Copy, Download, KeyRound, RefreshCw } from 'lucide-react'
import { BRAND } from '../../brand'
import * as cloud from '../../lib/cloud'
import { shareOrDownload } from '../../lib/share'
import type { Plan } from '../../lib/useAccess'
import type { Cloud } from '../../lib/useCloud'
import { useFeedback } from '../ui/Feedback'
import Modal from '../ui/Modal'

const when = (iso: string) => {
  const d = new Date(iso), time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `hoje às ${time}` : `${d.toLocaleDateString('pt-BR')} às ${time}`
}

/* Cópia automática e criptografada, para não perder nada e usar em mais de um aparelho. Fica no alto da tela de Backup. */
export default function CloudPanel({ cloud: c, plan, onPlans }: { cloud: Cloud; plan: Plan; onPlans: () => void }) {
  const { ask, toast } = useFeedback()
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState(false)
  const [erasing, setErasing] = useState(false)
  const lapsed = !c.push && (plan.access.state === 'ended' || plan.access.state === 'stale') && !!plan.access.license

  async function off() {
    if (await ask({ title: 'Desligar neste aparelho?', body: <>A cópia continua na nuvem e nos seus outros aparelhos. Para ligar aqui de novo, você vai precisar do código <b className="code">{c.code}</b>.</>, choices: [{ id: 'ok', label: 'Desligar neste aparelho', tone: 'danger' }] })) { cloud.unlink(); c.reread() }
  }
  async function erase() {
    if (!await ask({ title: 'Apagar a cópia da nuvem?', body: 'Os dados deste aparelho continuam aqui. Os outros aparelhos param de receber as mudanças.', choices: [{ id: 'ok', label: 'Apagar da nuvem', tone: 'danger' }] })) return
    setErasing(true)
    try { await cloud.eraseCopy(); c.reread(); toast('Cópia apagada da nuvem.') } catch (e) { toast({ text: (e as Error).message, tone: 'error' }) }
    setErasing(false)
  }

  const status = c.busy ? (c.photos ? `Copiando fotos: ${c.photos.done + 1} de ${c.photos.total}…` : 'Copiando…') : c.error ? c.error.text : c.at ? `Em dia. Última cópia ${when(c.at)}.` : 'Ligada. A primeira cópia começa em instantes.'
  return <article className="panel glass cloud-panel">
    <h2><CloudUpload size={19}/> Cópia automática na nuvem</h2>
    {!c.on ? <>
      <p className="muted">Perdeu ou trocou de celular? Seus lançamentos e fotos voltam. E o que você lança no celular aparece no computador.</p>
      <p className="muted small"><KeyRound size={15} aria-hidden="true"/> <span>Tudo sai do aparelho criptografado com um código que só você tem. Nem a equipe do {BRAND.name} consegue ver.</span></p>
      {!plan.email ? <button className="button primary" onClick={onPlans}>Disponível para assinantes</button>
        : c.push || lapsed ? <button className="button primary" onClick={() => setOpen(true)}>{lapsed ? 'Buscar meus dados da nuvem' : 'Ligar cópia automática'}</button>
          : <button className="button primary" onClick={onPlans}>Ver planos</button>}
    </> : <>
      <p className={`cloud-status ${c.error && !c.busy ? 'warn' : ''}`} role="status"><i className={`dot ${c.busy ? 'upd' : c.error ? 'del' : 'new'}`}/>{status}</p>
      {!c.push && !c.busy && <p className="muted small">Seu plano terminou: a cópia guarda o que já estava lá, mas não recebe mudanças novas.</p>}
      {show && <CodeBox code={c.code}/>}
      <div className="inline-actions">
        {c.error?.code && <button className="button primary" onClick={() => setOpen(true)}>Digitar o código novo</button>}
        <button className="button secondary" disabled={c.busy} onClick={() => void c.run()}><RefreshCw size={15}/> {c.push ? 'Copiar agora' : 'Buscar agora'}</button>
        <button className="button ghost" onClick={() => setShow(!show)}><KeyRound size={15}/> {show ? 'Esconder código' : 'Ver código'}</button>
        <button className="button ghost" onClick={() => void off()}>Desligar</button>
        <button className="button ghost danger" disabled={erasing || c.busy} onClick={() => void erase()}>{erasing ? 'Apagando…' : 'Apagar da nuvem'}</button>
      </div>
    </>}
    {open && <LinkModal onClose={() => setOpen(false)} onLinked={() => { setOpen(false); c.reread() }}/>}
  </article>
}

function CodeBox({ code }: { code: string }) {
  const { toast } = useFeedback()
  const text = `Código da cópia na nuvem do ${BRAND.name}:\n\n${code}\n\nGuarde fora do celular. Sem ele, ninguém abre a cópia, nem a equipe do ${BRAND.name}.\n`
  return <div className="code-box"><b className="code">{code}</b>
    <div className="inline-actions">
      <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(code).then(() => toast('Código copiado.'), () => toast({ text: 'Não consegui copiar. Anote o código.', tone: 'error' }))}><Copy size={15}/> Copiar</button>
      <button type="button" className="button secondary" onClick={() => void shareOrDownload(new File([text], `codigo-${BRAND.name.toLowerCase()}.txt`, { type: 'text/plain' })).catch(() => {})}><Download size={15}/> Salvar</button>
    </div>
  </div>
}

/** Liga a cópia: na primeira vez cria o código; nos outros aparelhos, pede o código que já existe. */
function LinkModal({ onClose, onLinked }: { onClose: () => void; onLinked: () => void }) {
  const { ask } = useFeedback()
  const [step, setStep] = useState<'wait' | 'new' | 'enter'>('wait')
  const [code, setCode] = useState('')
  const [kept, setKept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = () => { setCode(cloud.newCode()); setStep('new') }
  useEffect(() => { void cloud.hasCopy().then(has => { if (has) setStep('enter'); else start() }).catch(e => setError((e as Error).message)) }, [])

  async function go(work: () => Promise<void>) { setBusy(true); setError(''); try { await work() } catch (e) { setError((e as Error).message) } setBusy(false) }
  const submit = () => go(async () => {
    if (step === 'enter' && !cloud.isCode(code)) throw new Error('O código tem 20 letras e números.')
    await cloud.link(code); onLinked()
  })
  async function lost() {
    if (await ask({ title: 'Perdeu o código?', body: 'Se ainda tem um aparelho com a cópia ligada, o código aparece nele: menu Mais, Backup, Ver código. Sem o código, a cópia antiga não abre. Dá para apagar e começar outra com o que está neste aparelho.', choices: [{ id: 'ok', label: 'Apagar a cópia antiga e começar outra', tone: 'danger' }] })) await go(async () => { await cloud.eraseCopy(); start() })
  }

  return <Modal title={step === 'new' ? 'Guarde este código' : step === 'enter' ? 'Digite o código da cópia' : 'Cópia automática'} className="ask" busy={busy} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    {step === 'wait' && !error && <p className="modal-sub" role="status">Conferindo sua conta…</p>}
    {step === 'new' && <>
      <p className="modal-sub">Ele é a única chave dos seus dados na nuvem. Se você perder todos os aparelhos <b>e</b> o código, ninguém consegue recuperar, nem nós.</p>
      <CodeBox code={code}/>
      <label className="check"><input type="checkbox" checked={kept} onChange={e => setKept(e.target.checked)}/> Guardei o código fora deste aparelho</label>
    </>}
    {step === 'enter' && <>
      <p className="modal-sub">Esta conta já tem uma cópia. O código aparece no outro aparelho, em Mais, Backup, Ver código.</p>
      <label>Código<input autoFocus className="code" value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" onChange={e => setCode(e.target.value.toUpperCase())}/></label>
      <button type="button" className="text-button" disabled={busy} onClick={() => void lost()}>Perdi o código</button>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {step !== 'wait' && <button className="button primary big" disabled={busy || (step === 'new' && !kept)}>{busy ? 'Um instante…' : step === 'new' ? 'Ligar cópia automática' : 'Abrir minha cópia'}</button>}
  </Modal>
}
