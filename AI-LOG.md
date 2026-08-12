# AI-LOG.md

## Tools used

- **Bob (Claude Sonnet)** — primary coding assistant throughout. Used for all code generation, architecture decisions, and debugging.
- **Claude (direct)** — used to review the scoring rule logic and stress-test edge cases.

---

## How I used AI assistance

The AI generated most of the boilerplate (FastAPI route signatures, SQLAlchemy model columns, React component structure). My role was:

1. **Architecture decisions** — the `human_edits` overlay design for requirement 5 was my decision; I asked the model to implement it, not to design it
2. **Catching errors** — see concrete examples below
3. **Edge case thinking** — the undecided list was worked through manually, with the AI implementing the decisions I made

---

## Concrete moment 1: SSE stream consumed before being yielded

**What happened:** The model's first implementation of `POST /enquiries/upload` collected all batch results into a list with `asyncio.gather`, then tried to stream them after the fact. This would have sent all events in one burst after all 20 items finished — defeating the entire purpose of per-item progress.

**What I noticed:** Reading the generated code, the `asyncio.gather` completed before the `StreamingResponse` generator even started. The user would have seen a spinner for the entire duration, then all 20 items flip to "done" simultaneously.

**What I did:** Rewrote the streaming logic using an `asyncio.Queue` as a message bus. Each worker task puts progress events onto the queue as it runs; the SSE generator drains the queue in real time. This gives genuine per-item progress as items complete.

---

## Concrete moment 2: Re-extraction silently overwrote human edits

**What happened:** The model's first version of the `/reextract` endpoint simply called the extractor, then did `setattr(eq, col, new_val)` for all fields unconditionally. It did not check `human_edits` at all.

**What I noticed:** This was exactly the failure mode called out in requirement 5: "Re-running must not silently destroy human corrections." The model implemented the endpoint but ignored the constraint it had been given.

**What I did:** I caught this by reading the generated code against the requirement before running it. I rewrote the merge loop to check `if field in human_edits: protected.append(field)` and only call `setattr` for fields _not_ in `human_edits`. I also added the `protected_fields` field to the response schema so the frontend can show the user which corrections were preserved.

---

## Concrete moment 3: Budget regex matched "From:" lines

**What happened:** An early version of `_extract_budget` in the stub extractor matched the string "From: James Whitfield" as a budget because the regex `\b(?:budget|cost|...)` was too broad and accidentally matched fragments of other patterns through backtracking.

**What I noticed:** Testing the extractor in isolation on Enquiry 1, the returned budget was a corrupted string from the "From:" header.

**What I did:** Narrowed the regex anchors, added a test for each of the 20 enquiry blocks manually, and ordered the budget patterns from most-specific to least-specific so the most reliable match wins first.

---

## General notes

The AI is fast and reliable for structural code (route definitions, schema declarations, CSS layout) but requires active supervision on logic that crosses requirements (streaming + concurrency, re-extraction + human edits). In both concrete failures above, the model produced syntactically correct code that would have passed a quick visual scan — catching them required reading the code against the spec, not just reading the code.
