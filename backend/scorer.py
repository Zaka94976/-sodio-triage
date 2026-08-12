"""
Priority Scoring Engine
=======================

Computes high / medium / low priority from extracted fields.
This is deterministic Python — the LLM is never asked for priority.

Rule design rationale
---------------------
HIGH: enquiry is genuine AND has a real budget AND is in a core Sodio service line.
  - Budget present means the client has an allocation, reducing risk of wasted sales effort.
  - Core lines (ai, blockchain, web, mobile) are Sodio's stated focus areas.
  - All three must be true: a genuine enquiry with no budget or wrong service line still
    needs qualification before it warrants senior attention.

LOW: any of the following make a lead not worth prioritising immediately:
  - Not genuine (spam, injection, test, too short) — don't queue these for a human.
  - No budget AND no timeline — signals very early-stage thinking with no commitment signal.
  - service_line=other with no budget — catch-all requests that need significant qualification.

MEDIUM: everything that is genuine but doesn't fully qualify for HIGH.
  - Has budget but service line is "game" or "other" (Sodio handles these but they're secondary).
  - Has timeline but no budget (at least there's a real project, just no number yet).
  - Has budget but is_genuine is ambiguous (shouldn't happen in practice but safe default).
"""

from __future__ import annotations
from typing import Literal
from extractor import ExtractionResult

Priority = Literal["high", "medium", "low"]

# Core service lines for Sodio (per their stated focus)
_CORE_SERVICE_LINES = {"ai", "blockchain", "web", "mobile"}

# Budget strings that indicate no real budget is available
_NO_BUDGET_VALUES = {None, "", "tbd", "flexible"}


def _has_real_budget(budget: str | None) -> bool:
    if budget is None:
        return False
    return budget.strip().lower() not in _NO_BUDGET_VALUES


def compute_priority(result: ExtractionResult) -> Priority:
    """
    Return 'high', 'medium', or 'low' based on extracted fields.
    See module docstring for full rationale.
    """
    # Not genuine → always low
    if not result.is_genuine:
        return "low"

    has_budget   = _has_real_budget(result.budget)
    has_timeline = bool(result.timeline and result.timeline.strip())
    is_core_line = result.service_line in _CORE_SERVICE_LINES

    # HIGH: genuine + real budget + core service line
    if has_budget and is_core_line:
        return "high"

    # LOW: no budget AND no timeline (no commitment signals at all)
    if not has_budget and not has_timeline:
        return "low"

    # LOW: other service line with no budget
    if result.service_line == "other" and not has_budget:
        return "low"

    # Everything else is MEDIUM
    return "medium"
