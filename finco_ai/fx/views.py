from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from finco_ai.identity import get_user_id
from finco_ai.months import MONTH_PATTERN, date_param
from financial_accounts.models import HOME_CURRENCY, Currency
from transactions.serializers import TransactionSerializer

from .rates import get_rate
from .revaluation import MissingAccount, MissingRate, revalue


def _currency(raw):
    if raw not in Currency.values or raw == HOME_CURRENCY:
        raise ValidationError({"currency": f"Use one of: {', '.join(c for c in Currency.values if c != HOME_CURRENCY)}."})
    return raw


class RateView(APIView):
    """GET /api/fx/rate/?currency=AUD&date=YYYY-MM-DD → COP per 1 unit; 404 when no rate is available."""

    def get(self, request):
        currency = _currency(request.query_params.get("currency"))
        on = date_param(request, "date", timezone.localdate())
        rate = get_rate(currency, on)
        if rate is None:
            return Response(
                {"detail": f"No {currency} rate for {on}. Type the rate your bank used."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response({"currency": currency, "date": on.isoformat(), "rate": f"{rate:.6f}"})


class RevaluationView(APIView):
    """POST /api/fx/revaluations/ {month: "YYYY-MM"} → {entry} (null when nothing to adjust)."""

    def post(self, request):
        match = MONTH_PATTERN.match(str(request.data.get("month", "")))
        if not match:
            raise ValidationError({"month": "Use the format YYYY-MM."})
        year, month = int(match[1]), int(match[2])
        # The server runs on UTC; the user's local month may already be the next one.
        today = timezone.localdate()
        latest = (today.year + today.month // 12, today.month % 12 + 1)
        if (year, month) > latest:
            raise ValidationError({"month": "That month hasn't started yet."})
        try:
            entry = revalue(get_user_id(request), year, month)
        except MissingRate as error:
            raise ValidationError({"rate": f"No {error.currency} rate for {error.on}; try again later."}) from None
        except MissingAccount:
            raise ValidationError({"account": "Your chart has no 421020/530525 exchange difference accounts."}) from None
        if entry is not None:
            entry = TransactionSerializer(
                type(entry).objects.prefetch_related("ledger_entries__account").get(pk=entry.pk)
            ).data
        return Response({"entry": entry})
