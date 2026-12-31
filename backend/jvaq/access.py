"""Who may use the app: this computer always, a phone on the home network after pairing.

Started normally the app listens on 127.0.0.1 and none of this is active. Started with
`jvaq serve --phone` it listens on the home network too, and every other device has to
be paired once with the PIN made at start-up.

What keeps a stranger on the same Wi-Fi out:

- The PIN is six random digits, made fresh each start, shown only on this computer.
- Five wrong PINs lock pairing for five minutes, so guessing all million takes years.
- A paired device holds a long random token in a cookie. The database keeps only its
  SHA-256, so reading the database does not let anyone pose as a paired phone.

What it does not do: the home network carries plain HTTP, so someone already able to
read traffic on that network could read the records going past. That is the usual
trade for a home appliance page, and the reason phone mode is opt-in.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import secrets
import socket
import sqlite3
import time
from collections.abc import Callable
from contextlib import suppress
from datetime import timedelta

from jvaq.clock import Clock, to_timestamp

COOKIE = "jvaq_device"
REMEMBER_DAYS = 180
MAX_WRONG_PINS = 5
LOCK_SECONDS = 300
LOOPBACK_CLIENTS = {"127.0.0.1", "::1"}


class WrongPin(Exception):
    pass


class PairingLocked(Exception):
    def __init__(self, seconds_left: int) -> None:
        super().__init__(f"Too many wrong PINs. Try again in {max(1, seconds_left // 60)} min.")
        self.seconds_left = seconds_left


def new_pin() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def is_home_network_address(host: str) -> bool:
    """True for a literal private IPv4 address such as 192.168.1.20.

    A name is never accepted. A hostile page that re-points its own domain at this
    computer still sends that domain as Host, so it stays refused.
    """
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        return False
    return address.is_private and not address.is_loopback and not address.is_unspecified


def home_network_addresses() -> list[str]:
    """This computer's addresses on the home network, most likely first."""
    found: list[str] = []
    # Connecting a UDP socket sends nothing; it only asks which address would be used.
    with suppress(OSError), socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(("10.255.255.255", 1))
        found.append(probe.getsockname()[0])
    with suppress(OSError):
        found.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    return [a for a in dict.fromkeys(found) if is_home_network_address(a)]


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class AccessControl:
    """Pairing state for one running server."""

    def __init__(
        self,
        *,
        phone_mode: bool = False,
        pin: str | None = None,
        port: int = 8420,
        addresses: list[str] | None = None,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self.phone_mode = phone_mode
        self.pin = (pin or new_pin()) if phone_mode else None
        self.port = port
        self.addresses = addresses if addresses is not None else []
        self._monotonic = monotonic
        self._wrong = 0
        self._locked_until = 0.0

    @property
    def phone_url(self) -> str | None:
        if not (self.phone_mode and self.addresses):
            return None
        return f"http://{self.addresses[0]}:{self.port}"

    def is_this_computer(self, client_host: str | None) -> bool:
        """Without phone mode nothing else can connect, so every caller is this computer."""
        return not self.phone_mode or client_host in LOOPBACK_CLIENTS

    def pair(self, conn: sqlite3.Connection, clock: Clock, pin: str) -> str:
        """Check a PIN and return a new device token. Raises WrongPin or PairingLocked."""
        left = self._locked_until - self._monotonic()
        if left > 0:
            raise PairingLocked(int(left))
        if not self.pin or not hmac.compare_digest(pin.encode(), self.pin.encode()):
            self._wrong += 1
            if self._wrong >= MAX_WRONG_PINS:
                self._wrong = 0
                self._locked_until = self._monotonic() + LOCK_SECONDS
            raise WrongPin
        self._wrong = 0
        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO paired_devices (token_hash, paired_at) VALUES (?, ?)",
            (_digest(token), clock.timestamp()),
        )
        conn.commit()
        return token

    def is_paired(self, conn: sqlite3.Connection, clock: Clock, token: str | None) -> bool:
        if not token:
            return False
        oldest = to_timestamp(clock.now() - timedelta(days=REMEMBER_DAYS))
        row = conn.execute(
            "SELECT 1 FROM paired_devices WHERE token_hash = ? AND paired_at >= ?",
            (_digest(token), oldest),
        ).fetchone()
        return row is not None

    def paired_devices(self, conn: sqlite3.Connection, clock: Clock) -> int:
        oldest = to_timestamp(clock.now() - timedelta(days=REMEMBER_DAYS))
        return conn.execute(
            "SELECT COUNT(*) FROM paired_devices WHERE paired_at >= ?", (oldest,)
        ).fetchone()[0]

    def forget_all(self, conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM paired_devices")
        conn.commit()
