"""Phone access: off by default, and behind a PIN when it is on."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from jvaq.access import COOKIE, AccessControl, is_home_network_address
from jvaq.api.app import create_app

PIN = "481516"
PC_ADDRESS = "192.168.1.20"
PHONE = ("192.168.1.50", 50123)
PC = ("127.0.0.1", 50124)


class Ticks:
    def __init__(self) -> None:
        self.at = 0.0

    def __call__(self) -> float:
        return self.at


@pytest.fixture
def ticks() -> Ticks:
    return Ticks()


@pytest.fixture
def phone_app(db_path, conn, clock, tmp_path, ticks):
    control = AccessControl(
        phone_mode=True, pin=PIN, port=8420, addresses=[PC_ADDRESS], monotonic=ticks
    )
    return create_app(db_path, web_dir=tmp_path / "no-web-app", clock=clock, access_control=control)


def visitor(app, client=PHONE, host=f"{PC_ADDRESS}:8420") -> TestClient:
    return TestClient(app, base_url=f"http://{host}", client=client)


class TestOffByDefault:
    def test_reports_phone_mode_off_and_no_pin(self, client):
        access = client.get("/api/access").json()
        assert access["phone_mode"] is False
        assert access["this_computer"] is True
        assert access["paired"] is True
        assert access["pin"] is None
        assert access["phone_url"] is None

    def test_a_home_network_address_is_refused(self, db_path, conn, clock, tmp_path):
        app = create_app(db_path, web_dir=tmp_path / "none", clock=clock)
        assert visitor(app).get("/api/access").status_code == 403

    def test_pairing_is_refused(self, client):
        assert client.post("/api/access/pair", json={"pin": PIN}).status_code == 400


class TestUnpairedPhone:
    def test_can_ask_whether_it_is_paired_but_never_sees_the_pin(self, phone_app):
        access = visitor(phone_app).get("/api/access").json()
        assert access["phone_mode"] is True
        assert access["this_computer"] is False
        assert access["paired"] is False
        assert access["pin"] is None

    @pytest.mark.parametrize(
        "path", ["/api/plants", "/api/dashboard", "/api/settings", "/api/docs", "/openapi.json"]
    )
    def test_cannot_read_anything(self, phone_app, path):
        response = visitor(phone_app).get(path)
        assert response.status_code == 401
        assert response.json()["pair"] is True

    def test_cannot_change_anything(self, phone_app):
        response = visitor(phone_app).post("/api/plants", json={"name": "Java Moss"})
        assert response.status_code == 401

    def test_a_made_up_cookie_is_not_enough(self, phone_app):
        phone = visitor(phone_app)
        phone.cookies.set(COOKIE, "guess")
        assert phone.get("/api/plants").status_code == 401

    def test_a_name_instead_of_an_address_is_refused(self, phone_app):
        assert visitor(phone_app, host="evil.example:8420").get("/api/access").status_code == 403


class TestPairing:
    def test_the_right_pin_pairs_the_phone(self, phone_app):
        phone = visitor(phone_app)
        response = phone.post("/api/access/pair", json={"pin": PIN})
        assert response.status_code == 200
        assert response.json()["paired"] is True
        assert response.json()["pin"] is None
        cookie = response.headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=strict" in cookie
        assert phone.get("/api/plants").status_code == 200

    def test_the_database_does_not_hold_the_token(self, phone_app, conn):
        phone = visitor(phone_app)
        phone.post("/api/access/pair", json={"pin": PIN})
        token = phone.cookies.get(COOKIE)
        stored = conn.execute("SELECT token_hash FROM paired_devices").fetchone()[0]
        assert token and token not in stored and len(stored) == 64

    def test_a_wrong_pin_does_not_pair(self, phone_app):
        phone = visitor(phone_app)
        assert phone.post("/api/access/pair", json={"pin": "000000"}).status_code == 400
        assert phone.get("/api/plants").status_code == 401

    def test_five_wrong_pins_lock_pairing_even_for_the_right_pin(self, phone_app, ticks):
        phone = visitor(phone_app)
        for _ in range(5):
            assert phone.post("/api/access/pair", json={"pin": "000000"}).status_code == 400
        assert phone.post("/api/access/pair", json={"pin": PIN}).status_code == 429
        ticks.at += 299
        assert phone.post("/api/access/pair", json={"pin": PIN}).status_code == 429
        ticks.at += 2
        assert phone.post("/api/access/pair", json={"pin": PIN}).status_code == 200

    def test_pairing_is_forgotten_after_180_days(self, phone_app, clock):
        phone = visitor(phone_app)
        phone.post("/api/access/pair", json={"pin": PIN})
        clock.advance(days=179)
        assert phone.get("/api/plants").status_code == 200
        clock.advance(days=2)
        assert phone.get("/api/plants").status_code == 401

    def test_another_site_cannot_pair_or_act_through_the_phone(self, phone_app):
        phone = visitor(phone_app)
        phone.post("/api/access/pair", json={"pin": PIN})
        foreign = {"Origin": "http://evil.example"}
        assert phone.post("/api/plants", json={"name": "X"}, headers=foreign).status_code == 403
        own = {"Origin": f"http://{PC_ADDRESS}:8420"}
        assert phone.post("/api/access/pair", json={"pin": PIN}, headers=own).status_code == 200


class TestThisComputer:
    def test_sees_the_pin_and_needs_no_pairing(self, phone_app):
        pc = visitor(phone_app, client=PC, host="127.0.0.1:8420")
        access = pc.get("/api/access").json()
        assert access["this_computer"] is True
        assert access["pin"] == PIN
        assert access["phone_url"] == f"http://{PC_ADDRESS}:8420"
        assert pc.get("/api/plants").status_code == 200

    def test_can_forget_every_phone(self, phone_app):
        phone = visitor(phone_app)
        phone.post("/api/access/pair", json={"pin": PIN})
        pc = visitor(phone_app, client=PC, host="127.0.0.1:8420")
        assert pc.get("/api/access").json()["paired_devices"] == 1
        assert pc.post("/api/access/forget").json()["paired_devices"] == 0
        assert phone.get("/api/plants").status_code == 401


class TestPhoneLimits:
    @pytest.mark.parametrize(
        ("method", "path"),
        [
            ("post", "/api/access/forget"),
            ("post", "/api/etsy/connect"),
            ("get", "/api/etsy/callback"),
        ],
    )
    def test_a_paired_phone_cannot_do_computer_only_things(self, phone_app, method, path):
        phone = visitor(phone_app)
        phone.post("/api/access/pair", json={"pin": PIN})
        assert getattr(phone, method)(path).status_code == 403


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("192.168.1.20", True),
        ("10.0.0.5", True),
        ("172.16.4.4", True),
        ("127.0.0.1", False),
        ("0.0.0.0", False),
        ("8.8.8.8", False),
        ("evil.example", False),
        ("192.168.1.20.evil.example", False),
        ("", False),
    ],
)
def test_only_literal_private_addresses_count_as_the_home_network(host, expected):
    assert is_home_network_address(host) is expected


def test_each_start_makes_a_six_digit_pin():
    pins = {AccessControl(phone_mode=True).pin for _ in range(20)}
    assert all(len(pin) == 6 and pin.isdigit() for pin in pins)
    assert len(pins) > 1
    assert AccessControl().pin is None
