"""Serves the assistant's tools over the Model Context Protocol (stdio).

The model runner starts this as a child process and tells it which database and which
conversation it is working for through environment variables:

    JVAQ_DB               path to the SQLite database
    JVAQ_CONVERSATION_ID  the conversation a filed suggestion belongs to (optional)
    JVAQ_NOW              a fixed 'now' as an ISO timestamp (optional; used by the
                          evaluation suite so answers do not drift with the calendar)

Run by hand to try the tools in any MCP client:  python -m jvaq.assistant.mcp_server
"""

from __future__ import annotations

import inspect
import os
from collections.abc import Callable
from pathlib import Path

from mcp.server.mcpserver import MCPServer

from jvaq.assistant import tools
from jvaq.clock import Clock, FixedClock
from jvaq.errors import AppError
from jvaq.paths import DB_ENV_VAR, default_db_path

SERVER_NAME = "jvaq"
CONVERSATION_ENV_VAR = "JVAQ_CONVERSATION_ID"
NOW_ENV_VAR = "JVAQ_NOW"


def bind(tool: Callable, ctx: tools.ToolContext) -> Callable:
    """The tool without its context parameter, so the protocol only sees real arguments."""
    signature = inspect.signature(tool)
    public = [p for name, p in signature.parameters.items() if name != "ctx"]

    def bound(*args, **kwargs):
        try:
            return tool(ctx, *args, **kwargs)
        except AppError as error:
            # Returned, not raised: the model can read the message and correct itself.
            return {"error": str(error)}

    bound.__name__ = tool.__name__
    bound.__doc__ = tool.__doc__
    bound.__signature__ = signature.replace(parameters=public)
    bound.__annotations__ = {k: v for k, v in tool.__annotations__.items() if k != "ctx"}
    return bound


def build_server(ctx: tools.ToolContext) -> MCPServer:
    server = MCPServer(
        SERVER_NAME,
        instructions=(
            "Tools over one aquarium-plant shop's own records. All tools only read, "
            "except propose_change, which files a suggestion for the owner to approve."
        ),
    )
    for tool in tools.ALL_TOOLS:
        server.tool(description=inspect.cleandoc(tool.__doc__ or ""))(bind(tool, ctx))
    return server


def context_from_environment() -> tools.ToolContext:
    conversation = os.environ.get(CONVERSATION_ENV_VAR)
    db_path = Path(os.environ[DB_ENV_VAR]) if os.environ.get(DB_ENV_VAR) else default_db_path()
    return tools.ToolContext(
        db_path=db_path,
        clock=FixedClock(os.environ[NOW_ENV_VAR]) if os.environ.get(NOW_ENV_VAR) else Clock(),
        conversation_id=int(conversation) if conversation else None,
    )


def main() -> None:
    build_server(context_from_environment()).run("stdio")


if __name__ == "__main__":
    main()
