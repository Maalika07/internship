import os
import sys

# Add the parent directory to the path so we can import Project.backend
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')))

from Project.backend.database import engine, Base, SessionLocal
from Project.backend.models import CrewUser
from Project.backend.services.phase_8_auth import AuthManager

DEPARTMENTS = [
  "Flight Operations", "Ground Handling", "Ramp Operations", 
  "Baggage Services", "Terminal Operations", "Security Operations", 
  "Cargo Operations", "Fuel Operations", "Aircraft Maintenance"
]

def generate_crew_data():
    crew_list = []
    emp_counter = 2000
    for dept in DEPARTMENTS:
        for i in range(1, 11):
            emp_id = f"EMP{emp_counter}"
            name = f"{dept.split()[0]} Staff {i}"
            email = f"{emp_id.lower()}@airport.com"
            password = f"pass{emp_counter}"
            
            crew_list.append({
                "employee_id": emp_id,
                "name": name,
                "department": dept,
                "role": "Staff" if i > 2 else "Supervisor",
                "email": email,
                "password_raw": password
            })
            emp_counter += 1
    return crew_list

def main():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    
    crew_data = generate_crew_data()
    
    # Write to crew_directory.txt
    txt_path = os.path.join(os.path.dirname(__file__), '..', '..', 'crew_directory.txt')
    with open(txt_path, 'w') as f:
        f.write("AOCC CREW DIRECTORY\n")
        f.write("="*80 + "\n")
        f.write(f"{'CREW ID':<10} | {'NAME':<20} | {'DEPARTMENT':<25} | {'PASSWORD':<15}\n")
        f.write("="*80 + "\n")
        
        for c in crew_data:
            f.write(f"{c['employee_id']:<10} | {c['name']:<20} | {c['department']:<25} | {c['password_raw']:<15}\n")
            
            # Add to database if not exists
            existing = db.query(CrewUser).filter(CrewUser.employee_id == c['employee_id']).first()
            if not existing:
                new_crew = CrewUser(
                    employee_id=c['employee_id'],
                    name=c['name'],
                    department=c['department'],
                    role=c['role'],
                    email=c['email'],
                    password_hash=AuthManager.get_password_hash(c['password_raw']),
                    permissions="[]"
                )
                db.add(new_crew)
                
    db.commit()
    db.close()
    print(f"Successfully generated crew_directory.txt with {len(crew_data)} crew members.")
    print("Database has been populated. Only these registered crew members can access the portal.")

if __name__ == "__main__":
    main()
