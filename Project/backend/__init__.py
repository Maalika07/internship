"""UGOCC backend package.

Importing the package also makes stdout/stderr UTF-8 safe so that emoji or
non-ASCII log lines cannot crash the process on legacy Windows code pages.
"""

from backend.console import configure_utf8

configure_utf8()

__all__ = ["configure_utf8"]
