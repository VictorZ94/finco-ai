import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlined";
import SaveIcon from "@mui/icons-material/Save";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Paper from "@mui/material/Paper";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableFooter from "@mui/material/TableFooter";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import Link from "@mui/material/Link";
import { Fragment, useEffect, useState } from "react";
import {
  Controller,
  useWatch,
  type Control,
  type UseFormGetValues,
  type UseFormSetValue,
} from "react-hook-form";
import FormTextField from "../../../components/FormTextField.tsx";
import { useRate } from "../../../hooks/fx/useFx.ts";
import { useCreateTransaction } from "../../../hooks/ledger/useLedgerQueries.ts";
import { formatDateTime } from "../../../lib/dates.ts";
import {
  CURRENCY_SYMBOL,
  formatCents,
  formatRate,
  HOME_CURRENCY,
  isForeignCurrency,
  isValidAmount,
  toRateMicros,
  type Currency,
} from "../../../lib/money.ts";
import { cardSx } from "../../../theme/index.ts";
import { danger } from "../../../theme/tokens.ts";
import { useBrand } from "../../../theme/useBrand.ts";
import {
  emptyEntry,
  emptyLine,
  entryTotals,
  balancingFill,
  exchangeDifferenceLine,
  firstProblem,
  lineCopCents,
  type EntryFormValues,
  type EntryLineValues,
} from "../entrySchema.ts";
import type { Account, NewTransaction } from "../types.ts";
import { useEntryForm } from "../useEntryForm.ts";
import { useNow } from "../useNow.ts";

type EntryControl = Control<EntryFormValues, unknown, NewTransaction>;
type Side = "debit" | "credit";

function accountLabel(account: Account) {
  const currency = account.currency ?? HOME_CURRENCY;
  return `${account.code} · ${account.name}${isForeignCurrency(currency) ? ` (${currency})` : ""}`;
}

/** The currency of a line's account (COP while none is chosen). */
function useLineCurrency(control: EntryControl, index: number): string {
  return useWatch({
    control,
    name: `lines.${index}.account`,
    compute: (account) => account?.currency ?? HOME_CURRENCY,
  });
}

/** Its own component so the ticking clock re-renders only this field, not the whole form. */
function CurrentDateField() {
  const now = useNow();
  return (
    <TextField
      label="Current date"
      value={formatDateTime(now)}
      disabled
      helperText="Set automatically"
      size="small"
    />
  );
}

interface AmountFieldProps {
  control: EntryControl;
  setValue: UseFormSetValue<EntryFormValues>;
  index: number;
  side: Side;
  withLabel: boolean;
}

/** Debit XOR credit: a side is locked while the other one has a value, and typing in one clears the other. */
function AmountField({
  control,
  setValue,
  index,
  side,
  withLabel,
}: AmountFieldProps) {
  const other: Side = side === "debit" ? "credit" : "debit";
  const otherHasValue = useWatch({
    control,
    name: `lines.${index}.${other}`,
    compute: (value) => (value ?? "").trim() !== "",
  });
  const currency = useLineCurrency(control, index);
  const symbol = CURRENCY_SYMBOL[currency as Currency] ?? currency;
  const label = side === "debit" ? "Debit" : "Credit";

  return (
    <Controller
      control={control}
      name={`lines.${index}.${side}`}
      render={({ field }) => (
        <TextField
          label={withLabel ? label : undefined}
          value={field.value}
          onChange={(event) => {
            field.onChange(event.target.value);
            if (event.target.value.trim() !== "")
              setValue(`lines.${index}.${other}`, "");
          }}
          onBlur={field.onBlur}
          inputRef={field.ref}
          // The TextField (not the Controller) is disabled, so the value stays registered.
          disabled={otherHasValue}
          placeholder="0"
          size="small"
          fullWidth
          // Let amount inputs shrink inside the phone layout's two-column row.
          sx={{ minWidth: 0 }}
          error={!isValidAmount(field.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">{symbol}</InputAdornment>
              ),
            },
            htmlInput: {
              inputMode: "decimal",
              "aria-label": `Line ${index + 1} ${side}`,
              style: { textAlign: "right", fontVariantNumeric: "tabular-nums" },
            },
          }}
        />
      )}
    />
  );
}

function AccountField({
  control,
  setValue,
  index,
  accounts,
}: {
  control: EntryControl;
  setValue: UseFormSetValue<EntryFormValues>;
  index: number;
  accounts: Account[];
}) {
  return (
    <Controller
      control={control}
      name={`lines.${index}.account`}
      render={({ field, fieldState }) => (
        <Autocomplete
          options={accounts}
          value={field.value}
          onChange={(_, account) => {
            // A different currency needs a different rate (refilled by RateField).
            if (
              (account?.currency ?? HOME_CURRENCY) !==
              (field.value?.currency ?? HOME_CURRENCY)
            ) {
              setValue(`lines.${index}.rate`, "");
            }
            field.onChange(account);
          }}
          onBlur={field.onBlur}
          getOptionLabel={accountLabel}
          isOptionEqualToValue={(option, value) => option.id === value.id}
          renderOption={(props, option) => {
            const { key, ...optionProps } = props;
            return (
              <li key={key} {...optionProps}>
                <Box
                  component="span"
                  sx={{
                    color: "text.secondary",
                    mr: 1.25,
                    minWidth: "7ch",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {option.code}
                </Box>
                {option.name}
              </li>
            );
          }}
          size="small"
          fullWidth
          renderInput={(params) => (
            <TextField
              {...params}
              inputRef={field.ref}
              placeholder="Choose an account"
              error={fieldState.invalid}
            />
          )}
        />
      )}
    />
  );
}

interface RateFieldProps {
  control: EntryControl;
  setValue: UseFormSetValue<EntryFormValues>;
  getValues: UseFormGetValues<EntryFormValues>;
  index: number;
  currency: string;
}

/** "1 AUD = 2.700 COP": pre-filled with the day's rate, editable to the bank's real rate. */
function RateField({
  control,
  setValue,
  getValues,
  index,
  currency,
}: RateFieldProps) {
  const appliedDate = useWatch({ control, name: "appliedDate" });
  const copCents = useWatch({
    control,
    name: `lines.${index}`,
    // While a line is removed or the form resets, the watched line can be momentarily incomplete.
    compute: (line) =>
      line?.account
        ? lineCopCents(line, line.debit?.trim() ? "debit" : "credit")
        : 0,
  });
  const { data, error, isFetching } = useRate(currency, appliedDate);
  const dayRate = data?.rate.replace(/\.?0+$/, "");

  // Fill an empty rate when the day's rate arrives (on a new foreign line, account or date); never overwrite.
  useEffect(() => {
    if (dayRate && !getValues(`lines.${index}.rate`)) {
      setValue(`lines.${index}.rate`, dayRate, { shouldValidate: true });
    }
  }, [dayRate, getValues, setValue, index]);

  return (
    <Controller
      control={control}
      name={`lines.${index}.rate`}
      render={({ field }) => {
        const valid = toRateMicros(field.value) !== null;
        const differs =
          dayRate &&
          valid &&
          toRateMicros(field.value) !== toRateMicros(dayRate);
        return (
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={{ xs: 0.5, sm: 2 }}
            sx={{ alignItems: { sm: "center" } }}
          >
            <TextField
              value={field.value ?? ""}
              onChange={(event) => field.onChange(event.target.value)}
              onBlur={field.onBlur}
              inputRef={field.ref}
              size="small"
              placeholder={isFetching ? "Loading rate…" : "Rate"}
              error={!valid && !isFetching}
              sx={{ width: { xs: "100%", sm: 260 } }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      1 {currency} =
                    </InputAdornment>
                  ),
                  endAdornment: (
                    <InputAdornment position="end">COP</InputAdornment>
                  ),
                },
                htmlInput: {
                  inputMode: "decimal",
                  "aria-label": `Line ${index + 1} rate, COP per ${currency}`,
                  style: {
                    textAlign: "right",
                    fontVariantNumeric: "tabular-nums",
                  },
                },
              }}
            />
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontVariantNumeric: "tabular-nums" }}
            >
              {copCents > 0 && <>= {formatCents(copCents)} · </>}
              {error ? (
                "No rate for this date: type the one your bank used."
              ) : differs ? (
                <Link
                  component="button"
                  type="button"
                  onClick={() => field.onChange(dayRate)}
                >
                  Use the day’s rate ({formatRate(dayRate)})
                </Link>
              ) : dayRate ? (
                "Day’s rate; edit it to your bank’s."
              ) : null}
            </Typography>
          </Stack>
        );
      }}
    />
  );
}

/** Table layout: a row under a foreign line for its rate. Nothing for COP lines. */
function ForeignRateRow(props: Omit<RateFieldProps, "currency">) {
  const currency = useLineCurrency(props.control, props.index);
  if (!isForeignCurrency(currency)) return null;
  return (
    <TableRow>
      <TableCell colSpan={4} sx={{ pt: 0, pb: 1.5, pl: 2 }}>
        <RateField {...props} currency={currency} />
      </TableCell>
    </TableRow>
  );
}

/** Phone layout: the rate inside the line's card. */
function ForeignRateBlock(props: Omit<RateFieldProps, "currency">) {
  const currency = useLineCurrency(props.control, props.index);
  if (!isForeignCurrency(currency)) return null;
  return <RateField {...props} currency={currency} />;
}

interface RemoveLineButtonProps {
  index: number;
  canRemove: boolean;
  onRemove: (index: number) => void;
}

function RemoveLineButton({
  index,
  canRemove,
  onRemove,
}: RemoveLineButtonProps) {
  return (
    <Tooltip
      title={canRemove ? "Remove line" : "An entry needs at least 2 lines"}
    >
      <span>
        <IconButton
          aria-label={`Remove line ${index + 1}`}
          onClick={() => onRemove(index)}
          disabled={!canRemove}
          size="small"
        >
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** A live total; it watches only its side, so typing re-renders just this number. */
function SideTotal({ control, side }: { control: EntryControl; side: Side }) {
  const cents = useWatch({
    control,
    name: "lines",
    compute: (lines) =>
      lines.reduce((sum, line) => sum + lineCopCents(line, side), 0),
  });
  return (
    <Typography
      component="span"
      variant="money"
      data-testid={`total-${side}`}
      sx={{ fontSize: "1.0625rem", fontWeight: 600 }}
    >
      {formatCents(cents)}
    </Typography>
  );
}

interface LinesProps {
  control: EntryControl;
  setValue: UseFormSetValue<EntryFormValues>;
  getValues: UseFormGetValues<EntryFormValues>;
  fieldIds: string[];
  accounts: Account[];
  canRemove: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
}

function LinesTable({
  control,
  setValue,
  getValues,
  fieldIds,
  accounts,
  canRemove,
  onAdd,
  onRemove,
}: LinesProps) {
  return (
    <TableContainer sx={{ mb: 2 }}>
      <Table
        size="small"
        aria-label="Entry lines"
        sx={{ tableLayout: "fixed" }}
      >
        <TableHead>
          <TableRow>
            <TableCell>Account</TableCell>
            <TableCell align="right" sx={{ width: "22%" }}>
              Debit
            </TableCell>
            <TableCell align="right" sx={{ width: "22%" }}>
              Credit
            </TableCell>
            <TableCell sx={{ width: 56, px: 1 }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {fieldIds.map((id, index) => (
            <Fragment key={id}>
              <TableRow>
                <TableCell>
                  <AccountField
                    control={control}
                    setValue={setValue}
                    index={index}
                    accounts={accounts}
                  />
                </TableCell>
                <TableCell>
                  <AmountField
                    control={control}
                    setValue={setValue}
                    index={index}
                    side="debit"
                    withLabel={false}
                  />
                </TableCell>
                <TableCell>
                  <AmountField
                    control={control}
                    setValue={setValue}
                    index={index}
                    side="credit"
                    withLabel={false}
                  />
                </TableCell>
                <TableCell align="center" sx={{ px: 1 }}>
                  <RemoveLineButton
                    index={index}
                    canRemove={canRemove}
                    onRemove={onRemove}
                  />
                </TableCell>
              </TableRow>
              <ForeignRateRow
                control={control}
                setValue={setValue}
                getValues={getValues}
                index={index}
              />
            </Fragment>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={4} sx={{ borderBottom: "none", py: 1.5 }}>
              <Button startIcon={<AddIcon />} onClick={onAdd} size="small">
                Add line
              </Button>
            </TableCell>
          </TableRow>
          <TableRow
            sx={{
              "& td": {
                borderBottom: "none",
                borderTop: "1px solid",
                borderTopColor: "brand.950",
                color: "text.primary",
                py: 2,
              },
            }}
          >
            <TableCell>
              <Typography variant="h6" component="span">
                Total
              </Typography>
            </TableCell>
            <TableCell align="right">
              <SideTotal control={control} side="debit" />
            </TableCell>
            <TableCell align="right">
              <SideTotal control={control} side="credit" />
            </TableCell>
            <TableCell />
          </TableRow>
        </TableFooter>
      </Table>
    </TableContainer>
  );
}

/** Phone layout: each line is a small card with labeled amounts. */
function LinesStacked({
  control,
  setValue,
  getValues,
  fieldIds,
  accounts,
  canRemove,
  onAdd,
  onRemove,
}: LinesProps) {
  return (
    <Stack spacing={1.5} sx={{ mb: 2 }} aria-label="Entry lines">
      {fieldIds.map((id, index) => (
        <Paper
          key={id}
          variant="outlined"
          sx={{ p: 1.5, bgcolor: "brand.50", borderRadius: "16px" }}
        >
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: "center", mb: 1.5 }}
          >
            <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>
              Line {index + 1}
            </Typography>
            <RemoveLineButton
              index={index}
              canRemove={canRemove}
              onRemove={onRemove}
            />
          </Stack>
          <Stack spacing={1.5}>
            <AccountField
              control={control}
              setValue={setValue}
              index={index}
              accounts={accounts}
            />
            <Stack direction="row" spacing={1}>
              <AmountField
                control={control}
                setValue={setValue}
                index={index}
                side="debit"
                withLabel
              />
              <AmountField
                control={control}
                setValue={setValue}
                index={index}
                side="credit"
                withLabel
              />
            </Stack>
            <ForeignRateBlock
              control={control}
              setValue={setValue}
              getValues={getValues}
              index={index}
            />
          </Stack>
        </Paper>
      ))}
      <Box>
        <Button startIcon={<AddIcon />} onClick={onAdd} size="small">
          Add line
        </Button>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          columnGap: 2,
          rowGap: 1,
          alignItems: "baseline",
          borderTop: "1px solid",
          borderTopColor: "brand.950",
          pt: 1.5,
          "& > :nth-child(even)": { justifySelf: "end" },
        }}
      >
        <Typography color="text.secondary">Total debit</Typography>
        <SideTotal control={control} side="debit" />
        <Typography color="text.secondary">Total credit</Typography>
        <SideTotal control={control} side="credit" />
      </Box>
    </Stack>
  );
}

function BalanceChip({ control }: { control: EntryControl }) {
  const { isBalanced, difference, totalDebit, totalCredit } = useWatch({
    control,
    name: "lines",
    compute: entryTotals,
  });
  if (isBalanced) {
    return (
      <Chip
        icon={<CheckIcon />}
        label="Balanced"
        sx={{ "& .MuiChip-icon": { color: "brand.900" } }}
      />
    );
  }
  if (totalDebit + totalCredit === 0) {
    return <Chip label="No amounts yet" variant="outlined" />;
  }
  return (
    <Chip
      icon={<ErrorOutlineIcon />}
      label={
        <>
          Difference{" "}
          <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
            {formatCents(Math.abs(difference))}
          </Box>
        </>
      }
      sx={{
        bgcolor: danger.surface,
        color: danger.main,
        "& .MuiChip-icon": { color: danger.main },
      }}
    />
  );
}

/** A foreign entry that only misses its COP gap (e.g. a transfer) gets a one-tap exchange difference line. */
function ExchangeDifferenceButton({
  control,
  accounts,
  onAdd,
}: {
  control: EntryControl;
  accounts: Account[];
  onAdd: (line: EntryLineValues) => void;
}) {
  const line = useWatch({
    control,
    compute: (values) => exchangeDifferenceLine(values, accounts),
  });
  if (!line?.account) return null;
  const gain = line.credit !== "";
  return (
    <Button
      size="small"
      variant="outlined"
      startIcon={<AddIcon />}
      onClick={() => onAdd(line)}
      sx={{ whiteSpace: "nowrap" }}
    >
      Book{" "}
      {formatCents(Math.round(Number(gain ? line.credit : line.debit) * 100))}{" "}
      exchange {gain ? "gain" : "loss"}
    </Button>
  );
}

/** One empty COP line left (e.g. the expense side of an AUD purchase): fill it with what balances the entry. */
function BalancingFillButton({
  control,
  setValue,
}: {
  control: EntryControl;
  setValue: UseFormSetValue<EntryFormValues>;
}) {
  const fill = useWatch({ control, compute: balancingFill });
  if (!fill) return null;
  return (
    <Button
      size="small"
      variant="outlined"
      onClick={() =>
        setValue(`lines.${fill.index}.${fill.side}`, fill.amount, {
          shouldValidate: true,
        })
      }
      sx={{ whiteSpace: "nowrap" }}
    >
      Fill line {fill.index + 1}: {formatCents(Math.round(Number(fill.amount) * 100))}
    </Button>
  );
}

/** The first rule the entry still breaks, shown next to the disabled Save button. */
function SaveHint({ control }: { control: EntryControl }) {
  const problem = useWatch({ control, compute: firstProblem });
  if (!problem) return null;
  return (
    <Typography variant="body2" color="text.secondary">
      {problem}
    </Typography>
  );
}

export default function EntryForm({ accounts }: { accounts: Account[] }) {
  const brand = useBrand();
  const theme = useTheme();
  const isCompact = useMediaQuery(theme.breakpoints.down("sm"));
  const { form, lines, canRemoveLine } = useEntryForm();
  const { control, setValue, getValues, handleSubmit, reset, formState } = form;
  const save = useCreateTransaction();
  const [savedNumber, setSavedNumber] = useState<string | null>(null);

  const onSubmit = handleSubmit((payload) => {
    if (save.isPending) return;
    save.mutate(payload, {
      onSuccess: (created) => {
        setSavedNumber(created.numbering);
        reset(emptyEntry());
      },
    });
  });

  const linesProps: LinesProps = {
    control,
    setValue,
    getValues,
    fieldIds: lines.fields.map((field) => field.id),
    accounts,
    canRemove: canRemoveLine,
    onAdd: () => lines.append(emptyLine(), { shouldFocus: false }),
    onRemove: (index) => {
      if (canRemoveLine) lines.remove(index);
    },
  };

  return (
    <Box
      component="form"
      noValidate
      onSubmit={onSubmit}
      sx={{ ...cardSx(brand), p: { xs: 2.5, sm: 4 } }}
    >
      <Typography variant="h3" component="h2" sx={{ mb: 3 }}>
        New entry
      </Typography>

      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "1fr 1fr 2fr" },
          mb: 3,
        }}
      >
        <CurrentDateField />
        <FormTextField
          control={control}
          name="appliedDate"
          label="Applied date"
          type="date"
          required
          size="small"
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <FormTextField
          control={control}
          name="supplier"
          label="Supplier"
          placeholder="Person or company (optional)"
          size="small"
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
        <FormTextField
          control={control}
          name="description"
          label="Description"
          placeholder="What was this movement? (optional)"
          size="small"
          sx={{ gridColumn: "1 / -1" }}
        />
      </Box>

      {isCompact ? (
        <LinesStacked {...linesProps} />
      ) : (
        <LinesTable {...linesProps} />
      )}

      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{
          alignItems: { xs: "stretch", sm: "center" },
          justifyContent: "space-between",
        }}
      >
        <Box>
          <BalanceChip control={control} />
        </Box>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          sx={{
            alignItems: { xs: "stretch", sm: "center" },
            justifyContent: "flex-end",
          }}
        >
          <BalancingFillButton control={control} setValue={setValue} />
          <ExchangeDifferenceButton
            control={control}
            accounts={accounts}
            onAdd={(line) => lines.append(line, { shouldFocus: false })}
          />
          <SaveHint control={control} />
          <Button
            type="submit"
            variant="contained"
            startIcon={<SaveIcon />}
            disabled={!formState.isValid}
            loading={save.isPending}
            sx={{ whiteSpace: "nowrap" }}
          >
            Save entry
          </Button>
        </Stack>
      </Stack>

      {save.error && (
        <Alert severity="error" onClose={save.reset} sx={{ mt: 2 }}>
          {save.error.messages.map((message) => (
            <div key={message}>{message}</div>
          ))}
        </Alert>
      )}

      <Snackbar
        open={savedNumber !== null}
        autoHideDuration={4000}
        onClose={() => setSavedNumber(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          severity="success"
          variant="filled"
          onClose={() => setSavedNumber(null)}
          sx={{ fontWeight: 600 }}
        >
          Entry #{savedNumber} saved
        </Alert>
      </Snackbar>
    </Box>
  );
}
