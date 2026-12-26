from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.database import Base, SessionLocal, engine
from backend.models import CrewUser
from backend.services.phase_8_auth import AuthManager, CrewKeyManager, normalize_department

DEPARTMENTS = [
    "Flight Operations",
    "Ground Handling",
    "Ramp Operations",
    "Baggage Services",
    "Terminal Operations",
    "Security",
    "Cargo Operations",
    "Fuel Management",
    "Aircraft Maintenance",
]


def _department_passwords() -> dict[str, str]:
    return CrewKeyManager.load_keys()


def generate_crew_data() -> list[dict]:
    passwords = _department_passwords()
    crew: list[dict] = []
    counter = 2000
    for department in DEPARTMENTS:
        password = passwords.get(normalize_department(department), f"pass{counter}")
        for index in range(1, 11):
            employee_id = f"EMP{counter}"
            crew.append(
                {
                    "employee_id": employee_id,
                    "name": f"{department.split()[0]} Staff {index}",
                    "department": department,
                    "role": "Staff" if index > 2 else "Supervisor",
                    "email": f"{employee_id.lower()}@airport.com",
                    "password": password,
                }
            )
            counter += 1
    return crew


def write_directory(crew: list[dict]) -> Path:
    path = PROJECT_ROOT / "crew_directory.txt"
    with path.open("w", encoding="utf-8") as handle:
        handle.write("AOCC CREW DIRECTORY\n")
        handle.write("=" * 80 + "\n")
        handle.write(f"{'CREW ID':<10} | {'NAME':<24} | {'DEPARTMENT':<24}\n")
        handle.write("=" * 80 + "\n")
        for member in crew:
            handle.write(
                f"{member['employee_id']:<10} | {member['name']:<24} | {member['department']:<24}\n"
            )
        handle.write("\nPasswords are the department secret keys in backend/data/crew_secret_keys.txt.\n")
    return path


def main() -> None:
    Base.metadata.create_all(bind=engine)
    crew = generate_crew_data()

    with SessionLocal() as db:
        for member in crew:
            existing = (
                db.query(CrewUser)
                .filter(CrewUser.employee_id == member["employee_id"])
                .first()
            )
            if existing:
                existing.department = member["department"]
                existing.email = member["email"]
                existing.password_hash = AuthManager.get_password_hash(member["password"])
                continue
            db.add(
                CrewUser(
                    employee_id=member["employee_id"],
                    name=member["name"],
                    department=member["department"],
                    role=member["role"],
                    email=member["email"],
                    password_hash=AuthManager.get_password_hash(member["password"]),
                    permissions="[]",
                )
            )
        db.commit()

    path = write_directory(crew)
    print(f"Populated {len(crew)} crew accounts and wrote {path.name}.")
    print("Crew passwords match their department secret keys.")


if __name__ == "__main__":
    main()
