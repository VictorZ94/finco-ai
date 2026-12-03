import { apiToCents, formatApiAmount, formatMoney, formatRate, isForeignCurrency } from '../../lib/money.ts'
import type { AccountProposalCard, RecordedCard } from './types.ts'

export interface EntryRow {
  side: 'Debit' | 'Credit'
  code: string
  name: string
  amount: string
  /** Foreign lines: "A$ 25,00 @ 2.700". */
  foreign?: string
}

/** The lines of a saved entry, ready to display (two, or three with an exchange difference). */
export function entryRows(card: RecordedCard): EntryRow[] {
  if (card.lines?.length) {
    return card.lines.map((line) => ({
      side: line.side,
      code: line.code,
      name: line.name,
      amount: formatApiAmount(line.amount),
      foreign:
        isForeignCurrency(line.currency) && line.amount_fc
          ? `${formatMoney(apiToCents(line.amount_fc), line.currency)}${line.rate ? ` @ ${formatRate(line.rate)}` : ''}`
          : undefined,
    }))
  }
  const amount = formatApiAmount(card.amount)
  return [
    { side: 'Debit', ...card.debit, amount },
    { side: 'Credit', ...card.credit, amount },
  ]
}

/** Shown once the user answered a proposal, in place of its buttons. */
export function proposalOutcome(card: AccountProposalCard): string | null {
  if (card.status === 'accepted') return `Created ${card.code} ${card.name}${isForeignCurrency(card.currency) ? ` (${card.currency})` : ''}`
  if (card.status === 'declined') return 'Not created'
  return null
}
