# Step 12 — Multi-currency (COP home + AUD/USD)

## Goal
The user spends and earns in COP and AUD: an AUD bank account or card, AUD income, and transfers COP ↔ AUD.
Decisions from the brainstorm:
- **COP is the home (reporting) currency, fixed.** Every ledger line keeps its COP value, so reports, the PUC and the
  dashboard add up in COP. Foreign lines also keep their original amount and rate.
- **Currencies:** COP, AUD, USD.
- **Rates** are fetched automatically for the entry date, pre-filled, and editable to the bank's real rate.
- **Transfers COP ↔ AUD:** you enter what was sent and what arrived; the gap against the rate is an exchange
  gain (421020) or loss (530525).
- **Month-end revaluation** books the exchange difference (*diferencia en cambio*) on AUD/USD accounts.
- **The chat understands currencies.**

## The accounting model
- An **account has a currency**. Only asset and liability sub-accounts (banks, cash, cards, loans) can be AUD/USD.
  Income, expense and equity accounts are always COP, so an AUD lunch goes to Gastos at its COP value.
- A **foreign line** stores `amount_fc` × `rate` (COP per unit) = its `debit`/`credit` in COP (rounded half up to
  cents). Σ debit = Σ credit stays in COP.
- Examples, at a rate of 2.700:

  | Movement | Debit | Credit |
  |---|---|---|
  | AUD lunch paid from the AUD account | 512501 Alimentación $67.500 | AUD account 25 AUD @ 2.700 = $67.500 |
  | Transfer: $1.000.000 sent, 380 AUD received | AUD account 380 AUD = $1.026.000 | Bancolombia $1.000.000 and 421020 $26.000 |
- **Revaluation:** for each foreign account, the target is its FC balance × the month-end rate; the gap with its COP
  book value is posted against 421020/530525, in one `revaluation` entry dated the month's last day. Running it again
  replaces that month's entry. Each month builds on the previous one, so after editing an older month, revalue the
  later months again. The current month uses today's rate.

## Backend
- `financial_accounts`: `Currency` (COP/AUD/USD), `HOME_CURRENCY`, `FOREIGN_CURRENCY_TYPES`, and
  `FinancialAccount.currency` (migration 0004).
  - Migration 0005 and the fixture add `42 → 4210 → 421020 Diferencia en cambio` and
    `53 → 5305 → 530505 Gastos bancarios, 530525 Diferencia en cambio` (created only when missing). New charts now
    have 50 accounts.
  - `create_child_account(parent, name, currency)` rejects a foreign currency under income/expense/equity.
  - `POST /api/accounts/` `{parent, name, currency}` creates a sub-account under one of the user's level-3 accounts.
- `transactions`:
  - `LedgerEntry.currency` / `amount_fc` / `rate`, with a check constraint: COP lines have neither, foreign lines
    have both.
  - `Transaction.kind` is `regular` or `revaluation`.
  - The serializer takes the currency from the account (never from the client) and checks that a foreign line's
    COP value = `amount_fc × rate`.
  - `transactions.numbering.next_numbering` is shared with the revaluation.
- New `fx` app:
  - `ExchangeRate(date, currency, rate, source)` is global market data with no `user_id`.
  - `fx.rates.fetch_remote` calls the free fawazahmed0 currency-api (jsdelivr, then the pages.dev mirror; dated URLs,
    and `latest` for today and yesterday). It is HTTP only, so chat tools may call it.
  - `get_rate` checks the cache, then the API, then stores the result; `store_rate` and `to_home` are helpers.
  - `GET /api/fx/rate/?currency=&date=` returns the rate, or 404 so the user types one.
  - `fx.revaluation.revalue` and `POST /api/fx/revaluations/ {month}`. Because the server runs on UTC, it accepts up
    to the server's next month.
  - `FX_RATES_TIMEOUT` (env, default 8 s).
- Balances:
  - `financial_accounts.balances.foreign_totals` / `fc_fields` add `currency` + `balance_fc` to the PUC and
    balance-sheet rows.
  - The general ledger adds `currency`, `opening_fc`, `closing_fc`, and per line `amount_fc`, `rate` and
    `balance_fc` (running FC balance via SQL `Window`).

## Chat
- `ChatContext.rates` is pre-loaded with today's rates for the user's foreign currencies. The prompt lists each
  account's currency and explains the rules.
- `record_movement` takes `currency`, `received_amount` and `rate`. `rules._check_currencies` checks:
  - the amount is in the payment account's currency (it refuses an AUD amount paid from a COP account and asks how
    many pesos were charged);
  - a cross-currency move between balance-sheet accounts needs `received_amount` in the user's words;
  - a `rate` must also be in the user's words;
  - when no rate is available, it asks the user for the bank's rate.
- `movements.build_lines` builds the lines with COP values and FC amounts, plus the FX-difference line.
- `agent._persist` caches fetched rates (never a rate the user typed). The recorded card now carries every line
  (`lines` with `amount_fc`/`rate`).
- `propose_new_account` takes a `currency` (only for bank/cash/card/loan groups); accepting creates the account in
  that currency.

## Frontend
- `lib/money.ts` gains `HOME_CURRENCY`, `CURRENCIES`, `toRateMicros`, `rateToApi`, `convertCents` (BigInt, half up,
  same as the server), `formatMoney` and `formatRate` (tested in `currency.test.ts`).
- **Ledger form:**
  - A foreign account's amount fields show `A$`/`US$`.
  - A rate row (`1 AUD = … COP`) is pre-filled from `useRate` and never overwritten. It shows the COP value and a
    "Use the day's rate" link when you changed it.
  - Totals are in COP.
  - **Fill line N** completes the one empty COP line (e.g. the expense side of an AUD purchase).
  - **Book $X exchange gain/loss** adds the 421020/530525 line when only an FX gap is left.
  - Schema helpers: `lineCopCents`, `exchangeDifferenceLine`, `balancingFill` (tested).
- **PUC:**
  - Foreign accounts show a currency chip and their FC balance.
  - **+** on Cuenta rows opens `NewAccountDialog` (react-hook-form + zod `newAccountSchema`; the currency is locked
    to COP for income/expense parents).
  - **Revalue <month>** appears when the user has foreign accounts.
- **Reports:**
  - Balance sheet rows and the general ledger show FC balances and amounts; journal lines show "A$ 25,00 @ 2.700".
  - The journal and ledger CSVs add `Currency;Amount FC;Rate` (+ `Balance FC`); statement rows append the currency
    and FC balance.
- **Chat cards** show every saved line and its foreign amount. The proposal card shows "holds AUD".
- Hooks: `hooks/fx/useFx.ts` (`useRate`, `useRevalue`, `fxKeys`) and `useCreateAccount` in
  `hooks/accounts/useChartBalances.ts`.

## Results
- Backend: 135 tests pass (new: 21 in `fx/tests.py`, 8 `CurrencyChatTests`).
- Frontend: build, lint and 92 Vitest tests pass.
- Browser, with a test user (deleted afterwards):
  - Created 111016 Cuenta AUD from the PUC.
  - AUD income of 1.200 @ 2.700.
  - Transfer of $1.000.000 → 380 AUD; the button booked the $26.000 gain.
  - AUD lunch of 25 at the pre-filled 2.235,58; **Fill line 1** set $55.889,49.
  - The PUC showed A$ 1.555,00 / $4.210.110,51. **Revalue November** booked a $687.606,05 loss, and the balance sheet
    stayed balanced.
- Live chat (gemma4):
  - "Almorcé por 25 AUD y pagué con la Cuenta AUD" was saved at the day's rate.
  - "Pasé 1.000.000 de Bancolombia a la Cuenta AUD y llegaron 380 AUD" was saved with a $150.479,74 exchange loss
    (380 × 2.235,58 = $849.520,26).
- Found and fixed while testing:
  - A form crash when a watched line was half-reset.
  - The revaluation rejecting the user's local month because the server runs on UTC.
