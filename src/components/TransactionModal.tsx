import { useEffect, useMemo, useRef, useState } from 'react'
import { Image, Repeat2, SquareStack, Trash2 } from 'lucide-react'
import type { PaymentMethod, Transaction, TransactionInput, TransactionKind } from '../types'
import { amountStr, fmtDate, isDate, isScheduled, money, nowTimeLocal, parseAmount, round2, todayLocal } from '../lib/finance'
import { categorySuggester, METHOD_LABEL } from '../lib/categories'
import { invoiceMonthFor } from '../lib/cards'
import { EVERY_LABEL, splitAmount } from '../lib/series'
import type { Repeat, Scope } from '../lib/store'
import { receiptUrl } from '../lib/db'
import { useFin } from '../lib/financeContext'
import { CategorySelect } from './CategoryModal'
import CardFields, { lastCard, rememberCard } from './CardFields'
import Modal from './ui/Modal'
import { useFeedback } from './ui/Feedback'
import { useRemoveTx } from './useRemoveTx'

type Props = { initial?: Transaction | null; defaults?: Partial<TransactionInput>; repeat?: Repeat['type']; onClose: () => void }

export default function TransactionModal({ initial, defaults, repeat: startRepeat = 'once', onClose }: Props) {
  const { items, cards, recurrences, saveTransaction } = useFin()
  const { ask, toast } = useFeedback()
  const removeTx = useRemoveTx()
  const base = { ...defaults, ...initial }
  const rule = recurrences.find(r => r.id === initial?.recurrence_id)
  const series = initial?.series_id ? initial.installment : null
  const firstCard = () => (cards.find(c => c.id === lastCard()) ?? (cards.length === 1 ? cards[0] : undefined))?.id ?? null

  const [kind, setKind] = useState<TransactionKind>(base.kind ?? 'expense')
  const [description, setDescription] = useState(base.description ?? '')
  const [merchant, setMerchant] = useState(base.merchant ?? '')
  const [amount, setAmount] = useState(amountStr(base.amount))
  const [category, setCategory] = useState(base.category ?? 'Outros')
  const touchedCategory = useRef(!!base.category)
  const [date, setDate] = useState(base.occurred_on ?? todayLocal())
  const [time, setTime] = useState(base.occurred_time?.slice(0, 5) ?? (initial ? '' : nowTimeLocal()))
  const [method, setMethod] = useState<PaymentMethod>(base.method ?? 'debit')
  const [cardId, setCardId] = useState<string | null>(base.card_id ?? null)
  const [invoice, setInvoice] = useState<string | null>(() => { const c = cards.find(x => x.id === base.card_id); return base.invoice_month && c && base.occurred_on && invoiceMonthFor(base.occurred_on, c) !== base.invoice_month ? base.invoice_month : null })
  const today = todayLocal()
  /** Débito automático que ainda vai cair: continua agendado, a menos que a pessoa marque "Já paguei". */
  const scheduled = !!initial && isScheduled(initial, today)
  const [isPaid, setPaid] = useState(scheduled ? false : base.is_paid ?? date <= today)
  const touchedPaid = useRef(false)
  const [repeat, setRepeat] = useState<Repeat['type']>(startRepeat)
  const [every, setEvery] = useState(1)
  const [auto, setAuto] = useState(false)
  const [count, setCount] = useState('2')
  const [mode, setMode] = useState<'total' | 'each'>('total')
  const [from, setFrom] = useState('1')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)

  useEffect(() => { if (initial?.receipt_path) void receiptUrl(initial.receipt_path).then(setPhoto) }, [initial?.receipt_path])
  // enquanto a pessoa não escolhe, a categoria acompanha o que ela digita
  const suggest = useMemo(() => categorySuggester(items), [items])
  useEffect(() => { if (!touchedCategory.current && !initial) setCategory(suggest([merchant, description], kind)) }, [description, merchant, kind, suggest, initial])

  const credit = kind === 'expense' && method === 'credit'
  const card = credit ? cards.find(c => c.id === cardId) : undefined
  const canRepeat = !series && !rule
  const value = parseAmount(amount), n = Number(count) || 0, start = Number(from) || 1
  const installments = canRepeat && repeat === 'installments'
  const preview = installments && value > 0 && n >= 2 && n <= 120 && start >= 1 && start <= n
    ? (() => { const v = mode === 'total' ? splitAmount(value, n) : Array(n).fill(value) as number[]; return v[0] !== v[n - 1] ? `1ª de ${money(v[0])} e ${n - 1} de ${money(v[n - 1])}` : `${n} de ${money(v[0])}, total ${money(round2(v[0] * n))}` })() : ''

  function pickMethod(m: PaymentMethod) { setMethod(m); if (m === 'credit' && !cardId) { setCardId(firstCard()); setInvoice(null) } }
  /** Enquanto a pessoa não mexe no "Já paguei", ele acompanha a data: conta que vence amanhã ainda não foi paga. */
  function pickDate(d: string) { setDate(d); if (!initial && base.is_paid === undefined && !touchedPaid.current && isDate(d)) setPaid(d <= today) }
  function pickKind(k: TransactionKind) { setKind(k); touchedCategory.current = false; setCategory('Outros'); if (k === 'income' && repeat === 'installments') setRepeat('once') }

  async function submit() {
    if (!description.trim() && !merchant.trim()) { setError('Escreva uma descrição.'); return }
    if (!(value > 0)) { setError('Informe um valor maior que zero.'); return }
    if (!isDate(date)) { setError('Confira a data.'); return }
    if (installments && !(n >= 2 && n <= 120)) { setError('O número de parcelas vai de 2 a 120.'); return }
    if (installments && !(start >= 1 && start <= n)) { setError('A primeira parcela a lançar precisa estar dentro do total.'); return }
    const data: TransactionInput = {
      kind, description: description.trim() || merchant.trim(), amount: round2(value), category, occurred_on: date, occurred_time: time || null,
      method: kind === 'income' ? 'pix' : method, is_fixed: (canRepeat ? repeat === 'monthly' : !!rule) || (!!initial?.is_fixed && canRepeat && repeat === 'once'), is_paid: card ? !!initial?.is_paid && initial.card_id === card.id : isPaid || (scheduled && !touchedPaid.current), paid_on: scheduled && isPaid ? today : null,
      merchant: merchant.trim() || null, receipt_path: base.receipt_path ?? null, receipt: base.receipt ?? null, source: base.source ?? 'manual',
      card_id: card?.id ?? null, invoice_month: card ? invoice ?? invoiceMonthFor(date, card) : null,
    }
    let scope: Scope = 'one'
    if (initial && (rule || series)) {
      const shared = (t: TransactionInput) => [t.kind, t.description, round2(t.amount), t.category, t.merchant ?? '', t.method, t.card_id ?? '', t.occurred_on.slice(8)].join('|')
      if (shared(data) !== shared(initial)) {
        const choice = await ask({ title: 'O que você quer mudar?', body: rule ? 'Esta conta se repete.' : `Parcela ${series!.n} de ${series!.of}.`, choices: [
          { id: 'next', label: rule ? 'Este e os próximos meses' : 'Esta e as próximas parcelas', tone: 'primary' }, { id: 'one', label: rule ? 'Só este mês' : 'Só esta parcela' },
          ...(series ? [{ id: 'all', label: 'Todas as parcelas', hint: 'Nas já pagas, muda só o nome e a categoria.' }] : []),
        ] })
        if (!choice) return
        scope = choice as Scope
      }
    }
    setSaving(true); setError('')
    try {
      const rep: Repeat = !canRepeat || repeat === 'once' ? { type: 'once' } : repeat === 'monthly' ? { type: 'monthly', every, auto_paid: auto } : { type: 'installments', plan: { count: n, mode, from: start } }
      await saveTransaction(data, initial?.id, { repeat: rep, scope })
      if (card) rememberCard(card.id)
      toast(initial ? 'Alterações salvas.' : rep.type === 'monthly' ? `Pronto: ${EVERY_LABEL[every].toLowerCase()} este lançamento aparece sozinho.` : rep.type === 'installments' ? `${n - start + 1} parcelas lançadas.` : kind === 'income' ? 'Receita salva.' : 'Despesa salva.')
      onClose()
    } catch (e) { setError((e as Error).message); setSaving(false) }
  }

  async function remove() {
    if (!initial) return
    setSaving(true)
    if (await removeTx(initial)) onClose(); else setSaving(false)
  }

  return <Modal eyebrow={initial ? 'EDITAR' : 'NOVO'} title={initial ? 'Editar lançamento' : 'Adicionar lançamento'} busy={saving} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    {photo && <a className="receipt-thumb" href={photo} target="_blank" rel="noreferrer"><img src={photo} alt=""/><span><Image size={14}/> Ver comprovante</span></a>}
    {(rule || series) && <p className="hint">{rule ? <><Repeat2 size={14}/> Conta fixa: {EVERY_LABEL[rule.every]?.toLowerCase() ?? `a cada ${rule.every} meses`}, dia {rule.day}.{rule.end ? ` Termina em ${fmtDate(`${rule.end}-01`).slice(3)}.` : ''}</> : <><SquareStack size={14}/> Parcela {series!.n} de {series!.of}.</>}</p>}
    <div className="kind-switch" role="radiogroup" aria-label="Tipo"><button type="button" role="radio" aria-checked={kind === 'expense'} className={kind === 'expense' ? 'active expense' : ''} onClick={() => pickKind('expense')}>Despesa</button><button type="button" role="radio" aria-checked={kind === 'income'} className={kind === 'income' ? 'active income' : ''} onClick={() => pickKind('income')}>Receita</button></div>
    <div className="form-row amount-row">
      <label>{installments ? (mode === 'total' ? 'Valor total (R$)' : 'Valor da parcela (R$)') : 'Valor (R$)'}<input autoFocus={!initial} className="big-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00"/></label>
      <label>Descrição<input value={description} onChange={e => setDescription(e.target.value)} placeholder={kind === 'income' ? 'Ex.: salário' : 'Ex.: almoço, mercado'} maxLength={140}/></label>
    </div>
    <div className="form-row">
      <label>{kind === 'income' ? 'Quem pagou (opcional)' : 'Onde (opcional)'}<input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder={kind === 'income' ? 'Ex.: empresa, cliente' : 'Ex.: Padaria Central'} maxLength={80}/></label>
      <label>Categoria<CategorySelect kind={kind} value={category} onChange={c => { touchedCategory.current = true; setCategory(c) }}/></label>
    </div>
    <div className="form-row">
      <label>Data<input type="date" value={date} onChange={e => pickDate(e.target.value)} required/></label>
      <label>Hora (opcional)<input type="time" value={time} onChange={e => setTime(e.target.value)}/></label>
    </div>
    {kind === 'expense' && <div><span className="field-label">Forma de pagamento</span><div className="chip-row" role="radiogroup" aria-label="Forma de pagamento">{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map(m => <button type="button" key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => pickMethod(m)}>{METHOD_LABEL[m]}</button>)}</div></div>}
    {credit && <CardFields date={date} cardId={cardId} invoice={invoice} onChange={(c, i) => { setCardId(c); setInvoice(i) }}/>}

    {canRepeat && <div>
      <span className="field-label">Repetição</span>
      <div className="chip-row" role="radiogroup" aria-label="Repetição">
        {([['once', 'Uma vez'], ['monthly', 'Conta fixa'], ...(kind === 'expense' && !initial ? [['installments', 'Parcelado'] as const] : [])] as [Repeat['type'], string][]).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={repeat === k} className={`chip ${repeat === k ? 'on' : ''}`} onClick={() => setRepeat(k)}>{l}</button>)}
      </div>
      {repeat === 'monthly' && <div className="repeat-box">
        <label>Repete<select value={every} onChange={e => setEvery(Number(e.target.value))}>{Object.entries(EVERY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {!card && <label className="check"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)}/> {kind === 'income' ? 'Marcar como recebido sozinho na data' : 'Débito automático: marcar como pago na data'}</label>}
      </div>}
      {installments && <div className="repeat-box">
        <div className="form-row three">
          <label>Parcelas<input inputMode="numeric" value={count} onChange={e => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))}/></label>
          <label>Começar da<input inputMode="numeric" value={from} onChange={e => setFrom(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-describedby="from-hint"/></label>
          <label>O valor é<select value={mode} onChange={e => setMode(e.target.value as 'total' | 'each')}><option value="total">da compra toda</option><option value="each">de cada parcela</option></select></label>
        </div>
        <p className="hint" id="from-hint">{preview || 'Compra que já estava em andamento? Mude "Começar da" para a parcela deste mês.'}</p>
      </div>}
    </div>}
    {!card && !(canRepeat && repeat === 'monthly' && auto && date > today) && <label className="check"><input type="checkbox" checked={isPaid} onChange={e => { touchedPaid.current = true; setPaid(e.target.checked) }}/> {kind === 'income' ? 'Já recebi' : installments ? 'A primeira já foi paga' : 'Já paguei'}</label>}
    {scheduled && !isPaid && !touchedPaid.current && <p className="hint">{kind === 'income' ? 'Entra no saldo sozinho' : 'Débito automático: sai do saldo sozinho'} em {fmtDate(date)}.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions sticky">{initial && <button type="button" className="button ghost danger" onClick={() => void remove()} disabled={saving}><Trash2 size={15}/> Excluir</button>}<span className="spacer"/><button type="button" className="button ghost" onClick={onClose} disabled={saving}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</button></div>
  </Modal>
}
