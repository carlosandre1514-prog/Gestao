export type TransactionKind = 'income' | 'expense'
export type PaymentMethod = 'debit' | 'credit' | 'pix' | 'cash'
export type TransactionSource = 'manual' | 'import' | 'receipt'

export interface Transaction {
  id: string
  user_id: string
  profile_id: string | null
  kind: TransactionKind
  description: string
  amount: number
  category: string
  occurred_on: string
  occurred_time: string | null
  method: PaymentMethod
  is_fixed: boolean
  is_paid: boolean
  merchant: string | null
  receipt_path: string | null
  source: TransactionSource
  created_at: string
}

export type TransactionInput = Omit<Transaction, 'id' | 'user_id' | 'profile_id' | 'created_at'>

export interface FinanceProfile {
  id: string
  user_id: string
  name: string
  emoji: string
  opening_balance: number
  monthly_goal: number
  created_at: string
}

export interface Goal {
  id: string
  user_id: string
  profile_id: string
  name: string
  target: number
  saved: number
  deadline: string | null
  created_at: string
}
