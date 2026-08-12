import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Text, Boolean, Integer, DateTime, JSON
from sqlalchemy.orm import Mapped, mapped_column
from database import Base


def _now():
    return datetime.now(timezone.utc)


class Enquiry(Base):
    __tablename__ = "enquiries"

    # Identity
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    # Raw input
    original_text: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(String(20), default="paste")   # "paste" | "upload"
    filename: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Workflow
    status: Mapped[str] = mapped_column(String(20), default="new")     # new|contacted|qualified|dropped
    priority: Mapped[str | None] = mapped_column(String(10), nullable=True)  # high|medium|low

    # Extracted fields (raw LLM / stub output — may be None if not yet extracted)
    extracted_company: Mapped[str | None] = mapped_column(String(255), nullable=True)
    extracted_contact_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    extracted_contact_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    extracted_service_line: Mapped[str | None] = mapped_column(String(20), nullable=True)  # ai|blockchain|web|mobile|game|other
    extracted_budget: Mapped[str | None] = mapped_column(String(255), nullable=True)
    extracted_timeline: Mapped[str | None] = mapped_column(String(255), nullable=True)
    extracted_summary: Mapped[str | None] = mapped_column(String(500), nullable=True)
    extracted_is_genuine: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    # Human edits overlay:
    # Keys are field names (company, contact_name, contact_email, service_line, budget, timeline, summary, is_genuine).
    # Effective value = human_edits[field] if present, else extracted_<field>.
    # This column is NEVER overwritten by re-extraction — only by explicit human edits.
    human_edits: Mapped[dict] = mapped_column(JSON, default=dict)

    # Re-extraction tracking
    extraction_count: Mapped[int] = mapped_column(Integer, default=0)
    last_extracted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Extraction error (if last extraction failed)
    extraction_error: Mapped[str | None] = mapped_column(String(500), nullable=True)

    def effective(self, field: str):
        """Return human-edited value if present, else the extracted value."""
        if field in (self.human_edits or {}):
            return self.human_edits[field]
        return getattr(self, f"extracted_{field}", None)
