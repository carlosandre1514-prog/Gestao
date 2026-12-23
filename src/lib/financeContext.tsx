import { createContext, useContext, type ReactNode } from 'react'
import type { Finance } from './useFinance'

const C = createContext<Finance | null>(null)
export const FinanceProvider = ({ fin, children }: { fin: Finance; children: ReactNode }) => <C.Provider value={fin}>{children}</C.Provider>
/** Dados e ações do perfil aberto. */
export function useFin() {
  const fin = useContext(C)
  if (!fin) throw new Error('FinanceProvider ausente.')
  return fin
}
