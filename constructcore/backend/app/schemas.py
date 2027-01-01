import re
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .models import Role


_MOBILE = re.compile(r"^(?:\+?92|0)?(3\d{9})$")
_CNIC = re.compile(r"^(\d{5})-?(\d{7})-?(\d)$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")


def clean_mobile(v: str) -> str:
    m = _MOBILE.match(re.sub(r"[\s\-()]", "", v or ""))
    if not m:
        raise ValueError("Enter a valid mobile number such as 0300 1234567")
    return "0" + m.group(1)


def clean_cnic(v: str) -> str:
    m = _CNIC.match((v or "").strip())
    if not m:
        raise ValueError("Enter the 13-digit CNIC such as 35202-1234567-1")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"


def clean_email(v: str) -> str:
    v = (v or "").strip().lower()
    if not _EMAIL.match(v):
        raise ValueError("Enter a valid email address such as name@company.com")
    return v


class LoginIn(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    full_name: str
    role: Role
    is_active: bool
    email: str | None = None
    mobile: str | None = None
    approval_status: str = "approved"
    approval_note: str | None = None
    last_login_at: datetime | None = None
    created_at: datetime | None = None

    @field_validator("approval_status", mode="before")
    @classmethod
    def _default_status(cls, v):
        return v or "approved"


class MeOut(BaseModel):
    """The signed-in user."""
    id: int
    username: str
    full_name: str
    role: Role
    is_active: bool
    email: str | None = None
    mobile: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: MeOut


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str
    mobile: str
    username: str = Field(min_length=3, max_length=50, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=1, max_length=128)
    role: Role = Role.project_manager   # any working role may ask for an account; an administrator approves it

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return clean_email(v)

    @field_validator("mobile")
    @classmethod
    def _m(cls, v):
        return clean_mobile(v)

    @field_validator("role")
    @classmethod
    def _r(cls, v):
        if v == Role.admin:
            raise ValueError("An administrator account cannot be requested. Ask an existing administrator to create it.")
        return v

    @model_validator(mode="after")
    def _same(self):
        if self.password != self.confirm_password:
            raise ValueError("The two passwords do not match")
        return self


class ApproveIn(BaseModel):
    role: Role | None = None   # the administrator may correct the requested role while approving

    @field_validator("role")
    @classmethod
    def _r(cls, v):
        if v == Role.admin:
            raise ValueError("Use the Users page to create an administrator")
        return v


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=50, pattern=r"^[A-Za-z0-9_.-]+$")
    full_name: str = Field(min_length=2, max_length=120)
    email: str
    mobile: str
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str | None = Field(default=None, max_length=128)
    role: Role

    @model_validator(mode="after")
    def _same(self):
        if self.confirm_password is not None and self.password != self.confirm_password:
            raise ValueError("The two passwords do not match")
        return self

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return clean_email(v)

    @field_validator("mobile")
    @classmethod
    def _m(cls, v):
        return clean_mobile(v)


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = None
    mobile: str | None = None
    role: Role | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return None if v is None else clean_email(v)

    @field_validator("mobile")
    @classmethod
    def _m(cls, v):
        return None if v is None else clean_mobile(v)


class RejectIn(BaseModel):
    reason: str | None = Field(default=None, max_length=255)


PROJECT_TYPES = ["Residential", "Commercial", "Industrial", "Infrastructure", "Institutional", "Renovation"]
CONTRACT_TYPES = ["Lump sum", "Unit rate", "Cost plus", "Design and build"]
PRIORITIES = ["Low", "Medium", "High"]
STATUSES = ["planning", "active", "on_hold", "completed"]


def _one_of(value, allowed, label):
    if value is not None and value not in allowed:
        raise ValueError(f"{label} must be one of: {', '.join(allowed)}")
    return value


class ProjectBase(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    planned_start: date
    planned_finish: date
    location: str | None = Field(default=None, max_length=150)
    description: str | None = None
    project_type: str | None = None
    priority: str | None = None
    client_name: str | None = Field(default=None, max_length=150)
    client_contact: str | None = Field(default=None, max_length=150)
    contract_type: str | None = None
    estimated_budget: float | None = Field(default=None, ge=0)
    address: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=80)
    area_sqft: float | None = Field(default=None, ge=0)
    floors: int | None = Field(default=None, ge=0, le=200)
    actual_start: date | None = None
    client_id: int | None = None

    @model_validator(mode="after")
    def _check(self):
        if self.planned_finish < self.planned_start:
            raise ValueError("planned_finish cannot be before planned_start")
        _one_of(self.project_type, PROJECT_TYPES, "project_type")
        _one_of(self.contract_type, CONTRACT_TYPES, "contract_type")
        _one_of(self.priority, PRIORITIES, "priority")
        return self


class ProjectCreate(ProjectBase):
    code: str | None = Field(default=None, min_length=2, max_length=30)  # generated if empty
    status: str = "planning"

    @model_validator(mode="after")
    def _status(self):
        _one_of(self.status, STATUSES, "status")
        return self


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    planned_start: date | None = None
    planned_finish: date | None = None
    location: str | None = None
    description: str | None = None
    project_type: str | None = None
    priority: str | None = None
    client_name: str | None = None
    client_contact: str | None = None
    contract_type: str | None = None
    estimated_budget: float | None = Field(default=None, ge=0)
    address: str | None = None
    city: str | None = None
    area_sqft: float | None = Field(default=None, ge=0)
    floors: int | None = Field(default=None, ge=0, le=200)
    actual_start: date | None = None
    client_id: int | None = None
    status: str | None = None

    @model_validator(mode="after")
    def _check(self):
        _one_of(self.project_type, PROJECT_TYPES, "project_type")
        _one_of(self.contract_type, CONTRACT_TYPES, "contract_type")
        _one_of(self.priority, PRIORITIES, "priority")
        _one_of(self.status, STATUSES, "status")
        return self


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    status: str
    manager_id: int
    is_archived: bool
    planned_start: date
    planned_finish: date
    location: str | None = None
    description: str | None = None
    project_type: str | None = None
    priority: str | None = None
    client_name: str | None = None
    client_contact: str | None = None
    contract_type: str | None = None
    estimated_budget: float | None = None
    address: str | None = None
    city: str | None = None
    area_sqft: float | None = None
    floors: int | None = None
    actual_start: date | None = None
    client_id: int | None = None


class TaskBase(BaseModel):
    wbs_code: str | None = None
    name: str = Field(min_length=2, max_length=150)
    planned_start: date
    planned_finish: date
    assigned_to_id: int | None = None

    @model_validator(mode="after")
    def _dates(self):
        if self.planned_finish < self.planned_start:
            raise ValueError("planned_finish cannot be before planned_start")
        return self


class TaskCreate(TaskBase):
    pass


class TaskUpdate(BaseModel):
    wbs_code: str | None = None
    name: str | None = Field(default=None, min_length=2, max_length=150)
    planned_start: date | None = None
    planned_finish: date | None = None
    assigned_to_id: int | None = None


class TaskOut(TaskBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    actual_start: date | None
    actual_finish: date | None
    percent_complete: float
    status: str


class DependencyCreate(BaseModel):
    predecessor_id: int
    successor_id: int
    lag_days: int = 0


class DependencyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    predecessor_id: int
    successor_id: int
    dependency_type: str
    lag_days: int


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: int | None
    user_name: str | None = None
    project_id: int | None
    action: str
    entity: str
    entity_id: int | None
    old_value: dict | None
    new_value: dict | None
    created_at: datetime




# ---------------------------------------------------------------- clients, notifications, admin
class ClientBase(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    company: str | None = Field(default=None, max_length=150)
    cnic: str | None = None
    mobile: str
    alt_mobile: str | None = None
    email: str | None = None
    address: str = Field(min_length=3, max_length=255)
    city: str = Field(min_length=2, max_length=80)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("mobile")
    @classmethod
    def _m(cls, v):
        return clean_mobile(v)

    @field_validator("alt_mobile", "cnic", "email", "company", "notes", mode="before")
    @classmethod
    def _blank(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("alt_mobile")
    @classmethod
    def _am(cls, v):
        return None if v is None else clean_mobile(v)

    @field_validator("cnic")
    @classmethod
    def _c(cls, v):
        return None if v is None else clean_cnic(v)

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return None if v is None else clean_email(v)


class ClientCreate(ClientBase):
    pass


class ClientUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    company: str | None = None
    cnic: str | None = None
    mobile: str | None = None
    alt_mobile: str | None = None
    email: str | None = None
    address: str | None = Field(default=None, min_length=3, max_length=255)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    notes: str | None = None

    @field_validator("alt_mobile", "cnic", "email", "company", "notes", mode="before")
    @classmethod
    def _blank(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("mobile", "alt_mobile")
    @classmethod
    def _m(cls, v):
        return None if v is None else clean_mobile(v)

    @field_validator("cnic")
    @classmethod
    def _c(cls, v):
        return None if v is None else clean_cnic(v)

    @field_validator("email")
    @classmethod
    def _e(cls, v):
        return None if v is None else clean_email(v)


class ClientFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: str
    original_name: str
    content_type: str
    size_bytes: int
    created_at: datetime


class ClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    company: str | None = None
    cnic: str | None = None
    mobile: str
    alt_mobile: str | None = None
    email: str | None = None
    address: str
    city: str
    notes: str | None = None
    created_at: datetime
    is_archived: bool = False
    projects_count: int = 0
    files: list[ClientFileOut] = []


class FileUploadIn(BaseModel):
    kind: str = Field(default="blueprint", pattern="^(blueprint|document|photo)$")
    filename: str = Field(min_length=1, max_length=200)
    data: str  # base64


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: str
    title: str
    body: str | None = None
    link: str | None = None
    is_read: bool
    created_at: datetime


class UserDetailOut(UserOut):
    stats: dict[str, int] = {}
    recent_activity: list[AuditOut] = []
