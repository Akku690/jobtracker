# JobTrackr

JobTrackr is a full-stack job search workspace: organize opportunities in a drag-and-drop pipeline, keep resume versions handy, and compare a resume with a job description before applying.

## Architecture

```mermaid
flowchart LR
  Browser[React + TypeScript\nTailwind · React Query · Recharts] -->|REST + JWT| API[FastAPI]
  API --> DB[(PostgreSQL\nSQLAlchemy + Alembic)]
  API --> Files[Private resume volume\nPDF text extraction]
  API --> NLP[TF-IDF + cosine similarity]
  API -. optional .-> LLM[OpenAI-compatible API]
  API --> Queue[Redis]
  Queue --> Worker[Celery worker + beat]
  Worker --> Mail[SMTP]
```

The local demo uses PostgreSQL, Redis, and Docker Compose. Without an LLM key, resume suggestions are generated locally from match gaps and the UI labels them as personalized insights. Google sign-in and email reminders are enabled by configuration.

## Run locally

Requirements: Docker Desktop with Compose, or Python 3.12+, Node.js 20+, PostgreSQL 16, and Redis 7.

1. Copy `.env.example` to `.env`. Set strong, unique values for `POSTGRES_PASSWORD` and `JWT_SECRET`. Keep `.env` out of source control.
2. Start the stack:

   ```powershell
   docker compose up --build
   ```

3. Open [http://localhost:8080](http://localhost:8080). The API and interactive Swagger UI are at [http://localhost:8000/docs](http://localhost:8000/docs); health check: [http://localhost:8000/health](http://localhost:8000/health).

Compose applies the Alembic migration on API startup. Resume PDFs and database data are kept in named volumes.

### Optional integrations

- **Google OAuth**: create a Google OAuth web client, set the same client ID as `GOOGLE_CLIENT_ID` in the backend and `VITE_GOOGLE_CLIENT_ID` in `frontend/.env` (for local Vite development) or rebuild the frontend with its environment configured. Add your local and production app origins to Google OAuth settings.
- **AI suggestions**: set `OPENAI_API_KEY` and optionally `OPENAI_MODEL`. Resume and job-description text is sent to that configured API for suggestion generation. With no key, local rule-based suggestions are used.
- **Reminder email**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM`. Celery Beat checks for due reminders every minute. Without SMTP configuration, no email is sent.

For local development without Docker, start the API and frontend in separate PowerShell terminals. From `backend`, the API can use SQLite and the default `uploads` directory:

```powershell
cd backend
$env:JWT_SECRET = python -c "import secrets; print(secrets.token_urlsafe(32))"
$env:DATABASE_URL = "sqlite:///./jobtrackr.db"
$env:FRONTEND_ORIGIN = "http://localhost:5173"
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

In another terminal, start the frontend:

```powershell
cd frontend
$env:VITE_API_URL = "http://localhost:8000"
npm run dev -- --host 127.0.0.1 --port 5173
```

Open [http://localhost:5173](http://localhost:5173). For frontend-only development, set `VITE_API_URL` to the API origin. For backend-only development, install `backend/requirements.txt` and set `JWT_SECRET` before starting Uvicorn. The SQLite database and uploaded files are local development data; use strong, persistent secrets and a production database for deployment.

## Product features

- Email/password signup and login, JWT bearer sessions, and optional verified Google ID-token sign-in.
- User-scoped application CRUD and a six-stage board: Wishlist, Applied, OA, Interview, Offer, and Rejected. Drag cards to change stages.
- PDF resume uploads with size/type checks and text extraction. Scanned/image-only PDFs are rejected with an actionable error.
- Resume scoring using a weighted 40% keyword overlap and 60% TF-IDF cosine similarity. Improvement ideas come from the configured LLM or the transparent local fallback.
- Follow-up and interview reminders, checked and sent by Celery when SMTP is configured.
- Dashboard totals, weekly application activity, response rate, and pipeline distribution.
- `/score` is rate-limited to 10 requests/minute per client IP.

## API

Interactive request/response schemas and try-it-out are available in Swagger at `/docs`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/signup` | Create email/password account |
| POST | `/auth/login` | Sign in and receive JWT |
| POST | `/auth/google` | Verify Google credential and receive JWT |
| GET | `/auth/me` | Current authenticated user |
| GET, POST | `/applications` | List or create applications |
| PATCH, DELETE | `/applications/{id}` | Update or remove an owned application |
| GET | `/resumes` | List uploaded resumes |
| POST | `/resumes/upload` | Upload and parse a PDF resume |
| POST | `/score` | Score a resume against a job description |
| POST | `/reminders` | Create an owned application's reminder |
| GET | `/analytics/summary` | Dashboard analytics |

Protected API calls require `Authorization: Bearer <access_token>`. The scoring request expects `resume_id` and `job_description` (80–30,000 characters), and may include `application_id`.

## Tests and checks

```powershell
cd backend
pip install -r requirements.txt
pytest --cov=app --cov-report=term-missing --cov-fail-under=80

cd ..\frontend
npm ci
npm run lint
npm run build
```

GitHub Actions runs Python lint, frontend type checking, pytest coverage, and Docker builds on pushes and pull requests. The deploy job is intentionally a gated placeholder: configure AWS OIDC, ECR, and ECS details before adding a deployment strategy. `infra/` currently provisions a VPC, subnets, security groups, and encrypted private RDS PostgreSQL; it does not deploy the application compute tier.

## AWS infrastructure

Copy `infra/terraform.tfvars.example` to a local `.tfvars` file and supply database credentials from a secret manager or CI secret store; never commit live values. Review and restrict `allowed_http_cidrs` before applying. Run `terraform init`, `terraform plan`, and `terraform apply` from `infra/`. The example provisions billable AWS resources; review costs and teardown/retention implications before use.

## Screenshots and demo

No hosted deployment or demo recording is bundled with this source. To capture screenshots, run the app with representative test data and save the Overview, Applications, and Resume score views in `docs/screenshots/`. A public deployment and demo video require an AWS account, OAuth/LLM/mail configuration where applicable, and a recording destination.
