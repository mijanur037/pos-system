from fastapi import APIRouter, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from ..deps import DB, CurrentUser
from ..models import Customer, Sale, SaleStatus
from ..schemas import CustomerDetail, CustomerIn, CustomerOut, SaleOut

router = APIRouter(prefix="/api/customers", tags=["customers"])


def _clean(data: CustomerIn) -> dict:
    d = data.model_dump()
    for k in ("phone", "email", "address"):
        if isinstance(d.get(k), str):
            d[k] = d[k].strip() or None
    return d


@router.get("", response_model=list[CustomerDetail])
def list_customers(db: DB, _: CurrentUser, q: str | None = None, limit: int = 200):
    completed = (Sale.customer_id == Customer.id) & (Sale.status == SaleStatus.completed)
    stmt = (
        select(Customer, func.coalesce(func.sum(Sale.total), 0), func.count(Sale.id), func.max(Sale.created_at))
        .outerjoin(Sale, completed)
        .group_by(Customer.id)
        .order_by(Customer.name)
        .limit(limit)
    )
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Customer.name.ilike(like), Customer.phone.ilike(like)))
    return [
        CustomerDetail(**CustomerOut.model_validate(c).model_dump(), total_spent=spent, visits=visits, last_visit=last)
        for c, spent, visits, last in db.execute(stmt).all()
    ]


@router.get("/{customer_id}/sales", response_model=list[SaleOut])
def customer_sales(customer_id: int, db: DB, _: CurrentUser):
    return db.scalars(
        select(Sale)
        .options(selectinload(Sale.items), selectinload(Sale.cashier), selectinload(Sale.refunded_by),
                 selectinload(Sale.customer))
        .where(Sale.customer_id == customer_id)
        .order_by(Sale.created_at.desc())
        .limit(100)
    ).all()


@router.post("", response_model=CustomerOut, status_code=201)
def create_customer(data: CustomerIn, db: DB, _: CurrentUser):
    customer = Customer(**_clean(data))
    db.add(customer)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "A customer with this phone already exists")
    db.refresh(customer)
    return customer


@router.put("/{customer_id}", response_model=CustomerOut)
def update_customer(customer_id: int, data: CustomerIn, db: DB, _: CurrentUser):
    customer = db.get(Customer, customer_id)
    if not customer:
        raise HTTPException(404, "Customer not found")
    for k, v in _clean(data).items():
        setattr(customer, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "A customer with this phone already exists")
    db.refresh(customer)
    return customer
