from datetime import date, datetime, time, timedelta
from decimal import Decimal

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from ..deps import DB, CurrentUser, ManagerUser
from ..models import Product, Sale, SaleItem, SaleStatus, User
from ..schemas import Breakdown, DailySummary, DashboardStats, ProductPerformance, SummaryReport, TopProduct
from ..services import q2

router = APIRouter(prefix="/api/reports", tags=["reports"])

COMPLETED = Sale.status == SaleStatus.completed


def _range(start: date, end: date):
    return Sale.created_at >= datetime.combine(start, time.min), Sale.created_at < datetime.combine(
        end + timedelta(days=1), time.min
    )


def _daily(db, start: date, end: date) -> list[DailySummary]:
    day = func.date(Sale.created_at)
    sales = db.execute(
        select(day, func.count(Sale.id), func.coalesce(func.sum(Sale.total), 0))
        .where(COMPLETED, *_range(start, end))
        .group_by(day)
    ).all()
    items = db.execute(
        select(day, func.coalesce(func.sum(SaleItem.quantity), 0))
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .where(COMPLETED, *_range(start, end))
        .group_by(day)
    ).all()
    by_day = {str(d): (int(c), Decimal(r)) for d, c, r in sales}
    items_by_day = {str(d): int(q) for d, q in items}
    out = []
    d = start
    while d <= end:
        c, r = by_day.get(str(d), (0, Decimal(0)))
        out.append(DailySummary(date=str(d), sales_count=c, revenue=q2(r), items_sold=items_by_day.get(str(d), 0)))
        d += timedelta(days=1)
    return out


@router.get("/dashboard", response_model=DashboardStats)
def dashboard(db: DB, _: CurrentUser):
    today = date.today()
    week_start = today - timedelta(days=6)
    last_7 = _daily(db, week_start, today)

    top_rows = db.execute(
        select(SaleItem.product_id, SaleItem.product_name, func.sum(SaleItem.quantity), func.sum(SaleItem.line_total))
        .join(Sale, SaleItem.sale_id == Sale.id)
        .where(COMPLETED, *_range(week_start, today))
        .group_by(SaleItem.product_id, SaleItem.product_name)
        .order_by(func.sum(SaleItem.quantity).desc())
        .limit(5)
    ).all()
    active = Product.is_active.is_(True)
    low_stock = db.scalar(select(func.count(Product.id)).where(active, Product.stock_qty <= Product.low_stock_threshold))
    product_count = db.scalar(select(func.count(Product.id)).where(active))

    return DashboardStats(
        today_revenue=last_7[-1].revenue,
        today_sales=last_7[-1].sales_count,
        low_stock_count=low_stock or 0,
        product_count=product_count or 0,
        last_7_days=last_7,
        top_products=[
            TopProduct(product_id=pid, product_name=name, quantity=int(q), revenue=q2(r))
            for pid, name, q, r in top_rows
        ],
    )


@router.get("/summary", response_model=SummaryReport)
def summary(db: DB, _: ManagerUser, start: date, end: date):
    if end < start:
        raise HTTPException(400, "End date is before start date")
    if (end - start).days > 366:
        raise HTTPException(400, "Range is limited to one year")
    rng = _range(start, end)

    count, gross, disc, tax, net = db.execute(
        select(
            func.count(Sale.id),
            func.coalesce(func.sum(Sale.subtotal), 0),
            func.coalesce(func.sum(Sale.discount), 0),
            func.coalesce(func.sum(Sale.tax), 0),
            func.coalesce(func.sum(Sale.total), 0),
        ).where(COMPLETED, *rng)
    ).one()
    items_sold, cogs = db.execute(
        select(
            func.coalesce(func.sum(SaleItem.quantity), 0),
            func.coalesce(func.sum(SaleItem.unit_cost * SaleItem.quantity), 0),
        )
        .join(Sale, SaleItem.sale_id == Sale.id)
        .where(COMPLETED, *rng)
    ).one()
    ref_count, ref_amount = db.execute(
        select(func.count(Sale.id), func.coalesce(func.sum(Sale.total), 0)).where(
            Sale.status == SaleStatus.refunded, *rng
        )
    ).one()

    def breakdown(col, *joins) -> list[Breakdown]:
        stmt = select(col, func.count(func.distinct(Sale.id)), func.coalesce(func.sum(Sale.total), 0))
        for j in joins:
            stmt = stmt.join(*j)
        rows = db.execute(stmt.where(COMPLETED, *rng).group_by(col).order_by(func.sum(Sale.total).desc())).all()
        return [Breakdown(key=str(getattr(k, "value", k)), count=int(c), revenue=q2(r)) for k, c, r in rows]

    # Category revenue is attributed by line totals (a sale can span several categories)
    cat_rows = db.execute(
        select(
            func.coalesce(SaleItem.category_name, "Uncategorised"),
            func.coalesce(func.sum(SaleItem.quantity), 0),
            func.coalesce(func.sum(SaleItem.line_total), 0),
        )
        .join(Sale, SaleItem.sale_id == Sale.id)
        .where(COMPLETED, *rng)
        .group_by(SaleItem.category_name)
        .order_by(func.sum(SaleItem.line_total).desc())
    ).all()

    top = db.execute(
        select(
            SaleItem.product_id,
            SaleItem.product_name,
            func.max(SaleItem.category_name),
            func.sum(SaleItem.quantity),
            func.sum(SaleItem.line_total),
            func.sum(SaleItem.line_total - SaleItem.unit_cost * SaleItem.quantity),
        )
        .join(Sale, SaleItem.sale_id == Sale.id)
        .where(COMPLETED, *rng)
        .group_by(SaleItem.product_id, SaleItem.product_name)
        .order_by(func.sum(SaleItem.line_total).desc())
        .limit(20)
    ).all()

    net, tax, cogs = Decimal(net), Decimal(tax), Decimal(cogs)
    return SummaryReport(
        start=str(start),
        end=str(end),
        sales_count=int(count),
        items_sold=int(items_sold),
        gross_sales=q2(gross),
        discounts=q2(disc),
        tax=q2(tax),
        net_revenue=q2(net),
        cost_of_goods=q2(cogs),
        # Line-level discounts aren't tracked, so profit = revenue excl. tax − cost
        gross_profit=q2(net - tax - cogs),
        avg_ticket=q2(net / count) if count else Decimal("0.00"),
        refunds_count=int(ref_count),
        refunds_amount=q2(ref_amount),
        daily=_daily(db, start, end),
        by_payment=breakdown(Sale.payment_method),
        by_cashier=breakdown(User.full_name, (User, User.id == Sale.user_id)),
        by_category=[Breakdown(key=k, count=int(q), revenue=q2(r)) for k, q, r in cat_rows],
        top_products=[
            ProductPerformance(product_id=pid, product_name=n, category=c, quantity=int(qty), revenue=q2(rev),
                               profit=q2(p))
            for pid, n, c, qty, rev, p in top
        ],
    )
