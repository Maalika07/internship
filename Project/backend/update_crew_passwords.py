from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.database import SessionLocal
from backend.models import CrewUser
from backend.services.phase_8_auth import AuthManager, CrewKeyManager, normalize_department


def main() -> None:
    passwords = CrewKeyManager.load_keys()
    updated = 0
    skipped: list[str] = []

    with SessionLocal() as db:
        for crew in db.query(CrewUser).all():
            secret = passwords.get(normalize_department(crew.department or ""))
            if not secret:
                skipped.append(crew.employee_id)
                continue
            crew.password_hash = AuthManager.get_password_hash(secret)
            updated += 1
        db.commit()

    print(f"Updated {updated} crew passwords to their department secret keys.")
    if skipped:
        print(f"Skipped {len(skipped)} crew members without a department key: {', '.join(skipped[:10])}")


if __name__ == "__main__":
    main()
