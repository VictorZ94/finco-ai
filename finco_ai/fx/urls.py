from django.urls import path

from .views import RateView, RevaluationView

urlpatterns = [
    path("fx/rate/", RateView.as_view(), name="fx-rate"),
    path("fx/revaluations/", RevaluationView.as_view(), name="fx-revaluations"),
]
