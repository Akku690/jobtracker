import os

os.environ["DATABASE_URL"] = "sqlite:///./test_jobtrackr.db"
os.environ["JWT_SECRET"] = "test-secret-that-is-long-enough"
os.environ["UPLOAD_DIR"] = "./test_uploads"
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["OPENAI_API_KEY"] = ""

import pytest
from app.database import Base, engine
from app.main import app
from fastapi.testclient import TestClient


@pytest.fixture(autouse=True)
def clean_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def account(client):
    response = client.post("/auth/signup", json={"email": "person@example.com", "name": "Pat Example", "password": "secure-pass-123"})
    assert response.status_code == 201
    token = response.json()["access_token"]
    return client, {"Authorization": f"Bearer {token}"}
