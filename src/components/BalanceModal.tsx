import { useState } from 'react'
import { balanceAt, money, openingFor, parseAmount, round2, todayLocal } from '../lib/finance'
import { useFin } from '../lib/financeContext'
import Modal from './ui/Modal'
import { useFeedback } from './ui/Feedback'

/** "Quanto você tem na conta agora?" O app acha sozinho o saldo inicial que faz os dois baterem. */
export default function BalanceModal({ onClose }: { onClose: () => void }) {
  const { profile, items, updateProfile } = useFin()
  const { toast } = useFeedback()
  const [value, setValue] = useState('')
  const [negative, setNegative] = useState(false)
  const [error, setError] = useState('')
  const today = todayLocal(), shown = balanceAt(profile?.opening_balance ?? 0, items, today)
  const typed = parseAmount(value), real = negative ? -Math.abs(typed) : typed, diff = round2(real - shown)

  async function submit() {
    if (!Number.isFinite(real)) { setError('Digite o saldo que aparece no app do banco.'); return }
    try { await updateProfile(profile!.id, { opening_balance: openingFor(real, items, today) }); toast('Saldo acertado com o do banco.'); onClose() } catch (e) { setError((e as Error).message) }
  }
  return <Modal eyebrow="SALDO EM CONTA" title="Acertar com o banco" onClose={onClose} onSubmit={e => { e.preventDefault(); void submit() }}>
    <p className="modal-sub">Abra o app do banco e digite o saldo que aparece lá agora. O app ajusta o saldo inicial para os dois baterem. Nenhum lançamento muda.</p>
    <label>Saldo no banco agora (R$)<input autoFocus className="big-input" inputMode="decimal" value={value} onChange={e => { setValue(e.target.value); setError('') }} placeholder="0,00"/></label>
    <label className="check"><input type="checkbox" checked={negative} onChange={e => setNegative(e.target.checked)}/> A conta está negativa</label>
    <p className="hint" role="status">{Number.isFinite(real) && diff !== 0 ? <>O app mostra {money(shown)}: diferença de {money(Math.abs(diff))}.{profile?.opening_balance ? ' Se você já tinha acertado antes, confira primeiro se não faltou lançar algo desse valor.' : ''}</> : Number.isFinite(real) ? 'Já está batendo.' : <>O app mostra {money(shown)}.</>}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button className="button primary">Acertar saldo</button></div>
  </Modal>
}
