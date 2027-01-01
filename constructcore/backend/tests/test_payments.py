from datetime import date, timedelta

from tests.conftest import login
from tests.test_committed import setup_project


def test_client_payment_flow_and_profit_view(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    url = f"/api/projects/{pid}/client-payments"
    # only Finance writes; PM and Director read; others are refused
    assert client.put(f"/api/projects/{pid}/contract-value", json={"contract_value": 10_000_000}, headers=pm).status_code == 403
    assert client.get(url, headers=login(client, "supervisor")).status_code == 403
    assert client.get(url, headers=login(client, "procurement")).status_code == 403
    d = client.put(f"/api/projects/{pid}/contract-value", json={"contract_value": 10_000_000}, headers=fin).json()
    assert d["contract_value"] == 10_000_000 and d["received_total"] == 0 and d["receivable"] == 10_000_000
    past, future = (date.today() - timedelta(days=5)).isoformat(), (date.today() + timedelta(days=40)).isoformat()
    for title, due, amt in [("Advance", past, 2_000_000), ("After foundation", future, 4_000_000), ("Handover", future, 4_000_000)]:
        assert client.post(f"/api/projects/{pid}/milestones", json={"title": title, "due_date": due, "amount": amt}, headers=fin).status_code == 201
    d = client.get(url, headers=pm).json()
    adv = next(m for m in d["milestones"] if m["title"] == "Advance")
    assert adv["status"] == "overdue" and adv["days_late"] == 5 and d["overdue_count"] == 1 and d["overdue_amount"] == 2_000_000
    assert d["scheduled_total"] == 10_000_000 and d["schedule_gap"] == 0
    # part payment, then the rest
    assert client.post(url, json={"milestone_id": adv["id"], "amount": 500_000, "method": "bank", "reference": "TT-1"}, headers=fin).status_code == 201
    d = client.get(url, headers=fin).json()
    assert next(m for m in d["milestones"] if m["id"] == adv["id"])["outstanding"] == 1_500_000
    assert d["received_total"] == 500_000 and d["receivable"] == 9_500_000 and d["cash_position"] == 500_000
    d = client.post(url, json={"milestone_id": adv["id"], "amount": 1_500_000, "method": "cheque"}, headers=fin).json()
    assert next(m for m in d["milestones"] if m["id"] == adv["id"])["status"] == "paid" and d["overdue_count"] == 0
    # money we spend lowers the cash position, and the forecast gives the expected profit
    client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Labour"], "amount": 300_000}, headers=fin)
    d = client.get(url, headers=fin).json()
    assert d["cash_position"] == 2_000_000 - 300_000 and d["spent"] == 300_000
    assert d["profit_forecast"] is not None and d["budget_vs_contract"] == 10_000_000 - 5_000_000
    # the director and PM were told, and bad input is refused
    assert any("Client payment received" in n["title"] for n in client.get("/api/notifications", headers=pm).json()["items"])
    assert client.post(url, json={"amount": 100, "received_date": (date.today() + timedelta(days=2)).isoformat()}, headers=fin).status_code == 422
    assert client.post(url, json={"amount": 0}, headers=fin).status_code == 422
    assert client.post(url, json={"amount": 1, "method": "barter"}, headers=fin).status_code == 422
    assert client.post(url, json={"amount": 99_000_000}, headers=fin).status_code == 422            # more than the contract
    assert client.post(url, json={"amount": 10, "milestone_id": 99999}, headers=fin).status_code == 400


def test_milestone_with_money_cannot_be_deleted_and_payment_can_be_removed(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    client.put(f"/api/projects/{pid}/contract-value", json={"contract_value": 1_000_000}, headers=fin)
    m = client.post(f"/api/projects/{pid}/milestones", json={"title": "First", "amount": 500_000}, headers=fin).json()["milestones"][0]
    pay = client.post(f"/api/projects/{pid}/client-payments", json={"milestone_id": m["id"], "amount": 500_000}, headers=fin).json()["payments"][0]
    assert client.delete(f"/api/milestones/{m['id']}", headers=fin).status_code == 409
    assert client.delete(f"/api/client-payments/{pay['id']}", headers=fin).json()["received_total"] == 0
    assert client.delete(f"/api/milestones/{m['id']}", headers=fin).status_code == 200
    # a PM sees only the payments of his own projects
    assert client.get(f"/api/projects/999999/client-payments", headers=pm).status_code == 404


def test_dashboards_follow_the_chosen_project(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    pm2, fin2, proc2, pid2, *_ = setup_project(client)
    client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Labour"], "amount": 250_000, "vendor": "Only in A"}, headers=fin)
    all_ = client.get("/api/dashboard/finance", headers=fin).json()
    a = client.get(f"/api/dashboard/finance?project_id={pid}", headers=fin).json()
    b = client.get(f"/api/dashboard/finance?project_id={pid2}", headers=fin).json()
    assert a["scope"] == "project" and a["spent"] == 250_000 and a["bac"] == 5_000_000 and a["available"] == 4_750_000
    assert b["spent"] == 0 and b["bac"] == 5_000_000 and len(b["projects"]) == 1 and b["recent_expenses"] == []
    assert all_["scope"] == "all" and all_["spent"] >= 250_000 and len(all_["projects"]) >= 3
    assert any(e["vendor"] == "Only in A" for e in a["recent_expenses"]) and all(e["vendor"] != "Only in A" for e in b["recent_expenses"])
    assert client.get("/api/dashboard/finance?project_id=999999", headers=fin).status_code == 404
    d = client.get(f"/api/dashboard/director?project_id={pid}", headers=login(client, "director")).json()
    assert d["scope"] == "project" and len(d["projects"]) == 1 and d["spent"] == 250_000
    assert client.get("/api/dashboard/finance", headers=login(client, "director")).status_code == 403
