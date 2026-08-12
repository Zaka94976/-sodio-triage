from __future__ import annotations
from datetime import datetime
from typing import Any
from pydantic import BaseModel


# ---------------------------------------------------------------------------
# Ingest
# ---------------------------------------------------------------------------

class PasteIn(BaseModel):
    text: str


# ---------------------------------------------------------------------------
# Enquiry output (returned from API)
# ---------------------------------------------------------------------------

class EnquiryOut(BaseModel):
    id: str
    created_at: datetime
    source: str
    filename: str | None
    status: str
    priority: str | None

    # Extracted (raw LLM / stub values)
    extracted_company: str | None
    extracted_contact_name: str | None
    extracted_contact_email: str | None
    extracted_service_line: str | None
    extracted_budget: str | None
    extracted_timeline: str | None
    extracted_summary: str | None
    extracted_is_genuine: bool | None

    # Human edits overlay (dict of field → overridden value)
    human_edits: dict[str, Any]

    # Effective values (human_edits[field] ?? extracted_field)
    effective_company: str | None
    effective_contact_name: str | None
    effective_contact_email: str | None
    effective_service_line: str | None
    effective_budget: str | None
    effective_timeline: str | None
    effective_summary: str | None
    effective_is_genuine: bool | None

    extraction_count: int
    last_extracted_at: datetime | None
    extraction_error: str | None

    # Present only after re-extraction — lists fields that were protected
    protected_fields: list[str] | None = None

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Patch (inline edit)
# ---------------------------------------------------------------------------

class PatchIn(BaseModel):
    company: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    service_line: str | None = None
    budget: str | None = None
    timeline: str | None = None
    summary: str | None = None
    is_genuine: bool | None = None
    status: str | None = None


# ---------------------------------------------------------------------------
# Batch progress (SSE payload)
# ---------------------------------------------------------------------------

class BatchItem(BaseModel):
    index: int
    total: int
    enquiry_id: str | None = None
    status: str               # pending | processing | done | failed
    error: str | None = None
