"""Fixtures: a temporary database per test, a fixed clock, and an API client."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from jvaq import db
from jvaq.api import app as app_module
from jvaq.api.app import create_app
from jvaq.clock import FixedClock

NOW = "2026-06-15T12:00:00Z"


@pytest.fixture(autouse=True)
def _answer_to_the_test_client(monkeypatch):
    """The test client calls the app "testserver". Count that as a local name in tests."""
    monkeypatch.setattr(app_module, "LOCAL_HOSTNAMES", {*app_module.LOCAL_HOSTNAMES, "testserver"})


@pytest.fixture
def clock() -> FixedClock:
    return FixedClock(NOW)


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "test.db"


@pytest.fixture
def conn(db_path):
    connection = db.connect(db_path)
    db.init_schema(connection)
    yield connection
    connection.close()


@pytest.fixture
def client(db_path, conn, clock, tmp_path):
    # web_dir points at nothing so the tests do not depend on a built web app.
    app = create_app(db_path, web_dir=tmp_path / "no-web-app", clock=clock)
    with TestClient(app) as test_client:
        yield test_client
