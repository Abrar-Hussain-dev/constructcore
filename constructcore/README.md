# ConstructCore: AI-integrated construction ERP

ERP starter for the first build week. Stack as in the panel slides:
React (frontend), FastAPI (backend), PostgreSQL (database), JWT login with role-based access control (RBAC).

## Design
The interface follows HCI principles (Nielsen's heuristics, WCAG 2.1 AA). See `docs/HCI_DESIGN.md`. Logo files are in `brand/`.

## Version 4 (supervisor review changes)
- New page backgrounds and a coloured banner on every page; side panels and charts fill the space
- Admin: dashboard, Users with Edit, Deactivate and Delete, full user profile page, email and mobile required
- Project Manager registration on the login page; the Admin gets a notification and approves or rejects (Approvals screen)
- Switch role menu next to Sign out (Admin may use any role; other people only roles the Admin grants)
- Clients: CNIC, alternative mobile, complete address, notes, blueprint and picture upload; a project is linked to a client
- Clicking the logo goes to the home page
- 31 automated backend tests

## What works now
- Login with JWT for 6 roles: admin, director, project_manager, site_supervisor, procurement, finance
- Role-based menu in the React app (later modules are shown greyed out with their planned week)
- Users (admin only), Projects, Tasks, Task dependencies (with a circular-dependency check)
- Permissions follow the CRUD matrix in the proposal: admin has no access to project data, a Project Manager
  manages only own projects, a Site Supervisor sees only assigned tasks
- Append-only audit log for every change (no edit or delete endpoint exists)
- Soft delete (archive) instead of physical delete for projects and tasks
- Project Manager dashboard: KPIs, my projects with progress, overdue and upcoming tasks, recent activity
- Professional project record: type, stage, priority, client and contact, contract type, estimated budget (PKR),
  site address, city, covered area, floors, planned and actual dates; project number is generated automatically
- Project page with overview, schedule timeline, tasks, dependencies (add and remove)
- Task dates must fall inside the project dates
- Estimated budget and contract type are hidden from Site Supervisor and Procurement (permission matrix)
- 16 automated backend tests

## Run it (no Docker, easiest)
```bash
# terminal 1: backend (uses SQLite by default)
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000              # API docs: http://localhost:8000/docs

# terminal 2: frontend
cd frontend
npm install
npm run dev                                            # http://localhost:5173
```

## Run with PostgreSQL (Docker)
```bash
docker compose up --build        # starts PostgreSQL + backend on :8000
cd frontend && npm install && npm run dev
```

## Demo logins (development only, change before any real use)
The login page also has clickable demo-account chips (remove them in `frontend/src/pages/Login.tsx` before real use).

| Username | Password | Role |
|---|---|---|
| admin | Admin@12345 | System Administrator |
| director | Director@12345 | Director |
| pm | Manager@12345 | Project Manager |
| supervisor | Site@12345 | Site Supervisor |
| procurement | Store@12345 | Procurement / Store Officer |
| finance | Finance@12345 | Finance Officer |

## Tests
```bash
cd backend && python -m pytest -q
```

## Folder map and ownership
| Folder | Owner | Notes |
|---|---|---|
| `backend/app/models.py`, `routers/projects.py`, `deps.py`, `audit.py` | Member 1 | Core platform; add site progress and workforce tables and endpoints here |
| `backend/app/routers/` for budget and procurement | Member 2 | Follow the pattern of `projects.py`: role check, audit log, soft delete |
| `frontend/src/` | Member 2 (lead) | Member 1 adds screens for own modules; menu in `menu.ts` mirrors the permission matrix |
| AI service (later) | AI member | Separate service; the ERP backend calls it from the integration week |

## Rules for the team
1. Every endpoint checks the role with `require_roles(...)`; never trust the frontend menu alone.
2. Every create, update or delete writes an audit row (`audit.log(...)`) in the same transaction.
3. Delete means archive (soft delete); never remove rows that other data points to.
4. After the schema freeze, table changes need a short written note to all members.

## Notes on the new features
- **Delete user** removes the account (the person cannot sign in and the username is freed) but keeps the history. It is refused while the person manages a project or has tasks; deactivate instead.
- **Switch role** is checked on the server: the new sign-in token carries the role in use, so the rules of that role apply.
- **Uploads** are saved in `backend/uploads` (PNG, JPG, WEBP, PDF up to 5 MB, checked by file content). Back this folder up with the database.
- **Public registration** has no rate limit yet; add one before any real deployment.
- The demo data includes one waiting registration (Kamran Siddiqui) so the Approvals screen has an example.

## Known gaps
- Tables are created with `create_all` at startup, and `ensure_columns()` adds new nullable columns to an existing
  database; replace both with Alembic migrations once the schema is frozen.
- v6 was tested on both SQLite and PostgreSQL 16 (55 backend tests and the 30 browser checks pass on each).
  `docker compose up` itself (the Docker packaging) was not run; PostgreSQL was run directly.
- Seed users and the default `SECRET_KEY` are for development only.

## v6 changes
- Purchase orders reserve budget ("ordered" = committed). Available = budget − spent − ordered, per project and category. Paying an order in Finance moves it from ordered to spent (no double counting).
- Finance and Director dashboards have a per-project selector; every number follows the chosen project.
- Client payments page: contract value, instalments, payments received, cash position and forecast profit.
- Registration open to every working role (not admin); account stays inactive until an admin approves (admin can correct the role). Confirm-password field everywhere a password is set.
- PO print and WhatsApp-share button (the system does not send orders to suppliers by itself); role-aware Guide page.
- Existing databases: new columns are added automatically; or delete constructcore.db to start fresh (demo data is re-seeded).
- Tests: 55 backend tests + 30 browser checks (incl. WCAG A/AA via axe).

## Run on PostgreSQL (recommended for a real organization)
`backend/.env` is read automatically at startup, so you set the database once and never type `$env:...` again.

**A. Install and create the database (once).** Install PostgreSQL 16 (remember the `postgres` password), open SQL Shell (psql) and run:
```
CREATE USER constructcore PASSWORD 'constructcore';
CREATE DATABASE constructcore OWNER constructcore;
```
**B. Demo / development** (demo users and a sample project):
```
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000      # uses backend/.env (already points to local PostgreSQL)
```
Tables are created on first start. Check: open http://localhost:8000/api/health and http://localhost:8000/docs.

**C. Real organization (no demo data):**
1. `copy .env.production.example .env` and edit `.env`: set your own database password, a long random `SECRET_KEY`, and `SEED_DEMO=0`.
   (With `SEED_DEMO=0` the server refuses to start while `SECRET_KEY` is still the development default.)
2. Create the first administrator (the password is asked in the terminal):
   `python -m app.create_admin --username admin --full-name "Your Name" --email you@company.com --mobile 03001234567`
   This also adds the six standard cost categories. Nothing else is pre-filled.
3. Start the server, log in as that administrator, then add materials, suppliers and users (staff register themselves and the admin approves them).
4. Frontend for production: `cd frontend && npm install && npm run build`, then serve `frontend/dist` with any web server (nginx, IIS) and proxy `/api` to port 8000.
5. Back up the database regularly: `pg_dump -U constructcore constructcore > backup.sql`. Back up the `uploads` folder too (log photos, client files).

**Tests on PostgreSQL:** create a fresh, empty database `constructcore_test` (the tests write data, so drop and recreate it before every run), set `TEST_DATABASE_URL` to its URL, then `python -m pytest` (all 55 pass on PostgreSQL 16).

