import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import FormTextField from '../../../components/FormTextField.tsx'
import { useCreateAccount } from '../../../hooks/accounts/useChartBalances.ts'
import { CURRENCIES, HOME_CURRENCY } from '../../../lib/money.ts'
import type { Account } from '../../ledger/types.ts'
import { canHoldForeignCurrency, emptyNewAccount, newAccountSchema, type NewAccountValues } from '../newAccountSchema.ts'
import type { AccountBalance } from '../types.ts'

interface NewAccountDialogProps {
  /** The Cuenta (level 3) account the new one goes under; null keeps the dialog closed. */
  parent: AccountBalance | null
  onClose: () => void
  onCreated: (account: Account) => void
}

/** "New account under 1110 Bancos": a name and, for banks/cash/cards/loans, the currency it holds. */
export default function NewAccountDialog({ parent, onClose, onCreated }: NewAccountDialogProps) {
  const create = useCreateAccount()
  const form = useForm<NewAccountValues, unknown, NewAccountValues>({
    resolver: zodResolver(newAccountSchema),
    defaultValues: emptyNewAccount(),
  })
  const foreignAllowed = parent ? canHoldForeignCurrency(parent.account_type) : false

  const close = () => {
    form.reset(emptyNewAccount())
    create.reset()
    onClose()
  }

  const onSubmit = form.handleSubmit((values) => {
    if (!parent) return
    create.mutate(
      { parent: parent.id, name: values.name, currency: foreignAllowed ? values.currency : HOME_CURRENCY },
      {
        onSuccess: (account) => {
          onCreated(account)
          close()
        },
      },
    )
  })

  return (
    <Dialog open={parent !== null} onClose={close} fullWidth maxWidth="xs">
      <form noValidate onSubmit={onSubmit}>
        <DialogTitle>New account</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 0.5 }}>
            <Typography color="text.secondary">
              Under <strong>{parent?.code} {parent?.name}</strong>. It gets the next code and can receive movements.
            </Typography>
            <FormTextField control={form.control} name="name" label="Name" autoFocus size="small" placeholder="e.g. Wise AUD" />
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <TextField
                  select
                  size="small"
                  label="Currency"
                  value={foreignAllowed ? field.value : HOME_CURRENCY}
                  onChange={field.onChange}
                  disabled={!foreignAllowed}
                  helperText={
                    foreignAllowed
                      ? 'The currency this bank, cash, card or loan account holds.'
                      : 'Income, expense and equity accounts are always in COP.'
                  }
                >
                  {CURRENCIES.map((currency) => (
                    <MenuItem key={currency} value={currency}>
                      {currency}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            {create.error && <Alert severity="error">{create.error.messages.join(' ')}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="contained" loading={create.isPending}>
            Create account
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
