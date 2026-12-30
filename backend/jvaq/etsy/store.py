"""Where the Etsy app keys and the saved sign-in live on this computer.

Both sit next to the database, in a folder that git ignores. They never go in the
database itself (which may be copied or shared) and never in the repository.

    etsy_app.json    {"keystring": "...", "shared_secret": "..."}   written by the owner
    etsy_token.json  the saved sign-in                              written by the app

The keys can also come from the environment: ETSY_KEYSTRING and ETSY_SHARED_SECRET.
"""

from __future__ import annotations

import json
import os
import sqlite3
from dataclasses import asdict
from pathlib import Path

from jvaq.etsy.client import Credentials, Token

APP_FILE = "etsy_app.json"
TOKEN_FILE = "etsy_token.json"
DEFAULT_REDIRECT_URI = "http://localhost:8420/api/etsy/callback"


def folder_of(conn: sqlite3.Connection) -> Path:
    """The folder holding the database this connection has open."""
    for row in conn.execute("PRAGMA database_list"):
        if row[1] == "main" and row[2]:
            return Path(row[2]).parent
    raise RuntimeError("the database is not stored in a file")


def load_credentials(folder: Path) -> Credentials | None:
    data: dict = {}
    path = folder / APP_FILE
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
    keystring = os.environ.get("ETSY_KEYSTRING") or data.get("keystring")
    secret = os.environ.get("ETSY_SHARED_SECRET") or data.get("shared_secret")
    if not keystring or not secret:
        return None
    redirect = (
        os.environ.get("ETSY_REDIRECT_URI") or data.get("redirect_uri") or DEFAULT_REDIRECT_URI
    )
    return Credentials(str(keystring), str(secret), str(redirect))


def load_token(folder: Path) -> dict | None:
    """The saved sign-in: the token fields plus shop_id and shop_name."""
    path = folder / TOKEN_FILE
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        Token(data["access_token"], data["refresh_token"], data["expires_at"])
        return data
    except (OSError, ValueError, KeyError, TypeError):
        return None


def save_token(folder: Path, token: Token, shop: dict[str, str]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / TOKEN_FILE
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps({**asdict(token), **shop}), encoding="utf-8")
    temporary.replace(path)


def forget_token(folder: Path) -> None:
    (folder / TOKEN_FILE).unlink(missing_ok=True)


def token_of(saved: dict) -> Token:
    return Token(saved["access_token"], saved["refresh_token"], saved["expires_at"])
