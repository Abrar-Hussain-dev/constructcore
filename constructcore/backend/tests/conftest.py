import os
import tempfile

_db = os.path.join(tempfile.mkdtemp(), "test.db")
# Set TEST_DATABASE_URL (a PostgreSQL URL) to run the whole suite on PostgreSQL instead of SQLite.
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{_db}"
os.environ["SEED_DEMO"] = "1"

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.seed import DEMO_USERS


@pytest.fixture()
def client():
    with TestClient(app) as c:   # runs lifespan: create tables + seed demo users
        yield c


def login(client, username):
    pw = {u[0]: u[3] for u in DEMO_USERS}[username]
    r = client.post("/api/auth/login", json={"username": username, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
