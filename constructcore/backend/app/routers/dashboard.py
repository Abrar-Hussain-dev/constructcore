from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_roles, visible_project_ids_query
from ..costing import client_payments_due, contract_of, project_cost
from ..models import AuditLog, DailyLog, Delivery, PurchaseOrder, Attendance, Project, Role, Task, User, VariationOrder, Expense, CostCategory, Supplier
from ..schemas import AuditOut
from ..settings_util import today_pk
from .procurement import inventory, latest_rates, visible_projects

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

READ_ROLES = (Role.director, Role.project_manager, Role.site_supervisor, Role.procurement, Role.finance)


@router.get("/summary")
def summary(db: Session = Depends(get_db), user: User = Depends(require_roles(*READ_ROLES))):
    """Numbers for the dashboard, limited to the projects (and, for a supervisor, tasks) the user may see."""
    today = date.today()
    projects = visible_project_ids_query(db, user).order_by(Project.id).all()
    names = {u.id: u.full_name for u in db.query(User).all()}
    rows, overdue, upcoming = [], [], []
    totals = {"projects": len(projects), "active_projects": 0, "tasks": 0, "completed_tasks": 0,
              "overdue_tasks": 0, "estimated_budget_total": 0.0}
    for p in projects:
        q = db.query(Task).filter(Task.project_id == p.id, Task.is_archived.is_(False))
        if user.role == Role.site_supervisor.value:
            q = q.filter(Task.assigned_to_id == user.id)
        tasks = q.all()
        done = [t for t in tasks if t.status == "completed" or t.percent_complete >= 100]
        late = [t for t in tasks if t.planned_finish < today and t not in done]
        progress = round(sum(t.percent_complete for t in tasks) / len(tasks), 1) if tasks else 0.0
        if p.status == "active":
            totals["active_projects"] += 1
        totals["tasks"] += len(tasks)
        totals["completed_tasks"] += len(done)
        totals["overdue_tasks"] += len(late)
        budget = p.estimated_budget if user.role in ("director", "project_manager", "finance") else None
        totals["estimated_budget_total"] += budget or 0.0
        rows.append({"id": p.id, "code": p.code, "name": p.name, "status": p.status, "project_type": p.project_type,
                     "client_name": p.client_name, "city": p.city, "priority": p.priority,
                     "planned_start": p.planned_start, "planned_finish": p.planned_finish,
                     "estimated_budget": budget, "progress": progress,
                     "task_count": len(tasks), "overdue_count": len(late)})
        for t in late:
            overdue.append({"id": t.id, "project_id": p.id, "project_name": p.name, "name": t.name,
                            "planned_finish": t.planned_finish, "days_overdue": (today - t.planned_finish).days,
                            "assigned_to": names.get(t.assigned_to_id)})
        for t in tasks:
            if t not in done and today <= t.planned_start <= today + timedelta(days=14):
                upcoming.append({"id": t.id, "project_id": p.id, "project_name": p.name, "name": t.name,
                                 "planned_start": t.planned_start, "assigned_to": names.get(t.assigned_to_id)})
    overdue.sort(key=lambda x: -x["days_overdue"])
    upcoming.sort(key=lambda x: x["planned_start"])

    activity = []
    if user.role in (Role.project_manager.value, Role.director.value):
        q = db.query(AuditLog)
        if user.role == Role.project_manager.value:
            q = q.filter(AuditLog.project_id.in_([p.id for p in projects]))
        for r in q.order_by(AuditLog.id.desc()).limit(8).all():
            item = AuditOut.model_validate(r)
            item.user_name = names.get(r.user_id)
            activity.append(item)
    extras = {}
    if user.role == Role.project_manager.value:
        own = [p.id for p in projects]
        extras = {"logs_waiting": db.query(DailyLog).filter(DailyLog.project_id.in_(own), DailyLog.status == "submitted").count(),
                  "logs_flagged": db.query(DailyLog).filter(DailyLog.project_id.in_(own), DailyLog.status == "submitted", DailyLog.quality == "flagged").count(),
                  "vo_drafts": db.query(VariationOrder).filter(VariationOrder.project_id.in_(own), VariationOrder.status == "draft").count()}
    return {"totals": totals, "projects": rows, "overdue_tasks": overdue[:8], "upcoming_tasks": upcoming[:8],
            "recent_activity": activity, "extras": extras}



# ------------------------------------------------------------------ role dashboards
@router.get("/supervisor")
def supervisor_dashboard(db: Session = Depends(get_db), user: User = Depends(require_roles(Role.site_supervisor))):
    today = today_pk()
    tasks = db.query(Task).filter(Task.assigned_to_id == user.id, Task.is_archived.is_(False)).all()
    active = [t for t in tasks if t.planned_start <= today and (t.percent_complete or 0) < 100]
    logged = {l.task_id for l in db.query(DailyLog).filter(DailyLog.user_id == user.id, DailyLog.log_date == today)}
    by_status = {s: db.query(DailyLog).filter(DailyLog.user_id == user.id, DailyLog.status == s).count() for s in ("submitted", "verified", "returned")}
    returned = [{"id": l.id, "task_name": db.get(Task, l.task_id).name, "comment": l.review_comment, "log_date": l.log_date}
                for l in db.query(DailyLog).filter(DailyLog.user_id == user.id, DailyLog.status == "returned").order_by(DailyLog.id.desc()).limit(6)]
    low = [r for r in inventory(None, db, user) if r["low"] or r["negative"]]
    pids = [p for (p,) in visible_projects(db, user)]
    waiting = [d for d in db.query(Delivery).join(PurchaseOrder, Delivery.po_id == PurchaseOrder.id).filter(PurchaseOrder.project_id.in_(pids), Delivery.confirmed_at.is_(None))]
    workers = db.query(func.coalesce(func.sum(Attendance.workers_present), 0)).filter(Attendance.user_id == user.id, Attendance.att_date == today).scalar()
    return {"today": today, "tasks_total": len(tasks), "tasks_active": len(active), "logged_today": len([t for t in active if t.id in logged]),
            "missing_today": [{"id": t.id, "name": t.name, "project_id": t.project_id} for t in active if t.id not in logged][:8], "logs": by_status,
            "returned": returned, "low_stock": low[:6], "pending_receipts": len(waiting), "workers_today": int(workers or 0)}


@router.get("/procurement")
def procurement_dashboard(db: Session = Depends(get_db), user: User = Depends(require_roles(Role.procurement))):
    today = today_pk()
    pos = db.query(PurchaseOrder).filter(PurchaseOrder.status.in_(["ordered", "part_delivered"])).all()
    late = [{"id": o.id, "number": o.number, "expected_date": o.expected_date, "days_late": (today - o.expected_date).days, "supplier": db.get(Supplier, o.supplier_id).name}
            for o in pos if o.expected_date and o.expected_date < today]
    rates = latest_rates(db, user)
    stock = [r for r in inventory(None, db, user) if r["low"] or r["negative"]]
    recent = []
    for dl in db.query(Delivery).order_by(Delivery.id.desc()).limit(5):
        po = db.get(PurchaseOrder, dl.po_id)
        recent.append({"id": dl.id, "po_id": po.id, "po_number": po.number, "delivery_date": dl.delivery_date, "confirmed": dl.confirmed_at is not None, "confirm_ok": dl.confirm_ok})
    suppliers = db.query(Supplier).filter(Supplier.is_archived.is_(False)).count()
    from .procurement import _sup
    rated = [x["on_time_rate"] for x in (_sup(db, s) for s in db.query(Supplier).filter(Supplier.is_archived.is_(False))) if x["on_time_rate"] is not None]
    return {"open_orders": len(pos), "draft_orders": db.query(PurchaseOrder).filter(PurchaseOrder.status == "draft").count(), "late_deliveries": late,
            "on_time_rate": round(sum(rated) / len(rated)) if rated else None, "suppliers": suppliers, "below_reorder": stock[:8], "rates": rates[:8],
            "recent_deliveries": recent, "unconfirmed": db.query(Delivery).filter(Delivery.confirmed_at.is_(None)).count()}


@router.get("/finance")
def finance_dashboard(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(Role.finance))):
    """All projects together, or one project when project_id is given: every number on the page follows that choice."""
    allowed = [pid for (pid,) in db.query(Project.id).filter(Project.id.in_(visible_projects(db, user)))]
    if project_id is not None and project_id not in allowed:
        raise HTTPException(404, "Project not found")
    ids = [project_id] if project_id else allowed
    rows = [project_cost(db, db.get(Project, pid)) for pid in ids]
    bac, ac = sum(r["bac"] for r in rows), sum(r["ac"] for r in rows)
    committed = sum(r["committed"] for r in rows)
    cats = {c.id: c.name for c in db.query(CostCategory)}
    by_cat = [{"category": cats.get(cid, "?"), "amount": float(a)} for cid, a in db.query(Expense.category_id, func.sum(Expense.amount)).filter(Expense.is_archived.is_(False), Expense.project_id.in_(ids)).group_by(Expense.category_id)]
    vos = db.query(VariationOrder).filter(VariationOrder.project_id.in_(ids)).all()
    names = {p.id: p.name for p in db.query(Project)}
    recent = [{"id": e.id, "expense_date": e.expense_date, "amount": e.amount, "category": cats.get(e.category_id), "vendor": e.vendor, "project_name": names.get(e.project_id)}
              for e in db.query(Expense).filter(Expense.is_archived.is_(False), Expense.project_id.in_(ids)).order_by(Expense.id.desc()).limit(6)]
    cpis = [r["cpi"] for r in rows if r["cpi"]]
    due = client_payments_due(db, ids)
    return {"scope": "project" if project_id else "all", "bac": bac, "spent": ac, "ordered": committed, "available": (bac - ac - committed) if bac else None,
            "utilization": round(100 * ac / bac, 1) if bac else None, "avg_cpi": round(sum(cpis) / len(cpis), 2) if cpis else None,
            "expenses_by_category": by_cat, "projects": rows, "over_budget": [r for r in rows if r["health"] == "red" or (r["cpi"] is not None and r["cpi"] < 0.95)],
            "vo": {"pending": sum(1 for v in vos if v.status == "submitted"), "pending_value": sum(v.cost_impact for v in vos if v.status == "submitted"),
                   "approved_value": sum(v.cost_impact for v in vos if v.status == "approved"), "drafts": sum(1 for v in vos if v.status == "draft")},
            "payments_due": due, "recent_expenses": recent}


@router.get("/director")
def director_dashboard(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_roles(Role.director))):
    allowed = [pid for (pid,) in db.query(Project.id).filter(Project.id.in_(visible_projects(db, user))).order_by(Project.id)]
    if project_id is not None and project_id not in allowed:
        raise HTTPException(404, "Project not found")
    ids = [project_id] if project_id else allowed
    rows = [project_cost(db, db.get(Project, pid)) for pid in ids]
    order = {"red": 0, "amber": 1, "green": 2, "none": 3}
    health = {h: sum(1 for r in rows if r["health"] == h) for h in ("green", "amber", "red", "none")}
    vos = db.query(VariationOrder).filter(VariationOrder.status != "draft", VariationOrder.project_id.in_(ids)).all()
    names = {p.id: p.name for p in db.query(Project)}
    pending = [{"id": v.id, "number": v.number, "title": v.title, "project_name": names.get(v.project_id), "cost_impact": v.cost_impact} for v in vos if v.status == "submitted"]
    eacs = [r["eac"] for r in rows if r["eac"] is not None]
    risks = []
    for r in sorted(rows, key=lambda r: order[r["health"]]):
        if r["health"] in ("red", "amber"):
            reasons = []
            if r["cpi"] is not None and r["cpi"] < 0.95:
                reasons.append(f"cost performance {r['cpi']}")
            if r["spi"] is not None and r["spi"] < 0.95:
                reasons.append(f"schedule performance {r['spi']}")
            if r["overdue_tasks"]:
                reasons.append(f"{r['overdue_tasks']} overdue task(s)")
            risks.append({"project_id": r["project_id"], "name": r["name"], "health": r["health"], "reasons": reasons})
    return {"scope": "project" if project_id else "all", "projects": sorted(rows, key=lambda r: order[r["health"]]), "health": health, "bac": sum(r["bac"] for r in rows),
            "ordered": sum(r["committed"] for r in rows), "payments_due": client_payments_due(db, ids), "contract_total": sum(contract_of(db, pid) or 0 for pid in ids), "eac": sum(eacs) if eacs else None, "spent": sum(r["ac"] for r in rows),
            "approved_vo": sum(v.cost_impact for v in vos if v.status == "approved"), "pending_vo": pending, "overdue_tasks": sum(r["overdue_tasks"] for r in rows), "risks": risks[:8]}
