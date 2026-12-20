export type TransactionKind = 'income' | 'expense'
export type PaymentMethod = 'debit' | 'credit' | 'pix' | 'cash'
export type TransactionSource = 'manual' | 'import' | 'receipt'

export interface Transaction {
  id: string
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
  /** Dados completos do comprovante (quando o gasto veio de uma foto). */
  receipt?: DigitalReceipt | null
  source: TransactionSource
  created_at: string
  /** Última alteração — usado para mesclar backups sem duplicar nem perder edições. */
  updated_at?: string
}

export type TransactionInput = Omit<Transaction, 'id' | 'profile_id' | 'created_at' | 'updated_at'>

/** Categoria criada pelo usuário (as padrão ficam em lib/categories.ts). */
export interface Category {
  id: string
  name: string
  kind: TransactionKind
  color: string
  created_at: string
  updated_at?: string
}

export interface FinanceProfile {
  id: string
  name: string
  emoji: string
  opening_balance: number
  monthly_goal: number
  created_at: string
  updated_at?: string
}

export interface Goal {
  id: string
  profile_id: string
  name: string
  target: number
  saved: number
  deadline: string | null
  created_at: string
  updated_at?: string
}

/** Um item do cupom (ex.: "ARROZ 5KG  1 UN x 24,90  24,90"). */
export interface ReceiptItem {
  description: string
  qty: number
  unit: string
  unit_price: number
  total: number
}

/** Comprovante digital montado a partir da foto — todos os dados lidos do papel. */
export interface DigitalReceipt {
  merchant: string
  legal_name: string
  cnpj: string
  address: string
  doc_type: string
  doc_number: string
  date: string
  time: string
  items: ReceiptItem[]
  subtotal: number
  discount: number
  total: number
  payment_method: PaymentMethod | 'unknown'
  payment_detail: string
  amount_paid: number
  change: number
  access_key: string
  raw_text: string
}
