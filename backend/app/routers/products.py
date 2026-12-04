from datetime import date, datetime, time, timedelta
from decimal import Decimal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from ..csv_export import csv_response
from ..deps import DB, CurrentUser, ManagerUser
from ..models import MovementReason, Product, StockMovement
from ..schemas import ProductCreate, ProductOut, ProductUpdate, StockChange, StockMovementOut
from ..services import record_movement

router = APIRouter(prefix="/api/products", tags=["products"])


def _get(db, product_id: int) -> Product:
    product = db.get(Product, product_id, options=[selectinload(Product.category)], populate_existing=True)
    if not product:
        raise HTTPException(404, "Product not found")
    return product


def _query(q: str | None, category_id: int | None, active_only: bool, low_stock: bool):
    stmt = select(Product).options(selectinload(Product.category)).order_by(Product.name)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Product.name.ilike(like), Product.sku.ilike(like), Product.barcode == q))
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    if active_only:
        stmt = stmt.where(Product.is_active.is_(True))
    if low_stock:
        stmt = stmt.where(Product.stock_qty <= Product.low_stock_threshold)
    return stmt


@router.get("", response_model=list[ProductOut])
def list_products(
    db: DB,
    _: CurrentUser,
    q: str | None = None,
    category_id: int | None = None,
    active_only: bool = True,
    low_stock: bool = False,
    limit: int = Query(500, le=2000),
    offset: int = 0,
):
    return db.scalars(_query(q, category_id, active_only, low_stock).limit(limit).offset(offset)).all()


@router.get("/export.csv")
def export_products(db: DB, _: ManagerUser, active_only: bool = False):
    products = db.scalars(_query(None, None, active_only, False)).all()
    return csv_response(
        f"products-{date.today()}.csv",
        ["SKU", "Barcode", "Name", "Category", "Unit", "Price", "Cost", "Stock", "Stock value (cost)",
         "Low-stock alert", "Active"],
        (
            [p.sku, p.barcode or "", p.name, p.category.name if p.category else "", p.unit, p.price, p.cost,
             p.stock_qty, p.cost * p.stock_qty, p.low_stock_threshold, "yes" if p.is_active else "no"]
            for p in products
        ),
    )


@router.get("/movements", response_model=list[StockMovementOut])
def list_movements(
    db: DB,
    _: ManagerUser,
    product_id: int | None = None,
    reason: MovementReason | None = None,
    start: date | None = None,
    end: date | None = None,
    limit: int = Query(300, le=2000),
):
    stmt = (
        select(StockMovement)
        .options(selectinload(StockMovement.product), selectinload(StockMovement.user))
        .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
    )
    if product_id:
        stmt = stmt.where(StockMovement.product_id == product_id)
    if reason:
        stmt = stmt.where(StockMovement.reason == reason)
    if start:
        stmt = stmt.where(StockMovement.created_at >= datetime.combine(start, time.min))
    if end:
        stmt = stmt.where(StockMovement.created_at < datetime.combine(end + timedelta(days=1), time.min))
    return db.scalars(stmt.limit(limit)).all()


@router.get("/barcode/{code}", response_model=ProductOut)
def get_by_barcode(code: str, db: DB, _: CurrentUser):
    product = db.scalar(
        select(Product)
        .options(selectinload(Product.category))
        .where(or_(Product.barcode == code, Product.sku == code), Product.is_active.is_(True))
    )
    if not product:
        raise HTTPException(404, "Product not found")
    return product


@router.get("/{product_id}", response_model=ProductOut)
def get_product(product_id: int, db: DB, _: CurrentUser):
    return _get(db, product_id)


@router.post("", response_model=ProductOut, status_code=201)
def create_product(data: ProductCreate, db: DB, user: ManagerUser):
    product = Product(**data.model_dump(exclude={"stock_qty"}), stock_qty=0)
    db.add(product)
    try:
        db.flush()
        if data.stock_qty:
            record_movement(db, product, data.stock_qty, MovementReason.initial, user,
                            unit_cost=data.cost, note="Opening stock")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "SKU or barcode already exists")
    return _get(db, product.id)


@router.patch("/{product_id}", response_model=ProductOut)
def update_product(product_id: int, data: ProductUpdate, db: DB, _: ManagerUser):
    product = _get(db, product_id)
    changes = data.model_dump(exclude_unset=True)
    if "barcode" in changes and not changes["barcode"]:
        changes["barcode"] = None
    for k, v in changes.items():
        setattr(product, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "SKU or barcode already exists")
    return _get(db, product_id)


@router.post("/{product_id}/stock", response_model=ProductOut)
def change_stock(product_id: int, data: StockChange, db: DB, user: ManagerUser):
    if data.reason not in (MovementReason.restock, MovementReason.adjustment, MovementReason.damage):
        raise HTTPException(400, "Reason must be restock, adjustment or damage")
    if data.quantity == 0:
        raise HTTPException(400, "Quantity cannot be zero")
    if data.reason in (MovementReason.restock, MovementReason.damage) and data.quantity < 0:
        raise HTTPException(400, "Use a positive quantity for restock / damage")

    product = db.scalar(select(Product).where(Product.id == product_id).with_for_update())
    if not product:
        raise HTTPException(404, "Product not found")
    change = -data.quantity if data.reason == MovementReason.damage else data.quantity
    try:
        if data.reason == MovementReason.restock and data.unit_cost is not None:
            # Weighted-average cost keeps profit reports accurate across price changes
            on_hand = max(product.stock_qty, 0)
            total_qty = on_hand + data.quantity
            product.cost = (
                (product.cost * on_hand + data.unit_cost * data.quantity) / total_qty
            ).quantize(Decimal("0.01"))
        record_movement(db, product, change, data.reason, user, reference=data.reference,
                        unit_cost=data.unit_cost, note=data.note)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return _get(db, product_id)


@router.delete("/{product_id}", status_code=204)
def deactivate_product(product_id: int, db: DB, _: ManagerUser):
    """Soft delete: keeps history intact for past sales."""
    product = _get(db, product_id)
    product.is_active = False
    db.commit()
