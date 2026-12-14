from datetime import date
from types import SimpleNamespace

from fastapi import HTTPException
import pytest

from app.api.v1.academic import validate_period


def test_term_must_fit_year_and_legacy_ranges_are_supported():
    year = SimpleNamespace(starts_on=date(2026, 9, 1), ends_on=date(2027, 8, 31))
    validate_period("semester", year.starts_on, year.ends_on, year)
    validate_period("academic_year", None, None)
    with pytest.raises(HTTPException):
        validate_period("semester", date(2026, 8, 31), year.ends_on, year)
    with pytest.raises(HTTPException):
        validate_period("academic_year", year.ends_on, year.starts_on)
