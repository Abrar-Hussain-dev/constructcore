import os
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import audit
from ..config import UPLOAD_DIR
from ..db import get_db
from ..deps import get_current_user, require_roles
from ..models import (Attendance, DailyLog, LogMaterial, LogPhoto, Material, Notification, Project, Role, StockMovement,
                      Task, User, utcnow)
from ..settings_util import get_float, get_setting, now_pk, save_image, today_pk

router = APIRouter(prefix="/api", tags=["site operations"])
SUP, PM = Role.site_supervisor, Role.project_manager
MAX_BACKDATE_DAYS = 7
MAX_PHOTOS = 5


# ------------------------------------------------------------------ helpers
def stock_of(db: Session, project_id: int, material_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(StockMovement.quantity), 0.0)).filter(
        StockMovement.project_id == project_id, StockMovement.material_id == material_id).scalar())


def _lock_hours(db: Session) -> float:
    return get_float(db, "edit_lock_hours")


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _editable(db: Session, log: DailyLog) -> bool:
    """A supervisor may change a log for a limited time; a returned log may always be corrected."""
    if log.status == "returned":
        return True
    if log.status != "submitted":
        return False
    return utcnow() <= _aware(log.created_at) + timedelta(hours=_lock_hours(db))


def _baseline(db: Session, task: Task, except_id: int | None = None) -> float:
    q = db.query(DailyLog).filter(DailyLog.task_id == task.id, DailyLog.status.in_(["submitted", "verified"]))
    if except_id:
        q = q.filter(DailyLog.id != except_id)
    last = q.order_by(DailyLog.id.desc()).first()
    return float(last.progress_percent) if last else float(task.percent_complete or 0)


def compute_flags(db: Session, project_id: int, log_date: date, progress: float, baseline: float,
                  materials: list[tuple[int, float]], photo_count: int) -> list[str]:
    """Automatic consistency checks. A flag does not block the log; it tells the manager what to look at."""
    flags: list[str] = []
    if progress < baseline:
        flags.append(f"Progress went down compared with the last report ({baseline:g}% to {progress:g}%).")
    if progress - baseline > 40:
        flags.append(f"Large jump in progress (+{progress - baseline:g} points in one report).")
    if progress > baseline:
        workers = db.query(func.coalesce(func.sum(Attendance.workers_present), 0)).filter(
            Attendance.project_id == project_id, Attendance.att_date == log_date).scalar()
        if not workers:
            flags.append("Progress was reported but no workers were recorded for this day.")
    for mid, qty in materials:
        m = db.get(Material, mid)
        have = stock_of(db, project_id, mid)
        if m and qty > have:
            flags.append(f"Material use above stock: {m.name} ({qty:g} {m.unit} used, {have:g} {m.unit} in stock).")
    if photo_count == 0:
        flags.append("No photo is attached.")
    return flags


def _names(db: Session):
    return {u.id: u.full_name for u in db.query(User)}


def log_out(db: Session, log: DailyLog, names: dict | None = None, detail: bool = True) -> dict:
    names = names or _names(db)
    task, project = db.get(Task, log.task_id), db.get(Project, log.project_id)
    out = {
        "id": log.id, "project_id": log.project_id, "project_name": project.name if project else "", "task_id": log.task_id,
        "task_name": task.name if task else "", "wbs_code": task.wbs_code if task else None, "user_id": log.user_id,
        "user_name": names.get(log.user_id), "log_date": log.log_date, "progress_percent": log.progress_percent,
        "previous_percent": log.previous_percent, "description": log.description, "delay_reason": log.delay_reason,
        "status": log.status, "is_late": log.is_late, "late_reason": log.late_reason, "flags": log.flags or [], "quality": log.quality,
        "review_comment": log.review_comment, "verified_by_name": names.get(log.verified_by_id), "verified_at": log.verified_at,
        "created_at": log.created_at, "updated_at": log.updated_at, "editable": _editable(db, log),
    }
    photos = db.query(LogPhoto).filter(LogPhoto.log_id == log.id).all()
    out["photo_count"] = len(photos)
    if detail:
        out["photos"] = [{"id": p.id, "original_name": p.original_name, "content_type": p.content_type, "size_bytes": p.size_bytes} for p in photos]
        out["materials"] = [{"material_id": lm.material_id, "name": (db.get(Material, lm.material_id).name), "unit": db.get(Material, lm.material_id).unit,
                             "quantity": lm.quantity} for lm in db.query(LogMaterial).filter(LogMaterial.log_id == log.id)]
    return out


def _my_task(db: Session, user: User, task_id: int) -> Task:
    t = db.get(Task, task_id)
    if t is None or t.is_archived or t.assigned_to_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found among your assigned tasks")
    return t


def _pm_project_ids(db: Session, user: User):
    return db.query(Project.id).filter(Project.manager_id == user.id, Project.is_archived.is_(False))


def _log_for(db: Session, user: User, log_id: int) -> DailyLog:
    log = db.get(DailyLog, log_id)
    if log is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Log not found")
    if user.role == SUP.value and log.user_id == user.id:
        return log
    if user.role == PM.value:
        p = db.get(Project, log.project_id)
        if p and p.manager_id == user.id:
            return log
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Log not found")


def _notify(db: Session, user_id: int | None, kind: str, title: str, body: str, link: str):
    if user_id:
        db.add(Notification(user_id=user_id, kind=kind, title=title, body=body[:300], link=link))


# ------------------------------------------------------------------ my tasks
@router.get("/my-tasks")
def my_tasks(db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    today = today_pk()
    out = []
    for t in db.query(Task).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False)).order_by(Task.planned_start, Task.id):
        p = db.get(Project, t.project_id)
        if p is None or p.is_archived:
            continue
        last = db.query(DailyLog).filter(DailyLog.task_id == t.id, DailyLog.user_id == user.id).order_by(DailyLog.log_date.desc(), DailyLog.id.desc()).first()
        out.append({"id": t.id, "project_id": p.id, "project_name": p.name, "name": t.name, "wbs_code": t.wbs_code, "planned_start": t.planned_start,
                    "planned_finish": t.planned_finish, "percent_complete": t.percent_complete, "status": t.status,
                    "last_log_date": last.log_date if last else None, "last_log_status": last.status if last else None,
                    "logged_today": bool(last and last.log_date == today)})
    return out


# ------------------------------------------------------------------ daily logs
class MaterialUseIn(BaseModel):
    material_id: int
    quantity: float = Field(gt=0, le=1_000_000)


class PhotoIn(BaseModel):
    filename: str = Field(min_length=1, max_length=200)
    data: str


class DailyLogCreate(BaseModel):
    task_id: int
    log_date: date | None = None
    progress_percent: float = Field(ge=0, le=100)
    description: str = Field(min_length=3, max_length=2000)
    delay_reason: str | None = Field(default=None, max_length=1000)
    late_reason: str | None = Field(default=None, max_length=1000)
    materials: list[MaterialUseIn] = []
    photos: list[PhotoIn] = []


class DailyLogEdit(BaseModel):
    progress_percent: float | None = Field(default=None, ge=0, le=100)
    description: str | None = Field(default=None, min_length=3, max_length=2000)
    delay_reason: str | None = Field(default=None, max_length=1000)
    late_reason: str | None = Field(default=None, max_length=1000)


class ReturnIn(BaseModel):
    comment: str = Field(min_length=3, max_length=500)


def _late(db: Session, log_date: date) -> bool:
    now = now_pk()
    if log_date < now.date():
        return True
    h, m = (int(x) for x in get_setting(db, "log_cutoff").split(":"))
    return now.time() > now.time().replace(hour=h, minute=m, second=0, microsecond=0)


def _apply_flags(db: Session, log: DailyLog, materials: list[tuple[int, float]], photo_count: int, task: Task):
    log.previous_percent = _baseline(db, task, except_id=log.id)
    log.flags = compute_flags(db, log.project_id, log.log_date, log.progress_percent, log.previous_percent, materials, photo_count)
    log.quality = "flagged" if log.flags else "ok"


@router.post("/daily-logs", status_code=201)
def submit_log(data: DailyLogCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    task = _my_task(db, user, data.task_id)
    project = db.get(Project, task.project_id)
    if project is None or project.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    today = today_pk()
    log_date = data.log_date or today
    if log_date > today:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The date of a log cannot be in the future")
    if log_date < today - timedelta(days=MAX_BACKDATE_DAYS):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"A log can be sent for the last {MAX_BACKDATE_DAYS} days only. Ask your manager to correct older records.")
    if len(data.photos) > MAX_PHOTOS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"At most {MAX_PHOTOS} photos can be attached")
    mats: dict[int, float] = {}
    for m in data.materials:
        mat = db.get(Material, m.material_id)
        if mat is None or mat.is_archived:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the materials was not found")
        mats[m.material_id] = mats.get(m.material_id, 0) + m.quantity
    late = _late(db, log_date)
    if late and not (data.late_reason or "").strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "This log is late. Please write the reason.")
    saved = [save_image(f"logs/{project.id}", p.filename, p.data) for p in data.photos]   # validates every photo before anything is stored in the database
    log = DailyLog(project_id=project.id, task_id=task.id, user_id=user.id, log_date=log_date, progress_percent=data.progress_percent,
                   description=data.description.strip(), delay_reason=(data.delay_reason or "").strip() or None, is_late=late,
                   late_reason=(data.late_reason or "").strip() or None if late else None)
    db.add(log); db.flush()
    for mid, qty in mats.items():
        db.add(LogMaterial(log_id=log.id, material_id=mid, quantity=qty))
    for stored, ctype, size, safe in saved:
        db.add(LogPhoto(log_id=log.id, original_name=safe, stored_name=stored, content_type=ctype, size_bytes=size))
    _apply_flags(db, log, list(mats.items()), len(saved), task)
    audit.log(db, user, "submit", "daily_log", log.id, new={"task_id": task.id, "progress": log.progress_percent, "late": late, "flags": len(log.flags)}, project_id=project.id)
    _notify(db, project.manager_id, "log", "New daily log" + (" (flagged)" if log.flags else ""),
            f"{user.full_name} reported {log.progress_percent:g}% on {task.name} ({project.name}).", "/logs/review")
    db.commit()
    return log_out(db, log)


@router.get("/daily-logs")
def list_logs(status_filter: str | None = None, flagged: bool | None = None, late: bool | None = None, project_id: int | None = None, task_id: int | None = None,
              limit: int = 100, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP, PM))):
    q = db.query(DailyLog)
    if user.role == SUP.value:
        q = q.filter(DailyLog.user_id == user.id)
    else:
        q = q.filter(DailyLog.project_id.in_(_pm_project_ids(db, user)))
    if status_filter:
        q = q.filter(DailyLog.status == status_filter)
    if flagged is not None:
        q = q.filter(DailyLog.quality == ("flagged" if flagged else "ok"))
    if late is not None:
        q = q.filter(DailyLog.is_late.is_(late))
    if project_id:
        q = q.filter(DailyLog.project_id == project_id)
    if task_id:
        q = q.filter(DailyLog.task_id == task_id)
    names = _names(db)
    return [log_out(db, l, names, detail=False) for l in q.order_by(DailyLog.id.desc()).limit(min(limit, 300)).all()]


@router.get("/daily-logs/{log_id}")
def get_log(log_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP, PM))):
    return log_out(db, _log_for(db, user, log_id))


@router.patch("/daily-logs/{log_id}")
def edit_log(log_id: int, data: DailyLogEdit, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    log = _log_for(db, user, log_id)
    if not _editable(db, log):
        raise HTTPException(status.HTTP_409_CONFLICT, "This log is locked. Only a log that is waiting or was returned can be changed, and a waiting log only for a limited time.")
    changes = data.model_dump(exclude_unset=True)
    old = {k: getattr(log, k) for k in changes}
    for k, v in changes.items():
        setattr(log, k, v.strip() if isinstance(v, str) else v)
    if log.is_late and not (log.late_reason or "").strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "This log is late. Please write the reason.")
    mats = [(lm.material_id, lm.quantity) for lm in db.query(LogMaterial).filter(LogMaterial.log_id == log.id)]
    photos = db.query(LogPhoto).filter(LogPhoto.log_id == log.id).count()
    _apply_flags(db, log, mats, photos, db.get(Task, log.task_id))
    was_returned = log.status == "returned"
    log.status = "submitted"
    log.review_comment = None
    log.updated_at = utcnow()
    audit.log(db, user, "update", "daily_log", log.id, old=old, new={**changes, "resubmitted": was_returned}, project_id=log.project_id)
    if was_returned:
        _notify(db, db.get(Project, log.project_id).manager_id, "log", "Log corrected and sent again", f"{user.full_name} corrected a returned log.", "/logs/review")
    db.commit()
    return log_out(db, log)


@router.post("/daily-logs/{log_id}/photos", status_code=201)
def add_photo(log_id: int, data: PhotoIn, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    log = _log_for(db, user, log_id)
    if not _editable(db, log):
        raise HTTPException(status.HTTP_409_CONFLICT, "This log is locked")
    if db.query(LogPhoto).filter(LogPhoto.log_id == log.id).count() >= MAX_PHOTOS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"At most {MAX_PHOTOS} photos can be attached")
    stored, ctype, size, safe = save_image(f"logs/{log.project_id}", data.filename, data.data)
    db.add(LogPhoto(log_id=log.id, original_name=safe, stored_name=stored, content_type=ctype, size_bytes=size))
    audit.log(db, user, "upload", "log_photo", log.id, new={"name": safe}, project_id=log.project_id)
    db.commit()
    return log_out(db, log)


@router.get("/daily-logs/{log_id}/photos/{photo_id}")
def photo_file(log_id: int, photo_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP, PM))):
    log = _log_for(db, user, log_id)
    p = db.get(LogPhoto, photo_id)
    if p is None or p.log_id != log.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Photo not found")
    path = os.path.join(UPLOAD_DIR, "logs", str(log.project_id), p.stored_name)
    if not os.path.exists(path):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Photo not found on the server")
    return FileResponse(path, media_type=p.content_type, headers={"X-Content-Type-Options": "nosniff"})


@router.post("/daily-logs/{log_id}/verify")
def verify_log(log_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    log = _log_for(db, user, log_id)
    if log.status != "submitted":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a log that is waiting can be verified")
    task = db.get(Task, log.task_id)
    old = {"percent_complete": task.percent_complete, "status": task.status}
    task.percent_complete = log.progress_percent
    if task.actual_start is None and log.progress_percent > 0:
        task.actual_start = log.log_date
    if log.progress_percent >= 100:
        task.status, task.actual_finish = "completed", task.actual_finish or log.log_date
    elif log.progress_percent > 0:
        task.status, task.actual_finish = "in_progress", None
    for lm in db.query(LogMaterial).filter(LogMaterial.log_id == log.id):          # verified use reduces the stock
        db.add(StockMovement(project_id=log.project_id, material_id=lm.material_id, kind="consumption", quantity=-lm.quantity,
                             ref_type="daily_log", ref_id=log.id, user_id=user.id))
    log.status, log.verified_by_id, log.verified_at, log.review_comment = "verified", user.id, utcnow(), None
    audit.log(db, user, "verify", "daily_log", log.id, old=old, new={"percent_complete": task.percent_complete, "status": task.status}, project_id=log.project_id)
    _notify(db, log.user_id, "log", "Your log was verified", f"{task.name}: {log.progress_percent:g}% is now recorded.", "/my-logs")
    db.commit()
    return log_out(db, log)


@router.post("/daily-logs/{log_id}/return")
def return_log(log_id: int, data: ReturnIn, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    log = _log_for(db, user, log_id)
    if log.status != "submitted":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a log that is waiting can be returned")
    log.status, log.review_comment = "returned", data.comment.strip()
    audit.log(db, user, "return", "daily_log", log.id, new={"comment": log.review_comment}, project_id=log.project_id)
    _notify(db, log.user_id, "log", "Your log was returned", f"{db.get(Task, log.task_id).name}: {log.review_comment}", "/my-logs")
    db.commit()
    return log_out(db, log)


# ------------------------------------------------------------------ attendance
class AttendanceIn(BaseModel):
    project_id: int
    task_id: int | None = None
    att_date: date | None = None
    trade: str = Field(min_length=2, max_length=40)
    workers_present: int = Field(ge=0, le=1000)
    hours: float = Field(default=8, ge=0, le=24)


def _att_out(a: Attendance, names: dict, tasks: dict) -> dict:
    return {"id": a.id, "project_id": a.project_id, "task_id": a.task_id, "task_name": tasks.get(a.task_id), "att_date": a.att_date, "trade": a.trade,
            "workers_present": a.workers_present, "hours": a.hours, "user_name": names.get(a.user_id), "created_at": a.created_at}


def _supervisor_project(db: Session, user: User, project_id: int):
    ok = db.query(Task.id).filter(Task.project_id == project_id, Task.assigned_to_id == user.id, Task.is_archived.is_(False)).first()
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found among your assigned work")


@router.post("/attendance", status_code=201)
def add_attendance(data: AttendanceIn, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    _supervisor_project(db, user, data.project_id)
    if data.task_id:
        t = db.get(Task, data.task_id)
        if t is None or t.project_id != data.project_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The task is not part of this project")
    today = today_pk()
    d = data.att_date or today
    if d > today or d < today - timedelta(days=MAX_BACKDATE_DAYS):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"The date must be today or one of the last {MAX_BACKDATE_DAYS} days")
    a = Attendance(project_id=data.project_id, task_id=data.task_id, user_id=user.id, att_date=d, trade=data.trade.strip(), workers_present=data.workers_present, hours=data.hours)
    db.add(a); db.flush()
    audit.log(db, user, "create", "attendance", a.id, new={"trade": a.trade, "workers": a.workers_present, "date": d.isoformat()}, project_id=a.project_id)
    db.commit()
    return _att_out(a, _names(db), {})


@router.get("/attendance")
def list_attendance(project_id: int | None = None, att_date: date | None = None, limit: int = 100, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP, PM))):
    q = db.query(Attendance)
    if user.role == SUP.value:
        q = q.filter(Attendance.user_id == user.id)
    else:
        q = q.filter(Attendance.project_id.in_(_pm_project_ids(db, user)))
    if project_id:
        q = q.filter(Attendance.project_id == project_id)
    if att_date:
        q = q.filter(Attendance.att_date == att_date)
    names, tasks = _names(db), {t.id: t.name for t in db.query(Task)}
    return [_att_out(a, names, tasks) for a in q.order_by(Attendance.att_date.desc(), Attendance.id.desc()).limit(min(limit, 300))]


@router.delete("/attendance/{att_id}", status_code=204)
def delete_attendance(att_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    a = db.get(Attendance, att_id)
    if a is None or a.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Record not found")
    if utcnow() > _aware(a.created_at) + timedelta(hours=_lock_hours(db)):
        raise HTTPException(status.HTTP_409_CONFLICT, "This record is locked")
    audit.log(db, user, "delete", "attendance", a.id, old={"trade": a.trade, "workers": a.workers_present}, project_id=a.project_id)
    db.delete(a)
    db.commit()


# ------------------------------------------------------------------ task detail
@router.get("/tasks/{task_id}")
def task_detail(task_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM, SUP, Role.director))):
    t = db.get(Task, task_id)
    if t is None or t.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    p = db.get(Project, t.project_id)
    allowed = (user.role == PM.value and p.manager_id == user.id) or (user.role == SUP.value and t.assigned_to_id == user.id) or user.role == Role.director.value
    if not allowed:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    names = _names(db)
    logs = db.query(DailyLog).filter(DailyLog.task_id == t.id).order_by(DailyLog.log_date.desc(), DailyLog.id.desc()).all()
    used: dict[int, float] = {}
    for l in logs:
        if l.status == "verified":
            for lm in db.query(LogMaterial).filter(LogMaterial.log_id == l.id):
                used[lm.material_id] = used.get(lm.material_id, 0) + lm.quantity
    photos = [{"log_id": l.id, "photo_id": ph.id, "name": ph.original_name, "log_date": l.log_date}
              for l in logs for ph in db.query(LogPhoto).filter(LogPhoto.log_id == l.id)]
    return {"task": {"id": t.id, "name": t.name, "wbs_code": t.wbs_code, "planned_start": t.planned_start, "planned_finish": t.planned_finish,
                     "actual_start": t.actual_start, "actual_finish": t.actual_finish, "percent_complete": t.percent_complete, "status": t.status,
                     "assigned_to_id": t.assigned_to_id, "assigned_to": names.get(t.assigned_to_id)},
            "project": {"id": p.id, "name": p.name, "code": p.code},
            "logs": [log_out(db, l, names, detail=False) for l in logs],
            "materials_used": [{"name": db.get(Material, mid).name, "unit": db.get(Material, mid).unit, "quantity": q} for mid, q in used.items()],
            "photos": photos if user.role in (PM.value, SUP.value) else []}
