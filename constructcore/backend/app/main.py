from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import models  # noqa: F401  (registers tables)
import os

from .config import CORS_ORIGINS, DEFAULT_SECRET_KEY, SECRET_KEY, SEED_DEMO, UPLOAD_DIR
from .db import Base, SessionLocal, engine, ensure_columns
from .routers import admin, approvals, audit, auth, clients, dashboard, finance, master, notifications, payments, procurement, projects, site, users
from .seed import seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not SEED_DEMO and SECRET_KEY == DEFAULT_SECRET_KEY:
        raise RuntimeError("SECRET_KEY is still the development default. Set a long random SECRET_KEY in backend/.env before running with real data "
                           "(generate one with: python -c \"import secrets; print(secrets.token_urlsafe(48))\").")
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    Base.metadata.create_all(engine)
    ensure_columns()
    if SEED_DEMO:
        with SessionLocal() as db:
            seed(db)
    yield


app = FastAPI(title="ConstructCore API", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
for r in (auth.router, users.router, approvals.router, admin.router, notifications.router, clients.router, projects.router, audit.router, dashboard.router, master.router, site.router, procurement.router, finance.router, payments.router):
    app.include_router(r)


@app.get("/api/health")
def health():
    return {"status": "ok"}
