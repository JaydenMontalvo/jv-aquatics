"""The evaluation endpoint, and the facts the evaluation suite's answers rely on."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from jvaq.assistant import tools
from jvaq.assistant.runner import ScriptedRunner
from jvaq.clock import FixedClock
from jvaq.evalserver import DEFAULT_NOW, build_eval_database, create_eval_app

SUITE = Path(__file__).resolve().parents[2] / "evals" / "assistant.yaml"


@pytest.fixture(scope="module")
def eval_db(tmp_path_factory):
    path = tmp_path_factory.mktemp("eval") / "eval.db"
    build_eval_database(path)
    return path


@pytest.fixture(scope="module")
def ctx(eval_db):
    return tools.ToolContext(eval_db, FixedClock(DEFAULT_NOW))


class TestFrozenShopFacts:
    """If the demo data changes, these fail and the suite's expected answers need updating."""

    def test_best_earner_and_channel_split(self, ctx):
        overview = tools.shop_overview(ctx, 90)
        assert (overview["top_plants"][0]["name"], overview["top_plants"][0]["revenue_usd"]) == (
            "Rotala Rotundifolia", 443.0,
        )  # fmt: skip
        split = {c["channel"]: c["revenue_usd"] for c in overview["by_channel"]}
        assert split == {"Etsy": 1682.0, "in person": 545.5}
        assert overview["expenses_usd"] == 303.5

    def test_stock_facts(self, ctx):
        plants = {p["name"]: p for p in tools.find_plants(ctx)["plants"]}
        assert (
            plants["Rotala Rotundifolia"]["stock_units"],
            plants["Rotala Rotundifolia"]["stock_bundles"],
        ) == (75, 15)
        assert plants["Hornwort"]["stock_units"] == 36 and plants["Hornwort"]["bundle_size"] == 3
        assert plants["Monte Carlo"]["stock_units"] == -2
        assert plants["Anubias Nana Petite"]["stock_units"] == 0
        assert not any("bucephalandra" in name.lower() for name in plants)
        report = {p["name"]: p["status"] for p in tools.stock_report(ctx, 60)["plants"]}
        assert report["Red Root Floater"] == "critical"
        assert [name for name, status in report.items() if status == "critical"] == [
            "Red Root Floater"
        ]

    def test_batches_and_candidates(self, ctx):
        growing = tools.propagation_batches(ctx, "growing")["batches"]
        assert [b["plant_name"] for b in growing if b["is_overdue"]] == ["Java Fern"]
        top = [c["common_name"] for c in tools.growing_candidates(ctx, 2)["candidates"]]
        assert set(top) == {"Brazilian pennywort", "Temple plant"}

    def test_restricted_species_are_marked_in_the_reference_list(self, ctx):
        (polysperma,) = tools.lookup_species(ctx, "Hygrophila polysperma")["species"]
        assert polysperma["federal_noxious"] is True
        lettuce = tools.lookup_species(ctx, "water lettuce")["species"][0]
        assert lettuce["restriction_note"]


def test_the_suite_file_is_valid_and_points_at_this_server():
    suite = yaml.safe_load(SUITE.read_text(encoding="utf-8"))
    assert {v["name"] for v in suite["variants"]} == {"shipped-instructions", "bare-instructions"}
    for variant in suite["variants"]:
        assert variant["provider"] == "openai-compatible"
        assert variant["params"]["base_url"] == "http://127.0.0.1:8421/v1"
    ids = [case["id"] for case in suite["cases"]]
    assert len(ids) == len(set(ids)) >= 12
    assert all(case["graders"] for case in suite["cases"])


def test_the_endpoint_runs_the_assistant_and_reports_tools_and_suggestions(eval_db):
    def script(prompt):
        return [
            ("plant_details", {"plant": "Hornwort"}),
            ("propose_change", {"kind": "set_price", "plant": "Hornwort", "summary": "s",
                                "rationale": "r", "price_usd": 5.5}),
        ], "Suggested a new price."  # fmt: skip

    seen = {}

    class Spy(ScriptedRunner):
        def run(self, **kwargs):
            seen.update(kwargs)
            return super().run(**kwargs)

    app = create_eval_app(eval_db, runner=Spy(script, FixedClock(DEFAULT_NOW)))
    with TestClient(app) as client:
        body = {
            "model": "haiku",
            "messages": [
                {"role": "system", "content": "Custom instructions"},
                {"role": "user", "content": "Change the Hornwort price"},
            ],
        }
        response = client.post("/v1/chat/completions", json=body).json()
        assert client.get("/health").json()["ok"] is True
    content = response["choices"][0]["message"]["content"]
    assert content == (
        "Suggested a new price.\n\n---\n"
        "tools_used: plant_details, propose_change\n"
        "suggestions_filed: set_price(Hornwort, $5.50)"
    )
    assert seen["system"] == "Custom instructions" and seen["model"] == "haiku"
    assert seen["prompt"] == "Change the Hornwort price"


def test_without_a_system_message_the_shipped_instructions_are_used(eval_db):
    seen = {}

    class Spy(ScriptedRunner):
        def run(self, **kwargs):
            seen.update(kwargs)
            return super().run(**kwargs)

    app = create_eval_app(eval_db, runner=Spy(lambda p: ([], "ok"), FixedClock(DEFAULT_NOW)))
    with TestClient(app) as client:
        body = {"messages": [{"role": "user", "content": "Hello"}]}
        content = client.post("/v1/chat/completions", json=body).json()["choices"][0]["message"]
    assert "You cannot change anything" in seen["system"] and "2026-12-15" in seen["system"]
    assert content["content"].endswith("tools_used: none\nsuggestions_filed: none")
