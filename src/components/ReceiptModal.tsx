import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertTriangle, Camera, Check, ImagePlus, Loader2, Plus, RotateCcw, ScanLine, Sparkles, Trash2, X } from 'lucide-react'
import type { DigitalReceipt, PaymentMethod, ReceiptItem, Transaction, TransactionInput } from '../types'
import { analyzeReceipt, compressImage } from '../lib/receipt'
import { emptyReceipt } from '../lib/receiptScan'
import { receiptUrl, saveReceiptBlob } from '../lib/db'
import { EXPENSE_CATEGORIES, METHOD_LABEL } from '../lib/categories'
import { money, parseAmount, todayLocal } from '../lib/finance'
import DigitalReceiptView from './receipt/DigitalReceiptView'

type Props = {
  /** Quando informado, abre direto o comprovante já salvo (para ver ou corrigir). */
  existing?: Transaction | null
  onClose: () => void
  onSave: (data: TransactionInput, id?: string) => Promise<void>
  onDelete?: (tx: Transaction) => Promise<void>
}

type Step = 'pick' | 'confirm' | 'reading' | 'review'
type Tab = 'digital' | 'edit' | 'photo'
const round2 = (n: number) => Math.round(n * 100) / 100
const numStr = (n: number) => (n ? String(n).replace('.', ',') : '')

/** Comprovante a partir de um gasto antigo (sem leitura completa). */
function fromTransaction(t: Transaction): DigitalReceipt {
  return { ...emptyReceipt(), merchant: t.merchant ?? t.description, date: t.occurred_on, time: t.occurred_time?.slice(0, 5) ?? '', total: Number(t.amount), subtotal: Number(t.amount), amount_paid: Number(t.amount), payment_method: t.method }
}

export default function ReceiptModal({ existing, onClose, onSave, onDelete }: Props) {
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>(existing ? 'review' : 'pick')
  const [tab, setTab] = useState<Tab>('digital')
  const [blob, setBlob] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [confidence, setConfidence] = useState<'alta' | 'media' | 'baixa' | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [r, setR] = useState<DigitalReceipt>(() => existing ? (existing.receipt ?? fromTransaction(existing)) : emptyReceipt())
  const [category, setCategory] = useState(existing?.category ?? 'Outros')
  const [method, setMethod] = useState<PaymentMethod>(existing?.method ?? 'debit')
  const [description, setDescription] = useState(existing?.description ?? '')

  useEffect(() => { if (existing?.receipt_path) void receiptUrl(existing.receipt_path).then(setPreview) }, [existing?.receipt_path])
  useEffect(() => () => { if (preview?.startsWith('blob:') && !existing) URL.revokeObjectURL(preview) }, [preview, existing])

  const upd = (patch: Partial<DigitalReceipt>) => setR(cur => ({ ...cur, ...patch }))
  const updItem = (i: number, patch: Partial<ReceiptItem>) => setR(cur => {
    const items = cur.items.map((it, j) => {
      if (j !== i) return it
      const next = { ...it, ...patch }
      if ('qty' in patch || 'unit_price' in patch) next.total = round2(next.qty * next.unit_price)
      return next
    })
    return { ...cur, items }
  })
  const itemsSum = round2(r.items.reduce((s, i) => s + i.total, 0))
  const mismatch = r.items.length > 0 && Math.abs(itemsSum - r.discount - r.total) > 0.05

  async function pickFile(file: File | undefined) {
    if (!file) return
    setError('')
    try {
      const small = await compressImage(file)
      setBlob(small)
      setPreview(URL.createObjectURL(small))
      setStep('confirm')
    } catch { setError('Não consegui abrir essa imagem. Tente outra foto.') }
  }

  async function analyze() {
    if (!blob) return
    setStep('reading'); setError('')
    try {
      const res = await analyzeReceipt(blob, setProgress)
      setR(res.receipt)
      setConfidence(res.confidence)
      setCategory(EXPENSE_CATEGORIES.includes(res.category) ? res.category : 'Outros')
      setMethod(res.receipt.payment_method === 'unknown' ? 'debit' : res.receipt.payment_method)
      setDescription(res.receipt.items.length === 1 ? res.receipt.items[0].description : res.receipt.merchant ? `Compra em ${res.receipt.merchant}` : 'Compra')
      if (!(res.receipt.total > 0)) setError('Não encontrei o valor total. Confira em “Corrigir dados”.')
      setTab('digital')
    } catch (e) {
      setError((e as Error).message || 'Não consegui ler a foto.')
      setTab('edit')
    }
    setStep('review')
  }

  function retake() {
    if (preview && !existing) URL.revokeObjectURL(preview)
    setStep('pick'); setBlob(null); setPreview(null); setError(''); setConfidence(null); setR(emptyReceipt())
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!(r.total > 0)) { setError('Informe o valor total.'); setTab('edit'); return }
    if (!r.merchant.trim()) { setError('Informe onde foi gasto.'); setTab('edit'); return }
    setSaving(true); setError('')
    try {
      const receipt_path = existing?.receipt_path ?? (blob ? await saveReceiptBlob(blob) : null)
      const receipt: DigitalReceipt = { ...r, merchant: r.merchant.trim(), payment_method: method }
      await onSave({
        kind: 'expense', description: description.trim() || `Compra em ${receipt.merchant}`, merchant: receipt.merchant,
        amount: r.total, category, occurred_on: r.date || todayLocal(), occurred_time: r.time || null, method,
        is_fixed: existing?.is_fixed ?? false, is_paid: existing?.is_paid ?? true, receipt_path, receipt, source: existing?.source ?? 'receipt',
      }, existing?.id)
      onClose()
    } catch (err) { setError((err as Error).message || 'Não foi possível salvar.') }
    setSaving(false)
  }

  async function remove() {
    if (!existing || !onDelete || !confirm('Excluir este gasto e o comprovante?')) return
    setSaving(true)
    try { await onDelete(existing); onClose() } catch (err) { setError((err as Error).message); setSaving(false) }
  }

  const title = step === 'review' ? (existing ? 'Comprovante' : 'Comprovante digital') : step === 'confirm' ? 'Confira a foto' : 'Enviar comprovante'

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && !saving && step !== 'reading' && onClose()}>
    <div className="modal glass receipt-modal">
      <div className="modal-head"><div><span className="eyebrow">{existing ? 'HISTÓRICO' : 'COMPROVANTE'}</span><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar" disabled={step === 'reading'}><X size={19}/></button></div>

      {step === 'pick' && <>
        <p className="modal-sub">Tire uma foto da nota fiscal, cupom, comprovante da maquininha ou do Pix. Depois de conferir a foto, o app faz a leitura completa — estabelecimento, itens, valores, data, hora e pagamento — e monta um <b>comprovante digital</b> que fica salvo no seu histórico.</p>
        <div className="capture-grid">
          <button type="button" className="capture-btn primary" onClick={() => camRef.current?.click()}><Camera size={30}/><strong>Tirar foto</strong><span>Abre a câmera</span></button>
          <button type="button" className="capture-btn" onClick={() => galRef.current?.click()}><ImagePlus size={30}/><strong>Escolher imagem</strong><span>Da galeria</span></button>
        </div>
        <ul className="tips"><li>Estique o papel e fotografe o comprovante inteiro, de cima.</li><li>Boa luz, sem sombra nem reflexo. Cupom muito longo: aproxime para as letras ficarem nítidas.</li></ul>
        {error && <p className="form-error">{error}</p>}
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { void pickFile(e.target.files?.[0]); e.target.value = '' }}/>
        <input ref={galRef} type="file" accept="image/*" hidden onChange={e => { void pickFile(e.target.files?.[0]); e.target.value = '' }}/>
      </>}

      {step === 'confirm' && preview && <>
        <img src={preview} alt="Foto do comprovante" className="receipt-preview tall"/>
        <p className="modal-sub center">A foto ficou nítida e com o comprovante inteiro?</p>
        <div className="modal-actions"><button type="button" className="button ghost" onClick={retake}><RotateCcw size={15}/> Tirar outra</button><span className="spacer"/><button type="button" className="button primary" onClick={() => void analyze()}><ScanLine size={16}/> Analisar comprovante</button></div>
      </>}

      {step === 'reading' && <div className="reading">
        <div className="scan-frame">{preview && <img src={preview} alt="" className="receipt-preview"/>}<i className="scan-line"/></div>
        <div className="reading-status"><Loader2 className="spin" size={18}/> {progress || 'Analisando...'}</div>
        <span className="muted small">A leitura é feita no próprio celular e pode levar alguns segundos.</span>
      </div>}

      {step === 'review' && <form className="receipt-review2" onSubmit={submit}>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'digital'} className={tab === 'digital' ? 'on' : ''} onClick={() => setTab('digital')}>Comprovante</button>
          <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>Corrigir dados</button>
          {preview && <button type="button" role="tab" aria-selected={tab === 'photo'} className={tab === 'photo' ? 'on' : ''} onClick={() => setTab('photo')}>Foto original</button>}
        </div>

        {confidence && tab === 'digital' && <div className={`ai-badge ${confidence}`}>{confidence === 'alta' ? <Check size={13}/> : <Sparkles size={13}/>} Leitura {confidence === 'alta' ? 'completa' : confidence === 'media' ? 'parcial — confira' : 'incompleta — confira os dados'}</div>}
        {mismatch && <div className="inline-warn"><AlertTriangle size={15}/> Os itens somam {money(itemsSum)}{r.discount ? ` (− ${money(r.discount)} de desconto)` : ''}, mas o total lido é {money(r.total)}. Confira em “Corrigir dados”.</div>}

        {tab === 'digital' && <div className="paper-stage"><DigitalReceiptView r={{ ...r, payment_method: method }} createdAt={existing?.created_at}/></div>}

        {tab === 'photo' && preview && <img src={preview} alt="Foto original do comprovante" className="receipt-preview tall"/>}

        {tab === 'edit' && <div className="receipt-fields">
          <div className="form-row"><label>Onde foi gasto<input value={r.merchant} onChange={e => upd({ merchant: e.target.value })} placeholder="Nome do estabelecimento"/></label><label>Razão social<input value={r.legal_name} onChange={e => upd({ legal_name: e.target.value })}/></label></div>
          <div className="form-row"><label>CNPJ<input value={r.cnpj} inputMode="numeric" onChange={e => upd({ cnpj: e.target.value })}/></label><label>Endereço<input value={r.address} onChange={e => upd({ address: e.target.value })}/></label></div>
          <div className="form-row three"><label>Data<input type="date" value={r.date} onChange={e => upd({ date: e.target.value })}/></label><label>Hora<input type="time" value={r.time} onChange={e => upd({ time: e.target.value })}/></label><label>Nº do documento<input value={r.doc_number} onChange={e => upd({ doc_number: e.target.value })}/></label></div>

          <div className="items-editor">
            <div className="items-head"><span className="field-label">Itens ({r.items.length})</span><button type="button" className="text-button" onClick={() => upd({ items: [...r.items, { description: '', qty: 1, unit: 'UN', unit_price: 0, total: 0 }] })}><Plus size={13}/> Adicionar item</button></div>
            {r.items.length === 0 && <p className="table-empty">Nenhum item lido. Você pode adicionar os itens ou deixar só o total.</p>}
            {r.items.length > 0 && <div className="items-legend"><span>Descrição</span><span>Qtd.</span><span>Unit. (R$)</span><span>Total (R$)</span><span/></div>}
            {r.items.map((it, i) => <div className="item-row" key={i}>
              <input className="item-desc" value={it.description} onChange={e => updItem(i, { description: e.target.value })} placeholder="Descrição" aria-label="Descrição do item"/>
              <input className="item-num" type="number" step="0.001" min="0" value={it.qty} onChange={e => updItem(i, { qty: Number(e.target.value) || 0 })} aria-label="Quantidade"/>
              <input className="item-num" type="number" step="0.01" min="0" value={it.unit_price} onChange={e => updItem(i, { unit_price: Number(e.target.value) || 0 })} aria-label="Valor unitário"/>
              <input className="item-num" type="number" step="0.01" min="0" value={it.total} onChange={e => updItem(i, { total: Number(e.target.value) || 0 })} aria-label="Total do item"/>
              <button type="button" className="icon-button" onClick={() => upd({ items: r.items.filter((_, j) => j !== i) })} aria-label="Remover item"><Trash2 size={14}/></button>
            </div>)}
          </div>

          <div className="form-row three">
            <label>Desconto (R$)<input inputMode="decimal" value={numStr(r.discount)} onChange={e => upd({ discount: Math.abs(parseAmount(e.target.value || '0')) || 0 })}/></label>
            <label>Total pago (R$)<input className="big-input" inputMode="decimal" value={numStr(r.total)} onChange={e => { const v = Math.abs(parseAmount(e.target.value || '0')) || 0; upd({ total: v, amount_paid: Math.max(v, r.amount_paid - r.change) + r.change }) }}/></label>
            <label>Troco (R$)<input inputMode="decimal" value={numStr(r.change)} onChange={e => { const v = Math.abs(parseAmount(e.target.value || '0')) || 0; upd({ change: v, amount_paid: round2(r.total + v) }) }}/></label>
          </div>
          {r.items.length > 0 && <button type="button" className="text-button left" onClick={() => upd({ subtotal: itemsSum, total: round2(itemsSum - r.discount), amount_paid: round2(itemsSum - r.discount + r.change) })}>Usar a soma dos itens como total ({money(round2(itemsSum - r.discount))})</button>}

          <div className="chip-row" role="radiogroup" aria-label="Forma de pagamento">{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map(m => <button type="button" key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}</div>
          <div className="form-row"><label>Detalhe do pagamento<input value={r.payment_detail} onChange={e => upd({ payment_detail: e.target.value })} placeholder="Ex.: Visa final 1234, 3x"/></label><label>Categoria<select value={category} onChange={e => setCategory(e.target.value)}>{EXPENSE_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label></div>
          <label>Descrição no histórico<input value={description} onChange={e => setDescription(e.target.value)} placeholder={`Compra em ${r.merchant || '...'}`}/></label>
          {r.raw_text && <details className="raw-text"><summary>Texto lido da foto</summary><pre>{r.raw_text}</pre></details>}
        </div>}

        {error && <p className="form-error">{error}</p>}
        <div className="receipt-summary">
          <div><span>{r.merchant || 'Estabelecimento'}</span><strong>{money(r.total)}</strong></div>
          <small>{category} · {METHOD_LABEL[method]}{r.date ? ` · ${r.date.split('-').reverse().join('/')}` : ''}{r.time ? ` ${r.time}` : ''}</small>
        </div>
        <div className="modal-actions">
          {existing && onDelete ? <button type="button" className="button ghost danger" onClick={() => void remove()} disabled={saving}><Trash2 size={15}/> Excluir</button>
            : <button type="button" className="button ghost" onClick={retake}><RotateCcw size={15}/> Outra foto</button>}
          <span className="spacer"/>
          {tab !== 'edit' && <button type="button" className="button secondary" onClick={() => setTab('edit')}>Corrigir dados</button>}
          <button className="button primary" disabled={saving}>{saving ? 'Salvando...' : existing ? 'Salvar alterações' : 'Salvar no histórico'}</button>
        </div>
      </form>}
    </div>
  </div>
}
