// Amounts are handled as integer cents so sums never suffer float rounding.

const AMOUNT_PATTERN = /^\d{1,13}([.,]\d{1,2})?$/

const currency = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

/** Parse user input ("50000", "1500,5", "99.99") to cents; null when empty or invalid. */
export function toCents(input: string | null | undefined): number | null {
  const value = (input ?? '').trim()
  if (!AMOUNT_PATTERN.test(value)) return null
  const [whole, fraction = ''] = value.replace(',', '.').split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function isValidAmount(input: string): boolean {
  return input.trim() === '' || toCents(input) !== null
}

/** Cents to the API's decimal string, e.g. 5000050 -> "50000.50". */
export function centsToApi(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

export function formatCents(cents: number): string {
  return currency.format(cents / 100)
}

/** Format an API decimal string ("50000.00") for display. */
export function formatApiAmount(value: string): string {
  return formatCents(toCents(value) ?? 0)
}

/** Parse an API decimal string that may be negative ("-130000.00") to cents. */
export function apiToCents(value: string): number {
  const negative = value.trim().startsWith('-')
  const cents = toCents(value.trim().replace(/^-/, '')) ?? 0
  return negative ? -cents : cents
}

const compact = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  notation: 'compact',
  maximumFractionDigits: 1,
})

/** Short money for chart axes, e.g. 3000000 pesos -> "$ 3 M". */
export function formatCompact(cents: number): string {
  return compact.format(cents / 100)
}

// --- Currencies ---------------------------------------------------------------------------------
// The books are kept in COP; bank, cash, card and loan accounts may hold AUD or USD. A foreign line
// stores its amount in that currency plus the rate (COP per unit); its COP value = amount × rate.

export const HOME_CURRENCY = 'COP'
export const CURRENCIES = ['COP', 'AUD', 'USD'] as const
export type Currency = (typeof CURRENCIES)[number]

export const CURRENCY_SYMBOL: Record<Currency, string> = { COP: '$', AUD: 'A$', USD: 'US$' }

export function isForeignCurrency(currency: string | null | undefined): boolean {
  return !!currency && currency !== HOME_CURRENCY
}

const RATE_PATTERN = /^\d{1,9}([.,]\d{1,6})?$/

/** A rate as typed ("2700", "2.235,58" is not accepted; "2235,58" or "2235.58" is) in millionths; null when invalid or 0. */
export function toRateMicros(input: string | null | undefined): number | null {
  const value = (input ?? '').trim()
  if (!RATE_PATTERN.test(value)) return null
  const [whole, fraction = ''] = value.replace(',', '.').split('.')
  const micros = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'))
  return micros > 0 ? micros : null
}

/** Millionths to the API's rate string, e.g. 2700500000 -> "2700.500000". */
export function rateToApi(micros: number): string {
  return `${Math.floor(micros / 1_000_000)}.${String(micros % 1_000_000).padStart(6, '0')}`
}

/** A foreign amount (cents) at a rate (millionths) in COP cents, rounded half up like the server. */
export function convertCents(foreignCents: number, rateMicros: number): number {
  const product = BigInt(foreignCents) * BigInt(rateMicros)
  return Number((product + 500_000n) / 1_000_000n)
}

const foreignFormats = new Map<string, Intl.NumberFormat>()

/** Money in any currency: COP keeps the usual peso format; AUD/USD show 2 decimals and their symbol. */
export function formatMoney(cents: number, currency: string = HOME_CURRENCY): string {
  if (!isForeignCurrency(currency)) return formatCents(cents)
  let format = foreignFormats.get(currency)
  if (!format) {
    format = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    foreignFormats.set(currency, format)
  }
  const symbol = CURRENCY_SYMBOL[currency as Currency] ?? currency
  return `${cents < 0 ? '-' : ''}${symbol} ${format.format(Math.abs(cents) / 100)}`
}

const rateFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 })

/** A rate from the API ("2700.000000") for display: "2.700". */
export function formatRate(value: string | number): string {
  return rateFormat.format(Number(value))
}
