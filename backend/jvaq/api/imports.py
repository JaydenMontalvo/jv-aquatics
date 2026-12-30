"""File imports: templates, preview, commit and history."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Response, UploadFile

from jvaq.api import schemas
from jvaq.api.deps import AppClock, Conn, Previews
from jvaq.errors import Invalid
from jvaq.services import imports
from jvaq.services.imports import templates
from jvaq.services.imports.parsing import MAX_FILE_BYTES

router = APIRouter(prefix="/api/imports")


@router.get("/templates/{kind}.csv")
def template(kind: str) -> Response:
    return Response(
        content=templates.template_csv(kind),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{kind}-template.csv"'},
    )


@router.post("/preview")
def preview(
    kind: Annotated[str, Form()],
    file: Annotated[UploadFile, File()],
    conn: Conn,
    clock: AppClock,
    store: Previews,
) -> dict:
    # Read one byte past the limit so an oversized file is refused, not truncated.
    data = file.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise Invalid("The file is larger than 10 MB")
    return imports.preview(conn, clock, store, kind, file.filename, data)


@router.post("/commit")
def commit(body: schemas.ImportCommit, conn: Conn, clock: AppClock, store: Previews) -> dict:
    return imports.commit(conn, clock, store, body.token)


@router.get("")
def list_imports(conn: Conn) -> list[dict]:
    return imports.list_imports(conn)
