import Typography from '@mui/material/Typography'
import { apiToCents, formatMoney, formatRate, isForeignCurrency } from '../lib/money.ts'

interface ForeignAmountProps {
  /** API decimal string in `currency`. */
  value: string | null | undefined
  currency: string | null | undefined
  /** COP per unit; shown as "@ 2.700" when given. */
  rate?: string | null
}

/** The original amount of a foreign-currency line or balance, e.g. "A$ 25,00 @ 2.700". Nothing for COP. */
export default function ForeignAmount({ value, currency, rate }: ForeignAmountProps) {
  if (!isForeignCurrency(currency) || value == null) return null
  return (
    <Typography
      component="span"
      variant="money"
      sx={{ display: 'block', color: 'text.secondary', fontSize: '0.8125rem', fontWeight: 400, whiteSpace: 'nowrap' }}
    >
      {formatMoney(apiToCents(value), currency!)}
      {rate && Number(rate) > 0 ? ` @ ${formatRate(rate)}` : ''}
    </Typography>
  )
}
