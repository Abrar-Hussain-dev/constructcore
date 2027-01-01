from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .db import get_db
from .models import Project, Role, Task, User
from .security import decode_access_token

_bearer = HTTPBearer(auto_error=False)


def usable(user: User) -> bool:
    return bool(user.is_active) and not user.is_deleted and (user.approval_status or "approved") == "approved"


def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
                     db: Session = Depends(get_db)) -> User:
    """The signed-in user. The role always comes from the database, never from the token."""
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = decode_access_token(creds.credentials)
        user = db.get(User, int(payload["sub"]))
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    if user is None or not usable(user):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found or inactive")
    return user


def require_roles(*roles: Role):
    allowed = {r.value for r in roles}

    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role is not allowed to do this")
        return user

    return checker


def visible_project_ids_query(db: Session, user: User):
    """Projects a user may READ (admin has no access to project data)."""
    q = db.query(Project).filter(Project.is_archived.is_(False))
    if user.role == Role.project_manager.value:
        q = q.filter(Project.manager_id == user.id)
    elif user.role == Role.site_supervisor.value:
        assigned = db.query(Task.project_id).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False))
        q = q.filter(Project.id.in_(assigned))
    return q


def get_readable_project(db: Session, user: User, project_id: int) -> Project:
    project = visible_project_ids_query(db, user).filter(Project.id == project_id).first()
    if project is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return project


def get_managed_project(db: Session, user: User, project_id: int) -> Project:
    """Project the user may CHANGE: only the Project Manager who owns it."""
    project = db.get(Project, project_id)
    if project is None or project.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if project.manager_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only manage your own projects")
    return project
