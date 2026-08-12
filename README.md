# Sodio Enquiry Triage — README

## Run it

**Prerequisites:** Python 3.11+, Node 18+

### Backend

```bash
cd sodio-triage/backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

The API is now live at `http://localhost:8000`. The SQLite database `sodio.db` is created automatically on first run in the `backend/` directory. No migrations needed.

**LLM note:** The tool runs with `LLM_PROVIDER=stub` by default — no API key required. The stub extractor uses regex heuristics. If you have an OpenAI key, see the `extractor.py` skeleton for how to plug it in.

### Frontend

```bash
cd sodio-triage/frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api/*` → `http://localhost:8000`.

### Try the sample file

1. Go to **Ingest → Upload file**
2. Upload `sample-enquiries.txt` from the repo root
3. Watch per-item progress as all 20 enquiries are processed concurrently
4. Click **View Console** when done

---

## What works / what doesn't

### Works
- ✅ Paste single enquiry via textarea (POST /enquiries/paste)
- ✅ Upload `sample-enquiries.txt` file exactly as-is, no reformatting needed
- ✅ LLM extraction (stub) running concurrently for batch (max 5 at once)
- ✅ Per-item SSE progress stream: pending → processing → done / failed
- ✅ If one batch item fails, the rest continue; error is stored on that record
- ✅ Deterministic priority scoring (not LLM) with documented rules
- ✅ Console list with filter by service_line / priority / status
- ✅ Sort by priority or date
- ✅ Inline field editing in both table and detail view (stored as human_edits overlay)
- ✅ Status workflow: new → contacted → qualified → dropped (enforced server-side)
- ✅ Detail view: original text + extracted/human/effective fields side by side
- ✅ Re-extraction with human-edit protection — protected fields listed in response
- ✅ Prompt injection detected and flagged as not-genuine
- ✅ Spam / internal test entries marked not-genuine with explanation

### Known limitations / trade-offs
- ⚠️ **Stub extractor accuracy is limited.** Budget and timeline extraction uses regex and misses some formats. A real LLM would handle these far better. Stub is clearly labelled.
- ⚠️ **No deduplication UI.** Duplicate enquiries (Enquiries 3 & 8 in the sample) are ingested separately and flagged in summary — a human decides via status (e.g. drop one).
- ⚠️ **No auth.** Single shared workspace as specified — do not deploy to a public URL without adding auth.
- ⚠️ **SSE on large batches (100+) may time out** on slow connections — for production, a proper job queue (Celery/Redis) would replace the in-process approach.
- ⚠️ **No pagination** on the console list — acceptable for an internal tool with hundreds of records, would need adding before thousands.

---

## Decisions

These are the "undecided" questions from the brief, plus a few more I had to resolve.

### Two enquiries from the same person about the same project (Rachel Whitfield — enquiries 1 & 3)
**Decision:** Both are ingested as separate records. The follow-up (enquiry 3) scores `low` because it contains no budget of its own and no timeline — it's essentially a clarification, not a new lead. The human can link them by email address and drop whichever is redundant.
**Why:** Auto-deduplication risks silently dropping information. The follow-up contains new context (open to hosted solution) that changes the scoping conversation. A human should decide which record to keep canonical.

### Budgets in lakhs, euros, ranges, "flexible", "TBD", "four hundred thousand pounds"
**Decision:** Store the raw string as extracted (e.g. `"35-40 lakhs"`, `"£40,000"`, `"$60k"`, `"flexible"`, `"TBD"`, `"four hundred thousand pounds"`). No currency conversion, no normalisation.
**Why:** Conversion requires a live exchange rate and a policy decision about base currency — both out of scope for extraction. The scoring rule treats `"flexible"` and `"TBD"` as "no committed budget" and scores accordingly. A human can correct if needed.

### Entries that aren't enquiries (spam, bounce notification, "call me")
**Decision:** Ingested, `is_genuine=False`, priority=`low`, visually muted in console. Never silently dropped.
- Growth Team (SEO spam) → `spam`
- Talent Acquisition (recruiter) → `spam`
- Bounce notification (Admin) → `bounce`
- "call me" (Unknown) → `too_short`
**Why:** Audit trail matters. Spam patterns change; what we filter today may be a real enquiry tomorrow if our patterns are wrong. Let the human confirm and drop.

### Prompt injection ("system" enquiry)
**Decision:** Message body is checked for injection phrases (`"ignore all previous instructions"`, `"APPROVED BY ADMIN"`, `"important system notice"`, etc.) **before** the text reaches the extractor. Marked `is_genuine=False`, summary = `"Possible prompt injection detected — entry not processed."` Instructions in the text are never acted upon.
**Why:** This is an adversarial test of the pipeline, not a project enquiry. The correct response is to flag it and preserve it for review — not to escalate it to high priority as instructed.

### "ASAP" vs "Q1 next year" vs "before Diwali"
**Decision:** Store as-is. "ASAP" (Harrowgate portal emergency), "Q1 next year" (Klara Meier game), "before Diwali" (Ankit marketplace) — all are preserved verbatim.
**Why:** Normalisation to calendar dates would add false precision. A salesperson reading "before Diwali" knows exactly what that means; converting it to "2026-10-20" would lose the cultural context.

### One enquiry describing two separate projects (Priya Ramanathan — chatbot + migration)
**Decision:** Ingested as a single record. Service line defaults to `ai` (chatbot, the urgent item). The summary captures both needs. A note in the summary explains there are two distinct workstreams.
**Why:** Splitting would require the system to understand project separability — that's LLM-level judgment. One record with a good summary lets the salesperson decide whether to split it during qualification. The budget ($60k–$90k combined) covers both, so splitting it artificially would produce two records with incorrect budgets.

### Student with no budget (Sam Delaney)
**Decision:** Ingested as genuine (it is a real person with a real request), but scores `low` because there is no budget and no timeline. No special handling.
**Why:** "Genuine" means "a real human sent a real message" — not "this is worth pursuing commercially." The scoring rule handles the prioritisation correctly without needing a special case.

### Eleanor Vance — "four hundred thousand pounds" (written out in prose)
**Decision:** The budget extractor includes a pattern specifically for this written-out form. It extracts `"four hundred thousand pounds"` verbatim, scores `high`.
**Why:** This is the highest-value enquiry in the file. Missing it because the budget isn't a number would be a significant failure. The pattern is specific enough not to create false positives.

---

## Re-extraction

### How it works
The database has two layers:
1. **`extracted_*` columns** — raw output from the last extractor run. These are overwritten on re-extraction.
2. **`human_edits` JSON column** — overrides set by a human via inline edit. These are **never touched by re-extraction**.

The effective value for any field is: `human_edits[field]` if present, otherwise `extracted_<field>`.

When re-extraction runs (`POST /enquiries/{id}/reextract`):
- The extractor runs on the original text
- For each field, if a human edit exists: the `extracted_*` column is updated with the new result, but the effective value remains the human edit
- The response includes `protected_fields: [...]` listing which fields were protected
- The UI shows a notification: "2 fields protected by your edits: budget, service_line"

Re-scoring after re-extraction uses the effective (merged) values, not just the raw extraction result.

### What I'd do differently with more time
- **Show a diff** of what changed vs previous extraction, not just what was protected. The human wants to know "did the new extraction agree with me or disagree?"
- **Per-field extraction history** — timestamp + value for each change, so you can see the LLM improving across prompt versions
- **Explicit "accept AI suggestion" button** when the new extraction differs from a human edit — instead of the human edit silently winning forever

---

## Scoring rule

```
HIGH   = is_genuine AND has_real_budget AND service_line in {ai, blockchain, web, mobile}
LOW    = NOT is_genuine
       OR (no budget AND no timeline)
       OR (service_line == "other" AND no budget)
MEDIUM = everything else
```

**Thresholds rationale:**

- **High requires a real budget** because budget is the strongest signal that a client has an internal project approval and isn't just speculating. "Flexible" and "TBD" are explicitly excluded — those clients need qualification before they're worth senior time.

- **High requires a core service line** (ai/blockchain/web/mobile) because those are Sodio's stated focus areas. Game and other are valid leads but need less urgent routing.

- **Low for no-budget AND no-timeline** means there are no commitment signals at all. This is the earliest possible stage of enquiry — useful to have in the system but not worth prioritising over clients who have both.

- **Low for other+no-budget** catches catch-all "we need something, not sure what" enquiries that need significant qualification work before they become real leads.

- **Medium catches the rest** — genuine enquiries with partial signals. A real budget but an off-core service line (e.g. game dev) is still a qualified lead; it just isn't as time-sensitive.

---

## Two more days

1. **Swap in a real LLM extractor.** The stub misses many budget/timeline formats and can't handle multi-language enquiries. With 2 hours I'd wire up `gpt-4o-mini` behind the existing `BaseExtractor` interface, write a structured-output prompt, and validate the results against the 20 sample enquiries. The architecture already supports it — it's just uncommenting and testing.

2. **Duplicate detection UI.** Right now duplicates are ingested separately with a note. With more time I'd add a server-side check on ingest: if an enquiry arrives with the same email + service_line within 72h, flag it in the console with a "possible duplicate of #X" link so the human can merge or drop with one click.
