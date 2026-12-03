"""Exchange rates (COP per unit of a foreign currency), cached in ExchangeRate.

fetch_remote is plain HTTP with no ORM, so the chat tools (which run in worker threads) may call it;
get_rate / store_rate touch the database and must run in the request thread.
"""

import logging
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

import httpx
from django.conf import settings
from django.utils import timezone

from financial_accounts.models import HOME_CURRENCY

from .models import ExchangeRate

logger = logging.getLogger(__name__)

RATE_PLACES = Decimal("0.000001")
CENT = Decimal("0.01")

# Free daily rates (fawazahmed0/exchange-api); dated URLs give historical rates. Second URL is the mirror.
SOURCES = (
    "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{day}/v1/currencies/{base}.json",
    "https://{day}.currency-api.pages.dev/v1/currencies/{base}.json",
)


def to_home(amount_fc, rate):
    """A foreign amount in COP, rounded to cents."""
    return (Decimal(amount_fc) * Decimal(rate)).quantize(CENT, rounding=ROUND_HALF_UP)


def fetch_remote(currency, on):
    """(rate, source) from the rates API for `on`, or None. Today's file may not exist yet: then "latest"."""
    base, home = currency.lower(), HOME_CURRENCY.lower()
    days = [on.isoformat()]
    if on >= timezone.localdate() - timedelta(days=1):
        days.append("latest")
    for day in days:
        for template in SOURCES:
            url = template.format(day=day, base=base)
            try:
                response = httpx.get(url, timeout=settings.FX_RATES_TIMEOUT, follow_redirects=True)
                if response.status_code != 200:
                    continue
                value = Decimal(str(response.json()[base][home]))
            except (httpx.HTTPError, ValueError, KeyError, TypeError, InvalidOperation):
                logger.warning("FX rate fetch failed: %s", url)
                continue
            if value > 0:
                return value.quantize(RATE_PLACES), f"currency-api {day}"
    return None


def store_rate(currency, on, rate, source):
    ExchangeRate.objects.update_or_create(
        date=on, currency=currency, defaults={"rate": Decimal(rate).quantize(RATE_PLACES), "source": source}
    )


def get_rate(currency, on: date):
    """COP per 1 `currency` on `on`: the cache first, then the API (and cache it). None when unavailable."""
    if currency == HOME_CURRENCY:
        return Decimal("1")
    cached = ExchangeRate.objects.filter(currency=currency, date=on).values_list("rate", flat=True).first()
    if cached is not None:
        return cached
    fetched = fetch_remote(currency, on)
    if fetched is None:
        return None
    rate, source = fetched
    store_rate(currency, on, rate, source)
    return rate
