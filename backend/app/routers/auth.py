import time
from collections import defaultdict
from datetime import datetime
from threading import Lock
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select

from ..config import settings
from ..deps import DB, CurrentUser
from ..models import User
from ..schemas import PasswordChange, Token, UserOut
from ..security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

# In-memory brute-force protection (per username + client IP). Fine for a single
# backend process; use Redis or similar if you run several workers.
_failures: dict[str, list[float]] = defaultdict(list)
_lock = Lock()


def _key(request: Request, username: str) -> str:
    return f"{username.lower()}|{request.client.host if request.client else '?'}"


def _check_locked(key: str) -> None:
    window = settings.login_lockout_minutes * 60
    with _lock:
        recent = [t for t in _failures[key] if time.time() - t < window]
        _failures[key] = recent
        if len(recent) >= settings.login_max_attempts:
            wait = int(window - (time.time() - recent[0])) + 1
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                f"Too many failed attempts. Try again in {wait // 60 + 1} minute(s).",
            )


@router.post("/login", response_model=Token)
def login(request: Request, db: DB, form: Annotated[OAuth2PasswordRequestForm, Depends()]):
    key = _key(request, form.username)
    _check_locked(key)
    user = db.scalar(select(User).where(User.username == form.username))
    if not user or not verify_password(form.password, user.password_hash):
        with _lock:
            _failures[key].append(time.time())
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect username or password")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is disabled")
    with _lock:
        _failures.pop(key, None)
    user.last_login_at = datetime.now()
    db.commit()
    return Token(access_token=create_access_token(str(user.id), user.role.value))


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.post("/change-password", status_code=204)
def change_password(data: PasswordChange, db: DB, user: CurrentUser):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    user.password_hash = hash_password(data.new_password)
    db.commit()
