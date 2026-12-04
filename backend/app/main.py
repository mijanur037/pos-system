from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routers import (
    auth,
    categories,
    customers,
    products,
    reports,
    sales,
    shifts,
    store_settings,
    users,
)

# Schema is managed by Alembic: run `alembic upgrade head` (seed.py does it for you).
app = FastAPI(title="POS System API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

for r in (auth, users, store_settings, categories, products, customers, shifts, sales, reports):
    app.include_router(r.router)


@app.get("/api/health", tags=["health"])
def health():
    return {"status": "ok"}
