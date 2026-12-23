import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Camera, Check, ImagePlus, Loader2, PencilLine, Plus, RotateCcw, ScanLine, ScanSearch, SquareStack, Trash2 } from 'lucide-react'
import type { DigitalReceipt, PaymentMethod, ReceiptItem, Transaction, TransactionInput } from '../types'
import { analyzeReceipt, compressImage } from '../lib/receipt'
import { emptyReceipt } from '../lib/receiptScan'
import { receiptUrl } from '../lib/db'
import { categorySuggester, METHOD_LABEL } from '../lib/categories'
import { invoiceMonthFor } from '../lib/cards'
import { cents, daysBetween, fmtDate, isDate, isPending, money, normText, round2, todayLocal } from '../lib/finance'
import { splitAmount } from '../lib/series'
import { useFin } from '../lib/financeContext'
import { CategorySelect } from './CategoryModal'
import CardFields, { lastCard, rememberCard } from './CardFields'
import DigitalReceiptView from './receipt/DigitalReceiptView'
import Modal from './ui/Modal'
import NumInput from './ui/NumInput'
import { useFeedback } from './ui/Feedback'
import { useRemoveTx } from './useRemoveTx'

type Props = {
  /** Quando informado, abre direto o comprovante já salvo (para ver ou corrigir). */
  existing?: Transaction | null
  /** Imagem recebida pelo "compartilhar" do celular. */
  shared?: Blob | null
  onClose: () => void
  /** Abre o formulário comum (situação, repetição, tipo). */
  onEditTx: (t: Transaction) => void
}
type Step = 'pick' | 'confirm' | 'reading' | 'review'
type Tab = 'digital' | 'edit' | 'photo'

/** Comprovante a partir de um gasto antigo (sem leitura completa). */
function fromTransaction(t: Transaction): DigitalReceipt {
  return { ...emptyReceipt(), merchant: t.merchant ?? t.description, date: t.occurred_on, time: t.occurred_time?.slice(0, 5) ?? '', total: Number(t.amount), subtotal: Number(t.amount), amount_paid: Number(t.amount), payment_method: t.method }
}

export default function ReceiptModal({ existing, shared, onClose, onEditTx }: Props) {
  const { items: all, cards, recurrences, saveTransaction } = useFin()
  const { ask, toast } = useFeedback()
  const removeTx = useRemoveTx()
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const job = useRef<AbortController>()
  const [step, setStep] = useState<Step>(existing ? 'review' : 'pick')
  const [tab, setTab] = useState<Tab>('digital')
  const [blob, setBlob] = useState<Blob | null>(null)
  /** Foto original, em alta resolução: só para a leitura. No aparelho fica a versão reduzida. */
  const original = useRef<Blob>()
  const [preview, setPreview] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [confidence, setConfidence] = useState<'alta' | 'media' | 'baixa' | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [r, setR] = useState<DigitalReceipt>(() => existing ? (existing.receipt ?? fromTransaction(existing)) : emptyReceipt())
  const [category, setCategory] = useState(existing?.category ?? 'Outros')
  const [method, setMethod] = useState<PaymentMethod>(existing?.method ?? 'debit')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [cardId, setCardId] = useState<string | null>(existing?.card_id ?? null)
  const [invoice, setInvoice] = useState<string | null>(() => { const c = cards.find(x => x.id === existing?.card_id); return c && existing?.invoice_month && invoiceMonthFor(existing.occurred_on, c) !== existing.invoice_month ? existing.invoice_month : null })
  const [count, setCount] = useState('1')
  /** Lançamento que já existia (do extrato ou digitado) e que vai receber esta foto, em vez de criar outro. */
  const [joinTo, setJoinTo] = useState<Transaction | null>(null)
  const [otherOne, setOtherOne] = useState(false)

  useEffect(() => { if (existing?.receipt_path) void receiptUrl(existing.receipt_path).then(setPreview) }, [existing?.receipt_path])
  useEffect(() => () => { if (preview?.startsWith('blob:') && !existing) URL.revokeObjectURL(preview) }, [preview, existing])
  useEffect(() => { if (shared) void pickFile(shared); return () => job.current?.abort() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const today = todayLocal(), date = isDate(r.date) ? r.date : today
  const card = method === 'credit' ? cards.find(c => c.id === cardId) : undefined
  const parcels = !existing && method === 'credit' ? Math.min(48, Math.max(1, Number(count) || 1)) : 1
  const upd = (patch: Partial<DigitalReceipt>) => setR(cur => ({ ...cur, ...patch }))
  const updItem = (i: number, patch: Partial<ReceiptItem>) => setR(cur => ({ ...cur, items: cur.items.map((it, j) => {
    if (j !== i) return it
    const next = { ...it, ...patch }
    if ('qty' in patch || 'unit_price' in patch) next.total = round2(next.qty * next.unit_price)
    return next
  }) }))
  const itemsSum = round2(r.items.reduce((s, i) => s + i.total, 0))
  const mismatch = r.items.length > 0 && Math.abs(itemsSum - r.discount - r.total) > 0.05

  /** O mesmo gasto já está no app? Com foto = repetido; sem foto = dá para juntar. */
  const twin = useMemo(() => {
    if (existing || step !== 'review' || !(r.total > 0)) return null
    const same = all.filter(t => t.kind === 'expense' && cents(t.amount) === cents(r.total))
    const done = same.find(t => (r.access_key && t.receipt?.access_key === r.access_key) || (t.receipt && t.occurred_on === date && ((r.time && t.occurred_time?.slice(0, 5) === r.time) || normText(t.merchant ?? '') === normText(r.merchant))))
    if (done) return { t: done, repeated: true }
    const near = same.filter(t => !t.receipt && !t.receipt_path && Math.abs(daysBetween(t.occurred_on, date)) <= (isPending(t, today) ? 7 : 3)).sort((a, b) => Math.abs(daysBetween(a.occurred_on, date)) - Math.abs(daysBetween(b.occurred_on, date)))[0]
    return near ? { t: near, repeated: false } : null
  }, [existing, step, r.total, r.access_key, r.time, r.merchant, date, all, today])

  async function pickFile(file: Blob | undefined) {
    if (!file) return
    setError('')
    try {
      const small = await compressImage(file)
      original.current = file; setBlob(small); setPreview(URL.createObjectURL(small)); setStep('confirm')
    } catch { setError('Não consegui abrir essa imagem. Tente outra foto.') }
  }

  async function analyze() {
    if (!blob) return
    const ctrl = job.current = new AbortController()
    setStep('reading'); setError(''); setProgress('')
    try {
      const { receipt, confidence: how } = await analyzeReceipt(original.current ?? blob, setProgress, ctrl.signal)
      const suggest = categorySuggester(all)
      const byStore = suggest([receipt.merchant, receipt.legal_name])
      setR(receipt); setConfidence(how)
      setCategory(byStore !== 'Outros' ? byStore : suggest(receipt.items.map(i => i.description)))
      pickMethod(receipt.payment_method === 'unknown' ? 'debit' : receipt.payment_method)
      setCount(/(\d{1,2})x/.exec(receipt.payment_detail)?.[1] ?? '1')
      setDescription(receipt.items.length === 1 ? receipt.items[0].description : receipt.merchant ? `Compra em ${receipt.merchant}` : 'Compra')
      if (!(receipt.total > 0)) setError('Não encontrei o valor total. Confira em "Corrigir dados".')
      setTab('digital')
    } catch (e) {
      if (ctrl.signal.aborted) { setStep('confirm'); return }
      setError((e as Error).message || 'Não consegui ler a foto.')
      setTab('edit')
    }
    setStep('review')
  }
  function fillByHand() { setR({ ...emptyReceipt(), date: todayLocal() }); setConfidence(null); setTab('edit'); setStep('review') }
  function pickMethod(m: PaymentMethod) {
    setMethod(m)
    if (m === 'credit' && !cardId) { setCardId((cards.find(c => c.id === lastCard()) ?? (cards.length === 1 ? cards[0] : undefined))?.id ?? null); setInvoice(null) }
  }
  function retake() {
    setStep('pick'); setBlob(null); setPreview(null); setError(''); setConfidence(null); setR(emptyReceipt()); setJoinTo(null); setOtherOne(false)
  }

  async function submit() {
    if (!(r.total > 0)) { setError('Informe o valor total.'); setTab('edit'); return }
    if (!r.merchant.trim()) { setError('Informe onde foi gasto.'); setTab('edit'); return }
    setSaving(true); setError('')
    const receipt: DigitalReceipt = { ...r, merchant: r.merchant.trim(), payment_method: method }
    try {
      if (joinTo) {
        const { id, profile_id: _p, created_at: _c, updated_at: _u, ...cur } = joinTo
        // o comprovante de uma conta em aberto é a prova do pagamento dela
        const pays = isPending(joinTo, today), day = date > today ? today : date
        await saveTransaction({ ...cur, ...(pays && { is_paid: true, paid_on: day === cur.occurred_on ? null : day }), receipt, merchant: cur.merchant || receipt.merchant, occurred_time: cur.occurred_time || r.time || null, category: cur.category === 'Outros' ? category : cur.category }, id, { photo: blob })
        toast(pays ? 'Comprovante guardado e conta marcada como paga.' : 'Comprovante guardado no lançamento que já existia.')
      } else {
        const data: TransactionInput = {
          kind: 'expense', description: description.trim() || `Compra em ${receipt.merchant}`, merchant: receipt.merchant, category, method, receipt,
          amount: existing?.installment ? existing.amount : r.total, occurred_on: date, occurred_time: r.time || null,
          is_fixed: existing?.is_fixed ?? false, is_paid: card ? !!existing?.is_paid && existing.card_id === card.id : existing && !existing.card_id ? existing.is_paid : true,
          receipt_path: existing?.receipt_path ?? null, source: existing?.source ?? 'receipt', card_id: card?.id ?? null, invoice_month: card ? invoice ?? invoiceMonthFor(date, card) : null,
        }
        await saveTransaction(data, existing?.id, { photo: existing ? null : blob, repeat: parcels > 1 ? { type: 'installments', plan: { count: parcels, mode: 'total' } } : undefined })
        if (card) rememberCard(card.id)
        toast(existing ? 'Alterações salvas.' : parcels > 1 ? `Comprovante salvo e ${parcels} parcelas lançadas.` : 'Comprovante salvo no histórico.')
      }
      onClose()
    } catch (err) { setError((err as Error).message || 'Não foi possível salvar.'); setSaving(false) }
  }
  async function remove() {
    if (!existing) return
    setSaving(true)
    if (await removeTx(existing)) onClose(); else setSaving(false)
  }
  /** Fechar por engano jogaria fora a leitura: confirma antes. */
  async function close() {
    if (step === 'reading') { job.current?.abort(); return }
    if (step === 'review' && !existing && r.total > 0 && !(await ask({ title: 'Sair sem salvar?', body: 'Este comprovante ainda não foi guardado.', choices: [{ id: 'ok', label: 'Sair sem salvar', tone: 'danger' }], cancel: 'Voltar ao comprovante' }))) return
    onClose()
  }

  const title = step === 'review' ? (existing ? 'Comprovante' : 'Comprovante digital') : step === 'confirm' ? 'Confira a foto' : step === 'reading' ? 'Lendo o comprovante' : 'Enviar comprovante'
  const repeats = existing && (existing.installment || recurrences.some(x => x.id === existing.recurrence_id))

  return <Modal eyebrow={existing ? 'HISTÓRICO' : 'COMPROVANTE'} title={title} className="receipt-modal" busy={saving} onClose={() => void close()} onSubmit={step === 'review' ? e => { e.preventDefault(); void submit() } : undefined}>
    {step === 'pick' && <>
      <p className="modal-sub">Fotografe a nota fiscal, o cupom, o papel da maquininha ou o comprovante do Pix. O app lê loja, itens, valores, data, hora e pagamento e monta um <b>comprovante digital</b> que fica no seu histórico.</p>
      <div className="capture-grid">
        <button type="button" className="capture-btn primary" onClick={() => camRef.current?.click()}><Camera size={30}/><strong>Tirar foto</strong><span>Abre a câmera</span></button>
        <button type="button" className="capture-btn" onClick={() => galRef.current?.click()}><ImagePlus size={30}/><strong>Escolher imagem</strong><span>Da galeria</span></button>
      </div>
      <ul className="tips"><li>Estique o papel e fotografe o comprovante inteiro, de cima.</li><li>Boa luz, sem sombra nem reflexo. Cupom muito longo: aproxime para as letras ficarem nítidas.</li></ul>
      {error && <p className="form-error" role="alert">{error}</p>}
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void pickFile(e.target.files?.[0]); e.target.value = '' }}/>
      <input ref={galRef} type="file" accept="image/*" hidden onChange={e => { void pickFile(e.target.files?.[0]); e.target.value = '' }}/>
    </>}

    {step === 'confirm' && preview && <>
      <img src={preview} alt="Foto do comprovante" className="receipt-preview tall"/>
      <p className="modal-sub center">A foto ficou nítida e com o comprovante inteiro?</p>
      <button type="button" className="button primary big" onClick={() => void analyze()}><ScanLine size={17}/> Analisar comprovante</button>
      <div className="modal-actions"><button type="button" className="button ghost" onClick={retake}><RotateCcw size={15}/> Tirar outra</button><span className="spacer"/><button type="button" className="button ghost" onClick={fillByHand}><PencilLine size={15}/> Preencher à mão</button></div>
    </>}

    {step === 'reading' && <div className="reading">
      <div className="scan-frame">{preview && <img src={preview} alt="" className="receipt-preview"/>}<i className="scan-line"/></div>
      <div className="reading-status" role="status"><Loader2 className="spin" size={18}/> {progress || 'Analisando...'}</div>
      <span className="muted small">A leitura acontece no próprio celular. A foto não é enviada para lugar nenhum.</span>
      <button type="button" className="button ghost" onClick={() => job.current?.abort()}>Cancelar leitura</button>
    </div>}

    {step === 'review' && <>
      <div className="tabs" role="tablist">
        {(['digital', 'edit', 'photo'] as Tab[]).filter(t => t !== 'photo' || preview).map(t => <button type="button" role="tab" key={t} aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{{ digital: 'Comprovante', edit: 'Corrigir dados', photo: 'Foto original' }[t]}</button>)}
      </div>

      {confidence && tab === 'digital' && <div className={`ai-badge ${confidence}`}>{confidence === 'alta' ? <Check size={13}/> : <ScanSearch size={13}/>} Leitura {confidence === 'alta' ? 'completa' : confidence === 'media' ? 'parcial: confira os dados' : 'incompleta: confira os dados'}</div>}
      {twin && !otherOne && !joinTo && (twin.repeated
        ? <div className="inline-warn"><AlertTriangle size={15}/><span>Este comprovante parece já estar salvo: {twin.t.merchant || twin.t.description}, {fmtDate(twin.t.occurred_on)}, {money(twin.t.amount)}.</span></div>
        : <div className="inline-warn"><AlertTriangle size={15}/><div><span>Já existe um lançamento de {money(twin.t.amount)} em {fmtDate(twin.t.occurred_on)}: {twin.t.description}. É o mesmo gasto?</span><div className="inline-choices"><button type="button" className="button secondary" onClick={() => setJoinTo(twin.t)}>Sim, juntar a foto a ele</button><button type="button" className="button ghost" onClick={() => setOtherOne(true)}>Não, é outro</button></div></div></div>)}
      {joinTo && <p className="hint"><Check size={14}/> A foto vai para o lançamento "{joinTo.description}"{isPending(joinTo, today) ? ', que fica marcado como pago' : ''}. Nada será duplicado. <button type="button" className="text-button" onClick={() => setJoinTo(null)}>Desfazer</button></p>}
      {mismatch && <div className="inline-warn"><AlertTriangle size={15}/><span>Os itens somam {money(itemsSum)}{r.discount ? ` (menos ${money(r.discount)} de desconto)` : ''}, mas o total lido é {money(r.total)}. Confira em "Corrigir dados".</span></div>}
      {!existing && confidence && !isDate(r.date) && <div className="inline-warn"><AlertTriangle size={15}/><span>Não encontrei a data na foto. Vou usar a de hoje, {fmtDate(todayLocal())}. Corrija se for outra.</span></div>}

      {tab === 'digital' && <div className="paper-stage" tabIndex={0} role="region" aria-label="Papel do comprovante"><DigitalReceiptView r={{ ...r, payment_method: method }} createdAt={existing?.created_at}/></div>}
      {tab === 'photo' && preview && <img src={preview} alt="Foto original do comprovante" className="receipt-preview tall"/>}

      {tab === 'edit' && <div className="receipt-fields">
        <div className="form-row"><label>Onde foi gasto<input value={r.merchant} onChange={e => upd({ merchant: e.target.value })} placeholder="Nome do estabelecimento"/></label>
          <label>Total pago (R$)<NumInput className="big-input" value={r.total} onChange={v => upd({ total: v, amount_paid: round2(v + r.change) })}/></label></div>
        {r.items.length > 0 && Math.abs(itemsSum - r.discount - r.total) > 0.004 && <button type="button" className="text-button left" onClick={() => { const v = round2(itemsSum - r.discount); upd({ subtotal: itemsSum, total: v, amount_paid: round2(v + r.change) }) }}>Usar a soma dos itens como total ({money(round2(itemsSum - r.discount))})</button>}
        <div className="form-row"><label>Data<input type="date" value={r.date} onChange={e => upd({ date: e.target.value })}/></label><label>Hora<input type="time" value={r.time} onChange={e => upd({ time: e.target.value })}/></label></div>
        <div className="form-row"><label>Categoria<CategorySelect kind="expense" value={category} onChange={setCategory}/></label><label>Descrição no histórico<input value={description} onChange={e => setDescription(e.target.value)} placeholder={`Compra em ${r.merchant || '...'}`} maxLength={140}/></label></div>

        <div className="items-editor">
          <div className="items-head"><span className="field-label">Itens ({r.items.length})</span><button type="button" className="text-button" onClick={() => upd({ items: [...r.items, { description: '', qty: 1, unit: 'UN', unit_price: 0, total: 0 }] })}><Plus size={13}/> Adicionar item</button></div>
          {r.items.length === 0 && <p className="table-empty">Nenhum item lido. Você pode adicionar os itens ou deixar só o total.</p>}
          {r.items.length > 0 && <div className="items-legend" aria-hidden="true"><span>Descrição</span><span>Qtd.</span><span>Unit. (R$)</span><span>Total (R$)</span><span/></div>}
          {r.items.map((it, i) => <div className="item-row" key={i}>
            <input className="item-desc" value={it.description} onChange={e => updItem(i, { description: e.target.value })} placeholder="Descrição" aria-label={`Descrição do item ${i + 1}`}/>
            <NumInput className="item-num" digits={3} placeholder="1" value={it.qty} onChange={v => updItem(i, { qty: v })} aria-label={`Quantidade do item ${i + 1}`}/>
            <NumInput className="item-num" value={it.unit_price} onChange={v => updItem(i, { unit_price: v })} aria-label={`Valor unitário do item ${i + 1}`}/>
            <NumInput className="item-num" value={it.total} onChange={v => updItem(i, { total: v })} aria-label={`Total do item ${i + 1}`}/>
            <button type="button" className="icon-button" onClick={() => upd({ items: r.items.filter((_, j) => j !== i) })} aria-label={`Remover o item ${i + 1}`}><Trash2 size={14}/></button>
          </div>)}
        </div>
        <div className="form-row">
          <label>Desconto (R$)<NumInput value={r.discount} onChange={v => upd({ discount: v })}/></label>
          <label>Troco (R$)<NumInput value={r.change} onChange={v => upd({ change: v, amount_paid: round2(r.total + v) })}/></label>
        </div>
        <details className="raw-text"><summary>Dados do estabelecimento e do documento</summary><div className="receipt-fields">
          <div className="form-row"><label>Razão social<input value={r.legal_name} onChange={e => upd({ legal_name: e.target.value })}/></label><label>CNPJ<input value={r.cnpj} autoCapitalize="characters" onChange={e => upd({ cnpj: e.target.value })}/></label></div>
          <div className="form-row"><label>Endereço<input value={r.address} onChange={e => upd({ address: e.target.value })}/></label><label>Nº do documento<input value={r.doc_number} onChange={e => upd({ doc_number: e.target.value })}/></label></div>
          <label>Detalhe do pagamento<input value={r.payment_detail} onChange={e => upd({ payment_detail: e.target.value })} placeholder="Ex.: Visa final 1234"/></label>
        </div></details>
        {r.raw_text && <details className="raw-text"><summary>Texto lido da foto</summary><pre>{r.raw_text}</pre></details>}
      </div>}

      {tab !== 'photo' && !joinTo && <div className="pay-box">
        <span className="field-label">Forma de pagamento</span>
        <div className="chip-row" role="radiogroup" aria-label="Forma de pagamento">{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map(m => <button type="button" key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => pickMethod(m)}>{METHOD_LABEL[m]}</button>)}</div>
        {method === 'credit' && <CardFields date={date} cardId={cardId} invoice={invoice} onChange={(c, i) => { setCardId(c); setInvoice(i) }}/>}
        {method === 'credit' && !existing && <label className="inline-field">Parcelas<select value={count} onChange={e => setCount(e.target.value)}>{Array.from({ length: Math.max(24, Number(count) || 1) }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n === 1 ? 'À vista (1x)' : `${n}x${r.total > 0 ? ` de ${money(splitAmount(r.total, n)[n - 1])}` : ''}`}</option>)}</select></label>}
      </div>}
      {existing?.installment && <p className="hint"><SquareStack size={14}/> Parcela {existing.installment.n} de {existing.installment.of}: {money(existing.amount)}. O papel mostra o valor da compra inteira.</p>}

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="receipt-summary">
        <div><span>{r.merchant || 'Estabelecimento'}</span><strong>{money(r.total)}</strong></div>
        <small>{category} · {METHOD_LABEL[method]}{card ? ` ${card.name}` : ''} · {fmtDate(date)}{r.time ? ` ${r.time}` : ''}</small>
      </div>
      <div className="modal-actions sticky">
        {existing ? <button type="button" className="button ghost danger" onClick={() => void remove()} disabled={saving} aria-label="Excluir"><Trash2 size={15}/></button> : <button type="button" className="button ghost" onClick={retake} disabled={saving}><RotateCcw size={15}/> Outra foto</button>}
        <span className="spacer"/>
        {existing && <button type="button" className="button ghost" onClick={() => onEditTx(existing)}>{repeats ? 'Mais opções' : 'Pago, repetir...'}</button>}
        <button className="button primary" disabled={saving}>{saving ? 'Salvando...' : existing ? 'Salvar' : joinTo ? 'Juntar ao lançamento' : 'Salvar no histórico'}</button>
      </div>
    </>}
  </Modal>
}
