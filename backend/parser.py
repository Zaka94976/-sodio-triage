"""
Enquiry File Parser
===================
Splits a raw .txt file into individual enquiry text blocks.

Handles two formats:
1. Real format: blocks separated by lines of 80 dashes (--- ... ---)
2. Legacy numbered format: blocks starting with "--- Enquiry N ---"
3. Fallback: split on two or more consecutive blank lines

Rule: parse what's there — don't reformat to suit the parser.
"""

import re

# 80-char dash line (the real sample file format)
_DASH_LINE_RE = re.compile(r"^-{10,}\s*$", re.MULTILINE)

# Numbered header format (--- Enquiry N ---)
_NUMBERED_RE = re.compile(r"^---\s*Enquiry\s+\d+\s*---\s*$", re.MULTILINE | re.IGNORECASE)


def split_enquiries(raw_text: str) -> list[str]:
    """
    Split raw file content into individual enquiry strings.

    Tries formats in order:
      1. Long dash-line separator (real sample file)
      2. Numbered '--- Enquiry N ---' headers
      3. Double blank lines

    Empty / whitespace-only / header-only blocks are dropped.
    """
    # Try long dash-line separator first
    if _DASH_LINE_RE.search(raw_text):
        parts = _DASH_LINE_RE.split(raw_text)
        blocks = []
        for p in parts:
            stripped = p.strip()
            # Drop the file header (the intro paragraph before the first real entry)
            if stripped and not stripped.startswith("SAMPLE ENQUIRIES"):
                blocks.append(stripped)
        return blocks

    # Try numbered header format
    if _NUMBERED_RE.search(raw_text):
        parts = _NUMBERED_RE.split(raw_text)
        return [p.strip() for p in parts if p.strip()]

    # Fallback: split on two or more consecutive blank lines
    parts = re.split(r"\n{2,}", raw_text)
    return [p.strip() for p in parts if p.strip()]
