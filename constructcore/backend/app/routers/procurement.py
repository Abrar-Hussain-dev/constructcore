import re
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import audit
from ..costing import committed_by_category, default_po_category, po_paid, po_value
from ..db import get_db
from ..deps import require_roles
from ..models import (BudgetLine, CostCategory, Expense, Delivery, DeliveryLine, Material, MaterialRate, MaterialRequirement, Notification, POLine, Project, PurchaseOrder, Role,
                      StockMovement, Supplier, Task, User)
from ..schemas import clean_email
from ..settings_util import get_float, today_pk
from .site import stock_of

router = APIRouter(prefix="/api", tags=["procurement and stock"])
PROC, PM, FIN, SUP, DIR = Role.procurement, Role.project_manager, Role.finance, Role.site_supervisor, Role.director
READERS = (PROC, PM, FIN, DIR)


def visible_projects(db: Session, user: User):
    q = db.query(Project.id).filter(Project.is_archived.is_(False))
    if user.role == PM.value:
        q = q.filter(Project.manager_id == user.id)
    elif user.role == SUP.value:
        q = q.filter(Project.id.in_(db.query(Task.project_id).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False))))
    return q


def _check_project(db: Session, user: User, project_id: int) -> Project:
    if db.query(Project.id).filter(Project.id == project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return db.get(Project, project_id)


def _notify(db: Session, user_id: int | None, kind: str, title: str, body: str, link: str):
    if user_id:
        db.add(Notification(user_id=user_id, kind=kind, title=title, body=body[:300], link=link))


# ------------------------------------------------------------------ suppliers
PHONE = re.compile(r"^\+?[\d][\d\s\-()]{5,19}$")


class SupplierIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    contact_person: str | None = Field(default=None, max_length=120)
    phone: str
    email: str | None = None
    address: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=80)
    materials_text: str | None = Field(default=None, max_length=255)

    @field_validator("phone")
    @classmethod
    def _p(cls, v):
        if not PHONE.match(v.strip()):
            raise ValueError("Enter a valid phone number such as 0300 1234567 or 051 1234567")
        return v.strip()

    @field_validator("email", "contact_person", "address", "city", "materials_text", mode="before")
    @classmethod
    def _blank(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return None if v is None else clean_email(v)


class SupplierUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    contact_person: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    city: str | None = None
    materials_text: str | None = None

    @field_validator("phone")
    @classmethod
    def _p(cls, v):
        if v is not None and not PHONE.match(v.strip()):
            raise ValueError("Enter a valid phone number such as 0300 1234567 or 051 1234567")
        return None if v is None else v.strip()

    @field_validator("email", "contact_person", "address", "city", "materials_text", mode="before")
    @classmethod
    def _blank(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return None if v is None else clean_email(v)


def _sup(db: Session, s: Supplier) -> dict:
    orders = db.query(PurchaseOrder).filter(PurchaseOrder.supplier_id == s.id, PurchaseOrder.status != "cancelled").all()
    delivered = [o for o in orders if o.expected_date and o.status in ("part_delivered", "closed")]
    on_time = 0
    for o in delivered:
        last = db.query(func.max(Delivery.delivery_date)).filter(Delivery.po_id == o.id).scalar()
        if last and last <= o.expected_date:
            on_time += 1
    return {"id": s.id, "name": s.name, "contact_person": s.contact_person, "phone": s.phone, "email": s.email, "address": s.address, "city": s.city,
            "materials_text": s.materials_text, "orders_count": len(orders), "on_time_rate": round(100 * on_time / len(delivered)) if delivered else None}


@router.get("/suppliers")
def list_suppliers(q: str | None = None, db: Session = Depends(get_db), _: User = Depends(require_roles(*READERS))):
    query = db.query(Supplier).filter(Supplier.is_archived.is_(False)).order_by(Supplier.name)
    if q:
        like = f"%{q.lower()}%"
        query = query.filter(func.lower(Supplier.name).like(like) | func.lower(func.coalesce(Supplier.materials_text, "")).like(like) | func.lower(func.coalesce(Supplier.city, "")).like(like))
    return [_sup(db, s) for s in query]


@router.post("/suppliers", status_code=201)
def create_supplier(data: SupplierIn, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    if db.query(Supplier).filter(func.lower(Supplier.name) == data.name.lower(), Supplier.is_archived.is_(False)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "A supplier with this name already exists")
    s = Supplier(**data.model_dump())
    db.add(s); db.flush()
    audit.log(db, user, "create", "supplier", s.id, new={"name": s.name, "phone": s.phone})
    db.commit()
    return _sup(db, s)


@router.patch("/suppliers/{supplier_id}")
def update_supplier(supplier_id: int, data: SupplierUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    s = db.get(Supplier, supplier_id)
    if s is None or s.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Supplier not found")
    changes = data.model_dump(exclude_unset=True)
    if "name" in changes and not changes["name"]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The name cannot be empty")
    if "phone" in changes and not changes["phone"]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The phone cannot be empty")
    old = {k: getattr(s, k) for k in changes}
    for k, v in changes.items():
        setattr(s, k, v)
    audit.log(db, user, "update", "supplier", s.id, old=old, new=changes)
    db.commit()
    return _sup(db, s)


@router.delete("/suppliers/{supplier_id}", status_code=204)
def archive_supplier(supplier_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    s = db.get(Supplier, supplier_id)
    if s is None or s.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Supplier not found")
    s.is_archived = True
    audit.log(db, user, "archive", "supplier", s.id)
    db.commit()


# ------------------------------------------------------------------ purchase orders
class LineIn(BaseModel):
    material_id: int
    quantity: float = Field(gt=0, le=10_000_000)
    unit_rate: float = Field(ge=0, le=1_000_000_000)


class POCreate(BaseModel):
    project_id: int
    supplier_id: int
    order_date: date | None = None
    expected_date: date | None = None
    notes: str | None = Field(default=None, max_length=1000)
    lines: list[LineIn] = Field(min_length=1, max_length=40)
    place_order: bool = True


class POUpdate(BaseModel):
    supplier_id: int | None = None
    expected_date: date | None = None
    notes: str | None = Field(default=None, max_length=1000)
    lines: list[LineIn] | None = Field(default=None, min_length=1, max_length=40)


def _received(db: Session, line_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(DeliveryLine.quantity), 0.0)).filter(DeliveryLine.po_line_id == line_id).scalar())


def _po_summary(db: Session, po: PurchaseOrder, names: dict) -> dict:
    lines = db.query(POLine).filter(POLine.po_id == po.id).all()
    total = sum(l.quantity * l.unit_rate for l in lines)
    ordered_q = sum(l.quantity for l in lines)
    got_q = sum(min(_received(db, l.id), l.quantity) for l in lines)
    late = bool(po.expected_date and po.expected_date < today_pk() and po.status in ("ordered", "part_delivered"))
    return {"id": po.id, "number": po.number, "project_id": po.project_id, "project_name": names["projects"].get(po.project_id), "supplier_id": po.supplier_id,
            "supplier_name": names["suppliers"].get(po.supplier_id), "status": po.status, "order_date": po.order_date, "expected_date": po.expected_date,
            "total_value": total, "paid": po_paid(db, po.id), "received_pct": round(100 * got_q / ordered_q) if ordered_q else 0, "late": late, "lines_count": len(lines)}


def _lookup(db: Session) -> dict:
    return {"projects": {p.id: p.name for p in db.query(Project)}, "suppliers": {s.id: s.name for s in db.query(Supplier)}}


def _next_number(db: Session) -> str:
    y = today_pk().year
    n = db.query(PurchaseOrder).filter(PurchaseOrder.number.like(f"PO-{y}-%")).count() + 1
    while db.query(PurchaseOrder).filter(PurchaseOrder.number == f"PO-{y}-{n:03d}").first():
        n += 1
    return f"PO-{y}-{n:03d}"


def _check_lines(db: Session, lines: list[LineIn]):
    for l in lines:
        m = db.get(Material, l.material_id)
        if m is None or m.is_archived:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the materials was not found")


@router.get("/purchase-orders")
def list_orders(project_id: int | None = None, status_filter: str | None = None, supplier_id: int | None = None,
                db: Session = Depends(get_db), user: User = Depends(require_roles(*READERS))):
    q = db.query(PurchaseOrder).filter(PurchaseOrder.project_id.in_(visible_projects(db, user)))
    if project_id:
        q = q.filter(PurchaseOrder.project_id == project_id)
    if status_filter:
        q = q.filter(PurchaseOrder.status == status_filter)
    if supplier_id:
        q = q.filter(PurchaseOrder.supplier_id == supplier_id)
    names = _lookup(db)
    return [_po_summary(db, o, names) for o in q.order_by(PurchaseOrder.id.desc())]


@router.post("/purchase-orders", status_code=201)
def create_order(data: POCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    project = db.get(Project, data.project_id)
    if project is None or project.is_archived:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The project was not found")
    sup = db.get(Supplier, data.supplier_id)
    if sup is None or sup.is_archived:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The supplier was not found")
    _check_lines(db, data.lines)
    today = today_pk()
    od = data.order_date or today
    if data.expected_date and data.expected_date < od:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The expected delivery date cannot be before the order date")
    po = PurchaseOrder(number=_next_number(db), project_id=project.id, supplier_id=sup.id, status="ordered" if data.place_order else "draft",
                       order_date=od, expected_date=data.expected_date, notes=data.notes, created_by_id=user.id, category_id=default_po_category(db))
    db.add(po); db.flush()
    for l in data.lines:
        db.add(POLine(po_id=po.id, material_id=l.material_id, quantity=l.quantity, unit_rate=l.unit_rate))
    audit.log(db, user, "create", "purchase_order", po.id, new={"number": po.number, "status": po.status, "lines": len(data.lines)}, project_id=project.id)
    db.flush()                                    # the session does not autoflush, and the warning reads the new lines
    warning = _budget_warning(db, po) if po.status == "ordered" else None
    db.commit()
    return {**_po_detail(db, po), "warning": warning}


def _budget_warning(db: Session, po: PurchaseOrder) -> str | None:
    """Placing an order promises money. If that is more than the category has left, tell the Project Manager and the buyer."""
    cat = po.category_id or default_po_category(db)
    if cat is None:
        return None
    line = db.query(BudgetLine).filter(BudgetLine.project_id == po.project_id, BudgetLine.category_id == cat).first()
    if line is None:
        return None
    spent = float(db.query(func.coalesce(func.sum(Expense.amount), 0.0)).filter(Expense.project_id == po.project_id, Expense.category_id == cat, Expense.is_archived.is_(False)).scalar())
    ordered = committed_by_category(db, po.project_id).get(cat, 0.0)
    left = line.amount - spent - ordered
    if left >= 0:
        return None
    name = db.get(CostCategory, cat).name
    msg = f"{po.number} takes {name} over its budget: PKR {line.amount:,.0f} budget, PKR {spent:,.0f} spent, PKR {ordered:,.0f} ordered and not yet paid (PKR {-left:,.0f} over)."
    project = db.get(Project, po.project_id)
    for uid in {project.manager_id, *[u.id for u in db.query(User).filter(User.role == FIN.value, User.is_active.is_(True), User.is_deleted.isnot(True))]}:
        db.add(Notification(user_id=uid, kind="budget", title="Order goes over budget", body=msg[:300], link=f"/purchase-orders/{po.id}"))
    return msg


def _po_detail(db: Session, po: PurchaseOrder) -> dict:
    names = _lookup(db)
    out = _po_summary(db, po, names)
    out["notes"] = po.notes
    out["unpaid"] = max(out["total_value"] - out["paid"], 0.0)
    cat = po.category_id or default_po_category(db)
    out["category_id"] = cat
    out["category"] = db.get(CostCategory, cat).name if cat else None
    sup = db.get(Supplier, po.supplier_id)
    out["supplier_phone"] = sup.phone if sup else None
    out["supplier_city"] = sup.city if sup else None
    lines = []
    for l in db.query(POLine).filter(POLine.po_id == po.id).order_by(POLine.id):
        m = db.get(Material, l.material_id)
        got = _received(db, l.id)
        lines.append({"id": l.id, "material_id": l.material_id, "material": m.name, "unit": m.unit, "quantity": l.quantity, "unit_rate": l.unit_rate,
                      "amount": l.quantity * l.unit_rate, "received": got, "remaining": max(l.quantity - got, 0)})
    out["lines"] = lines
    users = {u.id: u.full_name for u in db.query(User)}
    deliveries = []
    for d in db.query(Delivery).filter(Delivery.po_id == po.id).order_by(Delivery.id.desc()):
        dl = [{"po_line_id": x.po_line_id, "quantity": x.quantity, "condition": x.condition} for x in db.query(DeliveryLine).filter(DeliveryLine.delivery_id == d.id)]
        late_days = max((d.delivery_date - po.expected_date).days, 0) if po.expected_date else 0
        deliveries.append({"id": d.id, "delivery_date": d.delivery_date, "challan_no": d.challan_no, "notes": d.notes, "lines": dl, "late_days": late_days,
                           "received_by": users.get(d.received_by_id), "confirmed_by": users.get(d.confirmed_by_id), "confirmed_at": d.confirmed_at,
                           "confirm_ok": d.confirm_ok, "confirm_note": d.confirm_note})
    out["deliveries"] = deliveries
    return out


def _get_po(db: Session, user: User, po_id: int) -> PurchaseOrder:
    po = db.get(PurchaseOrder, po_id)
    if po is None or db.query(Project.id).filter(Project.id == po.project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    return po


@router.get("/purchase-orders/{po_id}")
def order_detail(po_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*READERS))):
    return _po_detail(db, _get_po(db, user, po_id))


@router.patch("/purchase-orders/{po_id}")
def update_order(po_id: int, data: POUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    po = _get_po(db, user, po_id)
    if po.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft order can be changed")
    changes = data.model_dump(exclude_unset=True, exclude={"lines"})
    for k, v in changes.items():
        setattr(po, k, v)
    if data.lines is not None:
        _check_lines(db, data.lines)
        db.query(POLine).filter(POLine.po_id == po.id).delete()
        for l in data.lines:
            db.add(POLine(po_id=po.id, material_id=l.material_id, quantity=l.quantity, unit_rate=l.unit_rate))
    audit.log(db, user, "update", "purchase_order", po.id, new={**{k: str(v) for k, v in changes.items()}, "lines": len(data.lines) if data.lines else None}, project_id=po.project_id)
    db.commit()
    return _po_detail(db, po)


@router.post("/purchase-orders/{po_id}/place")
def place_order(po_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    po = _get_po(db, user, po_id)
    if po.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft order can be placed")
    po.status = "ordered"
    po.category_id = po.category_id or default_po_category(db)
    audit.log(db, user, "update", "purchase_order", po.id, old={"status": "draft"}, new={"status": "ordered"}, project_id=po.project_id)
    db.flush()
    warning = _budget_warning(db, po)
    db.commit()
    return {**_po_detail(db, po), "warning": warning}


@router.post("/purchase-orders/{po_id}/cancel")
def cancel_order(po_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    po = _get_po(db, user, po_id)
    if po.status not in ("draft", "ordered") or db.query(Delivery).filter(Delivery.po_id == po.id).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "An order that already has a delivery cannot be cancelled")
    old = po.status
    po.status = "cancelled"
    audit.log(db, user, "update", "purchase_order", po.id, old={"status": old}, new={"status": "cancelled"}, project_id=po.project_id)
    db.commit()
    return _po_detail(db, po)


# ------------------------------------------------------------------ deliveries and confirmation
class DeliveryLineIn(BaseModel):
    po_line_id: int
    quantity: float = Field(gt=0, le=10_000_000)
    condition: str = Field(default="good", pattern="^(good|damaged)$")


class DeliveryIn(BaseModel):
    delivery_date: date | None = None
    challan_no: str | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=500)
    lines: list[DeliveryLineIn] = Field(min_length=1, max_length=40)


@router.post("/purchase-orders/{po_id}/deliveries", status_code=201)
def record_delivery(po_id: int, data: DeliveryIn, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    po = _get_po(db, user, po_id)
    if po.status not in ("ordered", "part_delivered"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Deliveries can be recorded only for an order that has been placed and is not closed")
    today = today_pk()
    dd = data.delivery_date or today
    if dd > today:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The delivery date cannot be in the future")
    own = {l.id: l for l in db.query(POLine).filter(POLine.po_id == po.id)}
    asked: dict[int, float] = {}
    for l in data.lines:
        if l.po_line_id not in own:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A delivery line does not belong to this order")
        asked[l.po_line_id] = asked.get(l.po_line_id, 0) + l.quantity
    for lid, qty in asked.items():
        remaining = own[lid].quantity - _received(db, lid)
        if qty > remaining + 1e-9:
            m = db.get(Material, own[lid].material_id)
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{m.name}: {qty:g} {m.unit} is more than the {remaining:g} {m.unit} still to come")
    d = Delivery(po_id=po.id, delivery_date=dd, challan_no=(data.challan_no or "").strip() or None, notes=data.notes, received_by_id=user.id)
    db.add(d); db.flush()
    for l in data.lines:
        db.add(DeliveryLine(delivery_id=d.id, po_line_id=l.po_line_id, quantity=l.quantity, condition=l.condition))
        if l.condition == "good":                                                       # only good material increases the stock
            db.add(StockMovement(project_id=po.project_id, material_id=own[l.po_line_id].material_id, kind="receipt", quantity=l.quantity,
                                 ref_type="delivery", ref_id=d.id, user_id=user.id))
    db.flush()
    done = all(_received(db, lid) + 1e-9 >= l.quantity for lid, l in own.items())
    po.status = "closed" if done else "part_delivered"
    late_days = max((dd - po.expected_date).days, 0) if po.expected_date else 0
    audit.log(db, user, "create", "delivery", d.id, new={"po": po.number, "lines": len(data.lines), "late_days": late_days}, project_id=po.project_id)
    project = db.get(Project, po.project_id)
    for (sid,) in db.query(Task.assigned_to_id).filter(Task.project_id == po.project_id, Task.assigned_to_id.isnot(None), Task.is_archived.is_(False)).distinct():
        _notify(db, sid, "delivery", "Material delivered: please confirm receipt", f"{po.number} for {project.name} was recorded as delivered.", "/receipts")
    _notify(db, project.manager_id, "delivery", "Material delivered", f"{po.number} delivery recorded" + (f", {late_days} day(s) late" if late_days else "") + ".", f"/purchase-orders/{po.id}")
    db.commit()
    return _po_detail(db, po)


class ConfirmIn(BaseModel):
    ok: bool = True
    note: str | None = Field(default=None, max_length=255)


@router.get("/receipts")
def receipts(db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    pids = [p for (p,) in visible_projects(db, user)]
    users = {u.id: u.full_name for u in db.query(User)}
    out = []
    for d in db.query(Delivery).join(PurchaseOrder, Delivery.po_id == PurchaseOrder.id).filter(PurchaseOrder.project_id.in_(pids)).order_by(Delivery.id.desc()).limit(60):
        po = db.get(PurchaseOrder, d.po_id)
        items = []
        for x in db.query(DeliveryLine).filter(DeliveryLine.delivery_id == d.id):
            pl = db.get(POLine, x.po_line_id)
            m = db.get(Material, pl.material_id)
            items.append({"material": m.name, "unit": m.unit, "quantity": x.quantity, "condition": x.condition})
        out.append({"id": d.id, "po_number": po.number, "project_name": db.get(Project, po.project_id).name, "supplier": db.get(Supplier, po.supplier_id).name,
                    "delivery_date": d.delivery_date, "challan_no": d.challan_no, "items": items, "confirmed": d.confirmed_at is not None,
                    "confirmed_by": users.get(d.confirmed_by_id), "confirm_ok": d.confirm_ok, "confirm_note": d.confirm_note, "expected_date": po.expected_date})
    return out


@router.post("/deliveries/{delivery_id}/confirm")
def confirm_delivery(delivery_id: int, data: ConfirmIn, db: Session = Depends(get_db), user: User = Depends(require_roles(SUP))):
    d = db.get(Delivery, delivery_id)
    po = db.get(PurchaseOrder, d.po_id) if d else None
    if d is None or db.query(Project.id).filter(Project.id == po.project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Delivery not found")
    if d.confirmed_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This delivery was already confirmed")
    if not data.ok and not (data.note or "").strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Please write what is wrong with the delivery")
    d.confirmed_by_id, d.confirmed_at, d.confirm_ok, d.confirm_note = user.id, datetime.now(), data.ok, (data.note or "").strip() or None
    audit.log(db, user, "confirm", "delivery", d.id, new={"ok": data.ok, "note": d.confirm_note}, project_id=po.project_id)
    if not data.ok:
        for u in db.query(User).filter(User.role == PROC.value, User.is_active.is_(True), User.is_deleted.isnot(True)):
            _notify(db, u.id, "delivery", "Delivery not accepted on site", f"{po.number}: {d.confirm_note}", f"/purchase-orders/{po.id}")
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ inventory
class RequirementIn(BaseModel):
    material_id: int
    planned_qty: float = Field(ge=0, le=10_000_000)


class AdjustIn(BaseModel):
    project_id: int
    material_id: int
    quantity: float
    note: str = Field(min_length=3, max_length=255)


def _ordered_qty(db: Session, project_id: int, material_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(POLine.quantity), 0.0)).join(PurchaseOrder, POLine.po_id == PurchaseOrder.id).filter(
        PurchaseOrder.project_id == project_id, POLine.material_id == material_id, PurchaseOrder.status != "cancelled").scalar())


@router.get("/inventory")
def inventory(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC, PM, FIN, SUP, DIR))):
    pids = [p for (p,) in visible_projects(db, user)]
    if project_id:
        _check_project(db, user, project_id)
        pids = [project_id]
    pairs: set[tuple[int, int]] = set()
    for pid, mid in db.query(StockMovement.project_id, StockMovement.material_id).filter(StockMovement.project_id.in_(pids)).distinct():
        pairs.add((pid, mid))
    for pid, mid in db.query(MaterialRequirement.project_id, MaterialRequirement.material_id).filter(MaterialRequirement.project_id.in_(pids)):
        pairs.add((pid, mid))
    projects = {p.id: p.name for p in db.query(Project)}
    out = []
    for pid, mid in sorted(pairs):
        m = db.get(Material, mid)
        if m is None or m.is_archived:
            continue
        stock = stock_of(db, pid, mid)
        rec = float(db.query(func.coalesce(func.sum(StockMovement.quantity), 0.0)).filter(StockMovement.project_id == pid, StockMovement.material_id == mid, StockMovement.kind == "receipt").scalar())
        used = -float(db.query(func.coalesce(func.sum(StockMovement.quantity), 0.0)).filter(StockMovement.project_id == pid, StockMovement.material_id == mid, StockMovement.kind == "consumption").scalar())
        req = db.query(MaterialRequirement).filter(MaterialRequirement.project_id == pid, MaterialRequirement.material_id == mid).first()
        out.append({"project_id": pid, "project_name": projects.get(pid), "material_id": mid, "material": m.name, "unit": m.unit, "stock": stock,
                    "reorder_level": m.reorder_level, "low": bool(m.reorder_level > 0 and stock <= m.reorder_level), "negative": stock < 0,
                    "received": rec, "consumed": used, "planned_qty": req.planned_qty if req else None, "ordered_qty": _ordered_qty(db, pid, mid)})
    return out


@router.get("/inventory/movements")
def movements(project_id: int, material_id: int | None = None, limit: int = 60, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC, PM, FIN, SUP, DIR))):
    _check_project(db, user, project_id)
    q = db.query(StockMovement).filter(StockMovement.project_id == project_id)
    if material_id:
        q = q.filter(StockMovement.material_id == material_id)
    mats = {m.id: m for m in db.query(Material)}
    return [{"id": x.id, "material": mats[x.material_id].name, "unit": mats[x.material_id].unit, "kind": x.kind, "quantity": x.quantity, "created_at": x.created_at}
            for x in q.order_by(StockMovement.id.desc()).limit(min(limit, 200))]


@router.post("/inventory/adjust", status_code=201)
def adjust(data: AdjustIn, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    p = db.get(Project, data.project_id)
    m = db.get(Material, data.material_id)
    if p is None or m is None or m.is_archived or data.quantity == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose a project and a material, and enter a quantity that is not zero")
    db.add(StockMovement(project_id=p.id, material_id=m.id, kind="adjustment", quantity=data.quantity, ref_type="adjustment", user_id=user.id))
    audit.log(db, user, "adjust", "stock", None, new={"material": m.name, "quantity": data.quantity, "note": data.note}, project_id=p.id)
    db.commit()
    return {"stock": stock_of(db, p.id, m.id)}


@router.get("/projects/{project_id}/requirements")
def get_requirements(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC, PM, FIN, DIR))):
    _check_project(db, user, project_id)
    return [{"material_id": r.material_id, "planned_qty": r.planned_qty} for r in db.query(MaterialRequirement).filter(MaterialRequirement.project_id == project_id)]


@router.put("/projects/{project_id}/requirements")
def set_requirements(project_id: int, data: list[RequirementIn], db: Session = Depends(get_db), user: User = Depends(require_roles(PROC, PM))):
    _check_project(db, user, project_id)
    for r in data:
        m = db.get(Material, r.material_id)
        if m is None or m.is_archived:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "One of the materials was not found")
    db.query(MaterialRequirement).filter(MaterialRequirement.project_id == project_id).delete()
    for r in data:
        if r.planned_qty > 0:
            db.add(MaterialRequirement(project_id=project_id, material_id=r.material_id, planned_qty=r.planned_qty))
    audit.log(db, user, "update", "material_plan", project_id, new={"materials": len(data)}, project_id=project_id)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ market rates and price alerts
class RateIn(BaseModel):
    material_id: int
    rate: float = Field(gt=0, le=1_000_000_000)
    rate_date: date | None = None
    source: str = Field(min_length=2, max_length=120)


def _latest_two(db: Session, material_id: int):
    rows = db.query(MaterialRate).filter(MaterialRate.material_id == material_id).order_by(MaterialRate.rate_date.desc(), MaterialRate.id.desc()).limit(2).all()
    return (rows[0] if rows else None), (rows[1] if len(rows) > 1 else None)


@router.get("/material-rates/latest")
def latest_rates(db: Session = Depends(get_db), _: User = Depends(require_roles(*READERS))):
    tol = get_float(db, "price_tolerance")
    out = []
    for m in db.query(Material).filter(Material.is_archived.is_(False)).order_by(Material.name):
        cur, prev = _latest_two(db, m.id)
        change = round(100 * (cur.rate - prev.rate) / prev.rate, 1) if cur and prev else None
        out.append({"material_id": m.id, "material": m.name, "unit": m.unit, "rate": cur.rate if cur else None, "rate_date": cur.rate_date if cur else None,
                    "source": cur.source if cur else None, "previous_rate": prev.rate if prev else None, "change_pct": change,
                    "beyond_tolerance": bool(change is not None and abs(change) > tol)})
    return out


@router.get("/material-rates")
def rate_series(material_id: int, limit: int = 36, db: Session = Depends(get_db), _: User = Depends(require_roles(*READERS))):
    rows = db.query(MaterialRate).filter(MaterialRate.material_id == material_id).order_by(MaterialRate.rate_date.desc(), MaterialRate.id.desc()).limit(min(limit, 120)).all()
    return [{"id": r.id, "rate": r.rate, "rate_date": r.rate_date, "source": r.source} for r in reversed(rows)]


@router.post("/material-rates", status_code=201)
def add_rate(data: RateIn, db: Session = Depends(get_db), user: User = Depends(require_roles(PROC))):
    m = db.get(Material, data.material_id)
    if m is None or m.is_archived:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The material was not found")
    d = data.rate_date or today_pk()
    if d > today_pk():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The date of a rate cannot be in the future")
    prev, _ = _latest_two(db, m.id)
    row = MaterialRate(material_id=m.id, rate=data.rate, rate_date=d, source=data.source.strip(), entered_by_id=user.id)
    db.add(row); db.flush()
    tol = get_float(db, "price_tolerance")
    change = round(100 * (data.rate - prev.rate) / prev.rate, 1) if prev else None
    alert = bool(change is not None and abs(change) > tol)
    impact_total, per_project = 0.0, []
    if alert:
        for r in db.query(MaterialRequirement).filter(MaterialRequirement.material_id == m.id):
            proj = db.get(Project, r.project_id)
            if proj is None or proj.is_archived:
                continue
            unpurchased = max(r.planned_qty - _ordered_qty(db, proj.id, m.id), 0.0)       # only quantity not yet ordered is exposed to the new price
            extra = unpurchased * (data.rate - prev.rate)
            if unpurchased > 0:
                per_project.append({"project_id": proj.id, "project_name": proj.name, "unpurchased_qty": unpurchased, "extra_cost": extra})
                impact_total += extra
        direction = "up" if change > 0 else "down"
        body = f"{m.name} is {direction} {abs(change):g}% (PKR {prev.rate:,.0f} to PKR {data.rate:,.0f} per {m.unit})."
        if per_project:
            body += f" Estimated effect on quantities not yet ordered: PKR {impact_total:+,.0f}."
        targets = {p["project_id"] for p in per_project}
        notify_ids = {db.get(Project, pid).manager_id for pid in targets}
        notify_ids |= {u.id for u in db.query(User).filter(User.role == FIN.value, User.is_active.is_(True), User.is_deleted.isnot(True))}
        for uid in notify_ids:
            _notify(db, uid, "price", f"Price alert: {m.name} {change:+g}%", body, "/rates")
    audit.log(db, user, "create", "material_rate", row.id, new={"material": m.name, "rate": data.rate, "change_pct": change, "alert": alert})
    db.commit()
    return {"id": row.id, "material": m.name, "rate": row.rate, "previous_rate": prev.rate if prev else None, "change_pct": change, "alert": alert,
            "tolerance": tol, "estimated_extra_cost": impact_total if alert else None, "projects": per_project}
