import base64

from tests.conftest import login

PNG = base64.b64encode(base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")).decode()


def tok(client, username, password):
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    return r


def hdr(r):
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


REG = {"full_name": "Hina Farooq", "email": "hina@example.com", "mobile": "0333 1234567", "username": "hina.f", "password": "Strong@1234", "confirm_password": "Strong@1234"}


# ------------------------------------------------------------- registration and approval
def test_registration_waits_for_admin_approval(client):
    r = client.post("/api/auth/register", json=REG)
    assert r.status_code == 201
    blocked = tok(client, "hina.f", "Strong@1234")
    assert blocked.status_code == 403 and "waiting for approval" in blocked.json()["detail"]

    admin = login(client, "admin")
    notes = client.get("/api/notifications", headers=admin).json()
    assert notes["unread"] >= 1 and any("Hina Farooq" in (n["body"] or "") for n in notes["items"])
    pending = client.get("/api/approvals", headers=admin).json()
    hina = next(u for u in pending if u["username"] == "hina.f")
    assert hina["approval_status"] == "pending" and hina["mobile"] == "03331234567" and hina["role"] == "project_manager"

    assert client.post(f"/api/approvals/{hina['id']}/approve", headers=admin).status_code == 200
    ok = tok(client, "hina.f", "Strong@1234")
    assert ok.status_code == 200 and ok.json()["user"]["role"] == "project_manager"
    assert client.post(f"/api/approvals/{hina['id']}/approve", headers=admin).status_code == 409   # already handled


def test_registration_can_be_rejected_and_is_not_admin_only_data(client):
    client.post("/api/auth/register", json={**REG, "username": "rej.user", "email": "rej@example.com"})
    admin = login(client, "admin")
    u = next(x for x in client.get("/api/approvals", headers=admin).json() if x["username"] == "rej.user")
    assert client.post(f"/api/approvals/{u['id']}/reject", json={"reason": "Not known to us"}, headers=admin).status_code == 200
    r = tok(client, "rej.user", "Strong@1234")
    assert r.status_code == 403 and "not approved" in r.json()["detail"] and "Not known to us" in r.json()["detail"]
    assert client.get("/api/approvals", headers=login(client, "pm")).status_code == 403


def test_registration_validation_and_duplicates(client):
    assert client.post("/api/auth/register", json={**REG, "mobile": "12345"}).status_code == 422
    assert client.post("/api/auth/register", json={**REG, "email": "not-an-email"}).status_code == 422
    assert client.post("/api/auth/register", json={**REG, "password": "short", "confirm_password": "short"}).status_code == 422
    assert client.post("/api/auth/register", json={**REG, "confirm_password": "Different@1"}).status_code == 422     # the two passwords must match
    bad = {k: v for k, v in REG.items() if k != "confirm_password"}
    assert client.post("/api/auth/register", json=bad).status_code == 422                                              # confirmation is required
    assert client.post("/api/auth/register", json={**REG, "username": "supervisor", "email": "x@example.com"}).status_code == 409
    assert client.post("/api/auth/register", json={**REG, "username": "other", "email": "usman.ali@constructcore.pk"}).status_code == 409


def test_any_working_role_can_register_and_admin_decides(client):
    admin = login(client, "admin")
    for i, role in enumerate(["site_supervisor", "procurement", "finance", "director", "project_manager"]):
        r = client.post("/api/auth/register", json={**REG, "username": f"new.{role}", "email": f"{role}@example.com", "role": role})
        assert r.status_code == 201, r.text
        assert tok(client, f"new.{role}", "Strong@1234").status_code == 403                    # blocked until approved
    pending = {u["username"]: u for u in client.get("/api/approvals", headers=admin).json()}
    assert pending["new.site_supervisor"]["role"] == "site_supervisor" and pending["new.director"]["role"] == "director"
    for name, u in pending.items():
        if name.startswith("new."):                        # leave the seeded pending request alone
            assert client.post(f"/api/approvals/{u['id']}/approve", headers=admin).status_code == 200
    assert tok(client, "new.finance", "Strong@1234").json()["user"]["role"] == "finance"
    # nobody can ask for an administrator account in public
    assert client.post("/api/auth/register", json={**REG, "username": "wants.admin", "email": "wa@example.com", "role": "admin"}).status_code == 422
    # the administrator may correct the role when approving
    client.post("/api/auth/register", json={**REG, "username": "mixed.up", "email": "mixed@example.com", "role": "director"})
    mu = next(u for u in client.get("/api/approvals", headers=admin).json() if u["username"] == "mixed.up")
    assert client.post(f"/api/approvals/{mu['id']}/approve", json={"role": "site_supervisor"}, headers=admin).json()["role"] == "site_supervisor"
    # a registered person cannot approve themselves or anyone
    assert client.post(f"/api/approvals/{mu['id']}/approve", headers=hdr(tok(client, "new.finance", "Strong@1234"))).status_code == 403


# ------------------------------------------------------------- admin: add, edit, delete, profile
def test_admin_user_needs_email_and_mobile(client):
    admin = login(client, "admin")
    base = {"username": "newbie", "full_name": "New Person", "password": "Newbie@1234", "role": "site_supervisor"}
    assert client.post("/api/users", json=base, headers=admin).status_code == 422
    assert client.post("/api/users", json={**base, "email": "n@example.com"}, headers=admin).status_code == 422
    ok = client.post("/api/users", json={**base, "email": "n@example.com", "mobile": "+92 300 5551234"}, headers=admin)
    assert ok.status_code == 201 and ok.json()["mobile"] == "03005551234"


def test_admin_can_edit_user_and_others_cannot(client):
    admin = login(client, "admin")
    sup = next(u for u in client.get("/api/users", headers=admin).json() if u["username"] == "supervisor")
    r = client.patch(f"/api/users/{sup['id']}", headers=admin, json={"full_name": "Bilal A. Ahmed", "email": "bilal@example.com", "mobile": "0345 1112233"})
    assert r.status_code == 200 and r.json()["full_name"] == "Bilal A. Ahmed" and r.json()["mobile"] == "03451112233"
    assert client.patch(f"/api/users/{sup['id']}", headers=login(client, "pm"), json={"full_name": "x y"}).status_code == 403
    clash = client.patch(f"/api/users/{sup['id']}", headers=admin, json={"email": "usman.ali@constructcore.pk"})
    assert clash.status_code == 409


def test_admin_cannot_delete_or_demote_self_and_last_admin_is_protected(client):
    admin = login(client, "admin")
    me = client.get("/api/auth/me", headers=admin).json()
    assert client.delete(f"/api/users/{me['id']}", headers=admin).status_code == 400
    assert client.patch(f"/api/users/{me['id']}", headers=admin, json={"role": "director"}).status_code == 400


def test_delete_user_rules(client):
    admin = login(client, "admin")
    users = {u["username"]: u for u in client.get("/api/users", headers=admin).json()}
    # the project manager owns a project, the supervisor has tasks: both are protected
    assert client.delete(f"/api/users/{users['pm']['id']}", headers=admin).status_code == 409
    assert client.delete(f"/api/users/{users['supervisor']['id']}", headers=admin).status_code == 409
    # a person without links can be deleted, and then cannot sign in; the username can be reused
    made = client.post("/api/users", headers=admin, json={"username": "temp.user", "full_name": "Temp User", "password": "Temp@12345",
                                                         "role": "finance", "email": "temp@example.com", "mobile": "03001239999"}).json()
    assert client.delete(f"/api/users/{made['id']}", headers=admin).status_code == 204
    assert tok(client, "temp.user", "Temp@12345").status_code == 401
    assert all(u["id"] != made["id"] for u in client.get("/api/users", headers=admin).json())
    again = client.post("/api/users", headers=admin, json={"username": "temp.user", "full_name": "Temp Two", "password": "Temp@12345",
                                                          "role": "finance", "email": "temp@example.com", "mobile": "03001239999"})
    assert again.status_code == 201
    audit = client.get("/api/audit?entity=user", headers=admin).json()
    assert any(a["action"] == "delete" for a in audit)


def test_user_profile_for_admin_only(client):
    admin = login(client, "admin")
    pm = next(u for u in client.get("/api/users", headers=admin).json() if u["username"] == "pm")
    login(client, "pm")   # creates a login entry
    r = client.get(f"/api/users/{pm['id']}", headers=admin)
    assert r.status_code == 200
    p = r.json()
    assert p["email"] == "usman.ali@constructcore.pk" and p["stats"]["projects_managed"] >= 1 and p["stats"]["logins"] >= 1
    assert len(p["recent_activity"]) >= 1
    assert client.get(f"/api/users/{pm['id']}", headers=login(client, "pm")).status_code == 403
    assert client.get("/api/users/99999", headers=admin).status_code == 404


def test_admin_summary(client):
    d = client.get("/api/admin/summary", headers=login(client, "admin")).json()
    assert d["totals"]["users"] >= 6 and d["totals"]["pending"] >= 1 and d["by_role"]["admin"] >= 1
    assert all("email" in u for u in d["users"])
    assert client.get("/api/admin/summary", headers=login(client, "pm")).status_code == 403


# ------------------------------------------------------------- notifications
def test_notifications_read(client):
    admin = login(client, "admin")
    n = client.get("/api/notifications", headers=admin).json()
    assert n["unread"] >= 1
    assert client.post(f"/api/notifications/{n['items'][0]['id']}/read", headers=admin).status_code == 204
    assert client.post("/api/notifications/read-all", headers=admin).status_code == 204
    assert client.get("/api/notifications", headers=admin).json()["unread"] == 0
    assert client.post(f"/api/notifications/{n['items'][0]['id']}/read", headers=login(client, "pm")).status_code == 404


# ------------------------------------------------------------- clients and blueprint upload
CLIENT = {"name": "Skyline Holdings", "company": "Skyline Holdings Ltd", "cnic": "3520212345671", "mobile": "0300 7654321",
          "alt_mobile": "0311-7654321", "email": "Info@Skyline.pk", "address": "Plot 9, Jinnah Avenue", "city": "Islamabad", "notes": "Weekly site meeting on Monday"}


def test_client_crud_masking_and_validation(client):
    pm = login(client, "pm")
    bad = client.post("/api/clients", json={**CLIENT, "cnic": "123"}, headers=pm)
    assert bad.status_code == 422
    assert client.post("/api/clients", json={**CLIENT, "mobile": "999"}, headers=pm).status_code == 422
    assert client.post("/api/clients", json={k: v for k, v in CLIENT.items() if k != "address"}, headers=pm).status_code == 422
    r = client.post("/api/clients", json=CLIENT, headers=pm)
    assert r.status_code == 201
    c = r.json()
    assert c["cnic"] == "35202-1234567-1" and c["mobile"] == "03007654321" and c["alt_mobile"] == "03117654321" and c["email"] == "info@skyline.pk"
    listed = next(x for x in client.get("/api/clients", headers=pm).json() if x["id"] == c["id"])
    assert listed["cnic"].startswith("•") and "35202" not in listed["cnic"]          # masked in the list
    assert client.get(f"/api/clients/{c['id']}", headers=login(client, "finance")).json()["cnic"] == "35202-1234567-1"
    assert client.patch(f"/api/clients/{c['id']}", headers=pm, json={"city": "Lahore", "alt_mobile": ""}).json()["alt_mobile"] is None
    assert client.get("/api/clients", headers=login(client, "supervisor")).status_code == 403
    assert client.get("/api/clients", headers=login(client, "admin")).status_code == 403
    assert client.post("/api/clients", json=CLIENT, headers=login(client, "finance")).status_code == 403
    assert client.delete(f"/api/clients/{c['id']}", headers=pm).status_code == 204
    assert client.get(f"/api/clients/{c['id']}", headers=pm).status_code == 404


def test_blueprint_upload_download_and_checks(client):
    pm = login(client, "pm")
    cid = client.post("/api/clients", json=CLIENT, headers=pm).json()["id"]
    up = client.post(f"/api/clients/{cid}/files", headers=pm, json={"kind": "blueprint", "filename": "ground floor plan.png", "data": PNG})
    assert up.status_code == 201 and up.json()["content_type"] == "image/png" and up.json()["kind"] == "blueprint"
    fid = up.json()["id"]
    dl = client.get(f"/api/clients/{cid}/files/{fid}", headers=login(client, "director"))
    assert dl.status_code == 200 and dl.headers["content-type"] == "image/png" and dl.content[:4] == b"\x89PNG"
    assert client.get(f"/api/clients/{cid}/files/{fid}", headers=login(client, "supervisor")).status_code == 403
    assert client.get(f"/api/clients/{cid}").status_code == 401
    assert len(client.get(f"/api/clients/{cid}", headers=pm).json()["files"]) == 1
    # wrong extension, disguised file, empty file, bad base64, too large
    assert client.post(f"/api/clients/{cid}/files", headers=pm, json={"filename": "run.exe", "data": PNG}).status_code == 400
    fake = base64.b64encode(b"MZ this is not a png").decode()
    assert client.post(f"/api/clients/{cid}/files", headers=pm, json={"filename": "plan.png", "data": fake}).status_code == 400
    assert client.post(f"/api/clients/{cid}/files", headers=pm, json={"filename": "plan.png", "data": "!!!"}).status_code == 400
    big = base64.b64encode(b"%PDF-" + b"0" * (6 * 1024 * 1024)).decode()
    assert client.post(f"/api/clients/{cid}/files", headers=pm, json={"filename": "big.pdf", "data": big}).status_code == 413
    assert client.delete(f"/api/clients/{cid}/files/{fid}", headers=pm).status_code == 204
    assert client.get(f"/api/clients/{cid}/files/{fid}", headers=pm).status_code == 404


def test_project_uses_chosen_client(client):
    pm = login(client, "pm")
    cid = client.post("/api/clients", json=CLIENT, headers=pm).json()["id"]
    body = {"name": "Client Link Test", "client_id": cid, "planned_start": "2027-01-01", "planned_finish": "2027-06-30"}
    p = client.post("/api/projects", json=body, headers=pm)
    assert p.status_code == 201 and p.json()["client_id"] == cid and p.json()["client_name"] == "Skyline Holdings" and p.json()["client_contact"] == "03007654321"
    assert client.post("/api/projects", json={**body, "client_id": 99999}, headers=pm).status_code == 400
