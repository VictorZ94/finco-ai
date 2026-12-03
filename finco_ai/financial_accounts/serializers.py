from rest_framework import serializers

from .models import HOME_CURRENCY, Currency, FinancialAccount
from .services import create_child_account, currency_allowed


class FinancialAccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = FinancialAccount
        fields = ["id", "code", "name", "nature", "account_type", "level", "can_receive_movement", "currency"]
        read_only_fields = fields


class NewAccountSerializer(serializers.Serializer):
    """POST /api/accounts/: a postable sub-account under one of the user's level-3 accounts."""

    parent = serializers.UUIDField()
    name = serializers.CharField(max_length=100, trim_whitespace=True)
    currency = serializers.ChoiceField(choices=Currency.choices, default=HOME_CURRENCY)

    def validate(self, attrs):
        parent = FinancialAccount.objects.filter(
            pk=attrs["parent"], user_id=self.context["user_id"], level=FinancialAccount.Level.CUENTA
        ).first()
        if parent is None:
            raise serializers.ValidationError({"parent": "Choose one of your Cuenta (4-digit) accounts."})
        if not currency_allowed(parent, attrs["currency"]):
            raise serializers.ValidationError(
                {"currency": f"{parent.code} {parent.name} can only hold {HOME_CURRENCY} accounts."}
            )
        if parent.children.filter(name__iexact=attrs["name"]).exists():
            raise serializers.ValidationError({"name": f"{attrs['name']} already exists under {parent.code}."})
        attrs["parent"] = parent
        return attrs

    def create(self, validated_data):
        try:
            return create_child_account(validated_data["parent"], validated_data["name"], validated_data["currency"])
        except ValueError as error:
            raise serializers.ValidationError({"parent": str(error)}) from None
