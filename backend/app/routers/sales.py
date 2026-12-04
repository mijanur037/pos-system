from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..csv_export import csv_response
from ..deps import DB, CurrentUser, ManagerUser
from ..models import PaymentMethod, Sale, SaleStatus
from ..schemas import RefundIn, SaleCreate, SaleOut
from ..services import create_sale, load_sale, refund_sale

router = APIRouter(prefix="/api/sales", tags=["sales"])


def _query(start, end, status, payment_method, user_id, q):
    stmt = (
        select(Sale)
        .options(
            selectinload(Sale.items),
            selectinload(Sale.cashier),
            selectinload(Sale.refunded_by),
            selectinload(Sale.customer),
        )
        .order_by(Sale.created_at.desc(), Sale.id.desc())
    )
    if start:
        stmt = stmt.where(Sale.created_at >= datetime.combine(start, time.min))
    if end:
        stmt = stmt.where(Sale.created_at < datetime.combine(end + timedelta(days=1), time.min))
    if status:
        stmt = stmt.where(Sale.status == status)
    if payment_method:
        stmt = stmt.where(Sale.payment_method == payment_method)
    if user_id:
        stmt = stmt.where(Sale.user_id == user_id)
    if q:
        stmt = stmt.where(Sale.invoice_no.ilike(f"%{q}%"))
    return stmt


@router.post("", response_model=SaleOut, status_code=201)
def checkout(data: SaleCreate, db: DB, user: CurrentUser):
    return create_sale(db, data, user)


@router.get("", response_model=list[SaleOut])
def list_sales(
    db: DB,
    _: CurrentUser,
    start: date | None = None,
    end: date | None = None,
    status: SaleStatus | None = None,
    payment_method: PaymentMethod | None = None,
    user_id: int | None = None,
    q: str | None = None,
    limit: int = Query(200, le=1000),
    offset: int = 0,
):
    stmt = _query(start, end, status, payment_method, user_id, q)
    return db.scalars(stmt.limit(limit).offset(offset)).all()


@router.get("/export.csv")
def export_sales(
    db: DB,
    _: ManagerUser,
    start: date | None = None,
    end: date | None = None,
    status: SaleStatus | None = None,
    payment_method: PaymentMethod | None = None,
):
    sales = db.scalars(_query(start, end, status, payment_method, None, None)).all()
    return csv_response(
        f"sales-{start or 'all'}-to-{end or 'now'}.csv",
        ["Invoice", "Date", "Cashier", "Customer", "Items", "Subtotal", "Discount", "Tax", "Total",
         "Payment", "Payment ref", "Status", "Refund reason"],
        (
            [s.invoice_no, s.created_at.strftime("%Y-%m-%d %H:%M"), s.cashier.full_name,
             s.customer.name if s.customer else "", sum(i.quantity for i in s.items), s.subtotal,
             s.discount, s.tax, s.total, s.payment_method.value, s.payment_ref or "", s.status.value,
             s.refund_reason or ""]
            for s in sales
        ),
    )


@router.get("/{sale_id}", response_model=SaleOut)
def get_sale(sale_id: int, db: DB, _: CurrentUser):
    return load_sale(db, sale_id)


@router.post("/{sale_id}/refund", response_model=SaleOut)
def refund(sale_id: int, data: RefundIn, db: DB, user: ManagerUser):
    return refund_sale(db, sale_id, user, data.reason)
