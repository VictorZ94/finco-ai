import uuid

from django.db import models


class ExchangeRate(models.Model):
    """Daily rate: how many COP (home currency) one unit of `currency` was worth on `date`.

    Public market data shared by every user (no user_id), cached from the rates API.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    date = models.DateField()
    currency = models.CharField(max_length=3)
    rate = models.DecimalField(max_digits=18, decimal_places=6)
    source = models.CharField(max_length=100)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "exchange_rates"
        constraints = [
            models.UniqueConstraint(fields=["date", "currency"], name="uniq_exchange_rate_date_currency"),
            models.CheckConstraint(condition=models.Q(rate__gt=0), name="exchange_rate_positive"),
        ]

    def __str__(self):
        return f"{self.date} 1 {self.currency} = {self.rate} COP"
