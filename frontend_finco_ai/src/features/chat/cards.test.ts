import { describe, expect, it } from 'vitest'
import { entryRows, proposalOutcome } from './cards.ts'
import type { AccountProposalCard, RecordedCard } from './types.ts'

const recorded: RecordedCard = {
  type: 'recorded',
  transaction_id: 't1',
  numbering: '0007',
  applied_date: '2026-10-27',
  supplier: 'Terpel',
  description: '',
  amount: '80000.00',
  debit: { code: '513503', name: 'Gasolina' },
  credit: { code: '210502', name: 'Tarjeta de Crédito Nubank' },
}

const proposal: AccountProposalCard = {
  type: 'account_proposal',
  code: '513504',
  name: 'Taxi',
  parent_code: '5135',
  parent_name: 'Servicios',
  account_type: 'EXPENSE',
  role: 'category',
  status: 'pending',
}

describe('chat cards', () => {
  it('shows a saved entry as one debit and one credit of the same amount', () => {
    const rows = entryRows(recorded)
    expect(rows.map((row) => [row.side, row.code, row.name])).toEqual([
      ['Debit', '513503', 'Gasolina'],
      ['Credit', '210502', 'Tarjeta de Crédito Nubank'],
    ])
    expect(rows[0].amount).toBe(rows[1].amount)
    expect(rows[0].amount).toMatch(/80\.000/)
  })

  it('describes the answer to a proposal', () => {
    expect(proposalOutcome(proposal)).toBeNull()
    expect(proposalOutcome({ ...proposal, status: 'accepted' })).toBe('Created 513504 Taxi')
    expect(proposalOutcome({ ...proposal, status: 'declined' })).toBe('Not created')
  })
})

describe('multi-currency cards', () => {
  it('shows every saved line with its foreign amount', () => {
    const rows = entryRows({
      ...recorded,
      lines: [
        { side: 'Debit', code: '111016', name: 'Cuenta AUD', amount: '1026000.00', currency: 'AUD', amount_fc: '380.00', rate: '2700.00' },
        { side: 'Credit', code: '111010', name: 'Bancolombia', amount: '1000000.00', currency: 'COP', amount_fc: null, rate: null },
        { side: 'Credit', code: '421020', name: 'Diferencia en cambio', amount: '26000.00', currency: 'COP', amount_fc: null, rate: null },
      ],
    })
    expect(rows.map((row) => [row.side, row.code, row.foreign])).toEqual([
      ['Debit', '111016', 'A$ 380,00 @ 2.700'],
      ['Credit', '111010', undefined],
      ['Credit', '421020', undefined],
    ])
  })

  it('names the currency of an accepted foreign account', () => {
    expect(proposalOutcome({ ...proposal, code: '111017', name: 'Wise', currency: 'AUD', status: 'accepted' })).toBe(
      'Created 111017 Wise (AUD)',
    )
  })
})
