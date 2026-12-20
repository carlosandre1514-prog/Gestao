import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'

export const EMOJIS = ['🏠', '💼', '🏢', '👩‍💻', '💰', '💳', '📊', '🎓', '🛒', '🚗', '✈️', '❤️', '💜', '💙', '🔥', '🌱', '🌸', '🐶', '🎯', '🎁', '🎸', '🎬', '💎', '⭐']

type Props = { onClose: () => void; onCreate: (name: string, emoji: string) => Promise<void> }

export default function ProfileModal({ onClose, onCreate }: Props) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('💼')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError('Dê um nome ao perfil.'); return }
    setSaving(true)
    try { await onCreate(name.trim(), emoji); onClose() } catch (err) { setError((err as Error).message); setSaving(false) }
  }
  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <form className="modal glass" onSubmit={submit}>
      <div className="modal-head"><div><span className="eyebrow">PERFIL</span><h2>Novo perfil financeiro</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>
      <p className="modal-sub">Crie um perfil separado — por exemplo, <b>Pessoal</b>, <b>Empresa</b> ou <b>Conta conjunta</b>. Cada um tem seus próprios lançamentos, saldo inicial e metas.</p>
      <label>Nome do perfil<input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Pessoal, Empresa, Casa..."/></label>
      <div><span className="field-label">Escolha um emoji</span><div className="emoji-grid">{EMOJIS.map(em => <button type="button" key={em} className={emoji === em ? 'on' : ''} onClick={() => setEmoji(em)} aria-label={em}>{em}</button>)}</div></div>
      {error && <p className="form-error">{error}</p>}
      <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Criando...' : 'Criar perfil'}</button></div>
    </form>
  </div>
}
