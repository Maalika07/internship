"""Console encoding helpers.

Windows consoles frequently default to cp1252, which raises
``UnicodeEncodeError`` when a log line contains emoji or other non-ASCII
characters.  Reconfiguring the standard streams to UTF-8 with replacement
semantics keeps logging reliable on every platform.
"""

from __future__ import annotations

import sys


def configure_utf8() -> None:
    """Best-effort UTF-8 configuration of stdout/stderr (idempotent)."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except (ValueError, OSError):
            # Stream already closed or not a TextIOWrapper.
            continue
