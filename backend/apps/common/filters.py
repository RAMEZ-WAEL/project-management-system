"""List ordering that is safe to paginate."""

from django.core.exceptions import FieldDoesNotExist
from django.db.models import F
from rest_framework.filters import OrderingFilter


class StableOrderingFilter(OrderingFilter):
    """`?ordering=` with a tie-breaker, and empty values last in both directions.

    Rows that sort equal have no fixed order in PostgreSQL, so without the id at the
    end two pages of the same list can repeat a row and skip another one.
    """

    def filter_queryset(self, request, queryset, view):
        ordering = list(self.get_ordering(request, queryset, view) or ())
        if not ordering:
            return queryset
        if not any(term.lstrip("-") in ("id", "pk") for term in ordering):
            ordering.append("-id" if ordering[-1].startswith("-") else "id")
        return queryset.order_by(*(self._term(queryset.model, term) for term in ordering))

    @staticmethod
    def _term(model, term: str):
        name = term.lstrip("-")
        try:
            nullable = model._meta.get_field(name).null
        except FieldDoesNotExist:  # a related field such as user__full_name
            nullable = False
        # Only where needed: NULLS LAST on a column without nulls would stop PostgreSQL using its index.
        return F(name).desc(nulls_last=True) if nullable and term.startswith("-") else term
