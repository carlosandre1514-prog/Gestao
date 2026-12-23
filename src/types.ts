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
  /** Dia em que o dinheiro saiu ou entrou, quando é diferente da data do lançamento (fatura paga, conta adiantada). */
  paid_on?: string | null
  /** Cartão de crédito usado e mês de vencimento da fatura em que a compra entra (AAAA-MM). */
  card_id?: string | null
  invoice_month?: string | null
  /** Conta fixa que gerou este lançamento e o mês a que ele se refere (AAAA-MM). */
  recurrence_id?: string | null
  recurrence_month?: string | null
  /** Compra parcelada: todas as parcelas têm o mesmo series_id. */
  series_id?: string | null
  installment?: { n: number; of: number } | null
  /** Identificador do lançamento no extrato do banco: evita importar duas vezes. */
  import_ref?: string | null
  created_at: string
  /** Última alteração — usado para mesclar backups sem duplicar nem perder edições. */
  updated_at?: string
}

export type TransactionInput = Omit<Transaction, 'id' | 'profile_id' | 'created_at' | 'updated_at'>

/** Conta que se repete (aluguel, salário, assinatura...). Os lançamentos de cada mês nascem dela. */
export interface Recurrence {
  id: string
  profile_id: string
  kind: TransactionKind
  description: string
  amount: number
  category: string
  method: PaymentMethod
  merchant: string | null
  card_id: string | null
  /** Dia do mês (29 a 31 caem no último dia quando o mês é mais curto). */
  day: number
  /** Intervalo em meses: 1 = todo mês, 12 = todo ano. */
  every: number
  /** Primeiro e último mês em que o app deve lançar (AAAA-MM). */
  start: string
  end: string | null
  /** Débito automático: já entra como pago na data. */
  auto_paid: boolean
  created_at: string
  updated_at?: string
}

export interface Card {
  id: string
  profile_id: string
  name: string
  color: string
  limit: number
  closing_day: number
  due_day: number
  created_at: string
  updated_at?: string
}

/** Limite de gasto mensal de uma categoria. */
export interface Budget {
  id: string
  profile_id: string
  category: string
  amount: number
  created_at: string
  updated_at?: string
}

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
  /** Perfil de demonstração: não entra no backup e some com um toque. */
  demo?: boolean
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
