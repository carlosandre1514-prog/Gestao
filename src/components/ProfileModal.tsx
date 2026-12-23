import { useState } from 'react'
import { useFin } from '../lib/financeContext'
import { IconPicker } from './ProfileIcon'
import Modal from './ui/Modal'

export default function ProfileModal({ onClose }: { onClose: () => void }) {
  const { createProfile } = useFin()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('carteira')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit() {
    if (!name.trim()) { setError('Dê um nome ao perfil.'); return }
    setSaving(true)
    try { await createProfile(name.trim(), emoji); onClose() } catch (err) { setError((err as Error).message); setSaving(false) }
  }
  return <Modal eyebrow="PERFIL" title="Novo perfil financeiro" busy={saving} onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    <p className="modal-sub">Use perfis para separar as contas: <b>Pessoal</b>, <b>Empresa</b> ou <b>Casa</b>. Cada um tem seus próprios lançamentos, cartões, limites e metas.</p>
    <label>Nome do perfil<input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Empresa" maxLength={40}/></label>
    <div><span className="field-label">Ícone</span><IconPicker value={emoji} onChange={setEmoji}/></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? 'Criando...' : 'Criar perfil'}</button></div>
  </Modal>
}
