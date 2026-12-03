export interface Account {
  id: string
  code: string
  name: string
  nature: 'DEBIT' | 'CREDIT'
  account_type: string
  /** COP when missing. Only asset/liability accounts may be AUD or USD. */
  currency?: string
}

export interface TransactionLine {
  id: string
  account: string
  account_code: string
  account_name: string
  debit: string
  credit: string
  currency?: string
  /** Foreign lines only: the amount in `currency` and the rate (COP per unit) behind debit/credit. */
  amount_fc?: string | null
  rate?: string | null
}

export interface Transaction {
  id: string
  numbering: string
  created_at: string
  applied_date: string
  kind?: 'regular' | 'revaluation'
  supplier: string
  description: string | null
  lines: TransactionLine[]
  total_debit: string
  total_credit: string
}

export interface NewTransaction {
  applied_date: string
  supplier: string
  description: string
  lines: { account: string; debit: string; credit: string; amount_fc?: string; rate?: string }[]
}
