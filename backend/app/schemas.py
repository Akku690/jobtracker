from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, field_validator

Status = Literal["Wishlist", "Applied", "OA", "Interview", "Offer", "Rejected"]


class UserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)


class LoginInput(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class GoogleInput(BaseModel):
    credential: str = Field(min_length=20)


class UserOut(BaseModel):
    id: int
    email: EmailStr
    name: str

    model_config = ConfigDict(from_attributes=True)


class AuthOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ApplicationCreate(BaseModel):
    company: str = Field(min_length=1, max_length=160)
    role: str = Field(min_length=1, max_length=160)
    status: Status = "Wishlist"
    applied_date: date | None = None
    job_url: HttpUrl | None = None
    salary: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=5000)


class ApplicationPatch(BaseModel):
    company: str | None = Field(default=None, min_length=1, max_length=160)
    role: str | None = Field(default=None, min_length=1, max_length=160)
    status: Status | None = None
    applied_date: date | None = None
    job_url: HttpUrl | None = None
    salary: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=5000)


class ApplicationOut(BaseModel):
    id: int
    company: str
    role: str
    status: Status
    applied_date: date | None
    job_url: str | None
    salary: str | None
    notes: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ResumeOut(BaseModel):
    id: int
    file_name: str
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ScoreInput(BaseModel):
    resume_id: int
    job_description: str = Field(min_length=80, max_length=30000)
    application_id: int | None = None


class ScoreOut(BaseModel):
    id: int
    score: float
    matched_keywords: list[str]
    missing_keywords: list[str]
    suggestions: list[str]
    generated_by: Literal["llm", "local"]


class ReminderInput(BaseModel):
    application_id: int
    remind_at: datetime
    kind: str = Field(default="Follow-up", min_length=1, max_length=40)

    @field_validator("remind_at")
    @classmethod
    def require_future_date(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("remind_at must include a timezone")
        if value <= datetime.now(value.tzinfo):
            raise ValueError("remind_at must be in the future")
        return value


class ReminderOut(BaseModel):
    id: int
    application_id: int
    remind_at: datetime
    sent: bool
    kind: str

    model_config = ConfigDict(from_attributes=True)
