# SELF-REVIEW.md

Three things I'd flag if a senior engineer handed me this code for review:

---

**1. The SSE batch endpoint holds a database session open for the full stream duration.**

`POST /enquiries/upload` depends on `Depends(get_db)` which ties a single `SessionLocal` to the request lifetime. The stream can take 10–30 seconds for 20 items. Each concurrent worker task opens its own `SessionLocal` correctly, but the outer request session sits idle and open for the entire duration. Under load with SQLite's write lock this will cause contention. Fix: don't use `Depends(get_db)` on the upload endpoint at all — open and close sessions only inside each worker task.

---

**2. The scoring rule is re-run in two different places with slightly different logic.**

`compute_priority` in `scorer.py` is the canonical implementation. But in `main.py`, both `PATCH /enquiries/{id}` and `POST /enquiries/{id}/reextract` manually construct an `ExtractionResult` to feed into it, picking fields from `human_edits` with slightly different fallback expressions. If the priority logic or the field list changes, this duplication will drift. Fix: extract a `get_effective_result(enquiry) -> ExtractionResult` helper used by both endpoints.

---

**3. The stub extractor's regex patterns are tested only manually against the sample file.**

There are no unit tests for `extractor.py` or `scorer.py`. The budget and timeline regexes are brittle — a slightly different format (e.g. "budget of approx. 1.5 lakh") will silently return `None`. For a production system this would need a test suite covering every format in the sample file plus adversarial inputs, so that prompt changes or regex improvements don't silently regress. Fix: add `tests/test_extractor.py` with one test case per enquiry block verifying at minimum that `is_genuine` and `service_line` are correct.
