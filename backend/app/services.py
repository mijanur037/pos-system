"""Business logic shared by the API routers and the seed script."""

from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .models import (
    Customer,
    MovementReason,
    PaymentMethod,
    Product,
    Sale,
    SaleItem,
    SaleStatus,
    Shift,
    ShiftStatus,
    StockMovement,
    StoreSettings,
    User,
)
from .schemas import SaleCreate

CENT = Decimal("0.01")


def q2(value: Decimal) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


# ---------- Settings ----------
def get_settings(db: Session) -> StoreSettings:
    s = db.get(StoreSettings, 1)
    if not s:
        s = StoreSettings(id=1)
        db.add(s)
        db.commit()
        db.refresh(s)
    return s


# ---------- Stock ----------
def record_movement(
    db: Session,
    product: Product,
    change: int,
    reason: MovementReason,
    user: User | None,
    reference: str | None = None,
    unit_cost: Decimal | None = None,
    note: str | None = None,
    at: datetime | None = None,
) -> StockMovement:
    """Apply a stock change and log it. Caller must hold a row lock on `product`."""
    if product.stock_qty + change < 0:
        raise HTTPException(400, f"Stock for {product.name} cannot go below zero (have {product.stock_qty})")
    product.stock_qty += change
    mv = StockMovement(
        product_id=product.id,
        user_id=user.id if user else None,
        change=change,
        balance_after=product.stock_qty,
        reason=reason,
        reference=reference,
        unit_cost=unit_cost,
        note=note,
    )
    if at:
        mv.created_at = at
    db.add(mv)
    return mv


# ---------- Shifts ----------
def open_shift_for(db: Session, user_id: int) -> Shift | None:
    return db.scalar(
        select(Shift).where(Shift.user_id == user_id, Shift.status == ShiftStatus.open)
    )


def shift_totals(db: Session, shift: Shift) -> dict:
    rows = db.execute(
        select(Sale.payment_method, func.count(Sale.id), func.coalesce(func.sum(Sale.total), 0))
        .where(Sale.shift_id == shift.id)  # money taken in this shift, even if refunded later
        .group_by(Sale.payment_method)
    ).all()
    by_method = {m: (int(c), Decimal(t)) for m, c, t in rows}
    cash_refunds = db.scalar(
        select(func.coalesce(func.sum(Sale.total), 0)).where(
            Sale.refund_shift_id == shift.id, Sale.payment_method == PaymentMethod.cash
        )
    )
    cash = by_method.get(PaymentMethod.cash, (0, Decimal(0)))[1]
    refunds = Decimal(cash_refunds or 0)
    return {
        "cash_sales": q2(cash),
        "card_sales": q2(by_method.get(PaymentMethod.card, (0, Decimal(0)))[1]),
        "mobile_sales": q2(by_method.get(PaymentMethod.mobile, (0, Decimal(0)))[1]),
        "cash_refunds": q2(refunds),
        "expected_cash": q2(shift.opening_cash + cash - refunds),
        "sales_count": sum(c for c, _ in by_method.values()),
    }


# ---------- Sales ----------
def load_sale(db: Session, sale_id: int) -> Sale:
    sale = db.scalar(
        select(Sale)
        .options(
            selectinload(Sale.items),
            selectinload(Sale.cashier),
            selectinload(Sale.refunded_by),
            selectinload(Sale.customer),
        )
        .where(Sale.id == sale_id)
    )
    if not sale:
        raise HTTPException(404, "Sale not found")
    return sale


def create_sale(db: Session, data: SaleCreate, user: User, at: datetime | None = None) -> Sale:
    """Validate, price and record a sale atomically. Commits on success, rolls back on error."""
    settings = get_settings(db)
    try:
        shift = open_shift_for(db, user.id)
        if settings.require_shift and not shift and at is None:
            raise HTTPException(409, "Open a shift before making sales")

        qty_by_product: dict[int, int] = {}
        for item in data.items:
            qty_by_product[item.product_id] = qty_by_product.get(item.product_id, 0) + item.quantity

        # Lock product rows in id order (avoids deadlocks) so concurrent tills cannot oversell
        products = {
            p.id: p
            for p in db.scalars(
                select(Product)
                .options(selectinload(Product.category))
                .where(Product.id.in_(qty_by_product))
                .order_by(Product.id)
                .with_for_update()
            )
        }

        sale = Sale(
            invoice_no=f"TMP-{uuid4().hex[:20]}",
            user_id=user.id,
            shift_id=shift.id if shift else None,
            payment_method=data.payment_method,
            payment_ref=data.payment_ref,
            notes=data.notes,
        )
        if at:
            sale.created_at = at
        subtotal = Decimal("0")
        for product_id, qty in qty_by_product.items():
            product = products.get(product_id)
            if not product or not product.is_active:
                raise HTTPException(400, f"Product {product_id} is not available")
            if product.stock_qty < qty:
                raise HTTPException(400, f"Insufficient stock for {product.name} (have {product.stock_qty})")
            line_total = q2(product.price * qty)
            subtotal += line_total
            sale.items.append(
                SaleItem(
                    product_id=product.id,
                    product_name=product.name,
                    category_name=product.category.name if product.category else None,
                    unit_price=product.price,
                    unit_cost=product.cost,
                    quantity=qty,
                    line_total=line_total,
                )
            )

        discount = q2(min(data.discount, subtotal))
        taxable = subtotal - discount
        tax = q2(taxable * settings.tax_rate)
        total = q2(taxable + tax)
        paid = q2(data.paid_amount)
        if data.payment_method != PaymentMethod.cash:
            paid = total  # card / mobile are charged exactly
        if paid < total:
            raise HTTPException(400, f"Paid amount {paid} is less than total {total}")

        if data.customer_id:
            customer = db.get(Customer, data.customer_id)
            if not customer:
                raise HTTPException(400, "Customer not found")
            sale.customer_id = customer.id
            customer.loyalty_points += int(total * settings.loyalty_points_per_unit)

        sale.subtotal = q2(subtotal)
        sale.discount = discount
        sale.tax = tax
        sale.total = total
        sale.paid_amount = paid
        sale.change_due = q2(paid - total)
        db.add(sale)
        db.flush()
        sale.invoice_no = f"INV-{sale.id:07d}"  # sequential, gap-free per committed sale id

        for product_id, qty in qty_by_product.items():
            record_movement(db, products[product_id], -qty, MovementReason.sale, user,
                            reference=sale.invoice_no, at=at)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return load_sale(db, sale.id)


def refund_sale(db: Session, sale_id: int, user: User, reason: str, at: datetime | None = None) -> Sale:
    try:
        sale = db.scalar(select(Sale).where(Sale.id == sale_id).with_for_update())
        if not sale:
            raise HTTPException(404, "Sale not found")
        if sale.status != SaleStatus.completed:
            raise HTTPException(400, f"Sale is already {sale.status.value}")
        settings = get_settings(db)
        shift = open_shift_for(db, user.id)
        if sale.payment_method == PaymentMethod.cash and settings.require_shift and not shift:
            raise HTTPException(409, "Open a shift to pay out a cash refund")

        items = db.scalars(select(SaleItem).where(SaleItem.sale_id == sale.id)).all()
        ids = sorted({i.product_id for i in items if i.product_id})
        products = {
            p.id: p
            for p in db.scalars(select(Product).where(Product.id.in_(ids)).order_by(Product.id).with_for_update())
        }
        for item in items:
            if item.product_id in products:
                record_movement(db, products[item.product_id], item.quantity, MovementReason.refund,
                                user, reference=sale.invoice_no, note=reason, at=at)

        if sale.customer_id:
            customer = db.get(Customer, sale.customer_id)
            if customer:
                earned = int(sale.total * settings.loyalty_points_per_unit)
                customer.loyalty_points = max(0, customer.loyalty_points - earned)

        sale.status = SaleStatus.refunded
        sale.refunded_at = at or datetime.now()
        sale.refunded_by_id = user.id
        sale.refund_shift_id = shift.id if shift else None
        sale.refund_reason = reason
        db.commit()
    except Exception:
        db.rollback()
        raise
    return load_sale(db, sale_id)
