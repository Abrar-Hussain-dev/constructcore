"""Cost and schedule performance (earned value) for a project."""
from datetime import date

from sqlalchemy import func
from sqlalchemy.orm import Session

from .models import BudgetLine, BudgetState, ClientPayment, CostCategory, Expense, PaymentMilestone, POLine, Project, PurchaseOrder, Task, VariationOrder
from .settings_util import today_pk


def _planned_fraction(t: Task, today: date) -> float:
    days = max((t.planned_finish - t.planned_start).days + 1, 1)
    elapsed = (today - t.planned_start).days + 1
    return min(max(elapsed / days, 0.0), 1.0)


def budget_total(db: Session, project_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(BudgetLine.amount), 0.0)).filter(BudgetLine.project_id == project_id).scalar())


def approved_vo_total(db: Session, project_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(VariationOrder.cost_impact), 0.0)).filter(VariationOrder.project_id == project_id, VariationOrder.status == "approved").scalar())


def spent_total(db: Session, project_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(Expense.amount), 0.0)).filter(Expense.project_id == project_id, Expense.is_archived.is_(False)).scalar())


COMMITTED_STATES = ("ordered", "part_delivered", "closed")   # a draft is only an idea; a cancelled order releases its money


def default_po_category(db: Session) -> int | None:
    """Orders are charged to the Materials category unless the company renamed it."""
    row = db.query(CostCategory).filter(func.lower(CostCategory.name) == "materials", CostCategory.is_archived.is_(False)).first()
    return row.id if row else None


def po_value(db: Session, po_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(POLine.quantity * POLine.unit_rate), 0.0)).filter(POLine.po_id == po_id).scalar())


def po_paid(db: Session, po_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(Expense.amount), 0.0)).filter(Expense.po_id == po_id, Expense.is_archived.is_(False)).scalar())


def committed_by_category(db: Session, project_id: int) -> dict[int, float]:
    """Money already promised to suppliers and not yet paid, per cost category.
    Once Finance records a payment against the order, that part moves from 'ordered' to 'spent'."""
    out: dict[int, float] = {}
    fallback = default_po_category(db)
    for po in db.query(PurchaseOrder).filter(PurchaseOrder.project_id == project_id, PurchaseOrder.status.in_(COMMITTED_STATES)):
        cat = po.category_id or fallback
        if cat is None:
            continue
        left = max(po_value(db, po.id) - po_paid(db, po.id), 0.0)
        if left:
            out[cat] = out.get(cat, 0.0) + left
    return out


def project_cost(db: Session, p: Project) -> dict:
    today = today_pk()
    tasks = db.query(Task).filter(Task.project_id == p.id, Task.is_archived.is_(False)).all()
    weights = [max((t.planned_finish - t.planned_start).days + 1, 1) for t in tasks]
    total_w = sum(weights)
    pv_pct = sum(w * _planned_fraction(t, today) for w, t in zip(weights, tasks)) / total_w if total_w else 0.0
    ev_pct = sum(w * (t.percent_complete or 0) / 100 for w, t in zip(weights, tasks)) / total_w if total_w else 0.0
    overdue = sum(1 for t in tasks if t.planned_finish < today and (t.percent_complete or 0) < 100)
    bac = budget_total(db, p.id)
    vo = approved_vo_total(db, p.id)
    bac_total = bac + vo
    ac = spent_total(db, p.id)
    pv, ev = bac_total * pv_pct, bac_total * ev_pct
    spi = round(ev / pv, 2) if pv > 0 else None
    cpi = round(ev / ac, 2) if ac > 0 and ev > 0 else None
    if cpi:
        eac = ac + (bac_total - ev) / cpi
    else:
        eac = bac_total if ac == 0 else (ac + (bac_total - ev) if bac_total else None)
    committed = sum(committed_by_category(db, p.id).values())
    health = "none"
    if bac_total > 0 or tasks:
        health = "green"
        if (cpi is not None and cpi < 0.95) or (spi is not None and spi < 0.95) or overdue > 0:
            health = "amber"
        if (cpi is not None and cpi < 0.85) or (spi is not None and spi < 0.8):
            health = "red"
    state = db.get(BudgetState, p.id)
    return {"project_id": p.id, "code": p.code, "name": p.name, "status": p.status, "client_name": p.client_name, "progress": round(100 * ev_pct, 1),
            "planned_progress": round(100 * pv_pct, 1), "overdue_tasks": overdue, "task_count": len(tasks), "budget": bac, "approved_vo": vo,
            "bac": bac_total, "pv": pv, "ev": ev, "ac": ac, "spi": spi, "cpi": cpi, "eac": eac, "vac": (bac_total - eac) if eac is not None else None,
            "utilization": round(100 * ac / bac_total, 1) if bac_total else None, "committed": committed,
            "available": (bac_total - ac - committed) if bac_total else None, "health": health, "budget_locked": bool(state and state.locked)}


def category_breakdown(db: Session, project_id: int) -> list[dict]:
    cats = {c.id: c.name for c in db.query(CostCategory)}
    budget = {b.category_id: b.amount for b in db.query(BudgetLine).filter(BudgetLine.project_id == project_id)}
    spent: dict[int, float] = {}
    for cid, amt in db.query(Expense.category_id, func.sum(Expense.amount)).filter(Expense.project_id == project_id, Expense.is_archived.is_(False)).group_by(Expense.category_id):
        spent[cid] = float(amt)
    committed = committed_by_category(db, project_id)
    out = []
    for cid in sorted(set(budget) | set(spent) | set(committed)):
        b, s, o = budget.get(cid, 0.0), spent.get(cid, 0.0), committed.get(cid, 0.0)
        out.append({"category_id": cid, "category": cats.get(cid, "?"), "budget": b, "spent": s, "ordered": o, "available": b - s - o, "variance": b - s,
                    "used_pct": round(100 * s / b, 1) if b else None, "committed_pct": round(100 * (s + o) / b, 1) if b else None})
    return out


# ------------------------------------------------------------------ client payments (income)
def contract_of(db: Session, project_id: int) -> float | None:
    p = db.get(Project, project_id)
    return p.contract_value if p else None


def milestone_rows(db: Session, project_id: int) -> list[dict]:
    today = today_pk()
    got: dict[int, float] = {}
    for mid, amt in db.query(ClientPayment.milestone_id, func.sum(ClientPayment.amount)).filter(
            ClientPayment.project_id == project_id, ClientPayment.is_archived.is_(False), ClientPayment.milestone_id.isnot(None)).group_by(ClientPayment.milestone_id):
        got[mid] = float(amt)
    rows = []
    for m in db.query(PaymentMilestone).filter(PaymentMilestone.project_id == project_id, PaymentMilestone.is_archived.is_(False)).order_by(PaymentMilestone.due_date, PaymentMilestone.id):
        received = got.get(m.id, 0.0)
        left = max(m.amount - received, 0.0)
        status = "paid" if left <= 0.5 else ("overdue" if m.due_date and m.due_date < today else ("partial" if received > 0 else "upcoming"))
        rows.append({"id": m.id, "title": m.title, "due_date": m.due_date, "amount": m.amount, "received": received, "outstanding": left, "status": status,
                     "days_late": (today - m.due_date).days if status == "overdue" else 0})
    return rows


def client_payments_due(db: Session, project_ids: list[int]) -> dict:
    """Across the given projects: how much the client owes us and how much of it is already late."""
    overdue_n, overdue_amt, outstanding = 0, 0.0, 0.0
    for pid in project_ids:
        for r in milestone_rows(db, pid):
            outstanding += r["outstanding"]
            if r["status"] == "overdue":
                overdue_n += 1
                overdue_amt += r["outstanding"]
    return {"overdue_count": overdue_n, "overdue_amount": overdue_amt, "outstanding": outstanding}


def received_total(db: Session, project_id: int) -> float:
    return float(db.query(func.coalesce(func.sum(ClientPayment.amount), 0.0)).filter(ClientPayment.project_id == project_id, ClientPayment.is_archived.is_(False)).scalar())
