import { useEffect, useRef, useState } from 'react'
import { BadgeCheck, Check, CreditCard, LoaderCircle, LogOut, QrCode, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import { PLANS, REFUND_DAYS, TRIAL_DAYS, type PayMethod, type PlanId } from '../../../supabase/functions/_shared/plans.ts'
import * as account from '../../lib/account'
import { maskCnpj } from '../../lib/cnpj'
import { fmtDate, money, plural } from '../../lib/finance'
import { statusText } from '../../lib/planText'
import { markPaying, type Plan } from '../../lib/useAccess'
import type { Cloud } from '../../lib/useCloud'
import { useFeedback } from '../ui/Feedback'
import Modal from '../ui/Modal'

const page = (name: string) => `${import.meta.env.BASE_URL}${name}/`
const INCLUDED = ['Lançamentos, fotos e perfis sem limite', 'Leitura de comprovante no próprio aparelho', 'Cartões, faturas, parcelas e contas fixas', 'Limites, metas, relatório e planilha', 'Cópia automática e criptografada na nuvem', 'Os mesmos dados no celular e no computador']

/* Teste grátis, planos e conta. Só existe quando as vendas estão ligadas. */
export default function PlanView({ plan, cloud }: { plan: Plan; cloud: Cloud }) {
  const { access, email, payment, check, adopt, refreshEmail } = plan
  const { ask, toast } = useFeedback()
  const [login, setLogin] = useState<{ plan: PlanId; method: PayMethod } | 'enter' | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [slow, setSlow] = useState(false)
  const license = 'license' in access ? access.license : null
  // quem já paga todo mês vê só a opção de passar para o anual
  const months = access.state === 'active' && license!.renews ? PLANS[license!.plan as PlanId]?.months ?? 99 : 0
  const offers = access.state === 'stale' ? [] : (Object.keys(PLANS) as PlanId[]).filter(id => PLANS[id].months > months)
  const status = statusText(access)

  // depois da tela de pagamento, pergunta ao servidor até a confirmação chegar
  const pending = !!payment && !!email, waiting = pending && !!payment.back
  const wasPending = useRef(false)
  useEffect(() => {
    if (!pending) { if (wasPending.current && license) toast('Pagamento confirmado. Assinatura ativa!'); wasPending.current = false; return }
    wasPending.current = true; setSlow(false)
    let tries = 0
    const timer = window.setInterval(() => { if (++tries > 40) { window.clearInterval(timer); setSlow(true) } else void check().catch(() => {}) }, 3000)
    return () => window.clearInterval(timer)
  }, [pending, check]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Roda um pedido ao servidor mostrando o andamento e o erro em português. */
  async function run<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
    setBusy(name); setError('')
    try { return await work() } catch (e) { setError((e as Error).message); if (e instanceof account.SignedOut) { refreshEmail(); setLogin('enter') } } finally { setBusy('') }
  }
  async function buy(id: PlanId, method: PayMethod) {
    if (!account.currentEmail()) { setLogin({ plan: id, method }); return }
    await run(`${id}-${method}`, async () => { const { url } = await account.subscribe(id, method); markPaying(license?.until); location.assign(url) })
  }
  async function cancel() {
    const days = (Date.now() - Date.parse(license!.since)) / 86400_000, back = days <= REFUND_DAYS
    const until = fmtDate(license!.until)
    const choice = await ask({
      title: 'Cancelar a assinatura?', cancel: 'Continuar assinando',
      body: back ? `Você assinou há menos de ${REFUND_DAYS} dias, então pode receber tudo de volta.` : 'Você não será cobrado de novo. Seus lançamentos continuam no aparelho.',
      choices: [...(license!.renews ? [{ id: 'stop', label: 'Parar de renovar', hint: `Uso liberado até ${until}` }] : []), ...(back ? [{ id: 'refund', label: 'Cancelar e receber o dinheiro de volta', hint: 'O acesso termina agora', tone: 'danger' as const }] : [])],
    })
    if (choice) await run('cancel', async () => { await adopt((await account.cancelPlan(choice === 'refund')).license); toast(choice === 'refund' ? 'Devolução pedida. No cartão, pode levar até a próxima fatura.' : `Pronto: não renova mais. Uso liberado até ${until}.`) })
  }
  async function remove() {
    if (await ask({ title: 'Excluir a sua conta?', body: 'Apaga do servidor o seu e-mail, a assinatura e a cópia na nuvem, sem devolução do período já pago. Os lançamentos continuam neste aparelho.', choices: [{ id: 'ok', label: 'Excluir minha conta', tone: 'danger' }] }))
      await run('remove', async () => { await account.deleteAccount(); cloud.reread(); await adopt(null); toast('Conta excluída.') })
  }
  async function leave() {
    if (cloud.on && !await ask({ title: 'Sair da conta?', body: <>A cópia na nuvem desliga neste aparelho. Para ligar de novo, você vai precisar do código <b className="code">{cloud.code}</b>.</>, choices: [{ id: 'ok', label: 'Já guardei, pode sair', tone: 'danger' }] })) return
    account.leave(); cloud.reread(); await adopt(null)
  }
  const canRefund = !!license && license.plan in PLANS && Date.now() - Date.parse(license.since) <= REFUND_DAYS * 86400_000

  return <section className="plan-page">
    <article className={`panel glass plan-status ${status.tone}`}>
      <span className="plan-icon" aria-hidden="true">{waiting ? <LoaderCircle className="spin" size={22}/> : <BadgeCheck size={22}/>}</span>
      <div><h2>{waiting ? 'Confirmando seu pagamento…' : status.title}</h2>
        <p>{waiting ? (slow ? 'Ainda não apareceu por aqui. Às vezes leva alguns minutos: o app confere de novo sempre que você abrir.' : 'Leva alguns segundos. Pode deixar esta tela aberta.') : status.text}</p>
        {access.state === 'trial' && access.ends && !waiting && <div className="progress" role="progressbar" aria-label="Teste grátis" aria-valuemin={0} aria-valuemax={TRIAL_DAYS} aria-valuenow={TRIAL_DAYS - access.left}><i style={{ width: `${Math.max(3, ((TRIAL_DAYS - access.left) / TRIAL_DAYS) * 100)}%` }}/></div>}
        {license?.pay_url && !waiting && <a className="button primary" href={license.pay_url} onClick={() => markPaying(license.until)}><CreditCard size={16}/> Pagar agora</a>}
        {access.state === 'stale' && <button className="button primary" disabled={!!busy} onClick={() => void run('check', check)}><RefreshCw size={16}/> {busy === 'check' ? 'Confirmando…' : 'Confirmar'}</button>}
      </div>
    </article>
    {error && <p className="form-error" role="alert">{error}</p>}

    {offers.length > 0 && <>
      {license?.pay_url && <p className="muted plan-or">Prefere outro cartão ou outro plano? Escolha abaixo: a cobrança antiga é cancelada.</p>}
      <div className="plan-cards">{offers.map(id => {
        const p = PLANS[id], free = Math.round(p.months - p.price / PLANS.mensal.price)
        return <article key={id} className={`panel glass plan-card ${free > 0 ? 'best' : ''}`} aria-label={`Plano ${p.name}`}>
          <div className="plan-name"><h2>{p.name}</h2>{free > 0 && <em>{plural(free, 'mês grátis', 'meses grátis')}</em>}</div>
          <p className="plan-price"><strong>{money(p.price)}</strong> por {p.months === 1 ? 'mês' : 'ano'}</p>
          <p className="muted small">{p.months === 1 ? 'Cancele quando quiser, direto no app.' : `Sai por ${money(p.price / p.months)} por mês.${months ? ' Os dias que sobram do seu plano são somados.' : ''}`}</p>
          {p.methods.map(m => <button key={m} className={`button big ${m === 'card' ? 'primary' : 'secondary'}`} disabled={!!busy || waiting} onClick={() => void buy(id, m)}>
            {m === 'card' ? <CreditCard size={17}/> : <QrCode size={17}/>}{busy === `${id}-${m}` ? 'Abrindo o pagamento…' : m === 'card' ? 'Assinar com cartão' : 'Pagar com Pix'}</button>)}
          {p.methods.includes('pix') && <small className="muted">No Pix o ano é pago de uma vez e não renova sozinho.</small>}
        </article>
      })}</div>
      <article className="panel glass plan-more">
        <ul className="plan-list">{INCLUDED.map(t => <li key={t}><Check size={16} aria-hidden="true"/>{t}</li>)}</ul>
        <p className="muted small"><ShieldCheck size={16} aria-hidden="true"/> <span>Você paga na página segura do Asaas: o app não vê o número do cartão. Se não gostar, tem {REFUND_DAYS} dias para receber tudo de volta. Veja os <a href={page('termos')} target="_blank" rel="noopener">termos de uso</a> e a <a href={page('privacidade')} target="_blank" rel="noopener">privacidade</a>.</span></p>
      </article>
    </>}

    <article className="panel glass settings-form plan-account">
      <h2>Sua conta</h2>
      {email ? <>
        <div className="setting-line"><UserRound size={18}/><div><strong>{email}</strong><span>{cloud.on ? 'A conta guarda o e-mail, o plano e a cópia criptografada dos seus dados.' : 'A conta guarda o e-mail, o plano e os pagamentos. Seus lançamentos ficam neste aparelho.'}</span></div></div>
        <div className="inline-actions">
          <button type="button" className="button secondary" disabled={!!busy} onClick={() => void run('check', async () => { const l = await check(); toast(l ? 'Situação atualizada.' : 'Nenhum pagamento encontrado nesta conta.') })}><RefreshCw size={15}/> {busy === 'check' ? 'Conferindo…' : 'Conferir assinatura'}</button>
          {license && access.state !== 'ended' && (license.renews || canRefund) && <button type="button" className="button ghost" disabled={!!busy} onClick={() => void cancel()}>{busy === 'cancel' ? 'Cancelando…' : 'Cancelar assinatura'}</button>}
          <button type="button" className="button ghost" disabled={!!busy} onClick={() => void leave()}><LogOut size={15}/> Sair</button>
          <button type="button" className="button ghost danger" disabled={!!busy} onClick={() => void remove()}><Trash2 size={15}/> Excluir conta</button>
        </div>
      </> : <div className="setting-line"><UserRound size={18}/><div><strong>Já é assinante?</strong><span>Entre com o e-mail usado na compra. Vale para outro celular ou para o computador.</span></div><button type="button" className="button secondary" onClick={() => setLogin('enter')}>Entrar</button></div>}
    </article>

    {__COMPANY__ && <p className="muted small plan-company">Atendimento: <a href={`mailto:${__COMPANY__.email}`}>{__COMPANY__.email}</a>, com resposta em até 5 dias.<br/>{__COMPANY__.razao_social}, CNPJ {maskCnpj(__COMPANY__.cnpj)}. {__COMPANY__.endereco}</p>}

    {login && <Login buying={login !== 'enter'} onClose={() => setLogin(null)} onDone={async () => {
      const next = login; setLogin(null); refreshEmail(); cloud.reread()
      if (next !== 'enter') return buy(next.plan, next.method)
      const l = await run('check', check)
      if (l !== undefined) toast(l ? 'Tudo certo: assinatura encontrada.' : 'Conta aberta. Não há assinatura neste e-mail.')
    }}/>}
  </section>
}

/** Entrada sem senha: um código de 6 números por e-mail. */
function Login({ buying, onClose, onDone }: { buying: boolean; onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  useEffect(() => { if (!wait) return; const t = window.setTimeout(() => setWait(wait - 1), 1000); return () => window.clearTimeout(t) }, [wait])
  const go = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work() } catch (e) { setError((e as Error).message) } setBusy(false) }
  const to = account.cleanEmail(email)
  const send = () => go(async () => { if (!account.isEmail(to)) throw new Error('Confira o e-mail.'); await account.sendCode(to); setSent(true); setCode(''); setWait(60) })
  const enter = (value: string) => go(async () => { if (!/^\d{6}$/.test(value)) throw new Error('O código tem 6 números.'); await account.enter(to, value); onDone() })

  return <Modal title={sent ? 'Digite o código' : buying ? 'Qual é o seu e-mail?' : 'Entrar'} className="ask" busy={busy} onClose={onClose} onSubmit={e => { e.preventDefault(); void (sent ? enter(code) : send()) }}>
    {!sent ? <>
      <p className="modal-sub">{buying ? 'É com ele que você entra na sua assinatura em qualquer aparelho. Não precisa criar senha.' : 'Enviamos um código para o e-mail. Não precisa de senha.'}</p>
      <label>E-mail<input autoFocus type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} placeholder="voce@exemplo.com"/></label>
      <p className="muted small">Ao continuar, você aceita os <a href={page('termos')} target="_blank" rel="noopener">termos de uso</a> e a <a href={page('privacidade')} target="_blank" rel="noopener">política de privacidade</a>.</p>
    </> : <>
      <p className="modal-sub">Enviamos 6 números para <b>{to}</b>. Se não chegar em um minuto, olhe a caixa de spam.</p>
      <label>Código<input autoFocus className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => { const v = e.target.value.replace(/\D/g, ''); setCode(v); if (v.length === 6) void enter(v) }}/></label>
      <div className="inline-actions between"><button type="button" className="text-button" onClick={() => { setSent(false); setError('') }}>Trocar e-mail</button><button type="button" className="text-button" disabled={!!wait || busy} onClick={() => void send()}>{wait ? `Enviar de novo em ${wait}s` : 'Enviar de novo'}</button></div>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button primary big" disabled={busy}>{busy ? 'Um instante…' : sent ? 'Entrar' : 'Receber código'}</button>
  </Modal>
}
