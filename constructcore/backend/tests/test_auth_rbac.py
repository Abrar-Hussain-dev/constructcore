from datetime import date

from app.seed import DEMO_USERS
from tests.conftest import login


def test_all_six_roles_can_login(client):
    for username, _, role, *_ in DEMO_USERS:
        h = login(client, username)
        me = client.get("/api/auth/me", headers=h).json()
        assert me["role"] == role.value


def test_wrong_password_and_missing_token(client):
    assert client.post("/api/auth/login", json={"username": "pm", "password": "nope"}).status_code == 401
    assert client.get("/api/projects").status_code == 401


def test_only_admin_manages_users(client):
    body = {"username": "pm2", "full_name": "Second Manager", "password": "Manager2@123", "role": "project_manager",
            "email": "pm2@example.com", "mobile": "0300 1112233"}
    assert client.post("/api/users", json=body, headers=login(client, "pm")).status_code == 403
    assert client.post("/api/users", json=body, headers=login(client, "admin")).status_code == 201
    assert client.post("/api/users", json=body, headers=login(client, "admin")).status_code == 409


def test_admin_has_no_access_to_project_data(client):
    assert client.get("/api/projects", headers=login(client, "admin")).status_code == 403


def test_project_visibility_by_role(client):
    for who in ("pm", "director", "supervisor", "procurement", "finance"):
        r = client.get("/api/projects", headers=login(client, who))
        assert r.status_code == 200 and len(r.json()) >= 1, who


def test_supervisor_cannot_create_project(client):
    body = {"code": "X-1", "name": "Nope", "planned_start": "2026-11-01", "planned_finish": "2027-01-01"}
    assert client.post("/api/projects", json=body, headers=login(client, "supervisor")).status_code == 403


def test_pm_project_task_dependency_flow_and_audit(client):
    pm = login(client, "pm")
    body = {"code": "T-100", "name": "Test Plaza", "planned_start": "2026-12-01", "planned_finish": "2027-06-01"}
    p = client.post("/api/projects", json=body, headers=pm)
    assert p.status_code == 201
    pid = p.json()["id"]

    sup_id = client.get("/api/auth/me", headers=login(client, "supervisor")).json()["id"]
    ids = []
    for n in ("A", "B", "C"):
        t = client.post(f"/api/projects/{pid}/tasks", headers=pm, json={
            "name": f"Task {n}", "planned_start": "2026-12-01", "planned_finish": "2026-12-20",
            "assigned_to_id": sup_id})
        assert t.status_code == 201, t.text
        ids.append(t.json()["id"])

    ok = client.post(f"/api/projects/{pid}/dependencies", headers=pm, json={"predecessor_id": ids[0], "successor_id": ids[1]})
    assert ok.status_code == 201
    ok2 = client.post(f"/api/projects/{pid}/dependencies", headers=pm, json={"predecessor_id": ids[1], "successor_id": ids[2]})
    assert ok2.status_code == 201
    cyc = client.post(f"/api/projects/{pid}/dependencies", headers=pm, json={"predecessor_id": ids[2], "successor_id": ids[0]})
    assert cyc.status_code == 400 and "circular" in cyc.json()["detail"]
    selfdep = client.post(f"/api/projects/{pid}/dependencies", headers=pm, json={"predecessor_id": ids[0], "successor_id": ids[0]})
    assert selfdep.status_code == 400

    audit = client.get(f"/api/audit?project_id={pid}", headers=pm).json()
    actions = {(a["entity"], a["action"]) for a in audit}
    assert ("project", "create") in actions and ("task", "create") in actions and ("dependency", "create") in actions
    # audit log is append-only: no write endpoints
    assert client.delete("/api/audit/1", headers=pm).status_code in (404, 405)
    assert client.patch("/api/audit/1", headers=pm, json={}).status_code in (404, 405)


def test_bad_dates_rejected(client):
    body = {"code": "T-200", "name": "Bad Dates", "planned_start": "2027-01-01", "planned_finish": "2026-01-01"}
    assert client.post("/api/projects", json=body, headers=login(client, "pm")).status_code == 422


def test_supervisor_sees_only_assigned_tasks_and_cannot_edit(client):
    sup = login(client, "supervisor")
    pid = client.get("/api/projects", headers=sup).json()[0]["id"]
    tasks = client.get(f"/api/projects/{pid}/tasks", headers=sup).json()
    assert len(tasks) >= 1
    me = client.get("/api/auth/me", headers=sup).json()["id"]
    assert all(t["assigned_to_id"] == me for t in tasks)
    assert client.patch(f"/api/tasks/{tasks[0]['id']}", json={"name": "Hacked"}, headers=sup).status_code == 403


def test_other_pm_cannot_touch_my_project(client):
    admin = login(client, "admin")
    client.post("/api/users", headers=admin, json={"username": "pm_other", "full_name": "Other PM",
                                                  "password": "Other@12345", "role": "project_manager",
                                                  "email": "other@example.com", "mobile": "03001112244"})
    r = client.post("/api/auth/login", json={"username": "pm_other", "password": "Other@12345"})
    other = {"Authorization": f"Bearer {r.json()['access_token']}"}
    pid = client.get("/api/projects", headers=login(client, "pm")).json()[0]["id"]
    assert client.patch(f"/api/projects/{pid}", json={"name": "Stolen"}, headers=other).status_code == 403
    assert client.get(f"/api/projects/{pid}", headers=other).status_code == 404


def test_archive_is_soft_delete(client):
    pm = login(client, "pm")
    body = {"code": "T-300", "name": "To Archive", "planned_start": "2026-12-01", "planned_finish": "2027-01-01"}
    pid = client.post("/api/projects", json=body, headers=pm).json()["id"]
    assert client.delete(f"/api/projects/{pid}", headers=pm).status_code == 204
    assert client.get(f"/api/projects/{pid}", headers=pm).status_code == 404
    assert any(a["action"] == "archive" for a in client.get(f"/api/audit?project_id={pid}", headers=pm).json())


def test_project_with_professional_fields_and_auto_code(client):
    pm = login(client, "pm")
    body = {"name": "Blue Area Tower", "project_type": "Commercial", "priority": "High",
            "client_name": "Skyline Holdings", "client_contact": "0311 1234567", "contract_type": "Unit rate",
            "estimated_budget": 250000000, "address": "Jinnah Avenue", "city": "Islamabad", "area_sqft": 60000,
            "floors": 12, "planned_start": "2027-01-01", "planned_finish": "2027-12-31"}
    r = client.post("/api/projects", json=body, headers=pm)
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["code"].startswith("PRJ-2027-") and p["client_name"] == "Skyline Holdings" and p["floors"] == 12
    assert p["status"] == "planning"
    bad = dict(body, project_type="Spaceport")
    assert client.post("/api/projects", json=bad, headers=pm).status_code == 422
    assert client.post("/api/projects", json=dict(body, estimated_budget=-5), headers=pm).status_code == 422
    # update professional fields
    u = client.patch(f"/api/projects/{p['id']}", json={"status": "active", "estimated_budget": 260000000}, headers=pm)
    assert u.status_code == 200 and u.json()["status"] == "active" and u.json()["estimated_budget"] == 260000000


def test_task_must_be_inside_project_dates(client):
    pm = login(client, "pm")
    body = {"name": "Range Test", "planned_start": "2027-02-01", "planned_finish": "2027-02-28"}
    pid = client.post("/api/projects", json=body, headers=pm).json()["id"]
    out = client.post(f"/api/projects/{pid}/tasks", headers=pm,
                      json={"name": "Too early", "planned_start": "2027-01-15", "planned_finish": "2027-02-10"})
    assert out.status_code == 400 and "inside the project dates" in out.json()["detail"]
    ok = client.post(f"/api/projects/{pid}/tasks", headers=pm,
                     json={"name": "Fine", "planned_start": "2027-02-02", "planned_finish": "2027-02-20"})
    assert ok.status_code == 201


def test_dashboard_summary_by_role(client):
    pm = client.get("/api/dashboard/summary", headers=login(client, "pm"))
    assert pm.status_code == 200
    d = pm.json()
    assert d["totals"]["projects"] >= 1 and len(d["projects"]) >= 1 and "recent_activity" in d
    sup = client.get("/api/dashboard/summary", headers=login(client, "supervisor")).json()
    assert sup["recent_activity"] == []          # supervisors never see the audit trail
    assert client.get("/api/dashboard/summary", headers=login(client, "admin")).status_code == 403


def test_audit_shows_user_names(client):
    rows = client.get("/api/audit", headers=login(client, "pm")).json()
    assert rows and all(r["user_name"] for r in rows if r["user_id"])


def test_budget_hidden_from_supervisor_and_procurement(client):
    for who, sees in (("pm", True), ("finance", True), ("director", True), ("supervisor", False), ("procurement", False)):
        projects = client.get("/api/projects", headers=login(client, who)).json()
        demo = next(p for p in projects if p["code"] == "PRJ-2026-001")
        assert (demo["estimated_budget"] is not None) == sees, who
        summary = client.get("/api/dashboard/summary", headers=login(client, who)).json()
        assert (summary["totals"]["estimated_budget_total"] > 0) == sees, who
