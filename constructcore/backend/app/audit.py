from sqlalchemy.orm import Session

from .models import AuditLog, User


def log(db: Session, user: User | None, action: str, entity: str, entity_id: int | None,
        old: dict | None = None, new: dict | None = None, project_id: int | None = None) -> None:
    """Add an audit row to the current transaction (committed together with the change)."""
    db.add(AuditLog(user_id=user.id if user else None, project_id=project_id, action=action,
                    entity=entity, entity_id=entity_id, old_value=old, new_value=new))
