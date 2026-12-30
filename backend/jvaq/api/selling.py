"""Sales, customers and expenses."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, Response

from jvaq.api import schemas
from jvaq.api.deps import AppClock, Conn
from jvaq.services import customers, expenses, sales

router = APIRouter(prefix="/api")

DateFrom = Annotated[str | None, Query(alias="from")]
DateTo = Annotated[str | None, Query(alias="to")]


@router.get("/sales")
def list_sales(
    conn: Conn,
    date_from: DateFrom = None,
    date_to: DateTo = None,
    channel: str | None = None,
    plant_id: int | None = None,
    unmatched: bool = False,
    limit: int = 200,
    offset: int = 0,
) -> dict:
    return sales.list_sales(
        conn,
        date_from=date_from,
        date_to=date_to,
        channel=channel,
        plant_id=plant_id,
        unmatched=unmatched,
        limit=limit,
        offset=offset,
    )


@router.post("/sales", status_code=201)
def create_sale(body: schemas.SaleCreate, conn: Conn, clock: AppClock) -> dict:
    return sales.create_manual_sale(conn, clock, **body.model_dump())


@router.delete("/sales/{sale_id}", status_code=204)
def delete_sale(sale_id: int, conn: Conn, clock: AppClock) -> Response:
    sales.delete_sale(conn, clock, sale_id)
    return Response(status_code=204)


@router.post("/sales/{sale_id}/match")
def match_sale(sale_id: int, body: schemas.SaleMatch, conn: Conn, clock: AppClock) -> dict:
    return sales.match_sale(conn, clock, sale_id, **body.model_dump())


@router.get("/customers")
def list_customers(conn: Conn) -> list[dict]:
    return customers.list_customers(conn)


@router.post("/customers", status_code=201)
def create_customer(body: schemas.CustomerCreate, conn: Conn, clock: AppClock) -> dict:
    return customers.create_customer(conn, clock, **body.model_dump())


@router.patch("/customers/{customer_id}")
def update_customer(customer_id: int, body: schemas.CustomerPatch, conn: Conn) -> dict:
    return customers.update_customer(conn, customer_id, body.changes())


@router.get("/expenses")
def list_expenses(conn: Conn, date_from: DateFrom = None, date_to: DateTo = None) -> list[dict]:
    return expenses.list_expenses(conn, date_from, date_to)


@router.post("/expenses", status_code=201)
def create_expense(body: schemas.ExpenseCreate, conn: Conn, clock: AppClock) -> dict:
    return expenses.create_expense(conn, clock, **body.model_dump())


@router.delete("/expenses/{expense_id}", status_code=204)
def delete_expense(expense_id: int, conn: Conn) -> Response:
    expenses.delete_expense(conn, expense_id)
    return Response(status_code=204)
