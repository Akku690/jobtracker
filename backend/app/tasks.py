import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage

from celery import Celery
from sqlalchemy.orm import joinedload

from app.config import settings
from app.database import SessionLocal
from app.models import Application, Reminder

celery_app = Celery("jobtrackr", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.beat_schedule = {
    "send-due-reminders-every-minute": {
        "task": "app.tasks.send_due_reminders",
        "schedule": 60.0,
    }
}


@celery_app.task(name="app.tasks.send_due_reminders")
def send_due_reminders() -> int:
    if not settings.smtp_host:
        return 0
    with SessionLocal() as db:
        reminders = (
            db.query(Reminder)
            .options(joinedload(Reminder.application).joinedload(Application.user))
            .filter(Reminder.sent.is_(False), Reminder.remind_at <= datetime.now(timezone.utc))
            .all()
        )
        sent = 0
        for reminder in reminders:
            application = reminder.application
            message = EmailMessage()
            message["Subject"] = f"JobTrackr {reminder.kind.lower()} reminder: {application.role} at {application.company}"
            message["From"] = settings.smtp_from
            message["To"] = application.user.email
            message.set_content(
                f"Reminder: follow up about your {application.role} application at {application.company}."
            )
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port) as smtp:
                smtp.starttls()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
            reminder.sent = True
            sent += 1
        db.commit()
        return sent
