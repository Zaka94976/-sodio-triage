"""
Sodio Enquiry Triage — FastAPI Backend
"""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from database import get_db, init_db
from models import Enquiry
from schemas import PasteIn, EnquiryOut, PatchIn, BatchItem
from extractor import get_extractor, ExtractionResult
from scorer import compute_priority
from parser import split_enquiries


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Sodio Triage API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _build_out(enquiry: Enquiry, protected_fields: list[str] | None = None) -> EnquiryOut:
    """Convert ORM model to response schema, computing effective field values."""
    edits = enquiry.human_edits or {}

    def eff(field: str):
        return edits[field] if field in edits else getattr(enquiry, f"extracted_{field}", None)

    return EnquiryOut(
        id=enquiry.id,
        created_at=enquiry.created_at,
        source=enquiry.source,
        filename=enquiry.filename,
        status=enquiry.status,
        priority=enquiry.priority,
        extracted_company=enquiry.extracted_company,
        extracted_contact_name=enquiry.extracted_contact_name,
        extracted_contact_email=enquiry.extracted_contact_email,
        extracted_service_line=enquiry.extracted_service_line,
        extracted_budget=enquiry.extracted_budget,
        extracted_timeline=enquiry.extracted_timeline,
        extracted_summary=enquiry.extracted_summary,
        extracted_is_genuine=enquiry.extracted_is_genuine,
        human_edits=edits,
        effective_company=eff("company"),
        effective_contact_name=eff("contact_name"),
        effective_contact_email=eff("contact_email"),
        effective_service_line=eff("service_line"),
        effective_budget=eff("budget"),
        effective_timeline=eff("timeline"),
        effective_summary=eff("summary"),
        effective_is_genuine=eff("is_genuine"),
        extraction_count=enquiry.extraction_count,
        last_extracted_at=enquiry.last_extracted_at,
        extraction_error=enquiry.extraction_error,
        protected_fields=protected_fields,
    )


async def _run_extraction(enquiry: Enquiry, db: Session) -> None:
    """Run extractor on enquiry.original_text and persist results."""
    extractor = get_extractor()
    try:
        result: ExtractionResult = await extractor.extract(enquiry.original_text)
    except Exception as exc:
        enquiry.extraction_error = str(exc)[:500]
        enquiry.priority = "low"
        db.commit()
        return

    enquiry.extracted_company      = result.company
    enquiry.extracted_contact_name = result.contact_name
    enquiry.extracted_contact_email = result.contact_email
    enquiry.extracted_service_line  = result.service_line
    enquiry.extracted_budget        = result.budget
    enquiry.extracted_timeline      = result.timeline
    enquiry.extracted_summary       = result.summary
    enquiry.extracted_is_genuine    = result.is_genuine
    enquiry.extraction_error        = None
    enquiry.extraction_count        = (enquiry.extraction_count or 0) + 1
    enquiry.last_extracted_at       = datetime.now(timezone.utc)
    enquiry.priority                = compute_priority(result)
    db.commit()


# ---------------------------------------------------------------------------
# POST /enquiries/paste — single enquiry via text
# ---------------------------------------------------------------------------

@app.post("/enquiries/paste", response_model=EnquiryOut)
async def paste_enquiry(body: PasteIn, db: Session = Depends(get_db)):
    if not body.text.strip():
        raise HTTPException(status_code=422, detail="text must not be empty")

    enquiry = Enquiry(
        original_text=body.text.strip(),
        source="paste",
        human_edits={},
    )
    db.add(enquiry)
    db.commit()
    db.refresh(enquiry)

    await _run_extraction(enquiry, db)
    db.refresh(enquiry)
    return _build_out(enquiry)


# ---------------------------------------------------------------------------
# POST /enquiries/upload — batch file upload with SSE progress
# ---------------------------------------------------------------------------

@app.post("/enquiries/upload")
async def upload_enquiries(file: UploadFile = File(...), db: Session = Depends(get_db)):
    raw_bytes = await file.read()
    raw_text = raw_bytes.decode("utf-8", errors="replace")
    blocks = split_enquiries(raw_text)

    if not blocks:
        raise HTTPException(status_code=422, detail="No enquiry blocks found in file")

    filename = file.filename or "upload.txt"
    total = len(blocks)

    # Pre-create all records immediately so they show in the console
    records: list[Enquiry] = []
    for block in blocks:
        eq = Enquiry(original_text=block, source="upload", filename=filename, human_edits={})
        db.add(eq)
        records.append(eq)
    db.commit()
    for eq in records:
        db.refresh(eq)

    async def event_stream():
        # Emit "pending" for all items first
        for i, eq in enumerate(records):
            item = BatchItem(index=i, total=total, enquiry_id=eq.id, status="pending")
            yield f"data: {item.model_dump_json()}\n\n"

        # Process with a concurrency limit of 5
        semaphore = asyncio.Semaphore(5)

        async def process_one(i: int, eq: Enquiry):
            async with semaphore:
                # Signal processing
                item = BatchItem(index=i, total=total, enquiry_id=eq.id, status="processing")
                yield_queue.put_nowait(f"data: {item.model_dump_json()}\n\n")

                # Need a fresh session per concurrent task (SQLite thread safety)
                from database import SessionLocal
                task_db = SessionLocal()
                try:
                    task_eq = task_db.get(Enquiry, eq.id)
                    await _run_extraction(task_eq, task_db)
                    item = BatchItem(index=i, total=total, enquiry_id=eq.id, status="done")
                    yield_queue.put_nowait(f"data: {item.model_dump_json()}\n\n")
                except Exception as exc:
                    item = BatchItem(index=i, total=total, enquiry_id=eq.id,
                                     status="failed", error=str(exc)[:200])
                    yield_queue.put_nowait(f"data: {item.model_dump_json()}\n\n")
                finally:
                    task_db.close()

        yield_queue: asyncio.Queue[str] = asyncio.Queue()
        tasks = [asyncio.create_task(process_one(i, eq)) for i, eq in enumerate(records)]

        # Drain queue as tasks complete
        done_count = 0
        while done_count < total:
            # Wait for next item in queue (with short timeout to check task states)
            try:
                msg = await asyncio.wait_for(yield_queue.get(), timeout=30.0)
                # Only count terminal messages (done/failed)
                parsed = json.loads(msg.split("data: ", 1)[1])
                if parsed["status"] in ("done", "failed"):
                    done_count += 1
                yield msg
            except asyncio.TimeoutError:
                break

        await asyncio.gather(*tasks, return_exceptions=True)

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ---------------------------------------------------------------------------
# GET /enquiries — list with filters + sort
# ---------------------------------------------------------------------------

@app.get("/enquiries", response_model=list[EnquiryOut])
def list_enquiries(
    service_line: str | None = Query(None),
    priority: str | None = Query(None),
    status: str | None = Query(None),
    sort_by: str = Query("created_at"),   # "priority" | "created_at"
    db: Session = Depends(get_db),
):
    q = db.query(Enquiry)

    if service_line:
        q = q.filter(Enquiry.extracted_service_line == service_line)
    if priority:
        q = q.filter(Enquiry.priority == priority)
    if status:
        q = q.filter(Enquiry.status == status)

    if sort_by == "priority":
        # high → medium → low → None
        from sqlalchemy import case
        order_expr = case(
            (Enquiry.priority == "high", 1),
            (Enquiry.priority == "medium", 2),
            (Enquiry.priority == "low", 3),
            else_=4,
        )
        q = q.order_by(order_expr, Enquiry.created_at.desc())
    else:
        q = q.order_by(Enquiry.created_at.desc())

    return [_build_out(eq) for eq in q.all()]


# ---------------------------------------------------------------------------
# GET /enquiries/{id} — detail
# ---------------------------------------------------------------------------

@app.get("/enquiries/{enquiry_id}", response_model=EnquiryOut)
def get_enquiry(enquiry_id: str, db: Session = Depends(get_db)):
    eq = db.get(Enquiry, enquiry_id)
    if eq is None:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    return _build_out(eq)


# ---------------------------------------------------------------------------
# PATCH /enquiries/{id} — inline edit fields + status transition
# ---------------------------------------------------------------------------

_VALID_STATUS_TRANSITIONS = {
    "new":       {"contacted", "dropped"},
    "contacted": {"qualified", "dropped"},
    "qualified": {"dropped"},
    "dropped":   set(),
}

_EDITABLE_FIELDS = {
    "company", "contact_name", "contact_email",
    "service_line", "budget", "timeline", "summary", "is_genuine",
}


@app.patch("/enquiries/{enquiry_id}", response_model=EnquiryOut)
def patch_enquiry(enquiry_id: str, body: PatchIn, db: Session = Depends(get_db)):
    eq = db.get(Enquiry, enquiry_id)
    if eq is None:
        raise HTTPException(status_code=404, detail="Enquiry not found")

    edits = dict(eq.human_edits or {})
    recalc_priority = False

    # Handle field edits — stored in human_edits overlay
    for field in _EDITABLE_FIELDS:
        val = getattr(body, field, None)
        if val is not None:
            edits[field] = val
            if field in ("service_line", "budget", "is_genuine"):
                recalc_priority = True

    eq.human_edits = edits

    # Handle status transition
    if body.status is not None:
        allowed = _VALID_STATUS_TRANSITIONS.get(eq.status, set())
        if body.status not in allowed and body.status != eq.status:
            raise HTTPException(
                status_code=422,
                detail=f"Invalid status transition: {eq.status!r} → {body.status!r}. "
                       f"Allowed: {sorted(allowed) or 'none'}",
            )
        eq.status = body.status

    # Re-score if relevant fields changed
    if recalc_priority:
        from extractor import ExtractionResult
        effective_result = ExtractionResult(
            service_line=edits.get("service_line") or eq.extracted_service_line or "other",
            budget=edits.get("budget") or eq.extracted_budget,
            timeline=edits.get("timeline") or eq.extracted_timeline,
            is_genuine=edits.get("is_genuine") if "is_genuine" in edits
                       else (eq.extracted_is_genuine if eq.extracted_is_genuine is not None else True),
        )
        eq.priority = compute_priority(effective_result)

    db.commit()
    db.refresh(eq)
    return _build_out(eq)


# ---------------------------------------------------------------------------
# POST /enquiries/{id}/reextract — re-run extraction, protect human edits
# ---------------------------------------------------------------------------

@app.post("/enquiries/{enquiry_id}/reextract", response_model=EnquiryOut)
async def reextract_enquiry(enquiry_id: str, db: Session = Depends(get_db)):
    eq = db.get(Enquiry, enquiry_id)
    if eq is None:
        raise HTTPException(status_code=404, detail="Enquiry not found")

    extractor = get_extractor()
    try:
        result: ExtractionResult = await extractor.extract(eq.original_text)
    except Exception as exc:
        eq.extraction_error = str(exc)[:500]
        db.commit()
        raise HTTPException(status_code=500, detail=f"Extraction failed: {exc}")

    human_edits = eq.human_edits or {}
    protected: list[str] = []

    # For each extractable field: only update extracted_* if NOT in human_edits
    field_map = {
        "company":       "extracted_company",
        "contact_name":  "extracted_contact_name",
        "contact_email": "extracted_contact_email",
        "service_line":  "extracted_service_line",
        "budget":        "extracted_budget",
        "timeline":      "extracted_timeline",
        "summary":       "extracted_summary",
        "is_genuine":    "extracted_is_genuine",
    }

    for field, col in field_map.items():
        new_val = getattr(result, field)
        if field in human_edits:
            protected.append(field)
        else:
            setattr(eq, col, new_val)

    # Re-score using effective (merged) values
    merged = ExtractionResult(
        service_line=human_edits.get("service_line") or eq.extracted_service_line or "other",
        budget=human_edits.get("budget") or eq.extracted_budget,
        timeline=human_edits.get("timeline") or eq.extracted_timeline,
        is_genuine=(human_edits.get("is_genuine") if "is_genuine" in human_edits
                    else (eq.extracted_is_genuine if eq.extracted_is_genuine is not None else True)),
    )
    eq.priority = compute_priority(merged)
    eq.extraction_count = (eq.extraction_count or 0) + 1
    eq.last_extracted_at = datetime.now(timezone.utc)
    eq.extraction_error = None

    db.commit()
    db.refresh(eq)
    return _build_out(eq, protected_fields=protected)
