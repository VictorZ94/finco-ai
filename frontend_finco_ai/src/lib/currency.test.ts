import { describe, expect, it } from 'vitest'
import { convertCents, formatMoney, formatRate, isForeignCurrency, rateToApi, toRateMicros } from './money.ts'

describe('currencies', () => {
  it('parses rates to millionths', () => {
    expect(toRateMicros('2700')).toBe(2_700_000_000)
    expect(toRateMicros('2235,579622')).toBe(2_235_579_622)
    expect(toRateMicros('0')).toBeNull()
    expect(toRateMicros('2.700.5')).toBeNull()
    expect(toRateMicros('')).toBeNull()
  })

  it('writes rates for the API', () => {
    expect(rateToApi(2_700_500_000)).toBe('2700.500000')
    expect(rateToApi(1)).toBe('0.000001')
  })

  it('converts exactly, rounding half up like the server', () => {
    expect(convertCents(2500, 2_700_000_000)).toBe(6_750_000) // 25 AUD @ 2700 = 67.500 COP
    expect(convertCents(2500, 2_235_579_622)).toBe(5_588_949) // 55.889,49
    expect(convertCents(1, 500_000)).toBe(1) // 0.005 -> 0.01
    expect(convertCents(100_000_000_000, 4_000_000_000)).toBe(400_000_000_000_000) // no float drift
  })

  it('formats money and rates', () => {
    expect(formatMoney(2500, 'AUD')).toBe('A$ 25,00')
    expect(formatMoney(-150050, 'USD')).toBe('-US$ 1.500,50')
    expect(formatMoney(5000000, 'COP')).toBe(formatMoney(5000000))
    expect(formatRate('2235.579622')).toBe('2.235,58')
    expect(isForeignCurrency('COP')).toBe(false)
    expect(isForeignCurrency('AUD')).toBe(true)
  })
})
