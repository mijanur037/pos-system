# POS System

Point-of-sale for a retail shop: **MySQL / MariaDB** database, **Python (FastAPI)** backend, **Next.js** frontend.

## Features

| Area | What it does |
|---|---|
| **Register** | Barcode scan / search, category filter, cart, customer lookup & quick-add, discount, VAT, cash / card / mobile payment with slip or transaction ref, quick-cash buttons and change, hold & resume sales, printable 80mm receipt with store details. Shortcuts: **F2** search · **F4** customer · **F8** hold · **F9** charge |
| **Shifts & cash drawer** | Cashier opens a shift with a counted float; on close the system computes expected cash (float + cash sales − cash refunds) against the counted amount and shows short/over. Shift history for managers |
| **Sales** | Searchable history (date, status, payment, invoice no), receipt reprint, manager refunds with a reason (stock returned, loyalty reversed, cash paid from the refunder's drawer), CSV export |
| **Products** | Create/edit, categories, units, cost & margin, barcode, low-stock alerts, deactivate, CSV export with stock value |
| **Inventory** | Receive stock (updates weighted-average cost), write-offs, count corrections. Every stock change (sale, refund, receipt, adjustment) is logged with the running balance |
| **Customers** | Contacts, loyalty points, visits, lifetime spend, purchase history |
| **Reports** | Any date range: revenue, gross profit & margin, average sale, refunds, daily chart, by payment method / cashier / category, top 20 products with profit |
| **Users & roles** | `cashier` sells · `manager` also runs stock, refunds, reports · `admin` also manages users & settings. Login lockout after repeated failures |
| **Settings** | Store name/address/phone, receipt footer, currency, VAT rate, loyalty rate, shift requirement |

Money is stored as exact decimals. Invoices are sequential (`INV-0000001`). Checkout locks stock rows so two tills can't oversell. Sold items keep a snapshot of name, price and cost, so editing a product never rewrites past sales or profit.

## Project layout

```
backend/                FastAPI + SQLAlchemy + Alembic
  app/models.py         tables
  app/services.py       checkout, refunds, stock ledger, shift totals (business rules live here)
  app/routers/          auth, users, settings, categories, products, customers, shifts, sales, reports
  migrations/           Alembic schema migrations
  seed.py               migrate + starter data (+ optional demo history)
frontend/               Next.js (App Router, TypeScript, Tailwind)
  src/app/(app)/        pos, dashboard, sales, customers, products, inventory, shifts, reports, users, settings
database/schema.sql     reference DDL (generated; the real schema comes from Alembic)
```

## Setup

### 1. Database

**On this PC (XAMPP):** start MySQL from the XAMPP Control Panel (it's MariaDB 10.4). `pos_db` and the
`pos_user` / `pos_password` login already exist. **Stop MySQL from the Control Panel before shutting the PC down**:
killing it mid-write corrupts its Aria log files and it won't start again.

Elsewhere, create a database and user on MySQL 8+ / MariaDB 10.4+:

```sql
CREATE DATABASE pos_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'pos_user'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON pos_db.* TO 'pos_user'@'localhost';
```

or use Docker: `docker compose up -d`.

### 2. Backend (http://localhost:8000, API docs at /docs)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate             # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                # set DATABASE_URL and a random JWT_SECRET
python seed.py                        # create/upgrade tables + store settings, users, 77-product catalog
python seed.py --demo-sales           # optional: also 30 days of simulated sales, shifts, restocks
uvicorn app.main:app --reload
```

`python seed.py --reset --yes` drops **all** POS tables first. Use it only for a demo database.

### 3. Frontend (http://localhost:3000)

```powershell
cd frontend
copy .env.local.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev
```

### Logins

| User | Password | Role |
|---|---|---|
| admin | admin123 | admin |
| manager | manager123 | manager |
| cashier | cashier123 | cashier |
| cashier2 | cashier123 | cashier |

**Change these before real use.** Use *Change password* in the sidebar, or *Users* as admin.

## Going live checklist

1. Run `python seed.py` **without** `--demo-sales` on a fresh database. Then, as admin, open *Products* and deactivate
   the sample catalog or replace it with yours (CSV export shows the columns).
2. *Settings*: store name, address, phone, VAT rate, receipt footer (BIN / return policy).
3. *Users*: create a login per staff member, change or disable the demo accounts.
4. Set a long random `JWT_SECRET` in `backend/.env`; restrict `CORS_ORIGINS` to the frontend's real URL.
5. Production run: `npm run build && npm start` for the frontend, and
   `uvicorn app.main:app --host 0.0.0.0 --port 8000` for the backend (single worker: the login lockout is in-memory).
6. Back up the database daily, e.g. `mysqldump -u root pos_db > pos_db_YYYYMMDD.sql`.

## Changing the schema

Edit `backend/app/models.py`, then:

```powershell
alembic revision --autogenerate -m "describe the change"
alembic upgrade head
```

Review the generated file in `migrations/versions/` before applying it to a database with real data.
