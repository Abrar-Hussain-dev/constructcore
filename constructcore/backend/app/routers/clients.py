import base64
import binascii
import os
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import audit
from ..config import MAX_UPLOAD_MB, UPLOAD_DIR
from ..db import get_db
from ..deps import require_roles
from ..models import Client, ClientFile, Project, Role, User
from ..schemas import ClientCreate, ClientFileOut, ClientOut, ClientUpdate, FileUploadIn

router = APIRouter(prefix="/api/clients", tags=["clients"])

READ = (Role.project_manager, Role.director, Role.finance)
WRITE = (Role.project_manager,)
FIELDS = ["name", "company", "cnic", "mobile", "alt_mobile", "email", "address", "city", "notes"]

# allowed upload types, checked by the file's first bytes (not only by its name)
SIGNATURES = {
    ".png": ("image/png", lambda b: b.startswith(b"\x89PNG\r\n\x1a\n")),
    ".jpg": ("image/jpeg", lambda b: b.startswith(b"\xff\xd8\xff")),
    ".jpeg": ("image/jpeg", lambda b: b.startswith(b"\xff\xd8\xff")),
    ".webp": ("image/webp", lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
    ".pdf": ("application/pdf", lambda b: b.startswith(b"%PDF")),
}


def _mask(cnic: str | None) -> str | None:
    return None if not cnic else "•••••-•••••••-" + cnic[-1]


def _out(db: Session, c: Client, full: bool) -> ClientOut:
    out = ClientOut.model_validate(c)
    out.projects_count = db.query(Project).filter(Project.client_id == c.id, Project.is_archived.is_(False)).count()
    if full:
        out.files = [ClientFileOut.model_validate(f) for f in db.query(ClientFile).filter(ClientFile.client_id == c.id).order_by(ClientFile.id.desc())]
    else:
        out.cnic = _mask(c.cnic)
    return out


def _get(db: Session, client_id: int) -> Client:
    c = db.get(Client, client_id)
    if c is None or c.is_archived:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Client not found")
    return c


@router.get("", response_model=list[ClientOut])
def list_clients(q: str | None = None, db: Session = Depends(get_db), _: User = Depends(require_roles(*READ))):
    query = db.query(Client).filter(Client.is_archived.is_(False)).order_by(Client.name)
    if q:
        like = f"%{q.lower()}%"
        query = query.filter(or_(func.lower(Client.name).like(like), func.lower(Client.company).like(like), Client.mobile.like(f"%{q}%"), func.lower(Client.city).like(like)))
    return [_out(db, c, full=False) for c in query.all()]


@router.post("", response_model=ClientOut, status_code=201)
def create_client(data: ClientCreate, db: Session = Depends(get_db), user: User = Depends(require_roles(*WRITE))):
    c = Client(**data.model_dump(), created_by_id=user.id)
    db.add(c)
    db.flush()
    audit.log(db, user, "create", "client", c.id, new={"name": c.name, "city": c.city, "mobile": c.mobile})
    db.commit()
    return _out(db, c, full=True)


@router.get("/{client_id}", response_model=ClientOut)
def get_client(client_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(*READ))):
    return _out(db, _get(db, client_id), full=True)


@router.patch("/{client_id}", response_model=ClientOut)
def update_client(client_id: int, data: ClientUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles(*WRITE))):
    c = _get(db, client_id)
    changes = data.model_dump(exclude_unset=True)
    for f in ("name", "mobile", "address", "city"):
        if f in changes and not changes[f]:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{f} cannot be empty")
    old = {k: getattr(c, k) for k in changes}
    for k, v in changes.items():
        setattr(c, k, v)
    audit.log(db, user, "update", "client", c.id, old={k: (_mask(v) if k == "cnic" else v) for k, v in old.items()}, new={k: (_mask(v) if k == "cnic" else v) for k, v in changes.items()})
    db.commit()
    return _out(db, c, full=True)


@router.delete("/{client_id}", status_code=204)
def archive_client(client_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*WRITE))):
    c = _get(db, client_id)
    c.is_archived = True
    audit.log(db, user, "archive", "client", c.id)
    db.commit()


# ------------------------------------------------------------------ blueprint and document uploads
@router.post("/{client_id}/files", response_model=ClientFileOut, status_code=201)
def upload_file(client_id: int, data: FileUploadIn, db: Session = Depends(get_db), user: User = Depends(require_roles(*WRITE))):
    c = _get(db, client_id)
    ext = os.path.splitext(data.filename)[1].lower()
    if ext not in SIGNATURES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only PNG, JPG, WEBP or PDF files can be uploaded")
    try:
        raw = base64.b64decode(data.data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file could not be read")
    if len(raw) == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file is empty")
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {MAX_UPLOAD_MB} MB")
    content_type, matches = SIGNATURES[ext]
    if not matches(raw):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file content does not match its type")
    folder = os.path.join(UPLOAD_DIR, "clients", str(c.id))
    os.makedirs(folder, exist_ok=True)
    stored = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(folder, stored), "wb") as fh:
        fh.write(raw)
    safe = re.sub(r"[^\w.\- ]", "_", os.path.basename(data.filename))[:200]
    f = ClientFile(client_id=c.id, kind=data.kind, original_name=safe, stored_name=stored, content_type=content_type, size_bytes=len(raw), uploaded_by_id=user.id)
    db.add(f)
    db.flush()
    audit.log(db, user, "upload", "client_file", f.id, new={"client_id": c.id, "name": safe, "kind": data.kind, "size": len(raw)})
    db.commit()
    return f


def _file(db: Session, client_id: int, file_id: int) -> ClientFile:
    f = db.get(ClientFile, file_id)
    if f is None or f.client_id != client_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return f


@router.get("/{client_id}/files/{file_id}")
def download_file(client_id: int, file_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles(*READ))):
    _get(db, client_id)
    f = _file(db, client_id, file_id)
    path = os.path.join(UPLOAD_DIR, "clients", str(client_id), f.stored_name)
    if not os.path.exists(path):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found on the server")
    return FileResponse(path, media_type=f.content_type, headers={"X-Content-Type-Options": "nosniff", "Content-Disposition": f'inline; filename="{f.original_name}"'})


@router.delete("/{client_id}/files/{file_id}", status_code=204)
def delete_file(client_id: int, file_id: int, db: Session = Depends(get_db), user: User = Depends(require_roles(*WRITE))):
    _get(db, client_id)
    f = _file(db, client_id, file_id)
    path = os.path.join(UPLOAD_DIR, "clients", str(client_id), f.stored_name)
    audit.log(db, user, "delete", "client_file", f.id, old={"name": f.original_name})
    db.delete(f)
    db.commit()
    if os.path.exists(path):
        os.remove(path)
