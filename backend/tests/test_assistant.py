"""The assistant: what its tools can see, what it can ask for, and what approval does."""

from __future__ import annotations

import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from jvaq.api.app import create_app
from jvaq.assistant import prompt, proposals, service, tools
from jvaq.assistant.mcp_server import bind, build_server
from jvaq.assistant.runner import AgentReply, ScriptedRunner, parse_stream
from jvaq.errors import Conflict, Invalid, NotFound
from jvaq.services import plants, sales, settings
from tests.helpers import assert_stock_invariant, make_plant, stock_of


@pytest.fixture
def shop(conn, clock):
    """Rotala with one in-person sale and one Etsy sale."""
    rotala = make_plant(conn, clock, "Rotala", 100)
    sales.create_manual_sale(conn, clock, plant_id=rotala["id"], quantity=2)
    sales.record_imported_sale(
        conn, clock, channel="etsy", source="etsy_csv", quantity=4, unit_price_cents=700,
        sold_at="2026-06-10T12:00:00Z", plant_id=rotala["id"], units_per_bundle=5,
        external_line_id="9001-1",
    )  # fmt: skip
    return rotala


@pytest.fixture
def ctx(db_path, clock, conn):
    return tools.ToolContext(db_path, clock, conversation_id=None)


class TestReadOnly:
    def test_reading_tools_cannot_write_to_the_database(self, db_path, shop):
        conn = tools.open_read_connection(db_path, sees_etsy=True)
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            conn.execute("UPDATE plants SET stock_units = 0")
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            conn.execute("DELETE FROM sales")
        conn.close()

    def test_no_reading_tool_changes_any_table(self, ctx, conn, shop):
        before = conn.execute("SELECT total_changes()").fetchone()[0]
        snapshot = {
            table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in ("plants", "sales", "stock_movements", "proposals", "settings")
        }
        for tool in tools.READ_TOOLS:
            arguments = {"plant_details": {"plant": "Rotala"}, "lookup_species": {"search": "moss"}}
            assert "error" not in tool(ctx, **arguments.get(tool.__name__, {}))
        after = {
            table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in snapshot
        }
        assert after == snapshot
        assert conn.execute("SELECT total_changes()").fetchone()[0] == before


class TestEtsyVisibility:
    def test_etsy_sales_are_hidden_by_default_and_the_result_says_so(self, ctx, shop):
        overview = tools.shop_overview(ctx)
        assert [c["channel"] for c in overview["by_channel"]] == ["in person"]
        assert overview["bundles"] == 2
        assert "Etsy" in overview["visibility_note"]
        by_channel = tools.sales_breakdown(ctx, group_by="channel")
        assert [row["channel"] for row in by_channel["rows"]] == ["in person"]
        assert tools.plant_details(ctx, "Rotala")["sales_90d"]["bundles"] == 2

    def test_stock_levels_stay_complete_when_etsy_sales_are_hidden(self, ctx, shop):
        # 100 - 2*5 in person - 4*5 on Etsy: the count is the shop's own, so it is not hidden.
        assert tools.plant_details(ctx, "Rotala")["stock_units"] == 70

    def test_turning_the_setting_on_shows_etsy_sales_and_drops_the_note(self, ctx, conn, shop):
        settings.update_settings(conn, {"assistant_can_see_etsy_records": True})
        overview = tools.shop_overview(ctx)
        assert sorted(c["channel"] for c in overview["by_channel"]) == ["Etsy", "in person"]
        assert overview["bundles"] == 6 and "visibility_note" not in overview

    def test_the_hidden_view_filters_any_query_not_just_known_ones(self, db_path, shop):
        conn = tools.open_read_connection(db_path, sees_etsy=False)
        assert conn.execute("SELECT COUNT(*) FROM sales").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM sales WHERE channel = 'etsy'").fetchone()[0] == 0
        conn.close()


class TestToolResults:
    def test_money_is_given_in_dollars_never_cents(self, ctx, shop):
        text = json.dumps([tool(ctx) for tool in (tools.shop_overview, tools.find_plants)])
        assert "_cents" not in text
        assert tools.find_plants(ctx)["plants"][0]["price_usd"] == 6.5
        assert tools.dollars({"a_cents": 1999, "b": [{"c_cents": None}]}) == {
            "a_usd": 19.99, "b": [{"c_usd": None}],
        }  # fmt: skip

    def test_a_plant_is_found_by_exact_name_or_a_unique_part_of_it(self, ctx, conn, clock, shop):
        make_plant(conn, clock, "Rotala Macrandra", 10)
        assert tools.plant_details(ctx, "rotala")["name"] == "Rotala"
        assert tools.plant_details(ctx, "macrandra")["name"] == "Rotala Macrandra"
        with pytest.raises(Invalid, match="matches several plants: Rotala, Rotala Macrandra"):
            tools.plant_details(ctx, "ota")
        with pytest.raises(Invalid, match="No plant called 'Anubias'"):
            tools.plant_details(ctx, "Anubias")

    def test_problems_come_back_as_results_the_model_can_read(self, ctx, shop):
        assert "No plant called" in tools.call(ctx, "plant_details", {"plant": "nope"})["error"]
        assert "days must be" in tools.call(ctx, "shop_overview", {"days": 0})["error"]
        assert "Wrong arguments" in tools.call(ctx, "shop_overview", {"weeks": 3})["error"]
        assert tools.call(ctx, "drop_tables", {}) == {"error": "Unknown tool drop_tables"}


class TestProposals:
    def test_proposing_changes_nothing_until_it_is_approved(self, ctx, conn, clock, shop):
        result = tools.propose_change(
            ctx, "adjust_stock", "Rotala", "Remove 10 stems lost to melt", "Count was 60, not 70",
            delta_units=-10, reason="loss",
        )  # fmt: skip
        assert result["filed"] is True
        assert stock_of(conn, shop["id"]) == 70
        approved = proposals.approve(conn, clock, result["suggestion_id"])
        assert approved["status"] == "approved" and "60 stems" in approved["result"]
        assert stock_of(conn, shop["id"]) == 60
        assert_stock_invariant(conn)

    def test_each_kind_applies_through_the_normal_rules(self, ctx, conn, clock, shop):
        def approve(kind, **fields):
            filed = tools.propose_change(ctx, kind, "Rotala", "s", "r", **fields)
            return proposals.approve(conn, clock, filed["suggestion_id"])

        assert approve("set_price", price_usd=7.25)["status"] == "approved"
        assert plants.get_plant(conn, shop["id"])["price_cents"] == 725
        approve("set_low_stock", low_stock_bundles=6)
        assert plants.get_plant(conn, shop["id"])["low_stock_bundles"] == 6
        approve("start_propagation", expected_units=40, expected_ready_on="2026-07-20")
        batch = conn.execute("SELECT * FROM propagation_batches").fetchone()
        assert (batch["expected_units"], batch["status"]) == (40, "growing")
        assert stock_of(conn, shop["id"]) == 70  # a new batch adds nothing until harvested
        approve("add_plant_note", note="Melts when shipped cold")
        assert "Melts when shipped cold" in plants.get_plant(conn, shop["id"])["notes"]
        assert_stock_invariant(conn)

    def test_a_change_the_rules_refuse_fails_at_approval_and_changes_nothing(
        self, ctx, conn, clock, shop
    ):
        filed = tools.propose_change(
            ctx, "adjust_stock", "Rotala", "s", "r", delta_units=-500, reason="loss"
        )
        result = proposals.approve(conn, clock, filed["suggestion_id"])
        assert result["status"] == "failed" and result["result"]
        assert stock_of(conn, shop["id"]) == 70
        assert_stock_invariant(conn)

    def test_a_decided_suggestion_cannot_be_decided_again(self, ctx, conn, clock, shop):
        filed = tools.propose_change(ctx, "set_price", "Rotala", "s", "r", price_usd=8)
        proposals.reject(conn, clock, filed["suggestion_id"], "Too high")
        assert plants.get_plant(conn, shop["id"])["price_cents"] == 650
        with pytest.raises(Conflict, match="already rejected"):
            proposals.approve(conn, clock, filed["suggestion_id"])
        with pytest.raises(NotFound):
            proposals.approve(conn, clock, 999)

    @pytest.mark.parametrize(
        ("kind", "fields", "message"),
        [
            ("delete_plant", {}, "kind must be one of"),
            ("adjust_stock", {"delta_units": 0, "reason": "loss"}, "cannot be zero"),
            ("adjust_stock", {"delta_units": 5, "reason": "opening"}, "reason must be one of"),
            ("adjust_stock", {"delta_units": 5, "reason": "sale"}, "reason must be one of"),
            ("set_price", {"price_usd": -1}, "at least 0"),
            ("set_price", {}, "price_cents must be a whole number"),
            ("start_propagation", {"expected_units": 0}, "at least 1"),
            ("add_plant_note", {}, "note is required"),
        ],
    )
    def test_invalid_suggestions_are_refused_when_filed(self, ctx, shop, kind, fields, message):
        with pytest.raises(Invalid, match=message):
            tools.propose_change(ctx, kind, "Rotala", "s", "r", **fields)

    def test_a_suggestion_needs_a_summary_and_a_reason(self, ctx, shop):
        with pytest.raises(Invalid, match="rationale is required"):
            tools.propose_change(ctx, "set_price", "Rotala", "Raise price", " ", price_usd=8)


class TestMcpServer:
    def test_every_tool_is_served_without_its_internal_context_argument(self, ctx):
        import asyncio

        served = asyncio.run(build_server(ctx).list_tools())
        assert [tool.name for tool in served] == [tool.__name__ for tool in tools.ALL_TOOLS]
        for tool in served:
            assert "ctx" not in tool.input_schema.get("properties", {})
            assert tool.description
        propose = next(tool for tool in served if tool.name == "propose_change")
        assert propose.input_schema["required"] == ["kind", "plant", "summary", "rationale"]

    def test_a_bound_tool_returns_errors_instead_of_raising(self, ctx, shop):
        assert "No plant called" in bind(tools.plant_details, ctx)("nope")["error"]


EVENTS = [
    {"type": "system", "subtype": "init"},
    {"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": "t1", "name": "mcp__jvaq__stock_report", "input": {"days": 30}},
    ]}},
    {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "t1", "content": [{"type": "text", "text": "{}"}]},
    ]}},
    {"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": "t2", "name": "mcp__jvaq__plant_details",
         "input": {"plant": "x"}},
    ]}},
    {"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": "t2", "is_error": True, "content": "boom"},
    ]}},
    {"type": "assistant", "message": {"content": [{"type": "text", "text": "Draft answer"}]}},
    {"type": "result", "subtype": "success", "is_error": False, "result": "Final answer"},
]  # fmt: skip


class TestParseStream:
    def test_reply_text_and_tool_trace_are_recovered_from_the_event_stream(self):
        reply = parse_stream(["", "not json", *(json.dumps(event) for event in EVENTS)])
        assert reply.text == "Final answer" and reply.error is None
        assert [(c["tool"], c["input"], c["is_error"]) for c in reply.trace] == [
            ("stock_report", {"days": 30}, False),
            ("plant_details", {"plant": "x"}, True),
        ]
        assert reply.trace[1]["output_preview"] == "boom"
        assert reply.trace[0]["duration_ms"] is None

    def test_durations_are_measured_when_a_clock_is_supplied(self):
        ticks = iter([1.0, 1.25, 2.0, 2.5])
        reply = parse_stream([json.dumps(e) for e in EVENTS], clock=lambda: next(ticks))
        assert [c["duration_ms"] for c in reply.trace] == [250, 500]

    def test_a_failed_run_or_an_empty_one_is_an_error(self):
        failed = {"type": "result", "is_error": True, "result": "usage limit reached"}
        assert parse_stream([json.dumps(failed)]).error == "usage limit reached"
        assert parse_stream([]).error == "the assistant returned no answer"


def test_the_prompt_carries_recent_turns_and_the_rules_that_matter():
    system = prompt.system_prompt("JV Aquatics", "2026-06-15")
    assert "Today is 2026-06-15" in system and "JV Aquatics" in system
    assert "You cannot change anything" in system and "propose_change" in system
    assert "must come from a tool result" in system
    history = [{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello"}]
    text = prompt.transcript(history, "What sells best?")
    assert "Owner: Hi" in text and "You: Hello" in text and text.endswith("What sells best?")
    assert prompt.transcript([], "Only this") == "Only this"


@pytest.fixture
def scripted(db_path, conn, clock, tmp_path, shop):
    """An API client whose assistant calls the real tools from a fixed script."""

    def script(text):
        if "price" in text:
            calls = [
                ("plant_details", {"plant": "Rotala"}),
                ("propose_change", {
                    "kind": "set_price", "plant": "Rotala", "summary": "Raise Rotala to $7.50",
                    "rationale": "It sells steadily at $6.50", "price_usd": 7.5,
                }),
            ]  # fmt: skip
            return calls, "I have suggested raising Rotala to $7.50. Nothing has changed yet."
        return [("stock_report", {})], "Rotala has 14 bundles left."

    app = create_app(
        db_path, web_dir=tmp_path / "none", clock=clock,
        assistant_runner=ScriptedRunner(script, clock),
    )  # fmt: skip
    with TestClient(app) as client:
        yield client


class TestAssistantApi:
    def test_a_conversation_records_both_turns_and_how_the_answer_was_reached(self, scripted):
        conversation = scripted.post("/api/assistant/conversations").json()
        sent = scripted.post(
            f"/api/assistant/conversations/{conversation['id']}/messages",
            json={"content": "What am I running low on?"},
        ).json()
        assert sent["user"]["role"] == "user" and sent["user"]["trace"] is None
        answer = sent["assistant"]
        assert answer["content"] == "Rotala has 14 bundles left." and answer["error"] is None
        assert [call["tool"] for call in answer["trace"]] == ["stock_report"]
        assert '"plants"' in answer["trace"][0]["output_preview"]

        stored = scripted.get(f"/api/assistant/conversations/{conversation['id']}").json()
        assert [m["role"] for m in stored["messages"]] == ["user", "assistant"]
        assert stored["conversation"]["title"] == "What am I running low on?"
        assert scripted.get("/api/assistant/conversations").json()[0]["message_count"] == 2

    def test_a_filed_suggestion_is_attached_to_the_reply_and_applied_only_on_approval(
        self, scripted, conn, shop
    ):
        conversation = scripted.post("/api/assistant/conversations", json={"title": "Pricing"})
        conversation_id = conversation.json()["id"]
        answer = scripted.post(
            f"/api/assistant/conversations/{conversation_id}/messages",
            json={"content": "Should I change the price of Rotala?"},
        ).json()["assistant"]
        (proposal,) = answer["proposals"]
        assert proposal["status"] == "pending" and proposal["message_id"] == answer["id"]
        assert proposal["payload"] == {"plant_id": shop["id"], "price_cents": 750}
        assert plants.get_plant(conn, shop["id"])["price_cents"] == 650
        assert scripted.get("/api/dashboard").json()["pending_proposals"] == 1

        approved = scripted.post(f"/api/proposals/{proposal['id']}/approve").json()
        assert approved["status"] == "approved"
        assert plants.get_plant(conn, shop["id"])["price_cents"] == 750
        assert scripted.get("/api/proposals?status=pending").json() == []
        assert scripted.post(f"/api/proposals/{proposal['id']}/reject").status_code == 409

    def test_status_reports_the_model_and_whether_the_assistant_can_run(self, scripted):
        assert scripted.get("/api/assistant/status").json() == {
            "available": True, "reason": None, "model": "sonnet",
        }  # fmt: skip

    def test_bad_requests_are_refused_plainly(self, scripted):
        assert (
            scripted.post(
                "/api/assistant/conversations/99/messages", json={"content": "x"}
            ).status_code
            == 404
        )
        created = scripted.post("/api/assistant/conversations").json()
        url = f"/api/assistant/conversations/{created['id']}/messages"
        assert scripted.post(url, json={"content": "   "}).json() == {
            "error": "Type a message first"
        }
        assert scripted.delete(f"/api/assistant/conversations/{created['id']}").status_code == 204
        assert scripted.get(f"/api/assistant/conversations/{created['id']}").status_code == 404


def test_a_runner_failure_is_stored_as_an_error_not_lost(conn, clock, db_path, shop):
    class Broken:
        def availability(self):
            return None

        def run(self, **kwargs):
            return AgentReply("", error="The assistant took longer than 240s.")

    conversation = service.create_conversation(conn, clock)
    reply = service.send_message(conn, clock, Broken(), db_path, conversation["id"], "Hello")
    assert reply["assistant"]["error"] == "The assistant took longer than 240s."
    assert reply["assistant"]["content"] == "I could not answer that just now."
