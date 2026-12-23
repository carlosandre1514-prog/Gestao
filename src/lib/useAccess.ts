import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Transaction } from '../types'
import * as account from './account'
import { accessAt, isLocked, localDay, readLicense, type Access, type License } from './license'

const KEY = import.meta.env.VITE_LICENSE_KEY ?? '', FIRST = 'finora.firstUse', PAYING = 'finora.paying'
/**
 * Quem foi para a tela de pagamento (vale por um dia). `until` é até quando já estava pago: quando esse dia muda, o pagamento chegou.
 * `back` = o provedor devolveu a pessoa dizendo que pagou; sem isso ela pode ter desistido, e o app só confere em silêncio.
 */
interface Paying { at: number; until: string; back?: boolean }
const paying = (): Paying | null => { try { const p = JSON.parse(localStorage.getItem(PAYING) ?? 'null') as Paying | null; return p && Date.now() - p.at < 86400_000 ? p : null } catch { return null } }
export const markPaying = (until = '') => localStorage.setItem(PAYING, JSON.stringify({ at: Date.now(), until }))

/** Teste grátis e assinatura. Com as vendas desligadas não faz nada, e o app fica inteiro liberado. */
function useSales(items: Transaction[], demo: boolean) {
  const [license, setLicense] = useState<License | null | undefined>()
  const [email, setEmail] = useState(account.currentEmail)
  const [first, setFirst] = useState(() => localStorage.getItem(FIRST))
  const [payment, setPayment] = useState(paying)
  const [today, setToday] = useState(() => localDay(new Date()))
  const now = useRef<License | null>(null)

  // o teste conta do primeiro lançamento de verdade; a data também vem dentro do backup
  useEffect(() => {
    if (demo || !items.length) return
    const oldest = items.reduce((m, t) => (t.created_at < m ? t.created_at : m), first ?? '9')
    if (oldest !== first) { localStorage.setItem(FIRST, oldest); setFirst(oldest) }
  }, [items, demo, first])

  /** Guarda e confere o comprovante que veio do servidor. */
  const adopt = useCallback(async (token: string | null) => {
    const l = await readLicense(token, KEY)
    account.keepLicense(l ? token : null)
    const p = paying()
    if (p && l && l.until > p.until) { localStorage.removeItem(PAYING); setPayment(null) }
    now.current = l; setLicense(l); setEmail(account.currentEmail())
    return l
  }, [])
  const check = useCallback(async () => {
    try { return await adopt((await account.fetchLicense()).license) } finally { setEmail(account.currentEmail()) }
  }, [adopt])

  useEffect(() => {
    // uma vez por dia (ou ao voltar da tela de pagamento) confirma a situação; sem internet vale o que está guardado
    const renew = () => {
      setToday(localDay(new Date())); setPayment(paying())
      const l = now.current
      if (account.currentEmail() && (!l || paying() || l.pay_url || Date.now() / 1000 - l.iat > 86400 || l.until < localDay(new Date()))) void check().catch(() => {})
    }
    void readLicense(account.cachedLicense(), KEY).then(l => { now.current = l; setLicense(l); renew() })
    const show = () => { if (document.visibilityState === 'visible') renew() }
    document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [check])

  const access = useMemo<Access>(() => (license === undefined ? { state: 'off' } : accessAt(new Date(), license, first)), [license, first, today]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Voltou da tela de pagamento: pagou (espera a confirmação) ou desistiu. */
  const returned = (paid: boolean) => {
    const p = paying()
    if (paid) localStorage.setItem(PAYING, JSON.stringify({ at: Date.now(), until: p?.until ?? '', back: true })); else localStorage.removeItem(PAYING)
    setPayment(paying())
  }
  return { access, locked: isLocked(access), email, payment, returned, check, adopt, refreshEmail: () => setEmail(account.currentEmail()) }
}
export type Plan = ReturnType<typeof useSales>
const OFF: Plan = { access: { state: 'off' }, locked: false, email: null, payment: null, returned: () => {}, check: async () => null, adopt: async () => null, refreshEmail: () => {} }
export const useAccess: typeof useSales = __SALES__ ? useSales : () => OFF
