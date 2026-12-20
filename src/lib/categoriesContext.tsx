import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Category, TransactionKind } from '../types'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './categories'

type Save = (data: { name: string; kind: TransactionKind; color: string }, id?: string) => Promise<Category>
interface Ctx {
  custom: Category[]
  /** Lista para os seletores: padrão + criadas por você ("Outros" sempre por último). */
  list: (kind: TransactionKind) => string[]
  colorOf: (name: string) => string | undefined
  save: Save
}
const C = createContext<Ctx>({ custom: [], list: k => (k === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES), colorOf: () => undefined, save: async () => { throw new Error('indisponível') } })

export function CategoriesProvider({ custom, save, children }: { custom: Category[]; save: Save; children: ReactNode }) {
  const value = useMemo<Ctx>(() => ({
    custom, save,
    list: kind => {
      const base = (kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).filter(c => c !== 'Outros')
      const mine = custom.filter(c => c.kind === kind).map(c => c.name)
      return [...new Set([...base, ...mine].sort((a, b) => a.localeCompare(b, 'pt-BR'))), 'Outros']
    },
    colorOf: name => custom.find(c => c.name === name)?.color,
  }), [custom, save])
  return <C.Provider value={value}>{children}</C.Provider>
}
export const useCategories = () => useContext(C)
