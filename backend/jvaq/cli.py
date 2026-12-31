"""Command line: `jvaq init`, `jvaq serve`, `jvaq demo`."""

from __future__ import annotations

import argparse
import sqlite3
import sys
from collections.abc import Sequence
from pathlib import Path

from jvaq import db, demo
from jvaq.clock import Clock
from jvaq.errors import AppError
from jvaq.paths import CATALOG_CSV, default_db_path
from jvaq.services import catalog

DEFAULT_PORT = 8420
# Loopback unless --phone is given: the database holds business records.
HOST = "127.0.0.1"
EVERY_ADDRESS = "0.0.0.0"


def prepare_database(path: Path) -> sqlite3.Connection:
    """Open the database, create missing tables and refresh the species catalog."""
    conn = db.connect(path)
    db.init_schema(conn)
    loaded = catalog.load_catalog(conn, CATALOG_CSV)
    print(f"Database: {path} ({loaded} catalog species loaded)")
    return conn


def _serve(args: argparse.Namespace) -> None:
    import uvicorn

    from jvaq.access import AccessControl, home_network_addresses
    from jvaq.api.app import create_app

    prepare_database(args.db).close()
    control = AccessControl(
        phone_mode=args.phone,
        port=args.port,
        addresses=home_network_addresses() if args.phone else [],
    )
    print(f"JV Aquatics is running at http://{HOST}:{args.port} (Ctrl+C to stop)")
    if args.phone:
        print()
        if control.phone_url:
            print(f"  On your phone (same Wi-Fi), open:  {control.phone_url}")
            for other in control.addresses[1:]:
                print(f"  If that does not load, try:        http://{other}:{args.port}")
        else:
            print("  Could not work out this computer's Wi-Fi address. Run ipconfig, then")
            print(f"  open http://<IPv4 Address>:{args.port} on your phone.")
        print(f"  PIN for a new phone:               {control.pin}")
        print()
        print("  If Windows asks, allow access on Private networks only.")
    uvicorn.run(
        create_app(args.db, access_control=control),
        host=EVERY_ADDRESS if args.phone else HOST,
        port=args.port,
        log_level="warning",
    )


def _init(args: argparse.Namespace) -> None:
    prepare_database(args.db).close()


def _demo(args: argparse.Namespace) -> None:
    conn = prepare_database(args.db)
    try:
        counts = demo.build(conn, Clock(), force=args.force)
    finally:
        conn.close()
    print("Demo data created: " + ", ".join(f"{count} {name}" for name, count in counts.items()))


def _eval_server(args: argparse.Namespace) -> None:
    import uvicorn

    from jvaq import evalserver

    args.db.parent.mkdir(parents=True, exist_ok=True)
    evalserver.build_eval_database(args.db, args.now)
    print(f"Evaluation shop built as of {args.now} in {args.db}")
    print(f"Assistant endpoint: http://127.0.0.1:{args.port}/v1/chat/completions")
    uvicorn.run(
        evalserver.create_eval_app(args.db, args.now),
        host="127.0.0.1",
        port=args.port,
        log_level="warning",
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="jvaq", description="JV Aquatics shop helper")
    commands = parser.add_subparsers(dest="command", required=True)

    def add_db_option(command: argparse.ArgumentParser) -> None:
        command.add_argument(
            "--db",
            type=Path,
            default=default_db_path(),
            help="database file (default: JVAQ_DB, or data/local/jvaq.db in the repo)",
        )

    serve = commands.add_parser("serve", help="run the app on this computer")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT)
    serve.add_argument(
        "--phone",
        action="store_true",
        help="also answer on the home network, to devices paired with the start-up PIN",
    )
    add_db_option(serve)
    serve.set_defaults(run=_serve)

    init = commands.add_parser("init", help="create the database and load the species catalog")
    add_db_option(init)
    init.set_defaults(run=_init)

    demo_command = commands.add_parser("demo", help="fill an empty database with made-up data")
    add_db_option(demo_command)
    demo_command.add_argument(
        "--force", action="store_true", help="delete the data already in the database first"
    )
    demo_command.set_defaults(run=_demo)

    eval_command = commands.add_parser(
        "eval-server", help="serve the assistant over a frozen demo shop, for evaluation"
    )
    eval_command.add_argument("--port", type=int, default=8421)
    eval_command.add_argument("--now", default="2026-12-15T15:00:00Z")
    eval_command.add_argument(
        "--db", type=Path, default=default_db_path().with_name("eval.db"), help="scratch database"
    )
    eval_command.set_defaults(run=_eval_server)

    args = parser.parse_args(argv)
    try:
        args.run(args)
    except AppError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
