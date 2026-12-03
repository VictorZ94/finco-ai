"""The bookkeeping rules the tools enforce. Pure: they read the turn's ChatContext and return either
something to stage or an instruction for the model (which then asks the user)."""

from datetime import date

from financial_accounts.models import FOREIGN_CURRENCY_TYPES, HOME_CURRENCY, AccountType, Currency
from fx.rates import fetch_remote

from .context import ChatContext, StagedMovement
from .movements import KINDS, build_lines, check_accounts, evidence_in, number_in, parse_amount

GAIN_CODE, LOSS_CODE = "421020", "530525"
PNL_TYPES = {AccountType.INCOME, AccountType.EXPENSE}

# Where a new account may go, by what it is for.
PROPOSAL_TYPES = {
    "category": {AccountType.ASSET, AccountType.LIABILITY, AccountType.INCOME, AccountType.EXPENSE},
    "payment": {AccountType.ASSET, AccountType.LIABILITY},
}


def _names(accounts):
    return ", ".join(account.name for account in accounts)


def _types(types):
    return " or ".join(sorted(str(value) for value in types))


def payment_options(ctx: ChatContext, kind):
    allowed = KINDS[kind][2]
    return _names(account for account in ctx.postable if account.account_type in allowed)


def check_movement(
    ctx: ChatContext,
    *,
    kind,
    amount,
    category_code,
    payment_code,
    category_evidence,
    payment_evidence,
    applied_date=None,
    supplier="",
    description="",
    currency=HOME_CURRENCY,
    received_amount=None,
    rate=None,
):
    """A StagedMovement when every rule passes, otherwise a str telling the model what to do."""
    if ctx.effects.movement is not None:
        return "Not saved: one movement was already saved in this turn. Tell the user, then handle the next one."
    if kind not in KINDS:
        return f"Not saved: kind must be one of {', '.join(KINDS)}."

    by_code = ctx.postable_by_code()
    category = by_code.get((category_code or "").strip())
    payment = by_code.get((payment_code or "").strip())

    # Rule: a clear category, in the user's own words.
    if not evidence_in(category_evidence, ctx.user_text):
        return (
            "Not saved: the user has not said what this was for in their own words. "
            "Ask them what it was for (for example petrol, lunch, taxi)."
        )
    if category is None:
        return (
            f"Not saved: {category_code!r} is not one of the user's accounts. Use a code from the account list; "
            "if nothing fits, call propose_new_account."
        )
    if parse_amount(amount) is None:
        return f"Not saved: {amount!r} is not a valid amount. Use digits like 80000, or ask the user how much it was."
    # Rule: never assume the payment method.
    if not evidence_in(payment_evidence, ctx.user_text):
        return (
            "Not saved: the user never said how they paid or where the money went. Do not guess. "
            f"Ask them. Their options are: {payment_options(ctx, kind)}."
        )
    if payment is None:
        return (
            f"Not saved: {payment_code!r} is not one of the user's accounts. Use the code of the account the user "
            f"named. Their options are: {payment_options(ctx, kind)}."
        )

    problem = check_accounts(kind, category, payment)
    _, category_types, payment_types = KINDS[kind]
    if problem == "category":
        return (
            f"Not saved: {category.code} {category.name} is a {category.account_type} account, but for {kind} "
            f"the category must be {_types(category_types)}. Pick another account or ask the user."
        )
    if problem == "payment":
        return (
            f"Not saved: {payment.code} {payment.name} cannot be the payment account for {kind} "
            f"(it must be {_types(payment_types)} and different from the category). "
            f"Their options are: {payment_options(ctx, kind)}."
        )

    try:
        applied = date.fromisoformat(applied_date) if applied_date else ctx.today
    except ValueError:
        return "Not saved: applied_date must be YYYY-MM-DD, or null for today."

    fx = _check_currencies(ctx, kind, category, payment, currency, received_amount, rate, applied)
    if isinstance(fx, str):
        return fx
    value = parse_amount(amount)
    by_code = ctx.postable_by_code()
    return StagedMovement(
        kind=kind,
        amount=value,
        category=category,
        payment=payment,
        applied_date=applied,
        supplier=(supplier or "").strip()[:255],
        # Every entry gets a description; without one from the model, the user's own words for the category.
        description=(description or "").strip() or category_evidence.strip().capitalize(),
        lines=build_lines(
            kind,
            category,
            payment,
            value,
            rate=fx["rates"].get(payment.currency, (None,))[0],
            received=fx["received"],
            received_rate=fx["rates"].get(category.currency, (None,))[0],
            gain=by_code.get(GAIN_CODE),
            loss=by_code.get(LOSS_CODE),
        ),
        currency=payment.currency,
        received_amount=fx["received"],
        rates=fx["rates"],
    )


def _accounts_in(ctx, currency, kind):
    allowed = KINDS[kind][2]
    return _names(a for a in ctx.postable if a.currency == currency and a.account_type in allowed) or "none"


def _check_currencies(ctx, kind, category, payment, currency, received_amount, rate, applied):
    """{"received", "rates"} for the lines, or a str telling the model what to ask.

    `amount` is in the payment account's currency. Income and expense accounts are always in COP; a
    balance-sheet category in another currency (e.g. a COP -> AUD transfer) also needs what arrived.
    """
    currency = (currency or HOME_CURRENCY).strip().upper()
    if currency not in Currency.values:
        return f"Not saved: currency must be one of {', '.join(Currency.values)}."
    if currency != payment.currency:
        if payment.currency == HOME_CURRENCY:
            return (
                f"Not saved: the amount is in {currency} but {payment.code} {payment.name} is a {HOME_CURRENCY} "
                f"account. Ask the user how many pesos were charged to it, or which {currency} account they used "
                f"({currency} accounts: {_accounts_in(ctx, currency, kind)}). If they have none, you may propose "
                f"one with propose_new_account (role payment, currency {currency})."
            )
        return (
            f"Not saved: {payment.code} {payment.name} holds {payment.currency}. Pass the amount in "
            f"{payment.currency} with currency={payment.currency}; if the user didn't say it, ask them."
        )

    received = None
    if category.account_type not in PNL_TYPES and category.currency != payment.currency:
        received = parse_amount(received_amount)
        if received is None or not number_in(received, ctx.user_text):
            return (
                f"Not saved: money moved from {payment.currency} ({payment.name}) to {category.currency} "
                f"({category.name}). Ask the user how much arrived in {category.currency}, and pass it as "
                "received_amount exactly as they said it."
            )
        by_code = ctx.postable_by_code()
        if GAIN_CODE not in by_code or LOSS_CODE not in by_code:
            return "Not saved: the user's chart has no 421020/530525 exchange difference accounts. Tell the user."

    foreign = {payment.currency}
    if category.account_type not in PNL_TYPES:
        foreign.add(category.currency)
    foreign.discard(HOME_CURRENCY)
    user_rate = None
    if rate:
        user_rate = parse_amount(rate)
        if user_rate is None or not number_in(user_rate, ctx.user_text):
            return "Not saved: only pass rate when the user said it (pesos per unit). Otherwise leave it empty."
        if len(foreign) != 1:
            return "Not saved: a rate only applies when one foreign currency is involved. Leave rate empty."
    rates = {}
    for code in foreign:
        if user_rate is not None:
            rates[code] = (user_rate, "user")
            continue
        found = ctx.rates.get((code, applied)) or fetch_remote(code, applied)
        if found is None:
            return (
                f"Not saved: no {code} rate is available for {applied.isoformat()}. Ask the user what rate their "
                f"bank used (pesos per 1 {code}) and pass it as rate."
            )
        ctx.rates[(code, applied)] = found
        rates[code] = found
    return {"received": received, "rates": rates}


def check_proposal(ctx: ChatContext, *, parent_code, name, role, currency=HOME_CURRENCY):
    """The proposal dict to stage when it is valid, otherwise a str telling the model what to do."""
    if ctx.pending_account or ctx.effects.proposal:
        return "Not proposed: a new-account card is already waiting for the user's answer. Wait for it."
    group = next((group for group in ctx.groups if group.code == (parent_code or "").strip()), None)
    if group is None:
        return f"Not proposed: {parent_code!r} is not one of the groups. Use a group code from the list."
    allowed = PROPOSAL_TYPES.get(role)
    if allowed is None:
        return 'Not proposed: role must be "category" or "payment".'
    if group.account_type not in allowed:
        return f"Not proposed: a {role} account can't go under {group.code} {group.name} ({group.account_type})."
    name = (name or "").strip()[:100]
    if not name:
        return "Not proposed: give the new account a short name, like the existing ones."
    existing = ctx.children[group.code].get(name.lower())
    if existing:
        return f"Not proposed: {existing} {name} already exists. Use that account."
    currency = (currency or HOME_CURRENCY).strip().upper()
    if currency not in Currency.values:
        return f"Not proposed: currency must be one of {', '.join(Currency.values)}."
    if currency != HOME_CURRENCY and group.account_type not in FOREIGN_CURRENCY_TYPES:
        return f"Not proposed: only bank, cash, card or loan accounts can be in {currency}; this one stays in COP."
    if ctx.next_codes[group.code] is None:
        return f"Not proposed: {group.code} {group.name} is full (99 sub-accounts). Use one of its existing accounts."
    return {
        "parent_code": group.code,
        "parent_name": group.name,
        "account_type": group.account_type,
        "code": ctx.next_codes[group.code],
        "name": name,
        "role": role,
        "currency": currency,
    }
