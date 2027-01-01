from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..deps import get_current_user
from ..models import Notification, Role, User
from ..schemas import LoginIn, MeOut, RegisterIn, TokenOut
from ..security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def me_out(user: User) -> MeOut:
    return MeOut(id=user.id, username=user.username, full_name=user.full_name, role=user.role, is_active=user.is_active, email=user.email, mobile=user.mobile)


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    ident = data.username.strip()
    user = db.query(User).filter(func.lower(User.username) == ident.lower(), User.is_deleted.isnot(True)).first()
    if user is None and "@" in ident:
        user = db.query(User).filter(func.lower(User.email) == ident.lower(), User.is_deleted.isnot(True)).first()
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong username or password")
    st = user.approval_status or "approved"
    if st == "pending":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your registration is waiting for approval by an administrator")
    if st == "rejected":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your registration request was not approved" + (f": {user.approval_note}" if user.approval_note else ""))
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is deactivated")
    user.last_login_at = datetime.now(timezone.utc)
    audit.log(db, user, "login", "user", user.id)
    db.commit()
    return TokenOut(access_token=create_access_token(user.id, user.role), user=me_out(user))


ROLE_TEXT = {"project_manager": "Project Manager", "site_supervisor": "Site Supervisor", "procurement": "Procurement", "finance": "Finance", "director": "Director"}


@router.post("/register", status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    """Public sign-up for any working role. The account stays inactive until an administrator approves it."""
    if db.query(User).filter(func.lower(User.username) == data.username.lower()).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "This username is already taken")
    if db.query(User).filter(func.lower(User.email) == data.email, User.is_deleted.isnot(True)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(username=data.username, full_name=data.full_name, email=data.email, mobile=data.mobile,
                role=data.role.value, password_hash=hash_password(data.password), is_active=False, approval_status="pending")
    db.add(user)
    db.flush()
    for admin in db.query(User).filter(User.role == Role.admin.value, User.is_active.is_(True), User.is_deleted.isnot(True)):
        db.add(Notification(user_id=admin.id, kind="registration", title="New registration request",
                            body=f"{user.full_name} ({user.email}) asked for a {ROLE_TEXT[data.role.value]} account.", link="/approvals"))
    audit.log(db, None, "register", "user", user.id, new={"username": user.username, "role": user.role, "approval": "pending"})
    db.commit()
    return {"message": "Your request was sent. An administrator will review it, and you can sign in after it is approved."}


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(get_current_user)):
    return me_out(user)
