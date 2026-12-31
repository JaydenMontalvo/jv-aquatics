"""Builds the FastAPI application.

`create_app` wires the routers, the error mapping and (when the web app has been
built) static file serving. It opens no sockets: `jvaq serve` does that.
"""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from jvaq import __version__, db
from jvaq.access import COOKIE, AccessControl, is_home_network_address
from jvaq.api import access, assistant, etsy, imports, inventory, reporting, selling
from jvaq.assistant.runner import AgentRunner, ClaudeCodeRunner
from jvaq.clock import Clock
from jvaq.errors import AppError, Conflict, Invalid, NotFound
from jvaq.paths import WEB_DIST_DIR
from jvaq.services.imports import PreviewStore

ROUTERS = (
    inventory.router,
    selling.router,
    reporting.router,
    imports.router,
    assistant.router,
    etsy.router,
    access.router,
)

_STATUS = {NotFound: 404, Invalid: 400, Conflict: 409}

# The names this computer answers to. Requests addressed to anything else are refused.
LOCAL_HOSTNAMES = {"127.0.0.1", "localhost", "::1"}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# A device that has not been paired yet may still ask whether it is paired, and pair.
OPEN_TO_UNPAIRED = {"/api/access", "/api/access/pair"}
# Only the computer running the app may do these. Etsy sends the browser back to a
# localhost address, and un-pairing every device is the owner's call.
THIS_COMPUTER_ONLY = {"/api/etsy/connect", "/api/etsy/callback", "/api/access/forget"}


def _hostname(value: str) -> str:
    return (urlsplit(f"//{value}").hostname or "").lower()


def create_app(
    db_path: str | Path,
    web_dir: str | Path | None = None,
    *,
    clock: Clock | None = None,
    extra_routers: Sequence[APIRouter] = (),
    assistant_runner: AgentRunner | None = None,
    access_control: AccessControl | None = None,
) -> FastAPI:
    """The app for one database file.

    `web_dir` is the built web app to serve; by default `jvaq/web_dist` if present.
    `extra_routers` are added before the web app's catch-all route.
    `assistant_runner` replaces the model runner; tests pass a scripted one.
    `access_control` switches on phone access; by default only this computer is served.
    """
    app = FastAPI(title="JV Aquatics", version=__version__, docs_url="/api/docs", redoc_url=None)
    app.state.db_path = Path(db_path)
    app.state.clock = clock or Clock()
    app.state.preview_store = PreviewStore()
    app.state.assistant_runner = assistant_runner or ClaudeCodeRunner()
    app.state.access = access_control or AccessControl()

    conn = db.connect(app.state.db_path)
    try:
        db.init_schema(conn)
    finally:
        conn.close()

    _add_local_only_guard(app)
    _add_error_handlers(app)
    for router in (*ROUTERS, *extra_routers):
        app.include_router(router)

    web_dir = Path(web_dir) if web_dir is not None else WEB_DIST_DIR
    if web_dir.is_dir():
        _serve_web_app(app, web_dir.resolve())
    return app


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


def _add_local_only_guard(app: FastAPI) -> None:
    """Refuse requests that did not come from this app's own page on a device it trusts.

    Listening on 127.0.0.1 keeps other machines out, but not other web pages: any page
    open in the same browser can send requests to a local port. Two checks close that.

    Host must be a local name. A page on another site that has re-pointed its own domain
    at 127.0.0.1 (DNS rebinding) still sends its own domain in Host, so it is refused.

    A request that changes something must not carry a foreign Origin. Browsers attach
    Origin to cross-site POSTs, so a form or script on another site cannot approve a
    suggestion or start a sync. Requests with no Origin (curl, tests) are allowed.

    With phone access on, Host may also be this computer's literal home-network address,
    and a third check applies: a device other than this computer must be paired before
    it can reach anything under /api.
    """

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        control: AccessControl = request.app.state.access
        host = _hostname(request.headers.get("host", ""))
        by_address = control.phone_mode and is_home_network_address(host)
        if host not in LOCAL_HOSTNAMES and not by_address:
            return _error(403, "This app only answers on this computer")
        origin = request.headers.get("origin")
        if request.method not in SAFE_METHODS and origin is not None:
            origin_host = (urlsplit(origin).hostname or "").lower()
            # The app's own page has the same host as the request it sends.
            if origin_host not in LOCAL_HOSTNAMES and origin_host != host:
                return _error(403, "This request came from another site and was refused")

        path = request.url.path.rstrip("/") or "/"
        guarded = path == "/openapi.json" or path == "/api" or path.startswith("/api/")
        here = control.is_this_computer(request.client.host if request.client else None)
        if guarded and not here:
            if path in THIS_COMPUTER_ONLY:
                return _error(403, "Do this on the computer that runs the app")
            if path not in OPEN_TO_UNPAIRED and not _is_paired(request, control):
                return JSONResponse(
                    status_code=401,
                    content={"error": "This device is not paired yet", "pair": True},
                )
        return await call_next(request)


def _is_paired(request: Request, control: AccessControl) -> bool:
    token = request.cookies.get(COOKIE)
    if not token:
        return False
    conn = db.connect(request.app.state.db_path)
    try:
        return control.is_paired(conn, request.app.state.clock, token)
    finally:
        conn.close()


def _add_error_handlers(app: FastAPI) -> None:
    """Every error leaves as `{"error": string}` with a 4xx status, as the contract says."""

    @app.exception_handler(AppError)
    def app_error(request: Request, error: AppError) -> JSONResponse:
        return _error(_STATUS.get(type(error), 400), str(error))

    @app.exception_handler(RequestValidationError)
    def bad_request(request: Request, error: RequestValidationError) -> JSONResponse:
        parts = []
        for problem in error.errors():
            where = ".".join(str(item) for item in problem["loc"] if item != "body")
            parts.append(f"{where}: {problem['msg']}" if where else problem["msg"])
        return _error(400, "; ".join(parts) or "Invalid request")

    @app.exception_handler(StarletteHTTPException)
    def http_error(request: Request, error: StarletteHTTPException) -> JSONResponse:
        return _error(error.status_code, str(error.detail))

    @app.exception_handler(Exception)
    def unexpected(request: Request, error: Exception) -> JSONResponse:
        # Keep the promise that every error is JSON, without leaking internals.
        return _error(500, "Something went wrong on the app's side. Nothing was changed.")


def _serve_web_app(app: FastAPI, web_dir: Path) -> None:
    """Serve the built single-page app: real files as they are, anything else index.html."""

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise StarletteHTTPException(status_code=404, detail="Not found")
        # Decide from the text of the path alone, before asking the filesystem anything.
        # On Windows a path like //host/share or one holding a backslash or a drive
        # colon would make the lookup itself reach out to another machine.
        plain = bool(path) and not path.startswith("/") and "\\" not in path and ":" not in path
        if plain and ".." not in path.split("/"):
            target = (web_dir / path).resolve()
            if target.is_relative_to(web_dir) and target.is_file():
                return FileResponse(target)
        return FileResponse(web_dir / "index.html")
