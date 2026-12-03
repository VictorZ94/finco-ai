import { describe, expect, it } from 'vitest'
import { canHoldForeignCurrency, newAccountSchema } from './newAccountSchema.ts'

describe('newAccountSchema', () => {
  it('trims the name and accepts the supported currencies', () => {
    expect(newAccountSchema.parse({ name: '  Wise AUD ', currency: 'AUD' })).toEqual({ name: 'Wise AUD', currency: 'AUD' })
  })

  it('needs a name and a known currency', () => {
    expect(newAccountSchema.safeParse({ name: ' ', currency: 'COP' }).success).toBe(false)
    expect(newAccountSchema.safeParse({ name: 'X', currency: 'EUR' }).success).toBe(false)
  })

  it('lets only assets and liabilities hold a foreign currency', () => {
    expect(canHoldForeignCurrency('ASSET')).toBe(true)
    expect(canHoldForeignCurrency('LIABILITY')).toBe(true)
    expect(canHoldForeignCurrency('EXPENSE')).toBe(false)
  })
})
