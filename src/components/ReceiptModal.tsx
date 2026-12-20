import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, ImagePlus, Loader2, RotateCcw, Sparkles, X } from 'lucide-react'
import type { PaymentMethod, TransactionInput } from '../types'
import { analyzeReceipt, compressImage, uploadReceipt, type ReceiptData } from '../lib/receipt'
import { EXPENSE_CATEGORIES, METHOD_LABEL } from '../lib/categories'
import { parseAmount, todayLocal } from '../lib/finance'

type Props = {
  userId: string | null
  onClose: () => void
  onSave: (data: TransactionInput) => Promise<void>
}

type Step = 'pick' | 'reading' | 'review'

export default function ReceiptModal({ userId, onClose, onSave }: Props) {
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [blob, setBlob] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState<ReceiptData | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [merchant, setMerchant] = useState('')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayLocal())
  const [time, setTime] = useState('')
  const [category, setCategory] = useState('Outros')
  const [method, setMethod] = useState<PaymentMethod>('debit')

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function handleFile(file: File | undefined) {
    if (!file) return
    setError(''); setStep('reading'); setProgress('Preparando a foto...')
    try {
      const small = await compressImage(file)
      setBlob(small)
      setPreview(URL.createObjectURL(small))
      const data = await analyzeReceipt(small, setProgress)
      setResult(data)
      setMerchant(data.merchant)
      setDescription(data.description || (data.merchant ? `Compra em ${data.merchant}` : 'Compra'))
      setAmount(data.amount ? data.amount.toFixed(2).replace('.', ',') : '')
      setDate(data.date || todayLocal())
      setTime(data.time || '')
      setCategory(EXPENSE_CATEGORIES.includes(data.category) ? data.category : 'Outros')
      setMethod(data.payment_method === 'unknown' ? 'debit' : data.payment_method)
      if (!data.is_receipt) setError('Não parece ser um comprovante — confira os campos antes de salvar.')
      setStep('review')
    } catch (e) {
      setError((e as { message?: string }).message ?? 'Não consegui ler a foto.')
      setStep('review')
    }
  }

  function retake() {
    setStep('pick'); setResult(null); setError(''); setBlob(null); setPreview(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseAmount(amount)
    if (!Number.isFinite(value) || value <= 0) { setError('Confira o valor do comprovante.'); return }
    if (!merchant.trim() && !description.trim()) { setError('Informe onde foi gasto.'); return }
    setSaving(true); setError('')
    try {
      const receipt_path = blob && userId ? await uploadReceipt(userId, blob) : null
      await onSave({
        kind: 'expense', description: description.trim() || `Compra em ${merchant.trim()}`, merchant: merchant.trim() || null,
        amount: Math.abs(value), category, occurred_on: date, occurred_time: time || null, method,
        is_fixed: false, is_paid: true, receipt_path, source: 'receipt',
      })
      onClose()
    } catch (err) { setError((err as { message?: string })?.message ?? 'Não foi possível salvar.') }
    finally { setSaving(false) }
  }

  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && !saving && onClose()}>
    <div className="modal glass receipt-modal">
      <div className="modal-head"><div><span className="eyebrow">COMPROVANTE</span><h2>{step === 'review' ? 'Confira os dados' : 'Enviar foto do comprovante'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>

      {step === 'pick' && <>
        <p className="modal-sub">Tire uma foto do cupom, nota fiscal, comprovante da maquininha ou do Pix. O sistema lê <b>onde foi gasto</b>, o <b>valor</b>, a <b>data</b> e a <b>hora</b> — você só confere e salva.</p>
        <div className="capture-grid">
          <button type="button" className="capture-btn primary" onClick={() => camRef.current?.click()}><Camera size={30}/><strong>Tirar foto</strong><span>Abre a câmera do celular</span></button>
          <button type="button" className="capture-btn" onClick={() => galRef.current?.click()}><ImagePlus size={30}/><strong>Escolher imagem</strong><span>Da galeria ou do computador</span></button>
        </div>
        <ul className="tips"><li>Fotografe o comprovante inteiro, sobre uma superfície lisa.</li><li>Boa luz e sem reflexo ajudam a leitura.</li></ul>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => void handleFile(e.target.files?.[0])}/>
        <input ref={galRef} type="file" accept="image/*" hidden onChange={e => void handleFile(e.target.files?.[0])}/>
      </>}

      {step === 'reading' && <div className="reading">
        {preview && <img src={preview} alt="Foto enviada" className="receipt-preview scanning"/>}
        <div className="reading-status"><Loader2 className="spin" size={18}/> {progress}</div>
      </div>}

      {step === 'review' && <form className="receipt-review" onSubmit={submit}>
        {preview && <img src={preview} alt="Comprovante" className="receipt-preview"/>}
        <div className="receipt-fields">
          {result && <div className={`ai-badge ${result.confidence}`}><Sparkles size={13}/> {result.engine === 'claude' ? 'Lido por IA' : 'Lido por OCR'} · confiança {result.confidence}</div>}
          <label>Onde foi gasto<input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder="Nome do estabelecimento"/></label>
          <label>Descrição<input value={description} onChange={e => setDescription(e.target.value)}/></label>
          <div className="form-row">
            <label>Valor (R$)<input className="big-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00"/></label>
            <label>Categoria<select value={category} onChange={e => setCategory(e.target.value)}>{EXPENSE_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          </div>
          <div className="form-row">
            <label>Data<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label>
            <label>Hora<input type="time" value={time} onChange={e => setTime(e.target.value)}/></label>
          </div>
          <div className="chip-row" role="radiogroup" aria-label="Forma de pagamento">{(Object.keys(METHOD_LABEL) as PaymentMethod[]).map(m => <button type="button" key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>)}</div>
          {error && <p className="form-error">{error}</p>}
          <div className="modal-actions"><button type="button" className="button ghost" onClick={retake}><RotateCcw size={15}/> Outra foto</button><span className="spacer"/><button className="button primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar despesa'}</button></div>
        </div>
      </form>}
    </div>
  </div>
}
