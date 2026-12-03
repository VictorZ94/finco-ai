import { z } from 'zod'
import { CURRENCIES, HOME_CURRENCY } from '../../lib/money.ts'

/** Only bank, cash, card and loan accounts (assets and liabilities) may hold a foreign currency. */
export function canHoldForeignCurrency(accountType: string): boolean {
  return accountType === 'ASSET' || accountType === 'LIABILITY'
}

export const newAccountSchema = z.object({
  name: z.string().trim().min(1, 'Give the account a name.').max(100, 'Use at most 100 characters.'),
  currency: z.enum(CURRENCIES),
})

export type NewAccountValues = z.input<typeof newAccountSchema>

export const emptyNewAccount = (): NewAccountValues => ({ name: '', currency: HOME_CURRENCY })
