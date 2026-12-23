import { useMemo, useState } from 'react'
import { CalendarClock, CalendarPlus, Check, CircleStop, CreditCard, Plus, Repeat2 } from 'lucide-react'
import type { Recurrence, Transaction } from '../../types'
import { BRAND } from '../../brand'
import { dueLabel, upcomingBills } from '../../lib/due'
import { toIcs } from '../../lib/exporters'
import { fmtDate, fmtDay, money, monthsBetween, normText, sum, todayLocal } from '../../lib/finance'
import { EVERY_LABEL, monthlyWeight } from '../../lib/series'
import { shareOrDownload } from '../../lib/share'
import { useFin } from '../../lib/financeContext'
import { useFeedback } from '../ui/Feedback'

type Props = { onEdit: (t: Transaction) => void; onNewFixed: () => void; onCards: () => void }

/** Contas: o que vence nos próximos 30 dias e tudo o que se repete. */
export default function BillsView({ onEdit, onNewFixed, onCards }: Props) {
  const { items, cards, recurrences, setPaid, payInvoice, stopRecurrence, saveTransaction } = useFin()
  const { act, ask, toast } = useFeedback()
  const [busy, setBusy] = useState(false)
  const today = todayLocal(), now = today.slice(0, 7)
  const dues = useMemo(() => upcomingBills(items, cards, today, 30), [items, cards, today])
  const active = recurrences.filter(r => !r.end || r.end >= now)
  const weight = (kind: Recurrence['kind']) => sum(active.filter(r => r.kind === kind).map(r => ({ amount: monthlyWeight(r) })))

  /** Marcadas como fixas antes de o app repetir sozinho: uma por nome, só as recentes. */
  const loose = useMemo(() => {
    const names = new Set(recurrences.map(r => normText(r.description))), out = new Map<string, Transaction>()
    for (const t of items) if (t.is_fixed && !t.recurrence_id && !names.has(normText(t.description)) && monthsBetween(t.occurred_on.slice(0, 7), now) <= 2 && !out.has(normText(t.description))) out.set(normText(t.description), t)
    return [...out.values()]
  }, [items, recurrences, now])

  async function repeatNow(t: Transaction) {
    const { id, profile_id: _p, created_at: _c, updated_at: _u, ...data } = t
    await act(`${t.description} agora se repete todo mês.`, saveTransaction(data, id, { repeat: { type: 'monthly', every: 1, auto_paid: false } }))
  }
  async function stop(r: Recurrence) {
    if (await ask({ title: `Parar de repetir ${r.description}?`, body: 'Os lançamentos até este mês ficam no histórico; os próximos saem.', choices: [{ id: 'ok', label: 'Parar de repetir', tone: 'danger' }] })) await act(`${r.description} não se repete mais.`, stopRecurrence(r))
  }
  /** Abre o próximo lançamento da conta: ao salvar, o app pergunta se a mudança vale para os próximos também. */
  function openRule(r: Recurrence) {
    const list = items.filter(t => t.recurrence_id === r.id).sort((a, b) => a.occurred_on.localeCompare(b.occurred_on))
    const t = list.find(x => x.occurred_on >= today && !x.is_paid) ?? list.find(x => x.occurred_on >= today) ?? list[list.length - 1]
    if (t) onEdit(t)
  }
  async function toCalendar() {
    setBusy(true)
    try {
      await shareOrDownload(new File([toIcs(active, cards, dues, today, BRAND.name)], `vencimentos-${BRAND.name.toLowerCase()}.ics`, { type: 'text/calendar' }))
      toast('Abra o arquivo no calendário do celular para receber o aviso na véspera de cada vencimento.')
    } catch (e) { if ((e as Error).name !== 'AbortError') toast({ text: (e as Error).message, tone: 'error' }) }
    setBusy(false)
  }

  return <section className="bills-grid">
    <article className="panel glass">
      <div className="panel-heading spaced"><div><span className="panel-icon"><CalendarClock size={19}/></span><div><h2>A vencer</h2><p>Atrasadas e próximos 30 dias{dues.length ? `: ${money(sum(dues))}` : ''}</p></div></div></div>
      {dues.length === 0 ? <div className="empty-state compact"><Check size={26}/><strong>Nenhuma conta em aberto</strong><span>Contas fixas e faturas aparecem aqui antes de vencer.</span></div> :
        <ul className="due-list">{dues.map(d => <li key={d.key} className={d.days < 0 ? 'late' : d.days <= 3 ? 'soon' : ''}>
          <button className="due-main" onClick={() => (d.tx ? onEdit(d.tx) : onCards())}>
            <span className="due-icon" aria-hidden="true">{d.card ? <CreditCard size={16}/> : <CalendarClock size={16}/>}</span>
            <span className="due-text"><strong>{d.title}</strong><small>{dueLabel(d.days)} · {fmtDay(d.date, d.date)}</small></span><b>{money(d.amount)}</b>
          </button>
          <button className="button secondary pay" aria-label={`Marcar ${d.title} como paga`} onClick={() => void act(`${d.title}: marcada como paga.`, d.tx ? setPaid(d.tx, true) : payInvoice(d.card!, d.invoice!.month))}><Check size={16}/> <span>Paguei</span></button>
        </li>)}</ul>}
    </article>

    <article className="panel glass">
      <div className="panel-heading spaced"><div><span className="panel-icon"><Repeat2 size={19}/></span><div><h2>Contas fixas</h2><p>{active.length ? `Saem ${money(weight('expense'))} e entram ${money(weight('income'))} por mês, em média` : 'Lançadas sozinhas todo mês'}</p></div></div><button className="button primary" onClick={onNewFixed}><Plus size={15}/> Nova</button></div>
      {active.length === 0 && loose.length === 0 && <div className="empty-state compact"><Repeat2 size={26}/><strong>Nada se repete ainda</strong><span>Cadastre aluguel, salário, internet e assinaturas uma vez só. O app lança todo mês e avisa antes de vencer.</span></div>}
      <ul className="due-list">{active.map(r => <li key={r.id}>
        <button className="due-main" onClick={() => openRule(r)}>
          <span className={`due-icon ${r.kind}`} aria-hidden="true"><Repeat2 size={16}/></span>
          <span className="due-text"><strong>{r.description}</strong><small>{EVERY_LABEL[r.every] ?? `A cada ${r.every} meses`}, dia {r.day} · {r.category}{r.auto_paid ? ' · automático' : ''}{r.end ? ` · até ${fmtDate(`${r.end}-01`).slice(3)}` : ''}</small></span><b className={r.kind === 'income' ? 'positive' : ''}>{money(r.amount)}</b>
        </button>
        <button className="icon-button" onClick={() => void stop(r)} aria-label={`Parar de repetir ${r.description}`}><CircleStop size={16}/></button>
      </li>)}</ul>
      {loose.length > 0 && <div className="loose">
        <strong>Marcadas como fixas, mas ainda não se repetem</strong>
        {loose.map(t => <div key={t.id}><span>{t.description} · {money(t.amount)}</span><button className="button secondary" onClick={() => void repeatNow(t)}><Repeat2 size={14}/> Repetir todo mês</button></div>)}
      </div>}
      {(active.length > 0 || cards.length > 0) && <button className="button secondary big" onClick={() => void toCalendar()} disabled={busy}><CalendarPlus size={16}/> Avisar no calendário do celular</button>}
    </article>
  </section>
}
