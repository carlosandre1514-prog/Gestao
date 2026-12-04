export type TransactionKind = 'income' | 'expense'
export interface Transaction {
  id: string
  user_id: string
  kind: TransactionKind
  description: string
  amount: number
  category: string
  occurred_on: string
  created_at: string
}