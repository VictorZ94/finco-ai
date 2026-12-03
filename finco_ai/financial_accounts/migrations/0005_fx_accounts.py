from django.db import migrations

# PUC accounts for exchange differences and bank fees, added to every existing chart that lacks them.
FX_ACCOUNTS = [
    # code, name, level, parent code, type, nature, postable
    ("42", "No operacionales", 2, "4", "INCOME", "CREDIT", False),
    ("4210", "Financieros", 3, "42", "INCOME", "CREDIT", False),
    ("421020", "Diferencia en cambio", 4, "4210", "INCOME", "CREDIT", True),
    ("53", "No operacionales", 2, "5", "EXPENSE", "DEBIT", False),
    ("5305", "Financieros", 3, "53", "EXPENSE", "DEBIT", False),
    ("530505", "Gastos bancarios", 4, "5305", "EXPENSE", "DEBIT", True),
    ("530525", "Diferencia en cambio", 4, "5305", "EXPENSE", "DEBIT", True),
]


def add_fx_accounts(apps, schema_editor):
    FinancialAccount = apps.get_model("financial_accounts", "FinancialAccount")
    for user_id in FinancialAccount.objects.values_list("user_id", flat=True).distinct():
        by_code = {a.code: a for a in FinancialAccount.objects.filter(user_id=user_id)}
        for code, name, level, parent_code, account_type, nature, postable in FX_ACCOUNTS:
            parent = by_code.get(parent_code)
            if code in by_code or parent is None:
                continue
            by_code[code] = FinancialAccount.objects.create(
                user_id=user_id,
                code=code,
                name=name,
                level=level,
                parent=parent,
                account_type=account_type,
                nature=nature,
                can_receive_movement=postable,
            )


class Migration(migrations.Migration):

    dependencies = [
        ("financial_accounts", "0004_financialaccount_currency"),
    ]

    operations = [
        migrations.RunPython(add_fx_accounts, migrations.RunPython.noop),
    ]
