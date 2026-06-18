from sqlalchemy import Column, Integer, String, Boolean, DateTime
from Project.backend.database import Base
from datetime import datetime

class CrewUser(Base):
    __tablename__ = "crew_users"
    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(String(50), unique=True, index=True, nullable=False)
    name = Column(String(100), nullable=False)
    department = Column(String(50), nullable=False)
    role = Column(String(50), nullable=False)
    email = Column(String(100), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    permissions = Column(String(255), nullable=True) # JSON string representation

class AdminUser(Base):
    __tablename__ = "admin_users"
    id = Column(Integer, primary_key=True, index=True)
    admin_id = Column(String(50), unique=True, index=True, nullable=False)
    name = Column(String(100), nullable=False)
    password_hash = Column(String(255), nullable=False)

class Flight(Base):
    __tablename__ = "flights_op"
    id = Column(Integer, primary_key=True, index=True)
    flight_no = Column(String(20), unique=True, index=True)
    airline = Column(String(50))
    status = Column(String(50))
    gate = Column(String(20))
    terminal = Column(String(10))
    arrival = Column(String(20))
    departure = Column(String(20))

class Gate(Base):
    __tablename__ = "gates"
    id = Column(Integer, primary_key=True, index=True)
    gate_id = Column(String(20), unique=True, index=True)
    status = Column(String(50))
    flight = Column(String(20))
    aircraft = Column(String(50))

class Baggage(Base):
    __tablename__ = "baggages"
    id = Column(Integer, primary_key=True, index=True)
    bag_id = Column(String(50), unique=True, index=True)
    flight = Column(String(20))
    status = Column(String(50))
    belt = Column(String(20))

class Turnaround(Base):
    __tablename__ = "turnarounds"
    id = Column(Integer, primary_key=True, index=True)
    flight = Column(String(20), unique=True, index=True)
    cleaning = Column(Boolean, default=False)
    catering = Column(Boolean, default=False)
    fueling = Column(Boolean, default=False)
    boarding = Column(Boolean, default=False)
    pushback = Column(Boolean, default=False)

class GroundVehicle(Base):
    __tablename__ = "ground_vehicles"
    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(String(50), unique=True, index=True)
    status = Column(String(50))
    location = Column(String(100))

class FuelRecord(Base):
    __tablename__ = "fuel_records"
    id = Column(Integer, primary_key=True, index=True)
    aircraft = Column(String(50), unique=True, index=True)
    fuel_required = Column(Integer)
    fuel_loaded = Column(Integer)
    status = Column(String(50))

class SecurityAlert(Base):
    __tablename__ = "security_alerts"
    id = Column(Integer, primary_key=True, index=True)
    alert_id = Column(String(50), unique=True, index=True)
    type = Column(String(100))
    location = Column(String(100))
    severity = Column(String(20))

class CargoShipment(Base):
    __tablename__ = "cargo_shipments"
    id = Column(Integer, primary_key=True, index=True)
    cargo_id = Column(String(50), unique=True, index=True)
    shipment = Column(String(100))
    status = Column(String(50))
    destination = Column(String(100))

class MaintenanceWorkOrder(Base):
    __tablename__ = "maintenance_orders"
    id = Column(Integer, primary_key=True, index=True)
    aircraft = Column(String(50), index=True)
    issue = Column(String(255))
    priority = Column(String(20))
    status = Column(String(50))

class TerminalStatus(Base):
    __tablename__ = "terminal_status"
    id = Column(Integer, primary_key=True, index=True)
    terminal = Column(String(10), unique=True, index=True)
    security_wait = Column(Integer)
    immigration_wait = Column(Integer)
    occupancy = Column(Integer)
