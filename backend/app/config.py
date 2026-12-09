from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "sqlite:///./jobtrackr.db"
    jwt_secret: str
    jwt_expire_minutes: int = 60 * 24 * 7
    google_client_id: str = ""
    frontend_origin: str = "http://localhost:5173"
    upload_dir: str = "uploads"
    max_upload_mb: int = 10
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = "JobTrackr <reminders@example.com>"
    redis_url: str = "redis://redis:6379/0"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


settings = Settings()
