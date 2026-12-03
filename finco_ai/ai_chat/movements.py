"""Turns a described movement into two balanced ledger lines. Pure functions, no DB writes."""

import re
import unicodedata
from decimal import Decimal, InvalidOperation

from financial_accounts.models import HOME_CURRENCY, AccountType
from fx.rates import to_home

ASSET, LIABILITY, INCOME, EXPENSE = AccountType.ASSET, AccountType.LIABILITY, AccountType.INCOME, AccountType.EXPENSE

# kind -> (which side is debited, allowed category types, allowed payment types).
# "category" is WHAT the money was for; "payment" is the cash/bank/card account it moved through.
KINDS = {
    "expense": ("category", {EXPENSE}, {ASSET, LIABILITY}),
    "gift_given": ("category", {EXPENSE}, {ASSET, LIABILITY}),
    "income": ("payment", {INCOME}, {ASSET}),
    "gift_received": ("payment", {INCOME}, {ASSET}),
    "loan_received": ("payment", {LIABILITY}, {ASSET}),
    "loan_given": ("category", {ASSET}, {ASSET}),
    "debt_payment": ("category", {LIABILITY}, {ASSET}),
    "transfer": ("category", {ASSET}, {ASSET}),
}

_PLAIN = re.compile(r"^\d{1,16}(\.\d{1,2})?$")
_GROUPED = re.compile(r"^\d{1,3}(\.\d{3})+(,\d{1,2})?$")  # 1.500.000 or 1.500.000,50 (es-CO)


def parse_amount(text):
    """A positive Decimal from "80000", "80000.5" or "1.500.000"; None when it isn't one."""
    value = (text or "").strip().replace("$", "").replace(" ", "")
    if _GROUPED.match(value):
        value = value.replace(".", "").replace(",", ".")
    elif "," in value and "." not in value:
        value = value.replace(",", ".")
    if not _PLAIN.match(value):
        return None
    try:
        amount = Decimal(value)
    except InvalidOperation:
        return None
    return amount if amount > 0 else None


def check_accounts(kind, category, payment):
    """None when the two accounts fit the kind; otherwise which one doesn't ("category"/"payment")."""
    _, category_types, payment_types = KINDS[kind]
    if category.account_type not in category_types:
        return "category"
    if payment.account_type not in payment_types or payment.pk == category.pk:
        return "payment"
    return None


def _line(account, side, value, amount_fc=None, rate=None):
    line = {"account": str(account.pk), "debit": "0", "credit": "0", side: f"{value:.2f}"}
    if account.currency != HOME_CURRENCY:
        line.update(amount_fc=f"{amount_fc:.2f}", rate=f"{rate:.6f}")
    return line


def build_lines(kind, category, payment, amount, *, rate=None, received=None, received_rate=None, gain=None, loss=None):
    """Balanced lines for the serializer, with COP values (debit/credit) and FC amounts on foreign accounts.

    `amount` is in the payment account's currency at `rate` (COP per unit; None for COP). When the category
    is a balance-sheet account in another currency, `received` is its amount at `received_rate`; the COP gap
    between the two sides goes to `gain` (421020) or `loss` (530525).
    """
    pay_value = to_home(amount, rate or 1)
    if received is None:
        cat_value, cat_amount, cat_rate = pay_value, amount, rate
    else:
        cat_value, cat_amount, cat_rate = to_home(received, received_rate or 1), received, received_rate
    category_side = (category, cat_value, cat_amount, cat_rate)
    payment_side = (payment, pay_value, amount, rate)
    debit, credit = (category_side, payment_side) if KINDS[kind][0] == "category" else (payment_side, category_side)
    lines = [_line(debit[0], "debit", *debit[1:]), _line(credit[0], "credit", *credit[1:])]
    gap = debit[1] - credit[1]
    if gap > 0:
        lines.append(_line(gain, "credit", gap))
    elif gap < 0:
        lines.append(_line(loss, "debit", -gap))
    return lines


_NUMBER = re.compile(r"\d[\d.,]*")


def number_in(value, user_text):
    """True when the user actually wrote this number (380, 1.000.000, 2700.5…)."""
    return any(parse_amount(token.rstrip(".,")) == value for token in _NUMBER.findall(user_text or ""))


# Words too common to prove the user named a payment method or a category.
_STOPWORDS = {
    "con", "de", "del", "la", "el", "los", "las", "mi", "mis", "por", "para", "en", "un", "una", "y", "que",
    "the", "with", "my", "by", "from", "a", "an", "and", "of", "to", "in", "on", "for", "it", "i",
    "pague", "pagado", "pagar", "paid", "pay", "cuenta", "account",
}


def normalize(text):
    """Lowercase, accents removed, words only: "Pagué con la Tarjeta" -> "pague con la tarjeta"."""
    decomposed = unicodedata.normalize("NFKD", text or "")
    plain = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(re.findall(r"\w+", plain.lower()))


def evidence_in(evidence, user_text):
    """True when a meaningful word of `evidence` appears in what the user actually wrote."""
    words = set(normalize(user_text).split())
    keywords = [word for word in normalize(evidence).split() if len(word) >= 3 and word not in _STOPWORDS]
    return any(word in words for word in keywords)
