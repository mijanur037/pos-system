from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..deps import DB, CurrentUser
from ..models import Role, Shift, ShiftStatus
from ..schemas import ShiftClose, ShiftLive, ShiftOpen, ShiftOut
from ..services import open_shift_for, shift_totals

router = APIRouter(prefix="/api/shifts", tags=["shifts"])


def _live(db, shift: Shift) -> ShiftLive:
    t = shift_totals(db, shift)
    return ShiftLive(
        **ShiftOut.model_validate(shift).model_dump(),
        live_cash_sales=t["cash_sales"],
        live_card_sales=t["card_sales"],
        live_mobile_sales=t["mobile_sales"],
        live_cash_refunds=t["cash_refunds"],
        live_expected_cash=t["expected_cash"],
        live_sales_count=t["sales_count"],
    )


@router.get("/current", response_model=ShiftLive | None)
def current_shift(db: DB, user: CurrentUser):
    shift = open_shift_for(db, user.id)
    return _live(db, shift) if shift else None


@router.post("/open", response_model=ShiftLive, status_code=201)
def open_shift(data: ShiftOpen, db: DB, user: CurrentUser):
    if open_shift_for(db, user.id):
        raise HTTPException(400, "You already have an open shift")
    shift = Shift(user_id=user.id, opening_cash=data.opening_cash, status=ShiftStatus.open)
    db.add(shift)
    db.commit()
    db.refresh(shift)
    return _live(db, shift)


@router.post("/close", response_model=ShiftOut)
def close_shift(data: ShiftClose, db: DB, user: CurrentUser):
    shift = db.scalar(
        select(Shift)
        .where(Shift.user_id == user.id, Shift.status == ShiftStatus.open)
        .with_for_update()
    )
    if not shift:
        raise HTTPException(400, "You have no open shift")
    for k, v in shift_totals(db, shift).items():
        setattr(shift, k, v)
    shift.counted_cash = data.counted_cash
    shift.notes = data.notes
    shift.closed_at = datetime.now()
    shift.status = ShiftStatus.closed
    db.commit()
    db.refresh(shift)
    return shift


@router.get("", response_model=list[ShiftOut])
def list_shifts(
    db: DB,
    user: CurrentUser,
    start: date | None = None,
    end: date | None = None,
    limit: int = Query(100, le=500),
):
    stmt = select(Shift).options(selectinload(Shift.user)).order_by(Shift.opened_at.desc())
    if user.role == Role.cashier:
        stmt = stmt.where(Shift.user_id == user.id)
    if start:
        stmt = stmt.where(Shift.opened_at >= datetime.combine(start, time.min))
    if end:
        stmt = stmt.where(Shift.opened_at < datetime.combine(end + timedelta(days=1), time.min))
    shifts = db.scalars(stmt.limit(limit)).all()
    # Fill running totals for still-open shifts so the list is always meaningful
    out = []
    for s in shifts:
        o = ShiftOut.model_validate(s)
        if s.status == ShiftStatus.open:
            o = o.model_copy(update=shift_totals(db, s))
        out.append(o)
    return out
