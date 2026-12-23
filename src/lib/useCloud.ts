import { useCallback, useEffect, useRef, useState } from 'react'
import { SignedOut } from './account'
import * as cloud from './cloud'
import type { Plan } from './useAccess'

/** Mantém a cópia na nuvem em dia: ao abrir, ao voltar para o app, quando a internet volta e poucos segundos depois de cada mudança. */
function useSync(plan: Plan, rev: number, refresh: () => Promise<void>) {
  const [link, setLink] = useState(cloud.linked)
  const [busy, setBusy] = useState(false)
  const [photos, setPhotos] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<{ text: string; code: boolean } | null>(null)
  const last = useRef(0), mine = useRef(false)
  const ready = plan.access.state !== 'off', push = plan.access.state === 'active' || plan.access.state === 'late'
  const { refreshEmail } = plan

  const run = useCallback(async () => {
    if (!cloud.linked()) { setLink(null); return }
    last.current = Date.now(); setBusy(true)
    try {
      const r = await cloud.sync(push, (done, total) => setPhotos({ done, total }))
      setError(null)
      if (r.changed) { mine.current = true; await refresh() }
    } catch (e) {
      setError({ text: (e as Error).message, code: e instanceof cloud.WrongCode })
      if (e instanceof SignedOut) refreshEmail()
    }
    setBusy(false); setPhotos(null); setLink(cloud.linked())
  }, [push, refresh, refreshEmail])

  const on = !!link
  useEffect(() => {
    if (!on || !ready || !rev) return
    if (mine.current) { mine.current = false; return } // mudança que veio da própria cópia
    const timer = window.setTimeout(() => void run(), last.current ? 5000 : 300)
    const hurry = () => { if (document.visibilityState === 'hidden') { window.clearTimeout(timer); void run() } }
    document.addEventListener('visibilitychange', hurry, { once: true })
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', hurry) }
  }, [on, ready, rev, run])
  useEffect(() => {
    if (!on || !ready) return
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - last.current > 60_000) void run() }
    const online = () => void run()
    document.addEventListener('visibilitychange', back); window.addEventListener('online', online)
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('online', online) }
  }, [on, ready, run])

  return {
    on, code: link?.code ?? '', at: link?.at ?? null, busy, photos, error, push, run,
    /** Ligou, desligou, entrou ou saiu da conta: confere de novo. */
    reread: () => { setError(null); last.current = 0; setLink(cloud.linked()) },
  }
}
export type Cloud = ReturnType<typeof useSync>
const OFF: Cloud = { on: false, code: '', at: null, busy: false, photos: null, error: null, push: false, run: async () => {}, reread: () => {} }
export const useCloud: typeof useSync = __SALES__ ? useSync : () => OFF
