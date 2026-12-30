"""Where things live on disk."""

from __future__ import annotations

import os
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
REPO_ROOT = PACKAGE_DIR.parents[1]

SCHEMA_PATH = PACKAGE_DIR / "schema.sql"
WEB_DIST_DIR = PACKAGE_DIR / "web_dist"
CATALOG_CSV = REPO_ROOT / "data" / "reference" / "catalog_plants.csv"

DB_ENV_VAR = "JVAQ_DB"


def default_db_path() -> Path:
    """The database file: JVAQ_DB if set, otherwise data/local/jvaq.db in the repo."""
    override = os.environ.get(DB_ENV_VAR)
    if override:
        return Path(override).expanduser()
    return REPO_ROOT / "data" / "local" / "jvaq.db"
