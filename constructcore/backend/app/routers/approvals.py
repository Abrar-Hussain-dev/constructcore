from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..deps import require_roles
from ..models import Role, User
from ..schemas import ApproveIn, RejectIn, UserOut

router = APIRouter(prefix="/api/approvals", tags=["approvals"])


def _pending(db: Session, user_id: int) -> User:
    u = db.query(User).filter(User.id == user_id, User.is_deleted.isnot(True)).first()
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Request not found")
    if (u.approval_status or "approved") != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "This request has already been handled")
    return u


@router.get("", response_model=list[UserOut])
def list_pending(db: Session = Depends(get_db), _: User = Depends(require_roles(Role.admin))):
    return db.query(User).filter(User.approval_status == "pending", User.is_deleted.isnot(True)).order_by(User.id).all()


@router.post("/{user_id}/approve", response_model=UserOut)
def approve(user_id: int, data: ApproveIn | None = None, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    u = _pending(db, user_id)
    if data and data.role is not None:
        u.role = data.role.value
    u.approval_status = "approved"
    u.is_active = True
    u.approval_note = None
    audit.log(db, admin, "approve", "user", u.id, old={"approval": "pending"}, new={"approval": "approved", "role": u.role})
    db.commit()
    return u


@router.post("/{user_id}/reject", response_model=UserOut)
def reject(user_id: int, data: RejectIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    u = _pending(db, user_id)
    u.approval_status = "rejected"
    u.is_active = False
    u.approval_note = (data.reason or "").strip() or None
    audit.log(db, admin, "reject", "user", u.id, old={"approval": "pending"}, new={"approval": "rejected", "reason": u.approval_note})
    db.commit()
    return u
