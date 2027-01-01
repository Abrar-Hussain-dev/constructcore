from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..deps import require_roles
from ..models import AuditLog, Project, Role, Task, User
from ..schemas import AuditOut, UserCreate, UserDetailOut, UserOut, UserUpdate
from ..security import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


def _live(q):
    return q.filter(User.is_deleted.isnot(True))


def _email_taken(db: Session, email: str, except_id: int | None = None) -> bool:
    q = _live(db.query(User)).filter(func.lower(User.email) == email.lower())
    if except_id:
        q = q.filter(User.id != except_id)
    return q.first() is not None


def _active_admins(db: Session) -> int:
    return _live(db.query(User)).filter(User.role == Role.admin.value, User.is_active.is_(True)).count()


@router.get("", response_model=list[UserOut])
def list_users(role: Role | None = None, q: str | None = None, db: Session = Depends(get_db),
               _: User = Depends(require_roles(Role.admin, Role.director, Role.project_manager))):
    query = _live(db.query(User)).order_by(User.id)
    if role:
        query = query.filter(User.role == role.value)
    if q:
        like = f"%{q.lower()}%"
        query = query.filter(or_(func.lower(User.full_name).like(like), func.lower(User.username).like(like), func.lower(User.email).like(like)))
    return query.all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(data: UserCreate, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    if db.query(User).filter(func.lower(User.username) == data.username.lower()).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Username already exists")
    if _email_taken(db, data.email):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(username=data.username, full_name=data.full_name, email=data.email, mobile=data.mobile, role=data.role.value,
                password_hash=hash_password(data.password), approval_status="approved")
    db.add(user)
    db.flush()
    audit.log(db, admin, "create", "user", user.id, new={"username": user.username, "role": user.role, "email": user.email})
    db.commit()
    return user


@router.get("/{user_id}", response_model=UserDetailOut)
def user_profile(user_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(Role.admin))):
    user = _live(db.query(User)).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    projects = db.query(Project).filter(Project.manager_id == user.id, Project.is_archived.is_(False)).count()
    tasks = db.query(Task).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False)).count()
    done = db.query(Task).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False), Task.percent_complete >= 100).count()
    logins = db.query(AuditLog).filter(AuditLog.user_id == user.id, AuditLog.action == "login").count()
    activity = db.query(AuditLog).filter(AuditLog.user_id == user.id).order_by(AuditLog.id.desc()).limit(12).all()
    out = UserDetailOut.model_validate(user)
    out.stats = {"projects_managed": projects, "tasks_assigned": tasks, "tasks_completed": done, "logins": logins}
    out.recent_activity = [AuditOut.model_validate(a) for a in activity]
    return out


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: UserUpdate, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    user = _live(db.query(User)).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    changes = data.model_dump(exclude_unset=True)
    if user.id == admin.id and (changes.get("is_active") is False or ("role" in changes and changes["role"] != Role.admin)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot deactivate or demote your own admin account")
    if user.role == Role.admin.value and user.id != admin.id and _active_admins(db) <= 1 and (
            changes.get("is_active") is False or ("role" in changes and changes["role"] != Role.admin)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The system needs at least one active administrator")
    if "email" in changes and changes["email"] and _email_taken(db, changes["email"], user.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Another account already uses this email")
    old, new = {}, {}
    for field, value in changes.items():
        if field == "password":
            user.password_hash = hash_password(value)
            new["password"] = "changed"
        else:
            value = value.value if isinstance(value, Role) else value
            old[field] = getattr(user, field)
            setattr(user, field, value)
            new[field] = value
    audit.log(db, admin, "update", "user", user.id, old=old, new=new)
    db.commit()
    return user


@router.delete("/{user_id}", status_code=204)
def delete_user(user_id: int, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    """Removes the person from the system. The record is kept (without the username and email) so the audit trail stays complete."""
    user = _live(db.query(User)).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if user.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot delete your own account")
    if user.role == Role.admin.value and user.is_active and _active_admins(db) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The system needs at least one active administrator")
    owned = db.query(Project).filter(Project.manager_id == user.id, Project.is_archived.is_(False)).count()
    if owned:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{user.full_name} manages {owned} active project(s). Hand the projects over first, or deactivate the account instead.")
    open_tasks = db.query(Task).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False)).count()
    if open_tasks:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{user.full_name} is assigned to {open_tasks} task(s). Reassign them first, or deactivate the account instead.")
    audit.log(db, admin, "delete", "user", user.id, old={"username": user.username, "full_name": user.full_name, "role": user.role})
    user.is_deleted = True
    user.is_active = False
    user.deleted_at = datetime.now(timezone.utc)
    user.username = f"{user.username}~deleted{user.id}"[:50]
    user.email = None
    db.commit()
