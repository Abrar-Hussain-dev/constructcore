"""Client payments: what the client agreed to pay (contract value, instalments), what has arrived, and what is left.
Finance records them; the Project Manager and the Director can read them."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from .. import audit
from ..costing import client_payments_due, milestone_rows, project_cost, received_total
from ..db import get_db
from ..deps import require_roles
from ..models import ClientPayment, Notification, PaymentMilestone, Project, Role, User
from ..settings_util import today_pk
from .procurement import visible_projects

router = APIRouter(prefix="/api", tags=["client payments"])
FIN, PM, DIR = Role.finance, Role.project_manager, Role.director
METHODS = ("cash", "bank", "cheque", "online")


def _proj(db: Session, user: User, project_id: int) -> Project:
    if db.query(Project.id).filter(Project.id == project_id, Project.id.in_(visible_projects(db, user))).first() is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return db.get(Project, project_id)


def _notify(db: Session, ids, title: str, body: str, project_id: int):
    for uid in {i for i in ids if i}:
        db.add(Notification(user_id=uid, kind="payment", title=title, body=body[:300], link=f"/client-payments?project={project_id}"))


def _summary(db: Session, p: Project) -> dict:
    cost = project_cost(db, p)
    ms = milestone_rows(db, p.id)
    received = received_total(db, p.id)
    users = {u.id: u.full_name for u in db.query(User)}
    pays = [{"id": x.id, "received_date": x.received_date, "amount": x.amount, "method": x.method, "reference": x.reference, "notes": x.notes,
             "milestone_id": x.milestone_id, "milestone": next((m["title"] for m in ms if m["id"] == x.milestone_id), None), "created_by": users.get(x.created_by_id)}
            for x in db.query(ClientPayment).filter(ClientPayment.project_id == p.id, ClientPayment.is_archived.is_(False)).order_by(ClientPayment.received_date.desc(), ClientPayment.id.desc())]
    contract = p.contract_value
    scheduled = sum(m["amount"] for m in ms)
    eac, ac = cost["eac"], cost["ac"]
    due = client_payments_due(db, [p.id])
    return {"project": {"id": p.id, "name": p.name, "code": p.code, "client_name": p.client_name, "estimated_budget": p.estimated_budget},
            "contract_value": contract, "scheduled_total": scheduled, "received_total": received, "receivable": (contract - received) if contract is not None else None,
            "received_pct": round(100 * received / contract, 1) if contract else None, "spent": ac, "ordered": cost["committed"], "bac": cost["bac"], "forecast_cost": eac,
            "cash_position": received - ac,                                              # money in minus money out so far
            "profit_forecast": (contract - eac) if (contract is not None and eac is not None) else None,
            "profit_forecast_pct": round(100 * (contract - eac) / contract, 1) if (contract and eac is not None) else None,
            "budget_vs_contract": (contract - cost["bac"]) if (contract is not None and cost["bac"]) else None,
            "schedule_gap": (contract - scheduled) if (contract is not None and ms) else None,
            "overdue_count": due["overdue_count"], "overdue_amount": due["overdue_amount"], "milestones": ms, "payments": pays}


@router.get("/projects/{project_id}/client-payments")
def get_payments(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN, PM, DIR))):
    return _summary(db, _proj(db, user, project_id))


class ContractIn(BaseModel):
    contract_value: float | None = Field(default=None, ge=0, le=100_000_000_000)


@router.put("/projects/{project_id}/contract-value")
def set_contract(project_id: int, data: ContractIn, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, project_id)
    old = p.contract_value
    p.contract_value = data.contract_value
    audit.log(db, user, "update", "contract_value", p.id, old={"contract_value": old}, new={"contract_value": data.contract_value}, project_id=p.id)
    db.commit()
    return _summary(db, p)


class MilestoneIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    due_date: date | None = None
    amount: float = Field(gt=0, le=100_000_000_000)


class MilestoneUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=120)
    due_date: date | None = None
    amount: float | None = Field(default=None, gt=0, le=100_000_000_000)


@router.post("/projects/{project_id}/milestones", status_code=201)
def add_milestone(project_id: int, data: MilestoneIn, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, project_id)
    m = PaymentMilestone(project_id=p.id, title=data.title.strip(), due_date=data.due_date, amount=data.amount, created_by_id=user.id)
    db.add(m); db.flush()
    audit.log(db, user, "create", "payment_milestone", m.id, new={"title": m.title, "amount": m.amount, "due": str(m.due_date)}, project_id=p.id)
    db.commit()
    return _summary(db, p)


def _milestone(db: Session, user: User, mid: int) -> PaymentMilestone:
    m = db.get(PaymentMilestone, mid)
    if m is None or m.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Instalment not found")
    _proj(db, user, m.project_id)
    return m


@router.patch("/milestones/{mid}")
def update_milestone(mid: int, data: MilestoneUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    m = _milestone(db, user, mid)
    changes = data.model_dump(exclude_unset=True)
    old = {k: str(getattr(m, k)) for k in changes}
    for k, v in changes.items():
        setattr(m, k, v.strip() if isinstance(v, str) else v)
    audit.log(db, user, "update", "payment_milestone", m.id, old=old, new={k: str(v) for k, v in changes.items()}, project_id=m.project_id)
    db.commit()
    return _summary(db, db.get(Project, m.project_id))


@router.delete("/milestones/{mid}")
def delete_milestone(mid: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    m = _milestone(db, user, mid)
    if db.query(ClientPayment.id).filter(ClientPayment.milestone_id == m.id, ClientPayment.is_archived.is_(False)).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Money was already received against this instalment. Remove those payments first.")
    m.is_archived = True
    audit.log(db, user, "delete", "payment_milestone", m.id, project_id=m.project_id)
    db.commit()
    return _summary(db, db.get(Project, m.project_id))


class PaymentIn(BaseModel):
    milestone_id: int | None = None
    received_date: date | None = None
    amount: float = Field(gt=0, le=100_000_000_000)
    method: str | None = None
    reference: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("method")
    @classmethod
    def _m(cls, v):
        if v in (None, ""):
            return None
        if v not in METHODS:
            raise ValueError("Choose cash, bank, cheque or online")
        return v


@router.post("/projects/{project_id}/client-payments", status_code=201)
def add_payment(project_id: int, data: PaymentIn, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    p = _proj(db, user, project_id)
    d = data.received_date or today_pk()
    if d > today_pk():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The date of a payment cannot be in the future")
    if data.milestone_id is not None:
        ms = db.get(PaymentMilestone, data.milestone_id)
        if ms is None or ms.is_archived or ms.project_id != p.id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose an instalment of this project")
    if p.contract_value is not None and received_total(db, p.id) + data.amount > p.contract_value + 0.5:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Together with what was received before, this is more than the contract value. Check the amount, or raise the contract value first.")
    pay = ClientPayment(project_id=p.id, milestone_id=data.milestone_id, received_date=d, amount=data.amount, method=data.method,
                        reference=(data.reference or "").strip() or None, notes=data.notes, created_by_id=user.id)
    db.add(pay); db.flush()
    audit.log(db, user, "create", "client_payment", pay.id, new={"amount": pay.amount, "milestone_id": pay.milestone_id}, project_id=p.id)
    _notify(db, [p.manager_id] + [u.id for u in db.query(User).filter(User.role == DIR.value, User.is_active.is_(True), User.is_deleted.isnot(True))],
            "Client payment received", f"{p.name}: PKR {pay.amount:,.0f} received from the client.", p.id)
    db.commit()
    return _summary(db, p)


@router.delete("/client-payments/{pid}")
def delete_payment(pid: int, db: Session = Depends(get_db), user: User = Depends(require_roles(FIN))):
    pay = db.get(ClientPayment, pid)
    if pay is None or pay.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Payment not found")
    p = _proj(db, user, pay.project_id)
    pay.is_archived = True
    audit.log(db, user, "delete", "client_payment", pay.id, old={"amount": pay.amount}, project_id=p.id)
    db.commit()
    return _summary(db, p)
