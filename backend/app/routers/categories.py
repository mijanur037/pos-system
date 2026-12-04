from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from ..deps import DB, CurrentUser, ManagerUser
from ..models import Category, Product
from ..schemas import CategoryIn, CategoryOut

router = APIRouter(prefix="/api/categories", tags=["categories"])


@router.get("", response_model=list[CategoryOut])
def list_categories(db: DB, _: CurrentUser):
    rows = db.execute(
        select(Category, func.count(Product.id))
        .outerjoin(Product, (Product.category_id == Category.id) & Product.is_active.is_(True))
        .group_by(Category.id)
        .order_by(Category.name)
    ).all()
    return [CategoryOut(id=c.id, name=c.name, description=c.description, product_count=n) for c, n in rows]


@router.post("", response_model=CategoryOut, status_code=201)
def create_category(data: CategoryIn, db: DB, _: ManagerUser):
    cat = Category(**data.model_dump())
    db.add(cat)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "Category already exists")
    db.refresh(cat)
    return CategoryOut(id=cat.id, name=cat.name, description=cat.description)


@router.put("/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, data: CategoryIn, db: DB, _: ManagerUser):
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(404, "Category not found")
    for k, v in data.model_dump().items():
        setattr(cat, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "Category already exists")
    return CategoryOut(id=cat.id, name=cat.name, description=cat.description)


@router.delete("/{category_id}", status_code=204)
def delete_category(category_id: int, db: DB, _: ManagerUser):
    """Products in the category become uncategorised (FK is ON DELETE SET NULL)."""
    cat = db.get(Category, category_id)
    if not cat:
        raise HTTPException(404, "Category not found")
    db.delete(cat)
    db.commit()
