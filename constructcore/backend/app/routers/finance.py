from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import audit
from ..costing import approved_vo_total, budget_total, category_breakdown, committed_by_category, po_paid, po_value, project_cost
from ..db import get_db
from ..deps import require_roles
from ..models import BudgetLine, BudgetState, CostCategory, Expense, Notification, Project, PurchaseOrder, Role, Supplier, Task, User, VariationOrder, utcnow
from ..settings_util import today_pk
from .procurement import visible_projects

router = APIRouter(prefix="/api", tags=["finance"])
FIN, PM, DIR = Role.finance, Role.project_manager, Role.director
READ = (FIN, PM, DIR)


def _proj(db: Session, user: User, project_id: int) -> Project:
    if db.query(Project.id).filter(Project.id == project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return db.get(Project, project_id)


def _notify(db: Session, user_id: int | None, kind: str, title: str, body: str, link: str):
    if user_id:
        db.add(Notification(user_id=user_id, kind=kind, title=title, body=body[:300], link=link))


def _users(db: Session, role: Role):
    return db.query(User).filter(User.role == role.value, User.is_active.is_(True), User.is_deleted.isnot(True)).all()


# ------------------------------------------------------------------ budget baseline
class BudgetLineIn(BaseModel):
    category_id: int
    amount: float = Field(ge=0, le=100_000_000_000)


class BudgetIn(BaseModel):
    lines: list[BudgetLineIn] = Field(max_length=40)


def _budget_out(db: Session, p: Project) -> dict:
    cost = project_cost(db, p)
    cats = {c.id: c.name for c in db.query(CostCategory)}
    rows = category_breakdown(db, p.id)
    state = db.get(BudgetState, p.id)
    return {"project": {"id": p.id, "name": p.name, "code": p.code, "contract_budget": p.contract_value}, "lines": [{"category_id": r["category_id"], "category": cats.get(r["category_id"]),
            "amount": r["budget"], "spent": r["spent"], "ordered": r["ordered"], "available": r["available"], "used_pct": r["used_pct"], "committed_pct": r["committed_pct"]} for r in rows],
            "total": budget_total(db, p.id), "approved_vo": approved_vo_total(db, p.id), "spent_total": cost["ac"], "ordered_total": cost["committed"], "available_total": cost["available"],
            "bac": cost["bac"], "locked": bool(state and state.locked), "locked_at": state.locked_at if state else None}


@router.get("/projects/{project_id}/budget")
def get_budget(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    return _budget_out(db, _proj(db, user, project_id))


@router.put("/projects/{project_id}/budget")
def set_budget(project_id: int, data: BudgetIn, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, project_id)
    state = db.get(BudgetState, p.id)
    if state and state.locked:
        raise HTTPException(status.HTTP_409_CONFLICT, "The budget baseline is locked. Further changes must go through a variation order.")
    seen = set()
    for l in data.lines:
        c = db.get(CostCategory, l.category_id)
        if c is None or c.is_archived or l.category_id in seen:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A cost category is missing or repeated")
        seen.add(l.category_id)
    old = budget_total(db, p.id)
    db.query(BudgetLine).filter(BudgetLine.project_id == p.id).delete()
    for l in data.lines:
        if l.amount > 0:
            db.add(BudgetLine(project_id=p.id, category_id=l.category_id, amount=l.amount))
    db.flush()
    audit.log(db, user, "update", "budget", p.id, old={"total": old}, new={"total": budget_total(db, p.id)}, project_id=p.id)
    db.commit()
    return _budget_out(db, p)


@router.post("/projects/{project_id}/budget/lock")
def lock_budget(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, project_id)
    if budget_total(db, p.id) <= 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Enter the budget before locking it")
    state = db.get(BudgetState, p.id) or BudgetState(project_id=p.id)
    if state.locked:
        raise HTTPException(status.HTTP_409_CONFLICT, "The budget is already locked")
    state.locked, state.locked_by_id, state.locked_at = True, user.id, utcnow()
    db.add(state)
    audit.log(db, user, "lock", "budget", p.id, new={"total": budget_total(db, p.id)}, project_id=p.id)
    _notify(db, p.manager_id, "budget", "Budget baseline approved", f"The budget of {p.name} is locked at PKR {budget_total(db, p.id):,.0f}.", f"/projects/{p.id}")
    db.commit()
    return _budget_out(db, p)


# ------------------------------------------------------------------ expenses
class ExpenseIn(BaseModel):
    project_id: int
    category_id: int
    task_id: int | None = None
    expense_date: date | None = None
    amount: float = Field(gt=0, le=100_000_000_000)
    vendor: str | None = Field(default=None, max_length=150)
    reference: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=1000)
    po_id: int | None = None    # pay (part of) a purchase order: the money moves from "ordered" to "spent"


class ExpenseUpdate(BaseModel):
    category_id: int | None = None
    task_id: int | None = None
    expense_date: date | None = None
    amount: float | None = Field(default=None, gt=0, le=100_000_000_000)
    vendor: str | None = None
    reference: str | None = None
    notes: str | None = None


def _exp_out(e: Expense, cats: dict, projects: dict, tasks: dict, users: dict, pos: dict | None = None) -> dict:
    return {"id": e.id, "project_id": e.project_id, "project_name": projects.get(e.project_id), "category_id": e.category_id, "category": cats.get(e.category_id),
            "task_id": e.task_id, "task_name": tasks.get(e.task_id), "expense_date": e.expense_date, "amount": e.amount, "vendor": e.vendor, "reference": e.reference,
            "notes": e.notes, "created_by": users.get(e.created_by_id), "created_at": e.created_at, "po_id": e.po_id, "po_number": pos.get(e.po_id) if pos else None}


def _lookups(db: Session):
    return ({c.id: c.name for c in db.query(CostCategory)}, {p.id: p.name for p in db.query(Project)}, {t.id: t.name for t in db.query(Task)}, {u.id: u.full_name for u in db.query(User)},
            {o.id: o.number for o in db.query(PurchaseOrder)})


@router.get("/expenses")
def list_expenses(project_id: int | None = None, category_id: int | None = None, date_from: date | None = None, date_to: date | None = None, limit: int = 200,
                  db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    q = db.query(Expense).filter(Expense.is_archived.is_(False), Expense.project_id.in_(visible_projects(db, user)))
    if project_id:
        q = q.filter(Expense.project_id == project_id)
    if category_id:
        q = q.filter(Expense.category_id == category_id)
    if date_from:
        q = q.filter(Expense.expense_date >= date_from)
    if date_to:
        q = q.filter(Expense.expense_date <= date_to)
    lk = _lookups(db)
    rows = q.order_by(Expense.expense_date.desc(), Expense.id.desc()).limit(min(limit, 500)).all()
    return {"total": float(sum(r.amount for r in rows)), "items": [_exp_out(e, *lk) for e in rows]}


@router.get("/projects/{project_id}/payable-orders")
def payable_orders(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    """Placed orders of a project with money still to pay: used when recording an expense against an order."""
    p = _proj(db, user, project_id)
    sup = {s.id: s.name for s in db.query(Supplier)}
    out = []
    for po in db.query(PurchaseOrder).filter(PurchaseOrder.project_id == p.id, PurchaseOrder.status.in_(("ordered", "part_delivered", "closed"))).order_by(PurchaseOrder.id.desc()):
        value, paid = po_value(db, po.id), po_paid(db, po.id)
        if value - paid > 0.5:
            out.append({"id": po.id, "number": po.number, "supplier": sup.get(po.supplier_id), "value": value, "paid": paid, "left": value - paid, "category_id": po.category_id})
    return out


def _check_expense_refs(db: Session, project_id: int, category_id: int | None, task_id: int | None):
    if category_id is not None:
        c = db.get(CostCategory, category_id)
        if c is None or c.is_archived:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The cost category was not found")
    if task_id is not None:
        t = db.get(Task, task_id)
        if t is None or t.project_id != project_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "The task is not part of this project")


@router.post("/expenses", status_code=201)
def add_expense(data: ExpenseIn, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, data.project_id)
    _check_expense_refs(db, p.id, data.category_id, data.task_id)
    d = data.expense_date or today_pk()
    if d > today_pk():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The date of an expense cannot be in the future")
    category_id, vendor = data.category_id, (data.vendor or "").strip() or None
    if data.po_id is not None:
        po = db.get(PurchaseOrder, data.po_id)
        if po is None or po.project_id != p.id or po.status not in ("ordered", "part_delivered", "closed"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose an order of this project that has been placed")
        left = po_value(db, po.id) - po_paid(db, po.id)
        if data.amount > left + 0.5:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{po.number} has only PKR {max(left, 0):,.0f} left to pay. Record the extra amount as a separate expense.")
        category_id = po.category_id or category_id          # the payment lands in the category the order was charged to
    e = Expense(project_id=p.id, category_id=category_id, task_id=data.task_id, expense_date=d, amount=data.amount, vendor=vendor, po_id=data.po_id,
                reference=(data.reference or "").strip() or None, notes=data.notes, created_by_id=user.id)
    db.add(e); db.flush()
    warning = None
    line = db.query(BudgetLine).filter(BudgetLine.project_id == p.id, BudgetLine.category_id == category_id).first()
    spent = float(db.query(func.coalesce(func.sum(Expense.amount), 0.0)).filter(Expense.project_id == p.id, Expense.category_id == category_id, Expense.is_archived.is_(False)).scalar())
    ordered = committed_by_category(db, p.id).get(category_id, 0.0)
    if line and spent + ordered > line.amount:
        cat = db.get(CostCategory, category_id).name
        warning = f"{cat} is over its budget: PKR {spent:,.0f} spent" + (f" and PKR {ordered:,.0f} ordered" if ordered else "") + f" of PKR {line.amount:,.0f}."
        _notify(db, p.manager_id, "budget", "Category over budget", f"{p.name}: {warning}", f"/projects/{p.id}")
    audit.log(db, user, "create", "expense", e.id, new={"amount": e.amount, "category_id": e.category_id}, project_id=p.id)
    db.commit()
    return {**_exp_out(e, *_lookups(db)), "warning": warning}


@router.patch("/expenses/{expense_id}")
def update_expense(expense_id: int, data: ExpenseUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    e = db.get(Expense, expense_id)
    if e is None or e.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Expense not found")
    changes = data.model_dump(exclude_unset=True)
    _check_expense_refs(db, e.project_id, changes.get("category_id"), changes.get("task_id"))
    if changes.get("expense_date") and changes["expense_date"] > today_pk():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The date of an expense cannot be in the future")
    old = {k: str(getattr(e, k)) for k in changes}
    for k, v in changes.items():
        setattr(e, k, v)
    audit.log(db, user, "update", "expense", e.id, old=old, new={k: str(v) for k, v in changes.items()}, project_id=e.project_id)
    db.commit()
    return _exp_out(e, *_lookups(db))


@router.delete("/expenses/{expense_id}", status_code=204)
def archive_expense(expense_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    e = db.get(Expense, expense_id)
    if e is None or e.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Expense not found")
    e.is_archived = True
    audit.log(db, user, "archive", "expense", e.id, old={"amount": e.amount}, project_id=e.project_id)
    db.commit()


# ------------------------------------------------------------------ cost performance and reports
@router.get("/projects/{project_id}/cost-performance")
def project_performance(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    p = _proj(db, user, project_id)
    months: dict[str, float] = {}
    for e in db.query(Expense).filter(Expense.project_id == p.id, Expense.is_archived.is_(False)):
        key = e.expense_date.strftime("%Y-%m")
        months[key] = months.get(key, 0.0) + e.amount
    return {**project_cost(db, p), "categories": category_breakdown(db, p.id), "monthly_spend": [{"month": k, "amount": v} for k, v in sorted(months.items())]}


@router.get("/cost-performance")
def portfolio_performance(db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    return [project_cost(db, db.get(Project, pid)) for (pid,) in db.query(Project.id).filter(Project.id.in_(visible_projects(db, user))).order_by(Project.id)]


@router.get("/reports/portfolio")
def report_portfolio(db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    return {"generated_at": datetime.now(), "rows": portfolio_performance(db, user)}


# ------------------------------------------------------------------ variation orders
class VOCreate(BaseModel):
    project_id: int
    title: str = Field(min_length=3, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    reason: str | None = Field(default=None, max_length=2000)
    cost_impact: float = Field(default=0, ge=-100_000_000_000, le=100_000_000_000)
    time_impact_days: int = Field(default=0, ge=-3650, le=3650)
    submit: bool = False


class VOUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=150)
    description: str | None = None
    reason: str | None = None
    cost_impact: float | None = Field(default=None, ge=-100_000_000_000, le=100_000_000_000)
    time_impact_days: int | None = Field(default=None, ge=-3650, le=3650)
    finance_note: str | None = Field(default=None, max_length=255)


class DecideIn(BaseModel):
    approve: bool
    note: str | None = Field(default=None, max_length=255)


def _vo_out(v: VariationOrder, projects: dict, users: dict) -> dict:
    return {"id": v.id, "number": v.number, "project_id": v.project_id, "project_name": projects.get(v.project_id), "title": v.title, "description": v.description,
            "reason": v.reason, "cost_impact": v.cost_impact, "time_impact_days": v.time_impact_days, "status": v.status, "created_by": users.get(v.created_by_id),
            "created_at": v.created_at, "finance_note": v.finance_note, "decided_by": users.get(v.decided_by_id), "decided_at": v.decided_at, "decision_note": v.decision_note}


def _vo(db: Session, user: User, vo_id: int) -> VariationOrder:
    v = db.get(VariationOrder, vo_id)
    if v is None or db.query(Project.id).filter(Project.id == v.project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Variation order not found")
    return v


@router.get("/variation-orders")
def list_vos(project_id: int | None = None, status_filter: str | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(*READ))):
    q = db.query(VariationOrder).filter(VariationOrder.project_id.in_(visible_projects(db, user)))
    if user.role == DIR.value:
        q = q.filter(VariationOrder.status != "draft")          # the director sees an order once it is submitted
    if project_id:
        q = q.filter(VariationOrder.project_id == project_id)
    if status_filter:
        q = q.filter(VariationOrder.status == status_filter)
    projects, users = {p.id: p.name for p in db.query(Project)}, {u.id: u.full_name for u in db.query(User)}
    return [_vo_out(v, projects, users) for v in q.order_by(VariationOrder.id.desc())]


@router.post("/variation-orders", status_code=201)
def create_vo(data: VOCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    p = _proj(db, user, data.project_id)
    y = today_pk().year
    n = db.query(VariationOrder).filter(VariationOrder.number.like(f"VO-{y}-%")).count() + 1
    while db.query(VariationOrder).filter(VariationOrder.number == f"VO-{y}-{n:03d}").first():
        n += 1
    v = VariationOrder(number=f"VO-{y}-{n:03d}", project_id=p.id, title=data.title.strip(), description=data.description, reason=data.reason, cost_impact=data.cost_impact,
                       time_impact_days=data.time_impact_days, status="submitted" if data.submit else "draft", created_by_id=user.id)
    db.add(v); db.flush()
    audit.log(db, user, "create", "variation_order", v.id, new={"number": v.number, "status": v.status, "cost": v.cost_impact}, project_id=p.id)
    if data.submit:
        _announce_submission(db, v, p, user)
    db.commit()
    return _vo_out(v, {p.id: p.name}, {u.id: u.full_name for u in db.query(User)})


def _announce_submission(db: Session, v: VariationOrder, p: Project, user: User):
    for u in _users(db, DIR):
        _notify(db, u.id, "vo", "Variation order waiting for approval", f"{v.number} {v.title} for {p.name}: PKR {v.cost_impact:,.0f}.", "/variation-orders")
    for u in _users(db, FIN):
        _notify(db, u.id, "vo", "Variation order submitted", f"{v.number} {v.title} for {p.name}: please check the cost.", "/variation-orders")


@router.patch("/variation-orders/{vo_id}")
def update_vo(vo_id: int, data: VOUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(PM, FIN))):
    v = _vo(db, user, vo_id)
    changes = data.model_dump(exclude_unset=True)
    if user.role == PM.value:
        if v.status != "draft":
            raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft can be edited")
        changes.pop("finance_note", None)
    else:                                                                                         # Finance checks the cost of a submitted order
        if v.status != "submitted":
            raise HTTPException(status.HTTP_409_CONFLICT, "Finance can change the cost of an order that is waiting for approval")
        changes = {k: x for k, x in changes.items() if k in ("cost_impact", "finance_note")}
    old = {k: str(getattr(v, k)) for k in changes}
    for k, x in changes.items():
        setattr(v, k, x)
    audit.log(db, user, "update", "variation_order", v.id, old=old, new={k: str(x) for k, x in changes.items()}, project_id=v.project_id)
    db.commit()
    return _vo_out(v, {p.id: p.name for p in db.query(Project)}, {u.id: u.full_name for u in db.query(User)})


@router.post("/variation-orders/{vo_id}/submit")
def submit_vo(vo_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    v = _vo(db, user, vo_id)
    if v.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a draft can be submitted")
    v.status = "submitted"
    p = db.get(Project, v.project_id)
    audit.log(db, user, "submit", "variation_order", v.id, old={"status": "draft"}, new={"status": "submitted"}, project_id=v.project_id)
    _announce_submission(db, v, p, user)
    db.commit()
    return _vo_out(v, {p.id: p.name}, {u.id: u.full_name for u in db.query(User)})


@router.post("/variation-orders/{vo_id}/decide")
def decide_vo(vo_id: int, data: DecideIn, db: Session = Depends(get_db), user: User = Depends(require_roles(DIR))):
    v = _vo(db, user, vo_id)
    if v.status != "submitted":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only an order that is waiting for approval can be decided")
    if not data.approve and not (data.note or "").strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Please write the reason for rejecting")
    v.status, v.decided_by_id, v.decided_at, v.decision_note = ("approved" if data.approve else "rejected"), user.id, utcnow(), (data.note or "").strip() or None
    p = db.get(Project, v.project_id)
    audit.log(db, user, "approve" if data.approve else "reject", "variation_order", v.id, new={"status": v.status, "cost": v.cost_impact}, project_id=v.project_id)
    _notify(db, p.manager_id, "vo", f"Variation order {v.status}", f"{v.number} {v.title}" + (f": {v.decision_note}" if v.decision_note else "."), "/variation-orders")
    for u in _users(db, FIN):
        _notify(db, u.id, "vo", f"Variation order {v.status}", f"{v.number} for {p.name}: PKR {v.cost_impact:,.0f}.", "/variation-orders")
    db.commit()
    return _vo_out(v, {p.id: p.name}, {u.id: u.full_name for u in db.query(User)})
