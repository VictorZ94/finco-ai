import { z } from 'zod'
import { todayIso } from '../../lib/dates.ts'
import {
  centsToApi,
  convertCents,
  HOME_CURRENCY,
  isForeignCurrency,
  isValidAmount,
  rateToApi,
  toCents,
  toRateMicros,
} from '../../lib/money.ts'
import type { Account, NewTransaction } from './types.ts'

export const MIN_LINES = 2
/** PUC accounts for exchange differences: a gain (credit) and a loss (debit). */
export const FX_GAIN_CODE = '421020'
export const FX_LOSS_CODE = '530525'

const lineSchema = z.object({
  account: z.custom<Account>().nullable(),
  // Raw text as typed, in the account's currency; validated and converted to cents below.
  debit: z.string(),
  credit: z.string(),
  // Foreign accounts only: COP per unit, as typed (pre-filled with the day's rate).
  rate: z.string().optional(),
})

type Side = 'debit' | 'credit'
type LineInput = z.input<typeof lineSchema>

export function lineCurrency(line: LineInput): string {
  return line.account?.currency ?? HOME_CURRENCY
}

export function isForeignLine(line: LineInput): boolean {
  return isForeignCurrency(lineCurrency(line))
}

/** The line's side in COP cents: foreign amounts at the line's rate (0 while the rate is missing). */
export function lineCopCents(line: LineInput, side: Side): number {
  const amount = toCents(line[side]) ?? 0
  if (!isForeignLine(line)) return amount
  const micros = toRateMicros(line.rate)
  return micros ? convertCents(amount, micros) : 0
}

/** Debit XOR credit, at least 2 lines, balanced totals (in COP): the same rules the API enforces. */
export const entrySchema = z
  .object({
    appliedDate: z.string(),
    supplier: z.string(),
    description: z.string(),
    lines: z.array(lineSchema),
  })
  // One refinement with plain string fields: zod skips an object's refinements once a field fails,
  // and every rule should report at the same time.
  .superRefine((entry, ctx) => {
    if (!entry.appliedDate) ctx.addIssue({ code: 'custom', path: ['appliedDate'], message: 'Choose an applied date.' })
    if (entry.supplier.length > 255) ctx.addIssue({ code: 'custom', path: ['supplier'], message: 'Use at most 255 characters.' })
    if (entry.lines.length < MIN_LINES) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: `An entry needs at least ${MIN_LINES} lines.` })
    }

    let totalDebit = 0
    let totalCredit = 0
    entry.lines.forEach((line, i) => {
      const prefix = `Line ${i + 1}: `
      if (!line.account) ctx.addIssue({ code: 'custom', path: ['lines', i, 'account'], message: `${prefix}choose an account.` })

      const amountsValid = (['debit', 'credit'] as const).every((side) => {
        if (isValidAmount(line[side])) return true
        ctx.addIssue({ code: 'custom', path: ['lines', i, side], message: `${prefix}amounts are numbers with up to 2 decimals.` })
        return false
      })
      if (!amountsValid) return
      if (isForeignLine(line) && toRateMicros(line.rate) === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'rate'],
          message: `${prefix}enter the rate (COP per 1 ${lineCurrency(line)}).`,
        })
        return
      }

      const debit = toCents(line.debit) ?? 0
      const credit = toCents(line.credit) ?? 0
      if (debit > 0 && credit > 0) {
        ctx.addIssue({ code: 'custom', path: ['lines', i, 'credit'], message: `${prefix}use a debit or a credit, not both.` })
      } else if (debit === 0 && credit === 0) {
        ctx.addIssue({ code: 'custom', path: ['lines', i, 'debit'], message: `${prefix}enter a debit or a credit amount.` })
      }
      totalDebit += lineCopCents(line, 'debit')
      totalCredit += lineCopCents(line, 'credit')
    })

    if (totalDebit === 0 || totalDebit !== totalCredit) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Total debits must equal total credits.' })
    }
  })
  .transform(
    (entry): NewTransaction => ({
      applied_date: entry.appliedDate,
      supplier: entry.supplier.trim(),
      description: entry.description.trim(),
      lines: entry.lines.map((line) => {
        const payload = {
          account: line.account!.id,
          debit: centsToApi(lineCopCents(line, 'debit')),
          credit: centsToApi(lineCopCents(line, 'credit')),
        }
        if (!isForeignLine(line)) return payload
        const side: Side = (toCents(line.debit) ?? 0) > 0 ? 'debit' : 'credit'
        return { ...payload, amount_fc: centsToApi(toCents(line[side]) ?? 0), rate: rateToApi(toRateMicros(line.rate)!) }
      }),
    }),
  )

/** What the form edits: amounts are the raw text the user typed. */
export type EntryFormValues = z.input<typeof entrySchema>
export type EntryLineValues = EntryFormValues['lines'][number]

export function emptyLine(): EntryLineValues {
  return { account: null, debit: '', credit: '', rate: '' }
}

export function emptyEntry(): EntryFormValues {
  return { appliedDate: todayIso(), supplier: '', description: '', lines: Array.from({ length: MIN_LINES }, emptyLine) }
}

/** The first rule the entry still breaks, for the hint next to Save; null when it can be saved. */
export function firstProblem(values: EntryFormValues): string | null {
  const result = entrySchema.safeParse(values)
  return result.success ? null : (result.error.issues[0]?.message ?? null)
}

/** Running totals in COP cents; invalid amounts count as 0. */
export function entryTotals(lines: EntryLineValues[]) {
  const totalDebit = lines.reduce((sum, line) => sum + lineCopCents(line, 'debit'), 0)
  const totalCredit = lines.reduce((sum, line) => sum + lineCopCents(line, 'credit'), 0)
  return { totalDebit, totalCredit, difference: totalDebit - totalCredit, isBalanced: totalDebit > 0 && totalDebit === totalCredit }
}

/**
 * When an entry with a foreign line is complete except for a COP gap (e.g. COP sent vs AUD received),
 * the line that books it: a credit to 421020 (gain) or a debit to 530525 (loss). Null otherwise.
 */
export function exchangeDifferenceLine(values: EntryFormValues, accounts: Account[]): EntryLineValues | null {
  const { lines } = values
  if (!lines.some(isForeignLine)) return null
  const complete = lines.every(
    (line) =>
      line.account &&
      isValidAmount(line.debit) &&
      isValidAmount(line.credit) &&
      (toCents(line.debit) ?? 0) + (toCents(line.credit) ?? 0) > 0 &&
      (!isForeignLine(line) || toRateMicros(line.rate) !== null),
  )
  if (!complete) return null
  const { difference } = entryTotals(lines)
  if (difference === 0) return null
  const account = accounts.find((a) => a.code === (difference > 0 ? FX_GAIN_CODE : FX_LOSS_CODE))
  if (!account) return null
  const amount = centsToApi(Math.abs(difference))
  return difference > 0
    ? { account, debit: '', credit: amount, rate: '' }
    : { account, debit: amount, credit: '', rate: '' }
}

/**
 * When every line is complete except one COP line with no amount (typical for an AUD expense, where only
 * the AUD side is known), the amount that balances it: { index, side, amount }. Null otherwise.
 */
export function balancingFill(values: EntryFormValues): { index: number; side: Side; amount: string } | null {
  const { lines } = values
  const isEmpty = (line: EntryLineValues) => !line.debit.trim() && !line.credit.trim()
  const empty = lines.map((line, index) => ({ line, index })).filter(({ line }) => isEmpty(line))
  if (empty.length !== 1) return null
  const { line: target, index } = empty[0]
  if (!target.account || isForeignLine(target)) return null
  const othersComplete = lines.every(
    (line, i) =>
      i === index ||
      (line.account &&
        isValidAmount(line.debit) &&
        isValidAmount(line.credit) &&
        (!isForeignLine(line) || toRateMicros(line.rate) !== null)),
  )
  if (!othersComplete) return null
  const { difference } = entryTotals(lines)
  if (difference === 0) return null
  return { index, side: difference > 0 ? 'credit' : 'debit', amount: centsToApi(Math.abs(difference)) }
}
