"""Month-end revaluation (diferencia en cambio) of foreign-currency accounts.

A foreign account's COP book value comes from the rates of its past lines. At month end it is restated
at that day's rate: target = FC balance × rate. The gap is booked against 421020 (gain) or 530525 (loss)
in one `revaluation` entry dated the month's last day, which replaces any earlier one for that month.
"""

import calendar
from datetime import date
from decimal import Decimal

from django.db import transaction as db_transaction
from django.db.models import Case, DecimalField, F, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from financial_accounts.models import HOME_CURRENCY, FinancialAccount
from transactions.models import LedgerEntry, Transaction
from transactions.numbering import next_numbering

from .rates import get_rate, to_home

ZERO = Decimal("0")
MONEY = DecimalField(max_digits=20, decimal_places=2)
GAIN_CODE, LOSS_CODE = "421020", "530525"


class MissingRate(Exception):
    def __init__(self, currency, on):
        super().__init__(f"No {currency} rate for {on}.")
        self.currency, self.on = currency, on


class MissingAccount(Exception):
    pass


def month_end(year, month):
    return date(year, month, calendar.monthrange(year, month)[1])


def revalue(user_id, year, month):
    """Book the month's exchange difference. Returns the entry, or None when nothing needs adjusting."""
    end = month_end(year, month)
    foreign = list(
        FinancialAccount.objects.filter(user_id=user_id, can_receive_movement=True).exclude(currency=HOME_CURRENCY)
    )
    with db_transaction.atomic():
        # Replace this month's revaluation, if any, so the gap is measured against the regular entries only.
        Transaction.objects.filter(user_id=user_id, kind=Transaction.Kind.REVALUATION, applied_date=end).delete()
        if not foreign:
            return None
        # The current month is revalued at today's rate (the month-end rate doesn't exist yet).
        rate_day = min(end, timezone.localdate())
        rates = {}
        for currency in {account.currency for account in foreign}:
            rate = get_rate(currency, rate_day)
            if rate is None:
                raise MissingRate(currency, rate_day)
            rates[currency] = rate

        balances = {
            row["account_id"]: row
            for row in LedgerEntry.objects.filter(
                transaction__user_id=user_id, account__in=foreign, transaction__applied_date__lte=end
            )
            .values("account_id")
            .annotate(
                book=Coalesce(Sum(F("debit") - F("credit")), Value(ZERO), output_field=MONEY),
                # FC balance, debit side positive (amount_fc is unsigned; revaluation lines add 0).
                fc=Coalesce(
                    Sum(Case(When(debit__gt=0, then=F("amount_fc")), default=-F("amount_fc"), output_field=MONEY)),
                    Value(ZERO),
                    output_field=MONEY,
                ),
            )
        }

        lines, gain, loss = [], ZERO, ZERO
        for account in foreign:
            row = balances.get(account.pk)
            if not row:
                continue
            rate = rates[account.currency]
            gap = to_home(row["fc"], rate) - row["book"]
            if gap == ZERO:
                continue
            line = {"account": account, "currency": account.currency, "amount_fc": ZERO, "rate": rate}
            if gap > 0:
                lines.append({**line, "debit": gap})
                gain += gap
            else:
                lines.append({**line, "credit": -gap})
                loss += -gap
        if not lines:
            return None

        counterparts = {a.code: a for a in FinancialAccount.objects.filter(user_id=user_id, code__in=[GAIN_CODE, LOSS_CODE])}
        if (gain and GAIN_CODE not in counterparts) or (loss and LOSS_CODE not in counterparts):
            raise MissingAccount()
        if gain:
            lines.append({"account": counterparts[GAIN_CODE], "credit": gain})
        if loss:
            lines.append({"account": counterparts[LOSS_CODE], "debit": loss})

        entry = Transaction.objects.create(
            user_id=user_id,
            numbering=next_numbering(user_id),
            applied_date=end,
            kind=Transaction.Kind.REVALUATION,
            description=f"Diferencia en cambio {end:%Y-%m}",
        )
        LedgerEntry.objects.bulk_create(LedgerEntry(transaction=entry, **line) for line in lines)
        return entry
