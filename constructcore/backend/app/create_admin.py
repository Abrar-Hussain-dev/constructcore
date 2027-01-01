"""Create the first administrator (and the standard cost categories) on a fresh database.

Use this instead of the demo data when the system goes to a real organization:
    python -m app.create_admin --username admin --full-name "Name Surname" --email a@b.com --mobile 03001234567
The password is asked for in the terminal and is never printed or stored in plain text.
"""
import argparse
import getpass
import sys

from sqlalchemy import select

from .db import Base, SessionLocal, engine, ensure_columns
from .models import CostCategory, Role, User
from .security import hash_password

DEFAULT_CATEGORIES = ["Materials", "Labour", "Equipment and machinery", "Subcontractors", "Site overheads", "Permits and fees"]


def main() -> int:
    ap = argparse.ArgumentParser(description="Create the first ConstructCore administrator")
    ap.add_argument("--username", required=True)
    ap.add_argument("--full-name", required=True)
    ap.add_argument("--email", default=None)
    ap.add_argument("--mobile", default=None)
    ap.add_argument("--password", default=None, help="Avoid this: it stays in your shell history. Leave it out to be asked.")
    ap.add_argument("--no-categories", action="store_true", help="Do not add the six standard cost categories")
    a = ap.parse_args()

    if len(a.username) < 3 or not all(c.isalnum() or c in "_.-" for c in a.username):
        print("Username must be 3+ characters: letters, digits, _ . -")
        return 1
    pw = a.password
    if pw is None:
        pw = getpass.getpass("Password (min 8 characters): ")
        if pw != getpass.getpass("Confirm password: "):
            print("The two passwords do not match.")
            return 1
    if len(pw) < 8:
        print("Password must be at least 8 characters.")
        return 1

    Base.metadata.create_all(engine)
    ensure_columns()
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.username == a.username)):
            print(f"User '{a.username}' already exists. Nothing changed.")
            return 1
        db.add(User(username=a.username, full_name=a.full_name, role=Role.admin.value, password_hash=hash_password(pw),
                    email=a.email, mobile=a.mobile, approval_status="approved", is_active=True))
        added = 0
        if not a.no_categories:
            have = {c.name for c in db.scalars(select(CostCategory))}
            for n in DEFAULT_CATEGORIES:
                if n not in have:
                    db.add(CostCategory(name=n))
                    added += 1
        db.commit()
    print(f"Administrator '{a.username}' created." + (f" Added {added} standard cost categories." if added else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
