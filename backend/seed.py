"""Bring the database schema up to date and load starter / demo data.

Usage (from backend/):
    python seed.py                   # migrate + store settings, users, catalog, customers
    python seed.py --demo-sales      # ...plus 30 days of simulated sales, shifts and restocks
    python seed.py --reset --yes     # DROP every POS table first (destroys all data!)

Default logins (change them after first login):
    admin / admin123     manager / manager123     cashier / cashier123
"""

import argparse
import random
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from alembic import command
from alembic.config import Config
from sqlalchemy import func, inspect, select, text

from app.database import Base, SessionLocal, engine
from app.models import (
    Category,
    Customer,
    MovementReason,
    PaymentMethod,
    Product,
    Role,
    Sale,
    Shift,
    ShiftStatus,
    User,
)
from app.schemas import SaleCreate, SaleItemIn
from app.security import hash_password
from app.services import create_sale, get_settings, record_movement, refund_sale, shift_totals

# (name, unit, price, cost, popularity 1-5)  —  prices in BDT
CATALOG: dict[str, tuple[str, list[tuple[str, str, int, int, int]]]] = {
    "Rice & Grains": ("RIC", [
        ("Miniket Rice 5kg", "bag", 420, 370, 4),
        ("Nazirshail Rice 5kg", "bag", 480, 420, 2),
        ("Basmati Rice 1kg", "pack", 260, 215, 2),
        ("Red Lentils (Masoor Dal) 1kg", "pack", 135, 112, 4),
        ("Chickpeas 1kg", "pack", 120, 98, 2),
        ("Atta Whole Wheat Flour 2kg", "pack", 130, 108, 3),
        ("Maida Flour 1kg", "pack", 70, 58, 2),
    ]),
    "Cooking Essentials": ("COK", [
        ("Soybean Oil 1L", "bottle", 175, 158, 5),
        ("Soybean Oil 5L", "bottle", 850, 790, 2),
        ("Mustard Oil 500ml", "bottle", 160, 135, 2),
        ("Sugar 1kg", "pack", 130, 115, 5),
        ("Iodized Salt 1kg", "pack", 42, 34, 4),
        ("Ghee 400g", "jar", 650, 560, 1),
    ]),
    "Spices": ("SPC", [
        ("Turmeric Powder 200g", "pack", 90, 70, 3),
        ("Chili Powder 200g", "pack", 100, 78, 3),
        ("Coriander Powder 200g", "pack", 75, 58, 2),
        ("Cumin Powder 100g", "pack", 120, 95, 2),
        ("Garam Masala 50g", "pack", 70, 52, 1),
        ("Biryani Masala 50g", "pack", 75, 55, 1),
    ]),
    "Dairy & Eggs": ("DRY", [
        ("Full Cream Milk Powder 500g", "pack", 480, 430, 3),
        ("Liquid Milk 1L", "pack", 95, 82, 5),
        ("Sweet Yogurt 500g", "cup", 140, 115, 2),
        ("Butter 200g", "pack", 290, 250, 1),
        ("Cheese Slices 200g", "pack", 380, 320, 1),
        ("Eggs (12 pcs)", "dozen", 150, 132, 5),
    ]),
    "Beverages": ("BEV", [
        ("Mineral Water 500ml", "bottle", 20, 14, 5),
        ("Mineral Water 1.5L", "bottle", 35, 26, 4),
        ("Cola 250ml", "can", 30, 23, 4),
        ("Lemon Soda 500ml", "bottle", 45, 35, 3),
        ("Mango Juice 1L", "pack", 120, 98, 2),
        ("Black Tea 400g", "pack", 230, 195, 3),
        ("Instant Coffee 100g", "jar", 420, 360, 1),
        ("Energy Drink 250ml", "can", 60, 47, 3),
    ]),
    "Snacks & Biscuits": ("SNK", [
        ("Potato Chips 50g", "pack", 30, 22, 5),
        ("Chanachur 250g", "pack", 85, 66, 3),
        ("Cream Biscuits 100g", "pack", 25, 19, 5),
        ("Digestive Biscuits 250g", "pack", 120, 98, 2),
        ("Chocolate Bar 40g", "pcs", 80, 62, 3),
        ("Instant Noodles (4-pack)", "pack", 90, 74, 4),
        ("Roasted Peanuts 200g", "pack", 70, 54, 2),
    ]),
    "Bakery": ("BAK", [
        ("Sandwich Bread 400g", "loaf", 80, 65, 4),
        ("Burger Buns (4 pcs)", "pack", 70, 55, 2),
        ("Plain Cake 300g", "pcs", 160, 128, 2),
        ("Toast Biscuits 300g", "pack", 110, 88, 3),
        ("Butter Cookies 250g", "tin", 220, 180, 1),
    ]),
    "Fruits & Vegetables": ("FRV", [
        ("Potato 1kg", "kg", 45, 36, 5),
        ("Onion 1kg", "kg", 90, 76, 5),
        ("Garlic 500g", "pack", 120, 98, 3),
        ("Ginger 250g", "pack", 80, 64, 3),
        ("Tomato 1kg", "kg", 80, 62, 3),
        ("Banana (12 pcs)", "dozen", 120, 96, 3),
        ("Apple 1kg", "kg", 320, 275, 2),
    ]),
    "Personal Care": ("PRC", [
        ("Bath Soap 100g", "pcs", 65, 52, 4),
        ("Shampoo 340ml", "bottle", 420, 355, 2),
        ("Toothpaste 200g", "tube", 165, 138, 3),
        ("Toothbrush (Medium)", "pcs", 60, 45, 2),
        ("Face Wash 100ml", "tube", 280, 230, 2),
        ("Body Lotion 200ml", "bottle", 350, 290, 1),
        ("Coconut Hair Oil 200ml", "bottle", 190, 158, 2),
    ]),
    "Household & Cleaning": ("HHC", [
        ("Laundry Detergent 1kg", "pack", 210, 178, 3),
        ("Dishwashing Liquid 500ml", "bottle", 125, 102, 3),
        ("Toilet Cleaner 500ml", "bottle", 160, 130, 2),
        ("Floor Cleaner 1L", "bottle", 220, 182, 1),
        ("Toilet Tissue (4 rolls)", "pack", 160, 128, 3),
        ("Mosquito Coil (10 pcs)", "box", 120, 96, 2),
        ("Insect Spray 450ml", "can", 420, 355, 1),
    ]),
    "Baby Care": ("BBY", [
        ("Baby Diapers M (40 pcs)", "pack", 1450, 1260, 1),
        ("Baby Wipes (80 pcs)", "pack", 220, 180, 2),
        ("Baby Lotion 200ml", "bottle", 380, 315, 1),
        ("Infant Formula 400g", "tin", 1100, 980, 1),
        ("Baby Soap 75g", "pcs", 90, 72, 1),
    ]),
    "Stationery": ("STN", [
        ("Ballpoint Pen (Blue)", "pcs", 10, 7, 4),
        ("Exercise Book 120 pages", "pcs", 60, 45, 3),
        ("A4 Paper (500 sheets)", "ream", 650, 560, 1),
        ("HB Pencils (10 pcs)", "box", 80, 60, 2),
        ("Glue Stick 21g", "pcs", 50, 36, 1),
        ("Basic Calculator", "pcs", 450, 360, 1),
    ]),
}

# Deliberately low on stock so the low-stock alerts have something to show
LOW_STOCK_DEMO = {"Ghee 400g": 3, "Infant Formula 400g": 2, "Cheese Slices 200g": 4, "Instant Coffee 100g": 5}

CUSTOMERS = [
    ("Ayesha Rahman", "01711000101"), ("Tanvir Hasan", "01811000102"), ("Nusrat Jahan", "01911000103"),
    ("Imran Hossain", "01611000104"), ("Farhana Akter", "01511000105"), ("Sabbir Ahmed", "01711000106"),
    ("Mehedi Islam", "01811000107"), ("Sumaiya Khan", "01911000108"), ("Rakib Uddin", "01611000109"),
    ("Tasnim Chowdhury", "01511000110"), ("Arif Mahmud", "01711000111"), ("Jannatul Ferdous", "01811000112"),
    ("Nayeem Sarker", "01911000113"), ("Sadia Islam", "01611000114"), ("Habibur Rahman", "01511000115"),
    ("Lamia Haque", "01711000116"), ("Shakil Ahmed", "01811000117"), ("Rumana Begum", "01911000118"),
]

USERS = [
    ("admin", "Store Administrator", Role.admin, "admin123"),
    ("manager", "Store Manager", Role.manager, "manager123"),
    ("cashier", "Front Cashier", Role.cashier, "cashier123"),
    ("cashier2", "Evening Cashier", Role.cashier, "cashier123"),
]


def ean13(n: int) -> str:
    """Valid EAN-13 in the 2xx 'in-store' prefix range (never clashes with real products)."""
    body = f"200{n:09d}"
    check = (10 - sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(body)) % 10) % 10
    return body + str(check)


def migrate() -> None:
    cfg = Config("alembic.ini")
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


def reset() -> None:
    with engine.begin() as conn:
        conn.execute(text("SET FOREIGN_KEY_CHECKS=0"))
        for table in inspect(conn).get_table_names():
            if table in Base.metadata.tables or table == "alembic_version":
                conn.execute(text(f"DROP TABLE `{table}`"))
        conn.execute(text("SET FOREIGN_KEY_CHECKS=1"))
    print("Dropped all POS tables.")


def seed_base(db) -> None:
    s = get_settings(db)
    if s.store_name == "My Store":
        s.store_name = "Demo Superstore"
        s.address = "House 12, Road 5, Dhanmondi, Dhaka"
        s.phone = "+880 1700-000000"
        s.receipt_footer = "Thank you for shopping with us! Goods once sold are exchangeable within 7 days with receipt."
        s.currency_symbol, s.currency_code = "৳", "BDT"

    for username, name, role, pw in USERS:
        if not db.scalar(select(User).where(User.username == username)):
            db.add(User(username=username, full_name=name, role=role, password_hash=hash_password(pw)))
    db.flush()
    admin = db.scalar(select(User).where(User.username == "admin"))

    start_at = datetime.combine(date.today() - timedelta(days=31), time(8, 0))
    n = 0
    for cat_name, (prefix, items) in CATALOG.items():
        cat = db.scalar(select(Category).where(Category.name == cat_name))
        if not cat:
            cat = Category(name=cat_name)
            db.add(cat)
            db.flush()
        for i, (name, unit, price, cost, pop) in enumerate(items, start=1):
            n += 1
            sku = f"{prefix}-{i:03d}"
            if db.scalar(select(Product).where(Product.sku == sku)):
                continue
            p = Product(sku=sku, barcode=ean13(n), name=name, unit=unit, category_id=cat.id,
                        price=Decimal(price), cost=Decimal(cost), stock_qty=0,
                        low_stock_threshold=max(3, pop * 4))
            db.add(p)
            db.flush()
            opening = LOW_STOCK_DEMO.get(name, pop * 70 + 30)
            record_movement(db, p, opening, MovementReason.initial, admin, unit_cost=p.cost,
                            note="Opening stock", at=start_at)

    for name, phone in CUSTOMERS:
        if not db.scalar(select(Customer).where(Customer.phone == phone)):
            db.add(Customer(name=name, phone=phone))
    db.commit()


def seed_demo_sales(db, days: int = 30) -> None:
    if db.scalar(select(func.count(Sale.id))):
        print("Sales already exist; skipping demo sales.")
        return
    rnd = random.Random(42)
    cashiers = db.scalars(select(User).where(User.role == Role.cashier)).all()
    manager = db.scalar(select(User).where(User.username == "manager"))
    customers = db.scalars(select(Customer)).all()
    products = db.scalars(select(Product).where(Product.is_active.is_(True))).all()
    pop = {}
    for _, (_, items) in CATALOG.items():
        for name, _, _, _, p in items:
            pop[name] = p
    now = datetime.now()

    for offset in range(days, -1, -1):
        day = date.today() - timedelta(days=offset)
        weekend = day.weekday() in (4, 5)  # Fri/Sat are the busy days in Bangladesh
        for idx, cashier in enumerate(cashiers):
            open_at = datetime.combine(day, time(9, 0) if idx == 0 else time(15, 0))
            close_at = open_at + timedelta(hours=7)
            if open_at >= now:
                continue
            last_at = min(close_at, now - timedelta(minutes=5))
            shift = Shift(user_id=cashier.id, opening_cash=Decimal("5000"), status=ShiftStatus.open,
                          opened_at=open_at)
            db.add(shift)
            db.commit()

            n_sales = rnd.randint(14, 22) + (8 if weekend else 0)
            span = (last_at - open_at).total_seconds()
            times = sorted(open_at + timedelta(seconds=rnd.uniform(60, max(span, 120))) for _ in range(n_sales))
            for at in times:
                if at > last_at:
                    continue
                in_stock = [p for p in products if p.stock_qty > 2]
                weights = [pop.get(p.name, 1) ** 2 for p in in_stock]
                chosen = {p.id: p for p in rnd.choices(in_stock, weights=weights, k=rnd.randint(1, 6))}
                items = [SaleItemIn(product_id=pid, quantity=min(rnd.choice([1, 1, 1, 2, 2, 3]), p.stock_qty - 1))
                         for pid, p in chosen.items()]
                subtotal = sum(chosen[i.product_id].price * i.quantity for i in items)
                method = rnd.choices(list(PaymentMethod), weights=[60, 15, 25])[0]
                discount = Decimal(rnd.choice([0, 0, 0, 0, 10, 20, 50])) if subtotal > 500 else Decimal(0)
                due = subtotal - discount
                paid = due
                if method == PaymentMethod.cash:
                    for note in (50, 100, 500, 1000):
                        if due <= note * 10:
                            paid = ((due // note) + (1 if due % note else 0)) * note
                            break
                customer = rnd.choice(customers) if customers and rnd.random() < 0.35 else None
                create_sale(db, SaleCreate(
                    items=items, discount=discount, payment_method=method, paid_amount=paid,
                    customer_id=customer.id if customer else None,
                    payment_ref=f"TXN{rnd.randint(10**7, 10**8 - 1)}" if method != PaymentMethod.cash else None,
                ), cashier, at=at)

            # Occasional refund, processed by the manager during this cashier's shift window
            if rnd.random() < 0.25:
                recent = db.scalars(select(Sale).where(Sale.shift_id == shift.id).order_by(Sale.id.desc()).limit(5)).all()
                if recent:
                    target = rnd.choice(recent)
                    mgr_shift = Shift(user_id=manager.id, opening_cash=Decimal("2000"), status=ShiftStatus.open,
                                      opened_at=target.created_at + timedelta(minutes=10))
                    db.add(mgr_shift)
                    db.commit()
                    refund_sale(db, target.id, manager, rnd.choice(
                        ["Customer changed mind", "Damaged packaging", "Wrong item scanned", "Expired product"]),
                        at=target.created_at + timedelta(minutes=20))
                    _close(db, mgr_shift, target.created_at + timedelta(minutes=25), rnd, exact=True)

            _close(db, shift, last_at, rnd)

        # Weekly restock of the busiest lines
        if offset % 7 == 3:
            restock_at = datetime.combine(day, time(8, 30))
            for p in sorted(products, key=lambda p: p.stock_qty)[:12]:
                if p.name in LOW_STOCK_DEMO:
                    continue
                locked = db.scalar(select(Product).where(Product.id == p.id).with_for_update())
                record_movement(db, locked, pop.get(p.name, 1) * 25, MovementReason.restock, manager,
                                reference=f"PO-{day:%Y%m%d}", unit_cost=locked.cost, note="Weekly supplier delivery",
                                at=restock_at)
            db.commit()
        for p in products:
            db.refresh(p)
    print(f"Demo sales created: {db.scalar(select(func.count(Sale.id)))}")


def _close(db, shift: Shift, at: datetime, rnd: random.Random, exact: bool = False) -> None:
    for k, v in shift_totals(db, shift).items():
        setattr(shift, k, v)
    variance = Decimal(0) if exact or rnd.random() < 0.7 else Decimal(rnd.choice([-50, -20, -10, 10, 20]))
    shift.counted_cash = shift.expected_cash + variance
    shift.notes = None if not variance else ("Short" if variance < 0 else "Over") + " — counted at close"
    shift.closed_at = at
    shift.status = ShiftStatus.closed
    db.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--demo-sales", action="store_true", help="simulate 30 days of trading")
    parser.add_argument("--reset", action="store_true", help="drop all POS tables first")
    parser.add_argument("--yes", action="store_true", help="confirm --reset")
    args = parser.parse_args()

    print(f"Database: {engine.url.render_as_string(hide_password=True)}")
    if args.reset:
        if not args.yes:
            parser.error("--reset deletes ALL POS data; add --yes to confirm")
        reset()
    migrate()
    with SessionLocal() as db:
        seed_base(db)
        if args.demo_sales:
            seed_demo_sales(db)
        print(f"Products: {db.scalar(select(func.count(Product.id)))}, "
              f"customers: {db.scalar(select(func.count(Customer.id)))}")
    print("Done. Logins: admin/admin123, manager/manager123, cashier/cashier123 (change them!)")


if __name__ == "__main__":
    main()
