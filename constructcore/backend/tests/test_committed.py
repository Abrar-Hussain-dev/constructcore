from datetime import date, timedelta

from tests.conftest import login


def setup_project(client):
    pm, fin, proc = login(client, "pm"), login(client, "finance"), login(client, "procurement")
    p = client.post("/api/projects", json={"name": "Committed cost test", "planned_start": "2026-11-01", "planned_finish": "2027-06-30"}, headers=pm)
    assert p.status_code == 201, p.text
    pid = p.json()["id"]
    cats = {c["name"]: c["id"] for c in client.get("/api/cost-categories", headers=pm).json()}
    r = client.put(f"/api/projects/{pid}/budget", json={"lines": [{"category_id": cats["Materials"], "amount": 4_000_000}, {"category_id": cats["Labour"], "amount": 1_000_000}]}, headers=fin)
    assert r.status_code == 200, r.text
    sup = client.get("/api/suppliers", headers=proc).json()[0]["id"]
    cement = next(m for m in client.get("/api/materials", headers=pm).json() if m["name"].startswith("Cement"))["id"]
    return pm, fin, proc, pid, cats, sup, cement


def order(client, proc, pid, sup, cement, qty, rate, place=True):
    return client.post("/api/purchase-orders", json={"project_id": pid, "supplier_id": sup, "expected_date": (date.today() + timedelta(days=5)).isoformat(),
                                                      "lines": [{"material_id": cement, "quantity": qty, "unit_rate": rate}], "place_order": place}, headers=proc)


def line(b, name):
    return next(x for x in b["lines"] if x["category"] == name)


def test_order_reserves_budget_until_paid(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    b = lambda: client.get(f"/api/projects/{pid}/budget", headers=fin).json()
    assert line(b(), "Materials")["available"] == 4_000_000
    # a draft is not a promise
    draft = order(client, proc, pid, sup, cement, 200, 1450, place=False).json()
    assert line(b(), "Materials")["ordered"] == 0
    # placing it reserves the money; the budget itself does not change
    placed = client.post(f"/api/purchase-orders/{draft['id']}/place", headers=proc).json()
    assert placed["warning"] is None
    m = line(b(), "Materials")
    assert m["amount"] == 4_000_000 and m["ordered"] == 290_000 and m["spent"] == 0 and m["available"] == 3_710_000
    assert b()["ordered_total"] == 290_000 and b()["available_total"] == 4_000_000 + 1_000_000 - 290_000
    # paying part of the order moves money from ordered to spent without counting it twice
    r = client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Labour"], "amount": 100_000, "po_id": placed["id"], "vendor": "Fauji"}, headers=fin)
    assert r.status_code == 201, r.text
    m = line(b(), "Materials")
    assert m["spent"] == 100_000 and m["ordered"] == 190_000 and m["available"] == 3_710_000           # category forced to the order's own
    assert line(b(), "Labour")["spent"] == 0
    # cannot pay more than the order still needs
    assert client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Materials"], "amount": 500_000, "po_id": placed["id"]}, headers=fin).status_code == 422
    assert client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Materials"], "amount": 190_000, "po_id": placed["id"]}, headers=fin).status_code == 201
    m = line(b(), "Materials")
    assert m["ordered"] == 0 and m["spent"] == 290_000 and m["available"] == 3_710_000
    # an order of another project is not payable here
    other = client.get("/api/purchase-orders", headers=proc).json()
    foreign = next((o for o in other if o["project_id"] != pid and o["status"] in ("ordered", "part_delivered", "closed")), None)
    if foreign:
        assert client.post("/api/expenses", json={"project_id": pid, "category_id": cats["Materials"], "amount": 10, "po_id": foreign["id"]}, headers=fin).status_code == 400


def test_cancel_releases_and_overbudget_warns(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    b = lambda: client.get(f"/api/projects/{pid}/budget", headers=fin).json()
    big = order(client, proc, pid, sup, cement, 3000, 1500)             # 4,500,000 against a 4,000,000 category
    assert big.status_code == 201
    w = big.json()["warning"]
    assert w and "over its budget" in w and "PO-" in w
    notes = client.get("/api/notifications", headers=pm).json()["items"]
    assert any("goes over budget" in n["title"] for n in notes)
    assert line(b(), "Materials")["available"] == -500_000
    assert client.post(f"/api/purchase-orders/{big.json()['id']}/cancel", headers=proc).status_code == 200
    assert line(b(), "Materials")["available"] == 4_000_000                # money is released
    # the project cost figures follow the same rule
    one = order(client, proc, pid, sup, cement, 100, 1000).json()
    c = client.get(f"/api/projects/{pid}/cost-performance", headers=fin).json()
    assert c["committed"] == 100_000 and c["available"] == 5_000_000 - 100_000
    assert one["status"] == "ordered"


def test_each_project_keeps_its_own_numbers(client):
    pm, fin, proc, pid, cats, sup, cement = setup_project(client)
    pm2, fin2, proc2, pid2, cats2, sup2, cement2 = setup_project(client)
    order(client, proc, pid, sup, cement, 100, 1000)
    a = client.get(f"/api/projects/{pid}/budget", headers=fin).json()
    b = client.get(f"/api/projects/{pid2}/budget", headers=fin).json()
    assert line(a, "Materials")["ordered"] == 100_000 and line(b, "Materials")["ordered"] == 0
