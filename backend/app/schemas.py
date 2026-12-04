from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from .models import MovementReason, PaymentMethod, Role, SaleStatus, ShiftStatus


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Store settings ----------
class SettingsIn(BaseModel):
    store_name: str = Field(min_length=1, max_length=120)
    address: str | None = None
    phone: str | None = None
    email: EmailStr | None = None
    currency_symbol: str = Field(min_length=1, max_length=8)
    currency_code: str = Field(min_length=3, max_length=3)
    tax_rate: Decimal = Field(ge=0, le=1)  # 0.15 = 15%
    receipt_footer: str | None = None
    require_shift: bool = True
    loyalty_points_per_unit: Decimal = Field(ge=0)


class SettingsOut(ORM, SettingsIn):
    pass


# ---------- Auth / Users ----------
class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserBase(BaseModel):
    username: str = Field(min_length=3, max_length=50, pattern=r"^[A-Za-z0-9_.-]+$")
    full_name: str = Field(min_length=1, max_length=120)
    email: EmailStr | None = None
    role: Role = Role.cashier


class UserCreate(UserBase):
    password: str = Field(min_length=8)


class UserUpdate(BaseModel):
    full_name: str | None = None
    email: EmailStr | None = None
    role: Role | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8)


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


class UserOut(ORM, UserBase):
    id: int
    is_active: bool
    last_login_at: datetime | None = None


class UserBrief(ORM):
    id: int
    username: str
    full_name: str


# ---------- Categories ----------
class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = None


class CategoryOut(ORM, CategoryIn):
    id: int
    product_count: int = 0


# ---------- Products ----------
class ProductBase(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    barcode: str | None = None
    name: str = Field(min_length=1, max_length=200)
    unit: str = "pcs"
    category_id: int | None = None
    price: Decimal = Field(ge=0)
    cost: Decimal = Field(default=Decimal("0"), ge=0)
    low_stock_threshold: int = Field(default=5, ge=0)
    is_active: bool = True


class ProductCreate(ProductBase):
    stock_qty: int = Field(default=0, ge=0)  # opening stock, recorded as an 'initial' movement


class ProductUpdate(BaseModel):
    # Stock is deliberately not editable here: use /stock so every change is logged.
    sku: str | None = None
    barcode: str | None = None
    name: str | None = None
    unit: str | None = None
    category_id: int | None = None
    price: Decimal | None = Field(default=None, ge=0)
    cost: Decimal | None = Field(default=None, ge=0)
    low_stock_threshold: int | None = Field(default=None, ge=0)
    is_active: bool | None = None


class CategoryBrief(ORM):
    id: int
    name: str


class ProductOut(ORM, ProductBase):
    id: int
    stock_qty: int
    category: CategoryBrief | None = None


class StockChange(BaseModel):
    reason: MovementReason  # restock | adjustment | damage
    quantity: int  # restock/damage: positive amount; adjustment: signed delta
    unit_cost: Decimal | None = Field(default=None, ge=0)  # restock: updates product cost
    reference: str | None = None
    note: str | None = None


class ProductBrief(ORM):
    id: int
    name: str
    sku: str


class StockMovementOut(ORM):
    id: int
    product_id: int
    product: ProductBrief
    user: UserBrief | None
    change: int
    balance_after: int
    reason: MovementReason
    reference: str | None
    unit_cost: Decimal | None
    note: str | None
    created_at: datetime


# ---------- Customers ----------
class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = None
    email: EmailStr | None = None
    address: str | None = None


class CustomerOut(ORM, CustomerIn):
    id: int
    loyalty_points: int
    created_at: datetime


class CustomerDetail(CustomerOut):
    total_spent: Decimal
    visits: int
    last_visit: datetime | None


# ---------- Shifts ----------
class ShiftOpen(BaseModel):
    opening_cash: Decimal = Field(ge=0)


class ShiftClose(BaseModel):
    counted_cash: Decimal = Field(ge=0)
    notes: str | None = None


class ShiftOut(ORM):
    id: int
    user: UserBrief
    status: ShiftStatus
    opened_at: datetime
    closed_at: datetime | None
    opening_cash: Decimal
    cash_sales: Decimal | None
    card_sales: Decimal | None
    mobile_sales: Decimal | None
    cash_refunds: Decimal | None
    expected_cash: Decimal | None
    counted_cash: Decimal | None
    sales_count: int | None
    notes: str | None


class ShiftLive(ShiftOut):
    """Open shift with running totals computed on the fly."""

    live_cash_sales: Decimal
    live_card_sales: Decimal
    live_mobile_sales: Decimal
    live_cash_refunds: Decimal
    live_expected_cash: Decimal
    live_sales_count: int


# ---------- Sales ----------
class SaleItemIn(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)


class SaleCreate(BaseModel):
    items: list[SaleItemIn] = Field(min_length=1)
    customer_id: int | None = None
    discount: Decimal = Field(default=Decimal("0"), ge=0)
    payment_method: PaymentMethod = PaymentMethod.cash
    paid_amount: Decimal = Field(ge=0)
    payment_ref: str | None = None
    notes: str | None = None


class RefundIn(BaseModel):
    reason: str = Field(min_length=1, max_length=255)


class SaleItemOut(ORM):
    id: int
    product_id: int | None
    product_name: str
    unit_price: Decimal
    quantity: int
    line_total: Decimal


class CustomerBrief(ORM):
    id: int
    name: str
    phone: str | None
    loyalty_points: int


class SaleOut(ORM):
    id: int
    invoice_no: str
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal
    paid_amount: Decimal
    change_due: Decimal
    payment_method: PaymentMethod
    payment_ref: str | None
    status: SaleStatus
    notes: str | None
    created_at: datetime
    refunded_at: datetime | None
    refund_reason: str | None
    cashier: UserBrief
    refunded_by: UserBrief | None
    customer: CustomerBrief | None = None
    items: list[SaleItemOut]


# ---------- Reports ----------
class DailySummary(BaseModel):
    date: str
    sales_count: int
    revenue: Decimal
    items_sold: int


class TopProduct(BaseModel):
    product_id: int | None
    product_name: str
    quantity: int
    revenue: Decimal


class DashboardStats(BaseModel):
    today_revenue: Decimal
    today_sales: int
    low_stock_count: int
    product_count: int
    last_7_days: list[DailySummary]
    top_products: list[TopProduct]


class Breakdown(BaseModel):
    key: str
    count: int
    revenue: Decimal


class ProductPerformance(BaseModel):
    product_id: int | None
    product_name: str
    category: str | None
    quantity: int
    revenue: Decimal
    profit: Decimal


class SummaryReport(BaseModel):
    start: str
    end: str
    sales_count: int
    items_sold: int
    gross_sales: Decimal  # before discount
    discounts: Decimal
    tax: Decimal
    net_revenue: Decimal  # total collected (incl. tax)
    cost_of_goods: Decimal
    gross_profit: Decimal  # (net revenue - tax) - cost
    avg_ticket: Decimal
    refunds_count: int
    refunds_amount: Decimal
    daily: list[DailySummary]
    by_payment: list[Breakdown]
    by_cashier: list[Breakdown]
    by_category: list[Breakdown]
    top_products: list[ProductPerformance]
