import base64
from datetime import date, datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import DailyLog
from tests.conftest import login

PNG = base64.b64encode(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")).decode()
PK = timezone(timedelta(hours=5))
today = lambda: datetime.now(PK).date()


def ids(client):
    pm = login(client, "pm")
    project = client.get("/api/projects", headers=pm).json()[0]["id"]
    tasks = client.get(f"/api/projects/{project}/tasks", headers=pm).json()
    return pm, project, {t["wbs_code"]: t["id"] for t in tasks}


def open_cutoff(client):
    client.put("/api/settings", json={"log_cutoff": "23:59"}, headers=login(client, "admin"))


def material(client, name):
    return next(m for m in client.get("/api/materials", headers=login(client, "pm")).json() if m["name"].startswith(name))


# =============================================================== settings and master data
def test_settings_and_master_data_rules(client):
    admin, pm = login(client, "admin"), login(client, "pm")
    assert client.get("/api/settings", headers=pm).json()["edit_lock_hours"] >= 1
    assert client.put("/api/settings", json={"edit_lock_hours": 12}, headers=pm).status_code == 403
    assert client.put("/api/settings", json={"log_cutoff": "25:99"}, headers=admin).status_code == 422
    assert client.put("/api/settings", json={"edit_lock_hours": 0}, headers=admin).status_code == 422
    ok = client.put("/api/settings", json={"log_cutoff": "21:30", "edit_lock_hours": 24, "price_tolerance": 5}, headers=admin)
    assert ok.status_code == 200 and ok.json()["log_cutoff"] == "21:30"
    assert client.post("/api/materials", json={"name": "Gravel", "unit": "cft", "reorder_level": 100}, headers=pm).status_code == 403
    made = client.post("/api/materials", json={"name": "Gravel", "unit": "cft", "reorder_level": 100}, headers=admin)
    assert made.status_code == 201
    assert client.post("/api/materials", json={"name": "gravel", "unit": "cft"}, headers=admin).status_code == 409
    assert client.patch(f"/api/materials/{made.json()['id']}", json={"reorder_level": 50}, headers=admin).json()["reorder_level"] == 50
    assert client.delete(f"/api/materials/{made.json()['id']}", headers=admin).status_code == 204
    cat = client.post("/api/cost-categories", json={"name": "Testing and lab"}, headers=admin)
    assert cat.status_code == 201 and client.post("/api/cost-categories", json={"name": "Testing and lab"}, headers=admin).status_code == 409


# =============================================================== daily logs
def test_submit_log_checks_and_permissions(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    open_cutoff(client)
    base = {"task_id": t["1.3"], "progress_percent": 20, "description": "Formwork started"}
    assert client.post("/api/daily-logs", json=base, headers=pm).status_code == 403                       # only supervisors send logs
    assert client.post("/api/daily-logs", json={**base, "task_id": 99999}, headers=sup).status_code == 404
    assert client.post("/api/daily-logs", json={**base, "progress_percent": 120}, headers=sup).status_code == 422
    future = (today() + timedelta(days=1)).isoformat()
    assert client.post("/api/daily-logs", json={**base, "log_date": future}, headers=sup).status_code == 422
    old = (today() - timedelta(days=20)).isoformat()
    assert client.post("/api/daily-logs", json={**base, "log_date": old, "late_reason": "x"}, headers=sup).status_code == 422
    r = client.post("/api/daily-logs", json=base, headers=sup)
    assert r.status_code == 201
    log = r.json()
    assert log["status"] == "submitted" and log["is_late"] is False and log["quality"] == "flagged"
    assert any("no workers" in f for f in log["flags"]) and any("No photo" in f for f in log["flags"])
    # the task is NOT changed until the manager verifies
    assert next(x for x in client.get(f"/api/projects/{project}/tasks", headers=pm).json() if x["id"] == t["1.3"])["percent_complete"] == 0


def test_late_log_needs_a_reason(client):
    _, _, t = ids(client)
    sup = login(client, "supervisor")
    yesterday = (today() - timedelta(days=1)).isoformat()
    body = {"task_id": t["1.4"], "progress_percent": 5, "description": "Started late", "log_date": yesterday}
    r = client.post("/api/daily-logs", json=body, headers=sup)
    assert r.status_code == 422 and "late" in r.json()["detail"].lower()
    ok = client.post("/api/daily-logs", json={**body, "late_reason": "No network at the site yesterday"}, headers=sup)
    assert ok.status_code == 201 and ok.json()["is_late"] is True and "network" in ok.json()["late_reason"]


def test_cross_check_flags(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    open_cutoff(client)
    steel = material(client, "Steel")
    # workers recorded -> the "no workers" flag disappears; steel is not in stock -> flagged; progress jump > 40
    client.post("/api/attendance", json={"project_id": project, "trade": "Masons", "workers_present": 6, "hours": 8}, headers=sup)
    r = client.post("/api/daily-logs", headers=sup, json={"task_id": t["1.5"], "progress_percent": 55, "description": "Brickwork wall A",
                    "materials": [{"material_id": steel["id"], "quantity": 2}], "photos": [{"filename": "wall.png", "data": PNG}]})
    assert r.status_code == 201
    flags = " | ".join(r.json()["flags"])
    assert "no workers" not in flags and "No photo" not in flags
    assert "Large jump" in flags and "above stock" in flags and r.json()["photo_count"] == 1


def test_verify_updates_task_and_stock_and_return_flow(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    open_cutoff(client)
    cement = material(client, "Cement")
    before = next(r for r in client.get("/api/inventory", headers=login(client, "procurement")).json() if r["material_id"] == cement["id"])["stock"]
    log = client.post("/api/daily-logs", headers=sup, json={"task_id": t["1.6"], "progress_percent": 30, "description": "Finishing started",
                       "materials": [{"material_id": cement["id"], "quantity": 50}]}).json()
    assert client.post(f"/api/daily-logs/{log['id']}/verify", headers=sup).status_code == 403
    assert client.post(f"/api/daily-logs/{log['id']}/return", json={"comment": "x"}, headers=pm).status_code == 422      # comment too short
    ret = client.post(f"/api/daily-logs/{log['id']}/return", json={"comment": "Please add a photo of the work."}, headers=pm)
    assert ret.status_code == 200 and ret.json()["status"] == "returned"
    assert client.post(f"/api/daily-logs/{log['id']}/verify", headers=pm).status_code == 409          # a returned log cannot be verified
    fixed = client.patch(f"/api/daily-logs/{log['id']}", json={"description": "Finishing started, photo added"}, headers=sup)
    assert fixed.status_code == 200 and fixed.json()["status"] == "submitted" and fixed.json()["review_comment"] is None
    assert client.post(f"/api/daily-logs/{log['id']}/photos", json={"filename": "work.png", "data": PNG}, headers=sup).status_code == 201
    ok = client.post(f"/api/daily-logs/{log['id']}/verify", headers=pm)
    assert ok.status_code == 200 and ok.json()["status"] == "verified" and ok.json()["verified_by_name"] == client.get("/api/auth/me", headers=pm).json()["full_name"]
    task = next(x for x in client.get(f"/api/projects/{project}/tasks", headers=pm).json() if x["id"] == t["1.6"])
    assert task["percent_complete"] == 30 and task["status"] == "in_progress" and task["actual_start"] is not None
    after = next(r for r in client.get("/api/inventory", headers=login(client, "procurement")).json() if r["material_id"] == cement["id"])["stock"]
    assert after == before - 50                                                                         # verified use reduces the stock
    assert client.post(f"/api/daily-logs/{log['id']}/verify", headers=pm).status_code == 409          # not twice
    locked = client.patch(f"/api/daily-logs/{log['id']}", json={"description": "changed later"}, headers=sup)
    assert locked.status_code == 409                                                                    # verified logs are locked


def test_edit_window_and_log_visibility(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    open_cutoff(client)
    log = client.post("/api/daily-logs", headers=sup, json={"task_id": t["1.2"], "progress_percent": 12, "description": "Excavation resumed"}).json()
    with SessionLocal() as db:                                         # pretend the log was sent 30 hours ago
        row = db.get(DailyLog, log["id"])
        row.created_at = datetime.now(timezone.utc) - timedelta(hours=30)
        db.commit()
    assert client.patch(f"/api/daily-logs/{log['id']}", json={"description": "Too late to edit"}, headers=sup).status_code == 409
    mine = client.get("/api/daily-logs", headers=sup).json()
    me = client.get("/api/auth/me", headers=sup).json()["id"]
    assert all(l["user_id"] == me for l in mine) and any(l["id"] == log["id"] for l in mine)
    assert client.get(f"/api/daily-logs/{log['id']}", headers=pm).status_code == 200
    assert client.get(f"/api/daily-logs/{log['id']}", headers=login(client, "finance")).status_code == 403
    queue = client.get("/api/daily-logs?status_filter=submitted&flagged=true", headers=pm).json()
    assert queue and all(l["status"] == "submitted" and l["quality"] == "flagged" for l in queue)


def test_photos_are_checked_and_protected(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    open_cutoff(client)
    log = client.post("/api/daily-logs", headers=sup, json={"task_id": t["1.1"], "progress_percent": 90, "description": "Almost finished"}).json()
    assert client.post(f"/api/daily-logs/{log['id']}/photos", json={"filename": "a.exe", "data": PNG}, headers=sup).status_code == 400
    assert client.post(f"/api/daily-logs/{log['id']}/photos", json={"filename": "a.png", "data": base64.b64encode(b"not a png").decode()}, headers=sup).status_code == 400
    up = client.post(f"/api/daily-logs/{log['id']}/photos", json={"filename": "site photo.png", "data": PNG}, headers=sup)
    pid = up.json()["photos"][0]["id"]
    assert client.get(f"/api/daily-logs/{log['id']}/photos/{pid}", headers=pm).headers["content-type"] == "image/png"
    assert client.get(f"/api/daily-logs/{log['id']}/photos/{pid}", headers=login(client, "procurement")).status_code == 403
    assert client.get(f"/api/daily-logs/{log['id']}/photos/{pid}").status_code == 401


def test_attendance_rules(client):
    pm, project, t = ids(client)
    sup = login(client, "supervisor")
    ok = client.post("/api/attendance", json={"project_id": project, "task_id": t["1.2"], "trade": "Steel fixers", "workers_present": 12, "hours": 9}, headers=sup)
    assert ok.status_code == 201 and ok.json()["workers_present"] == 12
    assert client.post("/api/attendance", json={"project_id": project, "trade": "x", "workers_present": 3}, headers=sup).status_code == 422
    assert client.post("/api/attendance", json={"project_id": project, "trade": "Masons", "workers_present": -1}, headers=sup).status_code == 422
    assert client.post("/api/attendance", json={"project_id": project, "trade": "Masons", "workers_present": 3, "att_date": (today() + timedelta(days=2)).isoformat()}, headers=sup).status_code == 422
    assert client.post("/api/attendance", json={"project_id": project, "trade": "Masons", "workers_present": 3}, headers=pm).status_code == 403
    assert any(a["id"] == ok.json()["id"] for a in client.get("/api/attendance", headers=pm).json())
    assert client.delete(f"/api/attendance/{ok.json()['id']}", headers=sup).status_code == 204


def test_task_detail_permissions(client):
    pm, project, t = ids(client)
    assert client.get(f"/api/tasks/{t['1.1']}", headers=pm).json()["task"]["name"] == "Site preparation"
    d = client.get(f"/api/tasks/{t['1.1']}", headers=login(client, "supervisor")).json()
    assert d["logs"] and "photos" in d
    assert client.get(f"/api/tasks/{t['1.1']}", headers=login(client, "director")).json()["photos"] == []
    assert client.get(f"/api/tasks/{t['1.1']}", headers=login(client, "finance")).status_code == 403


# =============================================================== procurement
def test_suppliers_and_permissions(client):
    pr, pm = login(client, "procurement"), login(client, "pm")
    body = {"name": "Test Hardware Mart", "phone": "0300 1112222", "email": "Mart@Example.com", "city": "Lahore", "materials_text": "Hardware"}
    assert client.post("/api/suppliers", json=body, headers=pm).status_code == 403
    assert client.post("/api/suppliers", json={**body, "phone": "abc"}, headers=pr).status_code == 422
    r = client.post("/api/suppliers", json=body, headers=pr)
    assert r.status_code == 201 and r.json()["email"] == "mart@example.com"
    assert client.post("/api/suppliers", json=body, headers=pr).status_code == 409
    sid = r.json()["id"]
    assert client.patch(f"/api/suppliers/{sid}", json={"city": "Karachi"}, headers=pr).json()["city"] == "Karachi"
    assert any(s["id"] == sid for s in client.get("/api/suppliers", headers=pm).json())            # a manager may read
    assert client.delete(f"/api/suppliers/{sid}", headers=pr).status_code == 204


def test_purchase_order_delivery_stock_and_confirmation(client):
    pr, pm, sup = login(client, "procurement"), login(client, "pm"), login(client, "supervisor")
    _, project, _ = ids(client)
    sand, steel = material(client, "Sand"), material(client, "Steel")
    suppliers = client.get("/api/suppliers", headers=pr).json()
    s3 = next(s for s in suppliers if s["name"].startswith("Margalla"))
    bad = {"project_id": project, "supplier_id": s3["id"], "lines": []}
    assert client.post("/api/purchase-orders", json=bad, headers=pr).status_code == 422
    assert client.post("/api/purchase-orders", json={**bad, "lines": [{"material_id": sand["id"], "quantity": 100, "unit_rate": 60}]}, headers=pm).status_code == 403
    mk = client.post("/api/purchase-orders", headers=pr, json={"project_id": project, "supplier_id": s3["id"], "expected_date": (today() + timedelta(days=5)).isoformat(),
                     "lines": [{"material_id": sand["id"], "quantity": 1000, "unit_rate": 64}]})
    assert mk.status_code == 201 and mk.json()["status"] == "ordered" and mk.json()["total_value"] == 64000
    po = mk.json()
    line = po["lines"][0]["id"]
    stock0 = next((r["stock"] for r in client.get("/api/inventory", headers=pr).json() if r["material_id"] == sand["id"]), 0)
    # more than ordered is refused; a partial good delivery adds stock; damaged goods do not
    assert client.post(f"/api/purchase-orders/{po['id']}/deliveries", json={"lines": [{"po_line_id": line, "quantity": 1500}]}, headers=pr).status_code == 422
    d1 = client.post(f"/api/purchase-orders/{po['id']}/deliveries", headers=pr, json={"challan_no": "CH-1", "lines": [{"po_line_id": line, "quantity": 600}, {"po_line_id": line, "quantity": 100, "condition": "damaged"}]})
    assert d1.status_code == 201 and d1.json()["status"] == "part_delivered"
    assert next(r["stock"] for r in client.get("/api/inventory", headers=pr).json() if r["material_id"] == sand["id"]) == stock0 + 600
    d2 = client.post(f"/api/purchase-orders/{po['id']}/deliveries", headers=pr, json={"lines": [{"po_line_id": line, "quantity": 300}]})
    assert d2.json()["status"] == "closed" and d2.json()["received_pct"] == 100
    assert client.post(f"/api/purchase-orders/{po['id']}/deliveries", headers=pr, json={"lines": [{"po_line_id": line, "quantity": 1}]}).status_code == 409
    assert client.post(f"/api/purchase-orders/{po['id']}/cancel", headers=pr).status_code == 409
    # the supervisor confirms the receipt
    notes = client.get("/api/notifications", headers=sup).json()["items"]
    assert any("confirm receipt" in n["title"] for n in notes)
    rec = next(r for r in client.get("/api/receipts", headers=sup).json() if r["po_number"] == po["number"] and not r["confirmed"])
    assert client.post(f"/api/deliveries/{rec['id']}/confirm", json={"ok": False}, headers=sup).status_code == 422        # a reason is needed
    assert client.post(f"/api/deliveries/{rec['id']}/confirm", json={"ok": True, "note": "All counted"}, headers=sup).status_code == 200
    assert client.post(f"/api/deliveries/{rec['id']}/confirm", json={"ok": True}, headers=sup).status_code == 409
    assert client.post(f"/api/deliveries/{rec['id']}/confirm", json={"ok": True}, headers=pr).status_code == 403
    assert client.get("/api/receipts", headers=pr).status_code == 403
    # draft orders can be edited, placed and cancelled
    dr = client.post("/api/purchase-orders", headers=pr, json={"project_id": project, "supplier_id": s3["id"], "place_order": False,
                     "lines": [{"material_id": steel["id"], "quantity": 2, "unit_rate": 250000}]}).json()
    assert dr["status"] == "draft"
    assert client.patch(f"/api/purchase-orders/{dr['id']}", json={"notes": "Urgent"}, headers=pr).json()["notes"] == "Urgent"
    assert client.post(f"/api/purchase-orders/{dr['id']}/cancel", headers=pr).json()["status"] == "cancelled"


def test_inventory_adjust_requirements_and_low_stock(client):
    pr, pm = login(client, "procurement"), login(client, "pm")
    _, project, _ = ids(client)
    bricks = material(client, "Bricks")
    assert client.post("/api/inventory/adjust", json={"project_id": project, "material_id": bricks["id"], "quantity": 0, "note": "zero"}, headers=pr).status_code == 400
    assert client.post("/api/inventory/adjust", json={"project_id": project, "material_id": bricks["id"], "quantity": 3, "note": "Opening stock count"}, headers=pm).status_code == 403
    assert client.post("/api/inventory/adjust", json={"project_id": project, "material_id": bricks["id"], "quantity": 3, "note": "Opening stock count"}, headers=pr).json()["stock"] == 3
    row = next(r for r in client.get("/api/inventory", headers=pr).json() if r["material_id"] == bricks["id"])
    assert row["low"] is True                                                                          # 3 is below the reorder level of 5
    current = client.get(f"/api/projects/{project}/requirements", headers=pr).json()               # the list is replaced as a whole, so keep the existing rows
    keep = [r for r in current if r["material_id"] != bricks["id"]] + [{"material_id": bricks["id"], "planned_qty": 250}]
    assert client.put(f"/api/projects/{project}/requirements", json=keep, headers=pr).status_code == 200
    assert len(client.get(f"/api/projects/{project}/requirements", headers=pr).json()) == len(keep)
    assert client.get("/api/inventory", headers=login(client, "supervisor")).status_code == 200
    assert client.get("/api/inventory", headers=login(client, "admin")).status_code == 403


def test_rates_and_price_alert(client):
    pr, pm, fin = login(client, "procurement"), login(client, "pm"), login(client, "finance")
    cement = material(client, "Cement")
    latest = next(r for r in client.get("/api/material-rates/latest", headers=pr).json() if r["material_id"] == cement["id"])
    assert latest["rate"] == 1525 and latest["beyond_tolerance"] is True
    assert client.post("/api/material-rates", json={"material_id": cement["id"], "rate": 1600, "source": "Dealer"}, headers=pm).status_code == 403
    assert client.post("/api/material-rates", json={"material_id": cement["id"], "rate": 0, "source": "Dealer"}, headers=pr).status_code == 422
    small = client.post("/api/material-rates", json={"material_id": cement["id"], "rate": 1530, "source": "Dealer call"}, headers=pr).json()
    assert small["alert"] is False and small["change_pct"] == 0.3
    n_before = client.get("/api/notifications", headers=fin).json()["unread"]
    big = client.post("/api/material-rates", json={"material_id": cement["id"], "rate": 1700, "source": "Dealer call"}, headers=pr).json()
    assert big["alert"] is True and big["change_pct"] > 5 and big["estimated_extra_cost"] > 0 and big["projects"]
    unpurchased = 12000 - 5000                                                                          # planned minus ordered in the demo data
    assert round(big["estimated_extra_cost"]) == round(unpurchased * (1700 - 1530))
    assert client.get("/api/notifications", headers=fin).json()["unread"] == n_before + 1
    series = client.get(f"/api/material-rates?material_id={cement['id']}", headers=pr).json()
    assert series[-1]["rate"] == 1700 and len(series) >= 4
    assert client.post("/api/material-rates", json={"material_id": cement["id"], "rate": 1700, "source": "x", "rate_date": (today() + timedelta(days=3)).isoformat()}, headers=pr).status_code == 422


# =============================================================== finance
def test_budget_lock_and_permissions(client):
    fin, pm = login(client, "finance"), login(client, "pm")
    _, project, _ = ids(client)
    b = client.get(f"/api/projects/{project}/budget", headers=pm).json()
    assert b["locked"] is True and b["total"] == 180_000_000 and b["bac"] >= b["total"]
    cats = client.get("/api/cost-categories", headers=fin).json()
    assert client.put(f"/api/projects/{project}/budget", json={"lines": [{"category_id": cats[0]["id"], "amount": 1}]}, headers=fin).status_code == 409   # locked
    assert client.put(f"/api/projects/{project}/budget", json={"lines": []}, headers=pm).status_code == 403
    assert client.get(f"/api/projects/{project}/budget", headers=login(client, "supervisor")).status_code == 403
    assert client.get(f"/api/projects/{project}/budget", headers=login(client, "director")).status_code == 200


def test_new_project_budget_flow(client):
    pm, fin = login(client, "pm"), login(client, "finance")
    p = client.post("/api/projects", json={"name": "Budget Flow Test", "planned_start": "2027-01-01", "planned_finish": "2027-06-30"}, headers=pm).json()
    cats = client.get("/api/cost-categories", headers=fin).json()
    assert client.post(f"/api/projects/{p['id']}/budget/lock", headers=fin).status_code == 409           # nothing to lock yet
    lines = [{"category_id": cats[0]["id"], "amount": 5_000_000}, {"category_id": cats[1]["id"], "amount": 2_000_000}]
    assert client.put(f"/api/projects/{p['id']}/budget", json={"lines": lines}, headers=fin).json()["total"] == 7_000_000
    assert client.put(f"/api/projects/{p['id']}/budget", json={"lines": [lines[0], lines[0]]}, headers=fin).status_code == 400   # repeated category
    assert client.post(f"/api/projects/{p['id']}/budget/lock", headers=fin).json()["locked"] is True
    assert client.post(f"/api/projects/{p['id']}/budget/lock", headers=fin).status_code == 409


def test_expenses_and_over_budget_warning(client):
    fin, pm = login(client, "finance"), login(client, "pm")
    _, project, t = ids(client)
    cats = {c["name"]: c["id"] for c in client.get("/api/cost-categories", headers=fin).json()}
    assert client.post("/api/expenses", json={"project_id": project, "category_id": cats["Permits and fees"], "amount": 10}, headers=pm).status_code == 403
    assert client.post("/api/expenses", json={"project_id": project, "category_id": cats["Permits and fees"], "amount": 0}, headers=fin).status_code == 422
    assert client.post("/api/expenses", json={"project_id": project, "category_id": cats["Permits and fees"], "amount": 5, "expense_date": (today() + timedelta(days=1)).isoformat()}, headers=fin).status_code == 422
    assert client.post("/api/expenses", json={"project_id": project, "category_id": cats["Permits and fees"], "task_id": 99999, "amount": 5}, headers=fin).status_code == 400
    ok = client.post("/api/expenses", json={"project_id": project, "category_id": cats["Permits and fees"], "amount": 2_000_000, "vendor": "CDA", "reference": "CDA-9"}, headers=fin)
    assert ok.status_code == 201 and "over its budget" in ok.json()["warning"]                         # permits budget is 3,000,000 and 3,000,000 was already spent
    listed = client.get(f"/api/expenses?project_id={project}&category_id={cats['Permits and fees']}", headers=pm).json()
    assert listed["total"] >= 5_000_000 and all(e["category"] == "Permits and fees" for e in listed["items"])
    assert client.patch(f"/api/expenses/{ok.json()['id']}", json={"amount": 1_000_000}, headers=fin).json()["amount"] == 1_000_000
    assert client.delete(f"/api/expenses/{ok.json()['id']}", headers=fin).status_code == 204
    assert all(e["id"] != ok.json()["id"] for e in client.get("/api/expenses", headers=fin).json()["items"])


def test_cost_performance_numbers(client):
    fin, pm = login(client, "finance"), login(client, "pm")
    _, project, _ = ids(client)
    d = client.get(f"/api/projects/{project}/cost-performance", headers=fin).json()
    assert d["budget"] == 180_000_000 and d["approved_vo"] == 3_100_000 and d["bac"] == 183_100_000
    assert abs(d["ev"] - d["bac"] * d["progress"] / 100) < d["bac"] * 0.0006                           # progress is rounded to one decimal
    assert abs(d["spi"] - d["ev"] / d["pv"]) < 0.01 and abs(d["cpi"] - d["ev"] / d["ac"]) < 0.01
    assert abs(d["eac"] - (d["ac"] + (d["bac"] - d["ev"]) / d["cpi"])) < 5                              # EAC = AC + (BAC - EV) / CPI
    assert abs(d["vac"] - (d["bac"] - d["eac"])) < 5 and d["categories"] and d["monthly_spend"]
    assert client.get(f"/api/projects/{project}/cost-performance", headers=pm).status_code == 200
    assert client.get(f"/api/projects/{project}/cost-performance", headers=login(client, "procurement")).status_code == 403
    assert client.get("/api/reports/portfolio", headers=login(client, "director")).json()["rows"]
    assert client.get("/api/reports/portfolio", headers=login(client, "supervisor")).status_code == 403


def test_variation_order_flow(client):
    pm, fin, dr = login(client, "pm"), login(client, "finance"), login(client, "director")
    _, project, _ = ids(client)
    body = {"project_id": project, "title": "Extra retaining wall", "description": "North boundary", "reason": "Soil slope", "cost_impact": 1_500_000, "time_impact_days": 4}
    assert client.post("/api/variation-orders", json=body, headers=fin).status_code == 403
    v = client.post("/api/variation-orders", json=body, headers=pm).json()
    assert v["status"] == "draft" and v["number"].startswith("VO-")
    assert all(x["id"] != v["id"] for x in client.get("/api/variation-orders", headers=dr).json())       # drafts are not shown to the director
    assert client.post(f"/api/variation-orders/{v['id']}/decide", json={"approve": True}, headers=dr).status_code == 409
    assert client.patch(f"/api/variation-orders/{v['id']}", json={"cost_impact": 1_400_000}, headers=fin).status_code == 409      # finance after submission only
    assert client.patch(f"/api/variation-orders/{v['id']}", json={"title": "Extra retaining wall (north)"}, headers=pm).json()["title"].endswith("(north)")
    assert client.post(f"/api/variation-orders/{v['id']}/submit", headers=pm).json()["status"] == "submitted"
    assert client.get("/api/notifications", headers=dr).json()["items"][0]["title"].startswith("Variation order")
    assert client.patch(f"/api/variation-orders/{v['id']}", json={"title": "again"}, headers=pm).status_code == 409                   # no edits after submission
    assert client.patch(f"/api/variation-orders/{v['id']}", json={"cost_impact": 1_400_000, "finance_note": "Rate checked"}, headers=fin).json()["cost_impact"] == 1_400_000
    assert client.post(f"/api/variation-orders/{v['id']}/decide", json={"approve": True}, headers=pm).status_code == 403
    assert client.post(f"/api/variation-orders/{v['id']}/decide", json={"approve": False}, headers=dr).status_code == 422                # a reason is needed to reject
    bac0 = client.get(f"/api/projects/{project}/cost-performance", headers=fin).json()["bac"]
    ok = client.post(f"/api/variation-orders/{v['id']}/decide", json={"approve": True, "note": "Agreed"}, headers=dr)
    assert ok.status_code == 200 and ok.json()["status"] == "approved" and ok.json()["decided_by"] == client.get("/api/auth/me", headers=dr).json()["full_name"]
    assert client.get(f"/api/projects/{project}/cost-performance", headers=fin).json()["bac"] == bac0 + 1_400_000   # approved orders raise the approved budget
    assert client.post(f"/api/variation-orders/{v['id']}/decide", json={"approve": False, "note": "no"}, headers=dr).status_code == 409


# =============================================================== dashboards
def test_role_dashboards(client):
    for who, path, key in [("supervisor", "supervisor", "tasks_total"), ("procurement", "procurement", "open_orders"), ("finance", "finance", "bac"), ("director", "director", "projects")]:
        r = client.get(f"/api/dashboard/{path}", headers=login(client, who))
        assert r.status_code == 200 and key in r.json(), who
    assert client.get("/api/dashboard/finance", headers=login(client, "pm")).status_code == 403
    assert client.get("/api/dashboard/director", headers=login(client, "finance")).status_code == 403
    d = client.get("/api/dashboard/director", headers=login(client, "director")).json()
    assert sum(d["health"].values()) == len(d["projects"]) and d["approved_vo"] >= 3_100_000
    s = client.get("/api/dashboard/summary", headers=login(client, "pm")).json()
    assert "logs_waiting" in s["extras"]
