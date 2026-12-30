"""The app's time source.

Business logic never asks the operating system for the time. It is handed a Clock,
so tests (and the demo data builder) can decide what "now" is.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

UTC = timezone.utc


def to_timestamp(moment: datetime) -> str:
    """Format a datetime the way the database stores it: ISO 8601 UTC with a trailing Z."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class Clock:
    """The real clock. All times are UTC."""

    def now(self) -> datetime:
        return datetime.now(UTC)

    def timestamp(self) -> str:
        return to_timestamp(self.now())

    def today(self) -> date:
        return self.now().date()


class FixedClock(Clock):
    """A clock that only moves when told to."""

    def __init__(self, at: datetime | str) -> None:
        self._at = self._coerce(at)

    @staticmethod
    def _coerce(at: datetime | str) -> datetime:
        if isinstance(at, str):
            at = datetime.fromisoformat(at.replace("Z", "+00:00"))
        if at.tzinfo is None:
            at = at.replace(tzinfo=UTC)
        return at.astimezone(UTC)

    def now(self) -> datetime:
        return self._at

    def set(self, at: datetime | str) -> None:
        self._at = self._coerce(at)

    def advance(self, **delta: float) -> None:
        self._at += timedelta(**delta)
