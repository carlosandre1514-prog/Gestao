import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, RefreshCw } from 'lucide-react'
import Modal from './Modal'
import { toastBus } from './toastBus'

export interface Choice { id: string; label: string; hint?: string; tone?: 'danger' | 'primary' }
export interface Question { title: string; body?: ReactNode; choices: Choice[]; cancel?: string }
export interface Toast { text: string; tone?: 'ok' | 'error' | 'info'; action?: { label: string; run: () => unknown }; ms?: number }
interface Ctx {
  /** Pergunta com botões próprios do app. Devolve o id escolhido, ou null se a pessoa desistir. */
  ask: (q: Question) => Promise<string | null>
  toast: (t: Toast | string) => void
  /** Roda uma ação que pode ser desfeita: avisa o que aconteceu e oferece "Desfazer". Devolve false se falhar. */
  act: (text: string, action: Promise<() => Promise<void>>) => Promise<boolean>
}
const C = createContext<Ctx>({ ask: async () => null, toast: () => {}, act: async () => false })
export const useFeedback = () => useContext(C)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [q, setQ] = useState<(Question & { done: (v: string | null) => void }) | null>(null)
  const [t, setT] = useState<(Toast & { key: number }) | null>(null)
  const timer = useRef(0)

  useEffect(() => { toastBus.dismiss = () => setT(null) }, [])
  const toast = useCallback((x: Toast | string) => {
    const next = { ...(typeof x === 'string' ? { text: x } : x), key: Date.now() }
    window.clearTimeout(timer.current)
    setT(next)
    timer.current = window.setTimeout(() => setT(cur => (cur?.key === next.key ? null : cur)), next.ms ?? (next.action ? 8000 : 4500))
  }, [])
  const ask = useCallback((question: Question) => new Promise<string | null>(done => setQ({ ...question, done })), [])
  const act = useCallback(async (text: string, action: Promise<() => Promise<void>>) => {
    try {
      const undo = await action
      toast({ text, action: { label: 'Desfazer', run: async () => { try { await undo(); toast('Desfeito.') } catch (e) { toast({ text: (e as Error).message, tone: 'error' }) } } } })
      return true
    } catch (e) { toast({ text: (e as Error).message, tone: 'error' }); return false }
  }, [toast])
  const value = useMemo(() => ({ ask, toast, act }), [ask, toast, act])
  const answer = (v: string | null) => { q?.done(v); setQ(null) }

  return <C.Provider value={value}>
    {children}
    {q && <Modal title={q.title} className="ask" onClose={() => answer(null)} top>
      {q.body && <div className="modal-sub">{q.body}</div>}
      <div className="ask-choices">
        {q.choices.map(c => <button key={c.id} type="button" className={`button big ${c.tone === 'danger' ? 'ghost danger' : c.tone === 'primary' ? 'primary' : 'secondary'}`} onClick={() => answer(c.id)}><span>{c.label}</span>{c.hint && <small>{c.hint}</small>}</button>)}
        <button type="button" className="button big ghost" onClick={() => answer(null)}>{q.cancel ?? 'Cancelar'}</button>
      </div>
    </Modal>}
    <div className="toast-area" role="status" aria-live="polite">
      {t && <div key={t.key} className={`toast ${t.tone ?? 'ok'}`}>
        {t.tone === 'error' ? <CircleAlert size={17}/> : t.tone === 'info' ? <RefreshCw size={16}/> : <CircleCheck size={17}/>}
        <span>{t.text}</span>
        {t.action && <button type="button" onClick={() => { const run = t.action!.run; setT(null); void run() }}>{t.action.label}</button>}
      </div>}
    </div>
  </C.Provider>
}
