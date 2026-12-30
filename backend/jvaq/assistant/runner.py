"""Runs one assistant turn.

The model is driven through the Claude Code command-line tool in non-interactive mode,
using whatever sign-in that tool already has on this computer, so no API key is stored
by this app. The CLI is given exactly one set of tools, the ones in `mcp_server.py`, and
none of its own (no file access, no shell, no web).

`AgentRunner` is the seam: tests and the evaluation suite use `ScriptedRunner`.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from jvaq.assistant import tools
from jvaq.assistant.mcp_server import CONVERSATION_ENV_VAR, NOW_ENV_VAR, SERVER_NAME
from jvaq.paths import DB_ENV_VAR

TIMEOUT_SECONDS = 240
OUTPUT_PREVIEW_CHARS = 2000
TOOL_PREFIX = f"mcp__{SERVER_NAME}__"


class AssistantUnavailable(RuntimeError):
    """The assistant cannot run on this computer right now. The message says why."""


@dataclass
class AgentReply:
    text: str
    trace: list[dict] = field(default_factory=list)
    error: str | None = None


class AgentRunner(Protocol):
    def availability(self) -> str | None:
        """None when ready, otherwise the reason it cannot run."""

    def run(
        self, *, system: str, prompt: str, model: str, db_path: Path, conversation_id: int
    ) -> AgentReply: ...


def parse_stream(lines, clock=None) -> AgentReply:
    """Turn the CLI's stream of JSON events into the reply text and the tool trace.

    `clock` is only useful when the lines are read as they arrive; given one, each tool
    call gets a duration. Reading a finished run's output, durations stay None.
    """
    trace: list[dict] = []
    open_calls: dict[str, tuple[dict, float]] = {}
    text_parts: list[str] = []
    final: str | None = None
    error: str | None = None

    for line in lines:
        line = line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        kind = event.get("type")
        if kind == "assistant":
            for block in event.get("message", {}).get("content") or []:
                if block.get("type") == "text":
                    text_parts.append(block.get("text", ""))
                elif block.get("type") == "tool_use":
                    call = {
                        "tool": str(block.get("name", "")).removeprefix(TOOL_PREFIX),
                        "input": block.get("input") or {},
                        "output_preview": "",
                        "is_error": False,
                        "duration_ms": None,
                    }
                    trace.append(call)
                    open_calls[block.get("id", "")] = (call, clock() if clock else 0.0)
        elif kind == "user":
            content = event.get("message", {}).get("content")
            for block in content if isinstance(content, list) else []:
                if block.get("type") != "tool_result":
                    continue
                call, started = open_calls.pop(block.get("tool_use_id", ""), (None, 0.0))
                if call is None:
                    continue
                call["output_preview"] = _result_text(block.get("content"))[:OUTPUT_PREVIEW_CHARS]
                call["is_error"] = (
                    bool(block.get("is_error")) or '"error"' in call["output_preview"][:40]
                )
                if clock:
                    call["duration_ms"] = round((clock() - started) * 1000)
        elif kind == "result":
            if event.get("is_error"):
                error = str(event.get("result") or event.get("subtype") or "the model run failed")
            else:
                final = event.get("result")

    text = final if final is not None else "".join(text_parts[-1:])
    if error is None and not (text or "").strip():
        error = "the assistant returned no answer"
    return AgentReply(text=(text or "").strip(), trace=trace, error=error)


def _result_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(b.get("text", "") for b in content if isinstance(b, dict))
    return ""


def build_command(executable: str, model: str, config_path: Path, system_path: Path) -> list[str]:
    """The exact command that runs one turn.

    Three things here are what limit the model to this app's tools:
      --tools ""            switches off every built-in tool (files, shell, web)
      --strict-mcp-config   ignores any other tool servers configured on this computer
      --allowedTools        names this app's tools, and only those
    """
    allowed = [f"{TOOL_PREFIX}{tool.__name__}" for tool in tools.ALL_TOOLS]
    return [
        executable, "--print",
        "--model", model,
        "--output-format", "stream-json", "--verbose",
        "--tools", "",
        "--strict-mcp-config", "--mcp-config", str(config_path),
        "--no-session-persistence",
        "--system-prompt-file", str(system_path),
        "--allowedTools", *allowed,
    ]  # fmt: skip


class ClaudeCodeRunner:
    def __init__(self, executable: str | None = None, fixed_now: str | None = None) -> None:
        self._executable = executable
        # Only the evaluation server sets this, so its tools see a calendar that stands still.
        self._fixed_now = fixed_now

    def _resolve(self) -> str | None:
        return self._executable or shutil.which("claude")

    def availability(self) -> str | None:
        if self._resolve() is None:
            return (
                "The assistant needs the Claude Code command-line tool, installed and "
                "signed in on this computer. See the README."
            )
        return None

    def run(
        self, *, system: str, prompt: str, model: str, db_path: Path, conversation_id: int
    ) -> AgentReply:
        executable = self._resolve()
        if executable is None:
            raise AssistantUnavailable(self.availability())
        with tempfile.TemporaryDirectory(prefix="jvaq-", ignore_cleanup_errors=True) as workdir:
            config_path = Path(workdir) / "mcp.json"
            system_path = Path(workdir) / "system.txt"
            config = {
                "mcpServers": {
                    SERVER_NAME: {
                        "command": sys.executable,
                        "args": ["-m", "jvaq.assistant.mcp_server"],
                        "env": {
                            DB_ENV_VAR: str(Path(db_path).resolve()),
                            CONVERSATION_ENV_VAR: str(conversation_id),
                        },
                    }
                }
            }
            if self._fixed_now:
                config["mcpServers"][SERVER_NAME]["env"][NOW_ENV_VAR] = self._fixed_now
            config_path.write_text(json.dumps(config), encoding="utf-8")
            system_path.write_text(system, encoding="utf-8")
            command = build_command(executable, model, config_path, system_path)
            try:
                completed = subprocess.run(
                    command,
                    input=prompt.encode("utf-8"),
                    capture_output=True,
                    timeout=TIMEOUT_SECONDS,
                    cwd=workdir,  # a scratch folder: no project files or settings to pick up
                    env={**os.environ, "PYTHONUTF8": "1"},
                    check=False,
                )
            except subprocess.TimeoutExpired:
                return AgentReply("", error=f"The assistant took longer than {TIMEOUT_SECONDS}s.")
            except OSError as exc:
                raise AssistantUnavailable(f"Could not start the assistant: {exc}") from exc
        reply = parse_stream(completed.stdout.decode("utf-8", "replace").splitlines())
        if reply.error and completed.returncode != 0 and not reply.trace and not reply.text:
            detail = completed.stderr.decode("utf-8", "replace").strip()[:300]
            reply.error = f"The assistant could not run: {detail or reply.error}"
        return reply


class ScriptedRunner:
    """A stand-in model for tests: calls the tools it is told to, then answers.

    `script(prompt)` returns (tool calls, answer), where tool calls is a list of
    (tool name, arguments). The tools are the real ones, run against the real database.
    """

    def __init__(self, script, clock) -> None:
        self._script = script
        self._clock = clock

    def availability(self) -> str | None:
        return None

    def run(
        self, *, system: str, prompt: str, model: str, db_path: Path, conversation_id: int
    ) -> AgentReply:
        ctx = tools.ToolContext(Path(db_path), self._clock, conversation_id)
        calls, answer = self._script(prompt)
        trace = []
        for name, arguments in calls:
            output = tools.call(ctx, name, arguments)
            trace.append(
                {
                    "tool": name,
                    "input": arguments,
                    "output_preview": json.dumps(output)[:OUTPUT_PREVIEW_CHARS],
                    "is_error": "error" in output,
                    "duration_ms": None,
                }
            )
        return AgentReply(text=answer, trace=trace)
