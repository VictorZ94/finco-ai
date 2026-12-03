from datetime import date
from decimal import Decimal
from unittest.mock import patch

import httpx
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from financial_accounts.models import FinancialAccount
from financial_accounts.provisioning import seed_default_chart
from financial_accounts.services import create_child_account
from transactions.models import LedgerEntry, Transaction
from users.testing import FirebaseAuthMixin

from .models import ExchangeRate
from .rates import fetch_remote, get_rate, store_rate, to_home
from .revaluation import revalue

USER = "fx-user"
OTHER = "other-user"


class FakeResponse:
    def __init__(self, status_code, payload=None):
        self.status_code, self.payload = status_code, payload

    def json(self):
        return self.payload


def api_returning(rate):
    return lambda url, **kwargs: FakeResponse(200, {"aud": {"cop": rate}})


class RateTests(TestCase):
    def test_cache_first(self):
        store_rate("AUD", date(2026, 10, 30), "2235.5", "test")
        with patch("fx.rates.httpx.get") as get:
            self.assertEqual(get_rate("AUD", date(2026, 10, 30)), Decimal("2235.500000"))
        get.assert_not_called()

    def test_fetches_and_caches(self):
        with patch("fx.rates.httpx.get", side_effect=api_returning(2235.57962185)) as get:
            self.assertEqual(get_rate("AUD", date(2026, 10, 30)), Decimal("2235.579622"))
            self.assertEqual(get_rate("AUD", date(2026, 10, 30)), Decimal("2235.579622"))
        self.assertEqual(get.call_count, 1)
        self.assertIn("@2026-10-30", get.call_args.args[0])
        self.assertTrue(ExchangeRate.objects.filter(currency="AUD", date=date(2026, 10, 30)).exists())

    def test_falls_back_to_the_mirror_then_gives_up(self):
        calls = []

        def flaky(url, **kwargs):
            calls.append(url)
            if "jsdelivr" in url:
                raise httpx.ConnectError("down")
            return FakeResponse(200, {"aud": {"cop": 2200}})

        with patch("fx.rates.httpx.get", side_effect=flaky):
            self.assertEqual(fetch_remote("AUD", date(2025, 1, 10))[0], Decimal("2200.000000"))
        self.assertIn("pages.dev", calls[-1])
        with patch("fx.rates.httpx.get", return_value=FakeResponse(404)):
            self.assertIsNone(get_rate("AUD", date(2025, 1, 11)))

    def test_home_currency_is_one(self):
        self.assertEqual(get_rate("COP", date(2026, 10, 30)), Decimal("1"))

    def test_to_home_rounds_to_cents(self):
        self.assertEqual(to_home("25", "2235.579622"), Decimal("55889.49"))


class FxApiTestCase(FirebaseAuthMixin, APITestCase):
    def setUp(self):
        super().setUp()
        seed_default_chart(USER)
        seed_default_chart(OTHER)
        self.authenticate(USER)
        self.aud_bank = create_child_account(self.account("1110"), "Cuenta AUD", "AUD")

    def account(self, code, user=USER):
        return FinancialAccount.objects.get(user_id=user, code=code)

    def line(self, code_or_account, *, debit="0", credit="0", amount_fc=None, rate=None):
        account = code_or_account if isinstance(code_or_account, FinancialAccount) else self.account(code_or_account)
        line = {"account": str(account.pk), "debit": debit, "credit": credit}
        if amount_fc is not None:
            line.update(amount_fc=amount_fc, rate=rate)
        return line

    def post_entry(self, lines, applied_date="2026-10-10"):
        return self.client.post(
            reverse("transaction-list"), {"applied_date": applied_date, "lines": lines}, format="json"
        )


class ForeignLineTests(FxApiTestCase):
    def test_aud_expense_paid_from_the_aud_account(self):
        response = self.post_entry(
            [self.line("512501", debit="67500.00"), self.line(self.aud_bank, credit="67500.00", amount_fc="25", rate="2700")]
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        aud_line = next(line for line in response.data["lines"] if line["currency"] == "AUD")
        self.assertEqual((aud_line["amount_fc"], aud_line["rate"]), ("25.00", "2700.000000"))
        cop_line = next(line for line in response.data["lines"] if line["currency"] == "COP")
        self.assertIsNone(cop_line["amount_fc"])

    def test_cop_value_must_match_amount_times_rate(self):
        response = self.post_entry(
            [self.line("512501", debit="60000.00"), self.line(self.aud_bank, credit="60000.00", amount_fc="25", rate="2700")]
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("67500.00", str(response.data))

    def test_foreign_account_needs_amount_and_rate(self):
        response = self.post_entry([self.line("512501", debit="100.00"), self.line(self.aud_bank, credit="100.00")])
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("AUD amount", str(response.data))

    def test_cop_account_rejects_a_foreign_amount(self):
        response = self.post_entry(
            [self.line("512501", debit="100.00", amount_fc="1", rate="100"), self.line("111010", credit="100.00")]
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_transfer_with_exchange_difference(self):
        response = self.post_entry(
            [
                self.line(self.aud_bank, debit="1026000.00", amount_fc="380", rate="2700"),
                self.line("111010", credit="1000000.00"),
                self.line("421020", credit="26000.00"),
            ]
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)


class AccountCreationTests(FxApiTestCase):
    url = reverse("account-list")

    def test_creates_an_aud_bank_account(self):
        response = self.client.post(self.url, {"parent": str(self.account("1110").pk), "name": "Wise AUD", "currency": "AUD"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual((response.data["code"], response.data["currency"]), ("111017", "AUD"))

    def test_income_and_expense_accounts_stay_in_cop(self):
        response = self.client.post(self.url, {"parent": str(self.account("5135").pk), "name": "Taxi", "currency": "AUD"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("currency", response.data)

    def test_only_own_level_three_parents(self):
        for parent in (self.account("1110", OTHER), self.account("11")):
            with self.subTest(parent.code):
                response = self.client.post(self.url, {"parent": str(parent.pk), "name": "X"}, format="json")
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_duplicate_name(self):
        response = self.client.post(self.url, {"parent": str(self.account("1110").pk), "name": "cuenta aud"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class RevaluationTests(FxApiTestCase):
    url = reverse("fx-revaluations")

    def setUp(self):
        super().setUp()
        # 1.000 AUD bought at 2.600 = 2.600.000 COP.
        response = self.post_entry(
            [self.line(self.aud_bank, debit="2600000.00", amount_fc="1000", rate="2600"), self.line("310505", credit="2600000.00")],
            applied_date="2026-09-05",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def lines(self, entry):
        return {(line.account.code, line.debit, line.credit) for line in entry.ledger_entries.select_related("account")}

    def test_gain_when_aud_rises(self):
        store_rate("AUD", date(2026, 9, 30), "2700", "test")
        entry = revalue(USER, 2026, 9)

        self.assertEqual(entry.applied_date, date(2026, 9, 30))
        self.assertEqual(entry.kind, Transaction.Kind.REVALUATION)
        self.assertEqual(
            self.lines(entry),
            {(self.aud_bank.code, Decimal("100000.00"), Decimal("0")), ("421020", Decimal("0"), Decimal("100000.00"))},
        )

    def test_loss_and_rerun_replaces(self):
        store_rate("AUD", date(2026, 9, 30), "2500", "test")
        revalue(USER, 2026, 9)
        entry = revalue(USER, 2026, 9)

        self.assertEqual(Transaction.objects.filter(user_id=USER, kind=Transaction.Kind.REVALUATION).count(), 1)
        self.assertEqual(
            self.lines(entry),
            {(self.aud_bank.code, Decimal("0"), Decimal("100000.00")), ("530525", Decimal("100000.00"), Decimal("0"))},
        )

    def test_next_month_starts_from_the_revalued_book_value(self):
        store_rate("AUD", date(2026, 9, 30), "2700", "test")
        store_rate("AUD", date(2026, 10, 31), "2650", "test")
        revalue(USER, 2026, 9)
        entry = revalue(USER, 2026, 10)

        self.assertEqual(self.lines(entry), {(self.aud_bank.code, Decimal("0"), Decimal("50000.00")), ("530525", Decimal("50000.00"), Decimal("0"))})
        balance = sum(
            (line.debit - line.credit for line in LedgerEntry.objects.filter(account=self.aud_bank)), Decimal("0")
        )
        self.assertEqual(balance, Decimal("2650000.00"))

    def test_nothing_to_adjust(self):
        store_rate("AUD", date(2026, 9, 30), "2600", "test")
        self.assertIsNone(revalue(USER, 2026, 9))

    def test_api(self):
        store_rate("AUD", date(2026, 9, 30), "2700", "test")
        response = self.client.post(self.url, {"month": "2026-09"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["entry"]["kind"], "revaluation")

        with patch("fx.rates.httpx.get", return_value=FakeResponse(404)):
            response = self.client.post(self.url, {"month": "2026-08"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self.client.post(self.url, {"month": "2099-01"}, format="json").status_code, 400)


class RateApiTests(FxApiTestCase):
    def test_rate_and_missing_rate(self):
        store_rate("AUD", date(2026, 10, 30), "2235.58", "test")
        response = self.client.get(reverse("fx-rate"), {"currency": "AUD", "date": "2026-10-30"})
        self.assertEqual(response.data["rate"], "2235.580000")

        with patch("fx.rates.httpx.get", return_value=FakeResponse(404)):
            response = self.client.get(reverse("fx-rate"), {"currency": "AUD", "date": "2020-01-01"})
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.get(reverse("fx-rate"), {"currency": "EUR"}).status_code, 400)


class ForeignBalanceTests(FxApiTestCase):
    def test_puc_and_ledger_show_aud_balances(self):
        self.post_entry([self.line(self.aud_bank, debit="270000.00", amount_fc="100", rate="2700"), self.line("413505", credit="270000.00")])
        self.post_entry([self.line("512501", debit="67500.00"), self.line(self.aud_bank, credit="67500.00", amount_fc="25", rate="2700")])

        rows = {row["code"]: row for row in self.client.get(reverse("account-balances"), {"month": "2026-10"}).data["accounts"]}
        self.assertEqual((rows[self.aud_bank.code]["balance"], rows[self.aud_bank.code]["balance_fc"]), ("202500.00", "75.00"))
        self.assertIsNone(rows["111010"]["balance_fc"])

        ledger = self.client.get(
            reverse("report-general-ledger"), {"from": "2026-10-01", "to": "2026-10-31", "account": str(self.aud_bank.pk)}
        ).data["accounts"][0]
        self.assertEqual([line["balance_fc"] for line in ledger["lines"]], ["100.00", "75.00"])
        self.assertEqual((ledger["opening_fc"], ledger["closing_fc"]), ("0.00", "75.00"))
