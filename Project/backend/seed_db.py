from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.database import Base, SessionLocal, engine
from backend.models import AdminUser, CrewUser
from backend.services.phase_8_auth import AuthManager


def seed_database() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        if not db.query(CrewUser).filter(CrewUser.employee_id == "EMP1001").first():
            print("Seeding demo crew account EMP1001 ...")
            db.add(
                CrewUser(
                    employee_id="EMP1001",
                    name="John Doe",
                    department="Flight Operations",
                    role="Supervisor",
                    email="john@airport.com",
                    password_hash=AuthManager.get_password_hash("password123"),
                    permissions='["view_flights", "manage_turnaround"]',
                )
            )

        if not db.query(AdminUser).filter(AdminUser.admin_id == "ADMIN1").first():
            print("Seeding demo admin account ADMIN1 ...")
            db.add(
                AdminUser(
                    admin_id="ADMIN1",
                    name="Super Admin",
                    password_hash=AuthManager.get_password_hash("admin123"),
                )
            )

        db.commit()
    print("Database seeded successfully.")


if __name__ == "__main__":
    seed_database()
