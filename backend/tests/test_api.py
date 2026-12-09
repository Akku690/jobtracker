from datetime import datetime, timedelta, timezone

from app.database import SessionLocal
from app.models import Resume
from app.scoring import compare_resume, extract_keywords, local_suggestions


def test_signup_login_and_current_user(client):
    signup = client.post("/auth/signup", json={"email": "person@example.com", "name": "Pat Example", "password": "secure-pass-123"})
    assert signup.status_code == 201
    assert signup.json()["user"]["email"] == "person@example.com"
    assert client.post("/auth/signup", json={"email": "PERSON@example.com", "name": "Other", "password": "secure-pass-123"}).status_code == 409
    login = client.post("/auth/login", json={"email": "person@example.com", "password": "secure-pass-123"})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert client.get("/auth/me", headers=headers).json()["name"] == "Pat Example"
    assert client.get("/auth/me").status_code == 401
    assert client.post("/auth/login", json={"email": "person@example.com", "password": "wrong-pass"}).status_code == 401
    assert client.post("/auth/login", json={"email": "person@example.com", "password": "short"}).status_code == 422


def test_application_crud_owner_guard_and_analytics(account, client):
    _, headers = account
    created = client.post("/applications", headers=headers, json={
        "company": "Northstar", "role": "Product Designer", "status": "Applied", "applied_date": "2026-11-20",
        "salary": "$110k", "job_url": "https://example.com/job", "notes": "Met the team",
    })
    assert created.status_code == 201
    application_id = created.json()["id"]
    assert len(client.get("/applications", headers=headers).json()) == 1
    assert client.patch(f"/applications/{application_id}", headers=headers, json={"status": "Interview"}).json()["status"] == "Interview"
    assert client.patch(f"/applications/{application_id}", headers={"Authorization": "Bearer invalid"}, json={"status": "Offer"}).status_code == 401
    summary = client.get("/analytics/summary", headers=headers).json()
    assert summary["total_applications"] == 1
    assert summary["response_rate"] == 100
    assert client.delete(f"/applications/{application_id}", headers=headers).status_code == 204
    assert client.get(f"/applications/{application_id}", headers=headers).status_code == 404


def test_application_validation_and_google_not_configured(account, client):
    _, headers = account
    assert client.post("/applications", headers=headers, json={"company": "", "role": "Engineer"}).status_code == 422
    assert client.post("/auth/google", json={"credential": "not-a-real-credential-at-all"}).status_code == 503


def test_resume_upload_and_scoring_local_fallback(account, monkeypatch):
    client, headers = account
    with SessionLocal() as db:
        user = db.query(__import__("app.models", fromlist=["User"]).User).first()
        db.add(Resume(
            user_id=user.id, file_url="test.pdf", file_name="Resume.pdf",
            parsed_text="Python software engineer with experience building REST APIs, PostgreSQL databases, cloud systems, and automated tests.",
        ))
        db.commit()
        resume_id = db.query(Resume).first().id
    response = client.post("/score", headers=headers, json={
        "resume_id": resume_id,
        "job_description": "We need an engineer with Python, FastAPI, PostgreSQL, AWS cloud infrastructure, Docker, Kubernetes, CI/CD, monitoring, teamwork, and communication skills.",
    })
    assert response.status_code == 200
    result = response.json()
    assert 0 <= result["score"] <= 100
    assert "python" in result["matched_keywords"]
    assert result["generated_by"] == "local"
    assert 3 <= len(result["suggestions"]) <= 5
    assert client.post("/score", headers=headers, json={"resume_id": 9999, "job_description": "x" * 100}).status_code == 404
    assert client.delete(f"/resumes/{resume_id}", headers=headers).status_code == 204
    assert client.delete(f"/resumes/{resume_id}", headers=headers).status_code == 404


def test_score_validation_and_reminder_rules(account, client):
    _, headers = account
    assert client.post("/score", headers=headers, json={"resume_id": 1, "job_description": "too short"}).status_code == 422
    application = client.post("/applications", headers=headers, json={"company": "Acme", "role": "Engineer"}).json()
    past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    assert client.post("/reminders", headers=headers, json={"application_id": application["id"], "remind_at": past}).status_code == 422
    future = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    reminder = client.post("/reminders", headers=headers, json={"application_id": application["id"], "remind_at": future, "kind": "Interview"} )
    assert reminder.status_code == 201
    assert reminder.json()["kind"] == "Interview"
    reminder_id = reminder.json()["id"]
    listed = client.get("/reminders", headers=headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [reminder_id]
    assert client.delete(f"/reminders/{reminder_id}", headers=headers).status_code == 204
    assert client.get("/reminders", headers=headers).json() == []


def test_scoring_helpers():
    assert "python" in extract_keywords("Python Python API development cloud platform")
    score, matched, missing = compare_resume("Python developer building REST APIs", "Python engineer with cloud architecture and database skills")
    assert 0 <= score <= 100
    assert "python" in matched
    assert missing
    assert len(local_suggestions(missing, score)) >= 3
