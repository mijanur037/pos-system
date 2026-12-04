from fastapi import APIRouter

from ..deps import DB, AdminUser, CurrentUser
from ..schemas import SettingsIn, SettingsOut
from ..services import get_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("", response_model=SettingsOut)
def read_settings(db: DB, _: CurrentUser):
    return get_settings(db)


@router.put("", response_model=SettingsOut)
def update_settings(data: SettingsIn, db: DB, _: AdminUser):
    s = get_settings(db)
    for k, v in data.model_dump().items():
        setattr(s, k, v)
    db.commit()
    db.refresh(s)
    return s
