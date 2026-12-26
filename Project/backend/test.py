from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from sqlalchemy import text

from backend.database import DATABASE_IN_USE, engine


def main() -> None:
    with engine.connect() as connection:
        value = connection.execute(text("SELECT 1")).scalar()
    print(f"Database backend: {DATABASE_IN_USE}; SELECT 1 -> {value}")


if __name__ == "__main__":
    main()
