from .models import Transaction


def next_numbering(user_id):
    """The user's next entry number ("0001", …). Call inside transaction.atomic(): it locks the user's entries
    so two saves can't get the same number."""
    existing = Transaction.objects.select_for_update().filter(user_id=user_id).values_list("numbering", flat=True)
    return f"{max((int(n) for n in existing if n.isdigit()), default=0) + 1:04d}"
