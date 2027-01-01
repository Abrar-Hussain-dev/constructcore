import re

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..deps import get_current_user, require_roles
from ..models import CostCategory, Material, Role, Setting, User
from ..settings_util import DEFAULTS, get_setting

router = APIRouter(prefix="/api", tags=["settings and master data"])


# ------------------------------------------------------------------ company settings
class SettingsIn(BaseModel):
    log_cutoff: str | None = None
    edit_lock_hours: int | None = Field(default=None, ge=1, le=168)
    price_tolerance: float | None = Field(default=None, ge=0, le=100)


def _settings(db: Session) -> dict:
    return {"log_cutoff": get_setting(db, "log_cutoff"), "edit_lock_hours": int(float(get_setting(db, "edit_lock_hours"))),
            "price_tolerance": float(get_setting(db, "price_tolerance")), "currency": get_setting(db, "currency")}


@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return _settings(db)


@router.put("/settings")
def update_settings(data: SettingsIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    changes = data.model_dump(exclude_unset=True)
    if "log_cutoff" in changes and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", changes["log_cutoff"] or ""):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter the cut-off time as HH:MM, for example 20:00")
    old = _settings(db)
    for k, v in changes.items():
        if k not in DEFAULTS:
            continue
        row = db.get(Setting, k)
        if row:
            row.value = str(v)
        else:
            db.add(Setting(key=k, value=str(v)))
    audit.log(db, admin, "update", "settings", None, old=old, new=changes)
    db.commit()
    return _settings(db)


# ------------------------------------------------------------------ materials
class MaterialIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    unit: str = Field(min_length=1, max_length=20)
    reorder_level: float = Field(default=0, ge=0)


class MaterialUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    unit: str | None = Field(default=None, min_length=1, max_length=20)
    reorder_level: float | None = Field(default=None, ge=0)


def _mat(m: Material) -> dict:
    return {"id": m.id, "name": m.name, "unit": m.unit, "reorder_level": m.reorder_level}


@router.get("/materials")
def list_materials(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return [_mat(m) for m in db.query(Material).filter(Material.is_archived.is_(False)).order_by(Material.name)]


@router.post("/materials", status_code=201)
def create_material(data: MaterialIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    if db.query(Material).filter(func.lower(Material.name) == data.name.lower(), Material.is_archived.is_(False)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "This material already exists")
    m = Material(**data.model_dump())
    db.add(m); db.flush()
    audit.log(db, admin, "create", "material", m.id, new=_mat(m))
    db.commit()
    return _mat(m)


@router.patch("/materials/{material_id}")
def update_material(material_id: int, data: MaterialUpdate, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    m = db.get(Material, material_id)
    if m is None or m.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Material not found")
    old = _mat(m)
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(m, k, v)
    audit.log(db, admin, "update", "material", m.id, old=old, new=_mat(m))
    db.commit()
    return _mat(m)


@router.delete("/materials/{material_id}", status_code=204)
def archive_material(material_id: int, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    m = db.get(Material, material_id)
    if m is None or m.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Material not found")
    m.is_archived = True
    audit.log(db, admin, "archive", "material", m.id)
    db.commit()


# ------------------------------------------------------------------ cost categories
class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)


def _cat(c: CostCategory) -> dict:
    return {"id": c.id, "name": c.name}


@router.get("/cost-categories")
def list_categories(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return [_cat(c) for c in db.query(CostCategory).filter(CostCategory.is_archived.is_(False)).order_by(CostCategory.id)]


@router.post("/cost-categories", status_code=201)
def create_category(data: CategoryIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    if db.query(CostCategory).filter(func.lower(CostCategory.name) == data.name.lower(), CostCategory.is_archived.is_(False)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "This category already exists")
    c = CostCategory(name=data.name)
    db.add(c); db.flush()
    audit.log(db, admin, "create", "cost_category", c.id, new=_cat(c))
    db.commit()
    return _cat(c)


@router.patch("/cost-categories/{cat_id}")
def rename_category(cat_id: int, data: CategoryIn, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    c = db.get(CostCategory, cat_id)
    if c is None or c.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    old = _cat(c)
    c.name = data.name
    audit.log(db, admin, "update", "cost_category", c.id, old=old, new=_cat(c))
    db.commit()
    return _cat(c)


@router.delete("/cost-categories/{cat_id}", status_code=204)
def archive_category(cat_id: int, db: Session = Depends(get_db), admin: User = Depends(require_roles(Role.admin))):
    c = db.get(CostCategory, cat_id)
    if c is None or c.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    c.is_archived = True
    audit.log(db, admin, "archive", "cost_category", c.id)
    db.commit()
