from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_roles
from ..models import AuditLog, Role, User
from ..schemas import AuditOut, UserOut

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/summary")
def summary(db: Session = Depends(get_db), _: User = Depends(require_roles(Role.admin))):
    users = db.query(User).filter(User.is_deleted.isnot(True)).order_by(User.id).all()
    approved = [u for u in users if (u.approval_status or "approved") == "approved"]
    by_role = {r.value: 0 for r in Role}
    for u in approved:
        by_role[u.role] += 1
    names = {u.id: u.full_name for u in users}
    recent = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(8).all()
    activity = []
    for r in recent:
        item = AuditOut.model_validate(r)
        item.user_name = names.get(r.user_id)
        activity.append(item)
    last_logins = sorted([u for u in approved if u.last_login_at], key=lambda u: u.last_login_at, reverse=True)[:6]
    return {
        "totals": {"users": len(approved), "active": sum(1 for u in approved if u.is_active), "deactivated": sum(1 for u in approved if not u.is_active),
                   "pending": sum(1 for u in users if u.approval_status == "pending")},
        "by_role": by_role,
        "users": [UserOut.model_validate(u) for u in approved],
        "pending": [UserOut.model_validate(u) for u in users if u.approval_status == "pending"],
        "last_logins": [UserOut.model_validate(u) for u in last_logins],
        "recent_activity": activity,
    }
