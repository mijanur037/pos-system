export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const TOKEN_KEY = "pos_token";

export const auth = {
  get: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function errorMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{loc: [...], msg: "..."}]
    return detail
      .map((d: { loc?: unknown[]; msg?: string }) => `${String(d.loc?.slice(-1)[0] ?? "")}: ${d.msg}`)
      .join("; ");
  }
  return JSON.stringify(detail);
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = auth.get();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof URLSearchParams) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    auth.clear();
    // Plain module (not a component), so no router is available here; a hard redirect also drops stale state.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = errorMessage((await res.json()).detail);
    } catch {}
    throw new ApiError(res.status, msg);
  }
  return res;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await request(path, init);
  return res.status === 204 ? (undefined as T) : res.json();
}

/** Download an authenticated file (e.g. CSV export). */
export async function download(path: string) {
  const res = await request(path);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "export.csv";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export async function login(username: string, password: string) {
  const data = await api<{ access_token: string }>("/api/auth/login", {
    method: "POST",
    body: new URLSearchParams({ username, password }),
  });
  auth.set(data.access_token);
}

// Currency symbol comes from store settings; AppShell sets it before any page renders.
let currencySymbol = "৳";
export const setCurrencySymbol = (s: string) => (currencySymbol = s);

export const money = (v: string | number) =>
  `${currencySymbol}${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const num = (v: string | number) => Number(v).toLocaleString();

/** Local YYYY-MM-DD (toISOString would shift to UTC and give the wrong day near midnight). */
export const isoDate = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
};

export const fmtDateTime = (s: string) =>
  new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

// ---------- Types (mirror backend/app/schemas.py) ----------
export type Role = "admin" | "manager" | "cashier";
export type PaymentMethod = "cash" | "card" | "mobile";
export type MovementReason = "initial" | "sale" | "refund" | "restock" | "adjustment" | "damage";

export interface StoreSettings {
  store_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  currency_symbol: string;
  currency_code: string;
  tax_rate: string;
  receipt_footer: string | null;
  require_shift: boolean;
  loyalty_points_per_unit: string;
}

export interface User {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  role: Role;
  is_active: boolean;
  last_login_at: string | null;
}

export interface UserBrief {
  id: number;
  username: string;
  full_name: string;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  product_count: number;
}

export interface Product {
  id: number;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  category_id: number | null;
  category: { id: number; name: string } | null;
  price: string;
  cost: string;
  stock_qty: number;
  low_stock_threshold: number;
  is_active: boolean;
}

export interface StockMovement {
  id: number;
  product_id: number;
  product: { id: number; name: string; sku: string };
  user: UserBrief | null;
  change: number;
  balance_after: number;
  reason: MovementReason;
  reference: string | null;
  unit_cost: string | null;
  note: string | null;
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  loyalty_points: number;
  created_at: string;
}

export interface CustomerDetail extends Customer {
  total_spent: string;
  visits: number;
  last_visit: string | null;
}

export interface SaleItem {
  id: number;
  product_id: number | null;
  product_name: string;
  unit_price: string;
  quantity: number;
  line_total: string;
}

export interface Sale {
  id: number;
  invoice_no: string;
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  paid_amount: string;
  change_due: string;
  payment_method: PaymentMethod;
  payment_ref: string | null;
  status: "completed" | "refunded" | "void";
  notes: string | null;
  created_at: string;
  refunded_at: string | null;
  refund_reason: string | null;
  cashier: UserBrief;
  refunded_by: UserBrief | null;
  customer: { id: number; name: string; phone: string | null; loyalty_points: number } | null;
  items: SaleItem[];
}

export interface Shift {
  id: number;
  user: UserBrief;
  status: "open" | "closed";
  opened_at: string;
  closed_at: string | null;
  opening_cash: string;
  cash_sales: string | null;
  card_sales: string | null;
  mobile_sales: string | null;
  cash_refunds: string | null;
  expected_cash: string | null;
  counted_cash: string | null;
  sales_count: number | null;
  notes: string | null;
}

export interface LiveShift extends Shift {
  live_cash_sales: string;
  live_card_sales: string;
  live_mobile_sales: string;
  live_cash_refunds: string;
  live_expected_cash: string;
  live_sales_count: number;
}

export interface DailySummary {
  date: string;
  sales_count: number;
  revenue: string;
  items_sold: number;
}

export interface DashboardStats {
  today_revenue: string;
  today_sales: number;
  low_stock_count: number;
  product_count: number;
  last_7_days: DailySummary[];
  top_products: { product_id: number | null; product_name: string; quantity: number; revenue: string }[];
}

export interface Breakdown {
  key: string;
  count: number;
  revenue: string;
}

export interface SummaryReport {
  start: string;
  end: string;
  sales_count: number;
  items_sold: number;
  gross_sales: string;
  discounts: string;
  tax: string;
  net_revenue: string;
  cost_of_goods: string;
  gross_profit: string;
  avg_ticket: string;
  refunds_count: number;
  refunds_amount: string;
  daily: DailySummary[];
  by_payment: Breakdown[];
  by_cashier: Breakdown[];
  by_category: Breakdown[];
  top_products: {
    product_id: number | null;
    product_name: string;
    category: string | null;
    quantity: number;
    revenue: string;
    profit: string;
  }[];
}
