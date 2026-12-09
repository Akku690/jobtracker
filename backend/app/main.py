import json
import re
import secrets
from datetime import date, timedelta
from pathlib import Path

import httpx
import pdfplumber
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import create_access_token, get_current_user, hash_password, verify_password
from app.config import settings
from app.database import Base, engine, get_db
from app.models import Application, JobDescription, Reminder, Resume, Score, User
from app.schemas import (
    ApplicationCreate,
    ApplicationOut,
    ApplicationPatch,
    AuthOut,
    GoogleInput,
    LoginInput,
    ReminderInput,
    ReminderOut,
    ResumeOut,
    ScoreInput,
    ScoreOut,
    UserCreate,
    UserOut,
)
from app.scoring import compare_resume, embedding_similarity, generate_suggestions

Base.metadata.create_all(bind=engine)
Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)

limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])
app = FastAPI(title="JobTrackr API", version="1.0.0", description="Job application tracking and resume scoring API")
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STATUSES = ("Wishlist", "Applied", "OA", "Interview", "Offer", "Rejected")
SAFE_FILENAME = re.compile(r"[^a-zA-Z0-9._-]+")


def issue_auth(user: User) -> AuthOut:
    return AuthOut(access_token=create_access_token(user.id), user=UserOut.model_validate(user))


def owned_application(db: Session, application_id: int, user_id: int) -> Application:
    application = db.query(Application).filter_by(id=application_id, user_id=user_id).first()
    if application is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return application


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/auth/signup", response_model=AuthOut, status_code=201)
def signup(payload: UserCreate, db: Session = Depends(get_db)):
    if db.query(User).filter(func.lower(User.email) == payload.email.lower()).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(email=payload.email.lower(), name=payload.name.strip(), password_hash=hash_password(payload.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return issue_auth(user)


@app.post("/auth/login", response_model=AuthOut)
def login(payload: LoginInput, db: Session = Depends(get_db)):
    user = db.query(User).filter(func.lower(User.email) == payload.email.lower()).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    return issue_auth(user)


@app.post("/auth/google", response_model=AuthOut)
def google_auth(payload: GoogleInput, db: Session = Depends(get_db)):
    if not settings.google_client_id:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured")
    try:
        claims = id_token.verify_oauth2_token(payload.credential, google_requests.Request(), settings.google_client_id)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid Google credential") from exc
    email = claims.get("email", "").lower()
    if not email or not claims.get("email_verified"):
        raise HTTPException(status_code=401, detail="Google account email is not verified")
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if user is None:
        user = User(email=email, name=(claims.get("name") or email.split("@")[0])[:120])
        db.add(user)
        db.commit()
        db.refresh(user)
    return issue_auth(user)


@app.get("/auth/me", response_model=UserOut)
def auth_me(user: User = Depends(get_current_user)):
    return user


@app.get("/applications", response_model=list[ApplicationOut])
def list_applications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return db.query(Application).filter_by(user_id=user.id).order_by(Application.created_at.desc()).all()


@app.get("/applications/{application_id}", response_model=ApplicationOut)
def get_application(application_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return owned_application(db, application_id, user.id)


@app.post("/applications", response_model=ApplicationOut, status_code=201)
def create_application(payload: ApplicationCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    values = payload.model_dump()
    if values["job_url"] is not None:
        values["job_url"] = str(values["job_url"])
    application = Application(**values, user_id=user.id)
    db.add(application)
    db.commit()
    db.refresh(application)
    return application


@app.patch("/applications/{application_id}", response_model=ApplicationOut)
def patch_application(
    application_id: int,
    payload: ApplicationPatch,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    application = owned_application(db, application_id, user.id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "job_url" and value is not None:
            value = str(value)
        setattr(application, field, value)
    db.commit()
    db.refresh(application)
    return application


@app.delete("/applications/{application_id}", status_code=204)
def delete_application(application_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    application = owned_application(db, application_id, user.id)
    db.delete(application)
    db.commit()


@app.get("/resumes", response_model=list[ResumeOut])
def list_resumes(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return db.query(Resume).filter_by(user_id=user.id).order_by(Resume.uploaded_at.desc()).all()


@app.delete("/resumes/{resume_id}", status_code=204)
def delete_resume(resume_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    resume = db.query(Resume).filter_by(id=resume_id, user_id=user.id).first()
    if resume is None:
        raise HTTPException(status_code=404, detail="Resume not found")
    file_path = Path(resume.file_url)
    if file_path.is_file():
        file_path.unlink(missing_ok=True)
    db.delete(resume)
    db.commit()


@app.post("/resumes/upload", response_model=ResumeOut, status_code=201)
async def upload_resume(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if file.content_type != "application/pdf":
        raise HTTPException(status_code=415, detail="Only PDF files are supported")
    content = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"PDF must be {settings.max_upload_mb} MB or smaller")
    if not content.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Uploaded file is not a valid PDF")
    safe_name = SAFE_FILENAME.sub("_", Path(file.filename or "resume.pdf").name)[:120]
    stored_name = f"{user.id}_{secrets.token_hex(8)}_{safe_name}"
    file_path = Path(settings.upload_dir) / stored_name
    file_path.write_bytes(content)
    try:
        with pdfplumber.open(file_path) as pdf:
            parsed_text = "\n".join(page.extract_text() or "" for page in pdf.pages).strip()
    except Exception as exc:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail="Could not read the uploaded PDF") from exc
    if not parsed_text:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail="No selectable text found in PDF; scanned PDFs are not supported")
    resume = Resume(user_id=user.id, file_url=str(file_path), file_name=safe_name, parsed_text=parsed_text)
    db.add(resume)
    db.commit()
    db.refresh(resume)
    return resume


@app.post("/score", response_model=ScoreOut)
@limiter.limit("10/minute")
async def score_resume(
    request: Request,
    payload: ScoreInput,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    resume = db.query(Resume).filter_by(id=payload.resume_id, user_id=user.id).first()
    if resume is None:
        raise HTTPException(status_code=404, detail="Resume not found")
    if payload.application_id is not None:
        owned_application(db, payload.application_id, user.id)
    score_value, matched, missing = compare_resume(resume.parsed_text, payload.job_description)
    try:
        embedding_score = await embedding_similarity(resume.parsed_text, payload.job_description)
        if embedding_score is not None:
            keyword_score = len(matched) / (len(matched) + len(missing)) if matched or missing else 0.0
            score_value = round((0.4 * keyword_score + 0.6 * embedding_score) * 100, 1)
        suggestions, generated_by = await generate_suggestions(resume.parsed_text, payload.job_description, missing, score_value)
    except (ValueError, httpx.HTTPError) as exc:
        raise HTTPException(status_code=502, detail="Could not generate improvement suggestions") from exc
    jd = JobDescription(application_id=payload.application_id, user_id=user.id, text=payload.job_description)
    db.add(jd)
    db.flush()
    score = Score(
        resume_id=resume.id,
        jd_id=jd.id,
        score=score_value,
        matched_keywords=json.dumps(matched),
        missing_keywords=json.dumps(missing),
        suggestions=json.dumps(suggestions),
    )
    db.add(score)
    db.commit()
    db.refresh(score)
    return ScoreOut(
        id=score.id,
        score=score.score,
        matched_keywords=matched,
        missing_keywords=missing,
        suggestions=suggestions,
        generated_by=generated_by,
    )


@app.post("/reminders", response_model=ReminderOut, status_code=201)
def create_reminder(payload: ReminderInput, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    owned_application(db, payload.application_id, user.id)
    reminder = Reminder(**payload.model_dump())
    db.add(reminder)
    db.commit()
    db.refresh(reminder)
    return reminder


@app.get("/reminders", response_model=list[ReminderOut])
def list_reminders(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return (
        db.query(Reminder)
        .join(Application, Reminder.application_id == Application.id)
        .filter(Application.user_id == user.id)
        .order_by(Reminder.remind_at.asc())
        .all()
    )


@app.delete("/reminders/{reminder_id}", status_code=204)
def delete_reminder(reminder_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    reminder = (
        db.query(Reminder)
        .join(Application, Reminder.application_id == Application.id)
        .filter(Reminder.id == reminder_id, Application.user_id == user.id)
        .first()
    )
    if reminder is None:
        raise HTTPException(status_code=404, detail="Reminder not found")
    db.delete(reminder)
    db.commit()


@app.get("/analytics/summary")
def analytics_summary(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    applications = db.query(Application).filter_by(user_id=user.id).all()
    since = date.today() - timedelta(days=27)
    weekly = {}
    for item in applications:
        if item.applied_date and item.applied_date >= since:
            week_start = item.applied_date - timedelta(days=item.applied_date.weekday())
            weekly[week_start.isoformat()] = weekly.get(week_start.isoformat(), 0) + 1
    stages = {stage: sum(item.status == stage for item in applications) for stage in STATUSES}
    applied = sum(item.status != "Wishlist" for item in applications)
    responses = sum(item.status in {"OA", "Interview", "Offer", "Rejected"} for item in applications)
    return {
        "total_applications": len(applications),
        "response_rate": round(responses / applied * 100, 1) if applied else 0,
        "weekly_applications": [{"week": key, "count": value} for key, value in sorted(weekly.items())],
        "stage_funnel": [{"stage": stage, "count": stages[stage]} for stage in STATUSES],
    }
