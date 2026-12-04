from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from ..deps import DB, AdminUser
from ..models import Role, User
from ..schemas import UserCreate, UserOut, UserUpdate
from ..security import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserOut])
def list_users(db: DB, _: AdminUser):
    return db.scalars(select(User).order_by(User.is_active.desc(), User.full_name)).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(data: UserCreate, db: DB, _: AdminUser):
    user = User(**data.model_dump(exclude={"password"}), password_hash=hash_password(data.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "Username or email already exists")
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: UserUpdate, db: DB, admin: AdminUser):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    changes = data.model_dump(exclude_unset=True)

    losing_admin = user.role == Role.admin and (
        changes.get("role", Role.admin) != Role.admin or changes.get("is_active") is False
    )
    if losing_admin:
        if user.id == admin.id:
            raise HTTPException(400, "You cannot remove your own admin access")
        admins = db.scalar(select(func.count(User.id)).where(User.role == Role.admin, User.is_active.is_(True)))
        if admins <= 1:
            raise HTTPException(400, "At least one active admin is required")

    if password := changes.pop("password", None):
        user.password_hash = hash_password(password)
    for k, v in changes.items():
        setattr(user, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, "Email already in use")
    db.refresh(user)
    return user
