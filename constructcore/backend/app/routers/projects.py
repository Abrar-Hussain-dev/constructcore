from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import audit
from ..db import get_db
from ..deps import get_current_user, get_managed_project, get_readable_project, require_roles, visible_project_ids_query
from ..models import Client, Project, Role, Task, TaskDependency, User
from ..schemas import (DependencyCreate, DependencyOut, ProjectCreate, ProjectOut, ProjectUpdate, TaskCreate,
                       TaskOut, TaskUpdate)

router = APIRouter(prefix="/api", tags=["projects and tasks"])

READ_ROLES = (Role.director, Role.project_manager, Role.site_supervisor, Role.procurement, Role.finance)
PM = Role.project_manager


BUDGET_ROLES = (Role.director.value, Role.project_manager.value, Role.finance.value)


def _present(project: Project, user: User) -> ProjectOut:
    """Project as the user may see it: budget and contract type are hidden from supervisors and procurement."""
    out = ProjectOut.model_validate(project)
    if user.role not in BUDGET_ROLES:
        out.estimated_budget = None
        out.contract_type = None
    return out


def _snapshot(obj, fields):
    out = {}
    for f in fields:
        v = getattr(obj, f)
        out[f] = v.isoformat() if isinstance(v, date) else v
    return out


def _apply_client(db: Session, values: dict) -> None:
    """When a client record is chosen, the project shows that client's name and contact."""
    cid = values.get("client_id")
    if cid is None:
        return
    c = db.get(Client, cid)
    if c is None or c.is_archived:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The selected client was not found")
    values["client_name"] = c.name
    values["client_contact"] = c.mobile


PROJECT_FIELDS = ["client_id", "code", "name", "status", "project_type", "priority", "client_name", "client_contact",
                  "contract_type", "estimated_budget", "address", "city", "location", "area_sqft", "floors",
                  "planned_start", "planned_finish", "actual_start"]
TASK_FIELDS = ["wbs_code", "name", "planned_start", "planned_finish", "assigned_to_id"]


# ---------------------------------------------------------------- projects
def _next_code(db: Session, year: int) -> str:
    """Auto project number such as PRJ-2026-003."""
    n = db.query(Project).filter(Project.code.like(f"PRJ-{year}-%")).count() + 1
    while db.query(Project).filter(Project.code == f"PRJ-{year}-{n:03d}").first():
        n += 1
    return f"PRJ-{year}-{n:03d}"


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db), user: User = Depends(require_roles(*READ_ROLES))):
    return [_present(p, user) for p in visible_project_ids_query(db, user).order_by(Project.id).all()]


@router.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(data: ProjectCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    values = data.model_dump()
    _apply_client(db, values)
    code = (values.pop("code", None) or "").strip()
    if code and db.query(Project).filter(Project.code == code).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Project code already exists")
    if not code:
        code = _next_code(db, data.planned_start.year)
    project = Project(**values, code=code, manager_id=user.id)
    db.add(project)
    db.flush()
    audit.log(db, user, "create", "project", project.id, new=_snapshot(project, PROJECT_FIELDS), project_id=project.id)
    db.commit()
    return project


@router.get("/projects/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*READ_ROLES))):
    return _present(get_readable_project(db, user, project_id), user)


@router.patch("/projects/{project_id}", response_model=ProjectOut)
def update_project(project_id: int, data: ProjectUpdate, db: Session = Depends(get_db),
                   user: User = Depends(require_roles(PM))):
    project = get_managed_project(db, user, project_id)
    changes = data.model_dump(exclude_unset=True)
    _apply_client(db, changes)
    old = _snapshot(project, PROJECT_FIELDS)
    for k, v in changes.items():
        setattr(project, k, v)
    if project.planned_finish < project.planned_start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "planned_finish cannot be before planned_start")
    audit.log(db, user, "update", "project", project.id, old=old, new=_snapshot(project, PROJECT_FIELDS),
              project_id=project.id)
    db.commit()
    return project


@router.delete("/projects/{project_id}", status_code=204)
def archive_project(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    """Soft delete: the project is archived, never physically removed."""
    project = get_managed_project(db, user, project_id)
    project.is_archived = True
    audit.log(db, user, "archive", "project", project.id, project_id=project.id)
    db.commit()


# ------------------------------------------------------------------- tasks
def _check_within_project(project: Project, start: date, finish: date):
    if start < project.planned_start or finish > project.planned_finish:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"Task dates must be inside the project dates ({project.planned_start} to {project.planned_finish})")


def _check_assignee(db: Session, assignee_id: int | None):
    if assignee_id is None:
        return
    u = db.get(User, assignee_id)
    if u is None or not u.is_active or u.role != Role.site_supervisor.value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Tasks can only be assigned to an active Site Supervisor")


@router.get("/projects/{project_id}/tasks", response_model=list[TaskOut])
def list_tasks(project_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*READ_ROLES))):
    get_readable_project(db, user, project_id)
    q = db.query(Task).filter(Task.project_id == project_id, Task.is_archived.is_(False))
    if user.role == Role.site_supervisor.value:
        q = q.filter(Task.assigned_to_id == user.id)  # supervisors see only their own tasks
    return q.order_by(Task.planned_start, Task.id).all()


@router.post("/projects/{project_id}/tasks", response_model=TaskOut, status_code=201)
def create_task(project_id: int, data: TaskCreate, db: Session = Depends(get_db),
                user: User = Depends(require_roles(PM))):
    project = get_managed_project(db, user, project_id)
    _check_assignee(db, data.assigned_to_id)
    _check_within_project(project, data.planned_start, data.planned_finish)
    task = Task(**data.model_dump(), project_id=project.id)
    db.add(task)
    db.flush()
    audit.log(db, user, "create", "task", task.id, new=_snapshot(task, TASK_FIELDS), project_id=project.id)
    db.commit()
    return task


def _get_task_for_manager(db: Session, user: User, task_id: int) -> Task:
    task = db.get(Task, task_id)
    if task is None or task.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    get_managed_project(db, user, task.project_id)
    return task


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(task_id: int, data: TaskUpdate, db: Session = Depends(get_db),
                user: User = Depends(require_roles(PM))):
    task = _get_task_for_manager(db, user, task_id)
    changes = data.model_dump(exclude_unset=True)
    if "assigned_to_id" in changes:
        _check_assignee(db, changes["assigned_to_id"])
    old = _snapshot(task, TASK_FIELDS)
    for k, v in changes.items():
        setattr(task, k, v)
    if task.planned_finish < task.planned_start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "planned_finish cannot be before planned_start")
    _check_within_project(db.get(Project, task.project_id), task.planned_start, task.planned_finish)
    audit.log(db, user, "update", "task", task.id, old=old, new=_snapshot(task, TASK_FIELDS),
              project_id=task.project_id)
    db.commit()
    return task


@router.delete("/tasks/{task_id}", status_code=204)
def archive_task(task_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    task = _get_task_for_manager(db, user, task_id)
    task.is_archived = True
    audit.log(db, user, "archive", "task", task.id, project_id=task.project_id)
    db.commit()


# ------------------------------------------------------------ dependencies
def _creates_cycle(db: Session, project_id: int, predecessor_id: int, successor_id: int) -> bool:
    """Adding predecessor -> successor creates a cycle if successor can already reach predecessor."""
    edges: dict[int, list[int]] = {}
    for d in db.query(TaskDependency).filter(TaskDependency.project_id == project_id):
        edges.setdefault(d.predecessor_id, []).append(d.successor_id)
    stack, seen = [successor_id], set()
    while stack:
        node = stack.pop()
        if node == predecessor_id:
            return True
        if node in seen:
            continue
        seen.add(node)
        stack.extend(edges.get(node, []))
    return False


@router.get("/projects/{project_id}/dependencies", response_model=list[DependencyOut])
def list_dependencies(project_id: int, db: Session = Depends(get_db),
                      user: User = Depends(require_roles(*READ_ROLES))):
    get_readable_project(db, user, project_id)
    return db.query(TaskDependency).filter(TaskDependency.project_id == project_id).all()


@router.post("/projects/{project_id}/dependencies", response_model=DependencyOut, status_code=201)
def add_dependency(project_id: int, data: DependencyCreate, db: Session = Depends(get_db),
                   user: User = Depends(require_roles(PM))):
    project = get_managed_project(db, user, project_id)
    if data.predecessor_id == data.successor_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "A task cannot depend on itself")
    for tid in (data.predecessor_id, data.successor_id):
        t = db.get(Task, tid)
        if t is None or t.project_id != project.id or t.is_archived:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Task {tid} is not an active task of this project")
    if db.query(TaskDependency).filter_by(predecessor_id=data.predecessor_id, successor_id=data.successor_id).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "This dependency already exists")
    if _creates_cycle(db, project.id, data.predecessor_id, data.successor_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This dependency would create a circular chain of tasks")
    dep = TaskDependency(project_id=project.id, **data.model_dump())
    db.add(dep)
    db.flush()
    audit.log(db, user, "create", "dependency", dep.id, new=data.model_dump(), project_id=project.id)
    db.commit()
    return dep


@router.delete("/dependencies/{dependency_id}", status_code=204)
def delete_dependency(dependency_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(PM))):
    dep = db.get(TaskDependency, dependency_id)
    if dep is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dependency not found")
    get_managed_project(db, user, dep.project_id)
    audit.log(db, user, "delete", "dependency", dep.id,
              old={"predecessor_id": dep.predecessor_id, "successor_id": dep.successor_id}, project_id=dep.project_id)
    db.delete(dep)
    db.commit()
