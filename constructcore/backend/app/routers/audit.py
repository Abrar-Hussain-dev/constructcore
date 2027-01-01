from fastapi import APIRouter, Depends
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_roles
from ..models import AuditLog, Project, Role, User
from ..schemas import AuditOut

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("", response_model=list[AuditOut])
def list_audit(entity: str | None = None, project_id: int | None = None, limit: int = 100,
               db: Session = Depends(get_db),
               user: User = Depends(require_roles(Role.admin, Role.director, Role.project_manager))):
    """Read-only. Admin and Director see everything; a Project Manager sees entries of own projects."""
    q = db.query(AuditLog)
    if user.role == Role.project_manager.value:
        own = db.query(Project.id).filter(Project.manager_id == user.id)
        q = q.filter(or_(AuditLog.project_id.in_(own), AuditLog.user_id == user.id))
    if entity:
        q = q.filter(AuditLog.entity == entity)
    if project_id:
        q = q.filter(AuditLog.project_id == project_id)
    rows = q.order_by(AuditLog.id.desc()).limit(min(limit, 500)).all()
    names = {u.id: u.full_name for u in db.query(User).filter(User.id.in_({r.user_id for r in rows if r.user_id}))}
    out = []
    for r in rows:
        item = AuditOut.model_validate(r)
        item.user_name = names.get(r.user_id)
        out.append(item)
    return out
