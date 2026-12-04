import { useState, type FormEvent } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { supabase } from '../lib/supabase'

type Mode = 'login' | 'signup' | 'reset'
type Props = { recovery?: boolean; onRecovered?: () => void }

export default function Auth({ recovery = false, onRecovered }: Props) {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true); setError(''); setInfo('')
    try {
      if (recovery) {
        if (password.length < 6) throw new Error('A senha deve ter ao menos 6 caracteres.')
        const { error: err } = await supabase.auth.updateUser({ password })
        if (err) throw err
        onRecovered?.()
      } else if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (err) throw err
      } else if (mode === 'signup') {
        if (password.length < 6) throw new Error('A senha deve ter ao menos 6 caracteres.')
        const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password })
        if (err) throw err
        if (!data.session) setInfo('Conta criada! Confirme seu e-mail para entrar.')
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
        if (err) throw err
        setInfo('Se o e-mail existir, enviaremos um link para redefinir a senha.')
      }
    } catch (err) {
      setError((err as { message?: string })?.message ?? 'Algo deu errado. Tente novamente.')
    } finally { setBusy(false) }
  }

  const title = recovery ? 'Definir nova senha' : mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Recuperar senha'

  return <div className="auth-screen">
    <form className="auth-card glass" onSubmit={submit}>
      <div className="brand"><div className="brand-mark"><ChartNoAxesCombined size={27}/></div><div><strong>FINORA</strong><span>Gestão Financeira</span></div></div>
      <h2>{title}</h2>
      {!recovery && <label>E-mail<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="voce@email.com" /></label>}
      {(recovery || mode !== 'reset') && <label>{recovery ? 'Nova senha' : 'Senha'}<input type="password" required minLength={6} autoComplete={mode === 'login' && !recovery ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {error && <p className="form-error">{error}</p>}
      {info && <p className="form-info">{info}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Aguarde...' : title}</button>
      {!recovery && <div className="auth-links">
        {mode !== 'login' && <button type="button" className="text-button" onClick={() => { setMode('login'); setError(''); setInfo('') }}>Já tenho conta</button>}
        {mode === 'login' && <button type="button" className="text-button" onClick={() => { setMode('signup'); setError(''); setInfo('') }}>Criar conta</button>}
        {mode === 'login' && <button type="button" className="text-button" onClick={() => { setMode('reset'); setError(''); setInfo('') }}>Esqueci a senha</button>}
      </div>}
    </form>
  </div>
}
