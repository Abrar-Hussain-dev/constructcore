import base64
import binascii
import os
import re
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .config import MAX_UPLOAD_MB, UPLOAD_DIR
from .models import Setting

PK_TZ = timezone(timedelta(hours=5))  # Pakistan has no daylight saving time

DEFAULTS = {"log_cutoff": "20:00", "edit_lock_hours": "24", "price_tolerance": "5", "currency": "PKR"}


def now_pk() -> datetime:
    return datetime.now(PK_TZ)


def today_pk() -> date:
    return now_pk().date()


def get_setting(db: Session, key: str) -> str:
    row = db.get(Setting, key)
    return row.value if row else DEFAULTS[key]


def get_float(db: Session, key: str) -> float:
    try:
        return float(get_setting(db, key))
    except ValueError:
        return float(DEFAULTS[key])


# ------------------------------------------------------------------ uploads (photos)
IMAGE_SIGNATURES = {
    ".png": ("image/png", lambda b: b.startswith(b"\x89PNG\r\n\x1a\n")),
    ".jpg": ("image/jpeg", lambda b: b.startswith(b"\xff\xd8\xff")),
    ".jpeg": ("image/jpeg", lambda b: b.startswith(b"\xff\xd8\xff")),
    ".webp": ("image/webp", lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
}


def save_image(folder: str, filename: str, data_b64: str) -> tuple[str, str, int, str]:
    """Validates and stores a photo. Returns (stored name, content type, size, safe original name)."""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in IMAGE_SIGNATURES:
        raise HTTPException(400, "Only PNG, JPG or WEBP pictures can be uploaded")
    try:
        raw = base64.b64decode(data_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "The picture could not be read")
    if not raw:
        raise HTTPException(400, "The picture is empty")
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"The picture is larger than {MAX_UPLOAD_MB} MB")
    content_type, ok = IMAGE_SIGNATURES[ext]
    if not ok(raw):
        raise HTTPException(400, "The file content does not match its type")
    path = os.path.join(UPLOAD_DIR, folder)
    os.makedirs(path, exist_ok=True)
    stored = f"{uuid.uuid4().hex}{ext}"
    with open(os.path.join(path, stored), "wb") as fh:
        fh.write(raw)
    safe = re.sub(r"[^\w.\- ]", "_", os.path.basename(filename))[:200]
    return stored, content_type, len(raw), safe
