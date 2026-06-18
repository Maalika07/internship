import os
import sys

# Add the parent directory to the path so we can import Project.backend
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')))

from Project.backend.database import engine, Base, SessionLocal
from Project.backend.models import CrewUser, AdminUser
from Project.backend.services.phase_8_auth import AuthManager

def seed_database():
    # Ensure tables exist
    Base.metadata.create_all(bind=engine)
    
    db = SessionLocal()
    
    # Check if crew user exists
    crew = db.query(CrewUser).filter(CrewUser.employee_id == "EMP1001").first()
    if not crew:
        print("Seeding CrewUser...")
        password_hash = AuthManager.get_password_hash("password123")
        new_crew = CrewUser(
            employee_id="EMP1001",
            name="John Doe",
            department="Flight Operations",
            role="Supervisor",
            email="john@airport.com",
            password_hash=password_hash,
            permissions="[\"view_flights\", \"manage_turnaround\"]"
        )
        db.add(new_crew)
    
    # Check if admin user exists
    admin = db.query(AdminUser).filter(AdminUser.admin_id == "ADMIN1").first()
    if not admin:
        print("Seeding AdminUser...")
        password_hash = AuthManager.get_password_hash("admin123")
        new_admin = AdminUser(
            admin_id="ADMIN1",
            name="Super Admin",
            password_hash=password_hash
        )
        db.add(new_admin)
        
    db.commit()
    db.close()
    print("Database seeded successfully.")

if __name__ == "__main__":
    seed_database()
