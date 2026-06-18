import os
import sys

# Add the parent directory to the path so we can import Project.backend
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')))

from Project.backend.database import engine, Base, SessionLocal
from Project.backend.models import CrewUser
from Project.backend.services.phase_8_auth import AuthManager

SECRET_KEYS = {
  "Flight Operations": "FLT-GOLF-1173",
  "Ground Handling": "GH-ALPHA-7291", 
  "Ramp Operations": "RAMP-BRAVO-4453", 
  "Baggage Services": "BAG-CHARLIE-8817", 
  "Terminal Operations": "TERM-FOXTROT-6628", 
  "Security Operations": "SEC-INDIA-2245", 
  "Cargo Operations": "CARGO-HOTEL-9901", 
  "Fuel Operations": "FUEL-DELTA-3362", 
  "Aircraft Maintenance": "MX-ECHO-5594"
}

def main():
    db = SessionLocal()
    
    crew_members = db.query(CrewUser).all()
    
    # Write to crew_directory.txt
    txt_path = os.path.join(os.path.dirname(__file__), '..', '..', 'crew_directory.txt')
    with open(txt_path, 'w') as f:
        f.write("AOCC CREW DIRECTORY\n")
        f.write("="*80 + "\n")
        f.write(f"{'CREW ID':<10} | {'NAME':<20} | {'DEPARTMENT':<25} | {'PASSWORD':<20}\n")
        f.write("="*80 + "\n")
        
        for crew in crew_members:
            if crew.department in SECRET_KEYS:
                new_pass = SECRET_KEYS[crew.department]
                crew.password_hash = AuthManager.get_password_hash(new_pass)
                f.write(f"{crew.employee_id:<10} | {crew.name:<20} | {crew.department:<25} | {new_pass:<20}\n")
    
    db.commit()
    db.close()
    print("Successfully updated all crew passwords to their respective department secret keys.")
    print("Re-generated crew_directory.txt with the new passwords.")

if __name__ == "__main__":
    main()
