import os
from dotenv import load_dotenv

# Load .env file securely from the project root
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), '.env'))

import sys
import math
import shutil
import wave
import struct
import tempfile
import random
import numpy as np
import pandas as pd
import asyncio
import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, UploadFile, File, Depends, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

# Local Project Imports
from Project.backend.database import engine, Base, get_db
from Project.backend.models import (CrewUser, AdminUser, Flight, Gate, Baggage, Turnaround, 
                                    GroundVehicle, FuelRecord, SecurityAlert, CargoShipment, 
                                    MaintenanceWorkOrder, TerminalStatus)
from Project.backend.services.phase_6_agent_workflow import AirportAgenticWorkflow
from Project.backend.services.Phase_7_voice_ai import WhisperTranscriber
from Project.backend.services.phase_8_auth import User, AuthManager, CrewKeyManager, TwoFactorManager
from Project.backend.services.phase_9_passenger_rag import PassengerRAGEngine
from Project.backend.services.phase_10_journey import JourneyPlannerAgent
from Project.backend.services.phase_11_navigation import TerminalMapNavigator

# ==========================================
# 1. DATABASE SETUP
# ==========================================
# Tells SQLAlchemy to build the MySQL tables if they don't exist yet
Base.metadata.create_all(bind=engine)

# ==========================================
# 2. PATH SETUP & DATASET
# ==========================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
data_path = os.path.join(BASE_DIR, 'services', 'realistic_airport_dataset_improved.csv')
df = pd.read_csv(data_path)

# ==========================================
# 3. FASTAPI INITIALIZATION & CORS
# ==========================================
app = FastAPI(
    title="Smart Airport UGOCC API",
    description="Unified Ground Operations Command Center Backend",
    version="1.0.0"
)

from Project.backend.routers import operations
app.include_router(operations.router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==========================================
# 4. ENGINE INSTANTIATIONS
# ==========================================
print("[SYS] Booting up Autonomous Operations Engine...")
try:
    ai_workflow = AirportAgenticWorkflow()
    print("[OK] AI Engine Online and Graph DB Connected.")
except Exception as e:
    print(f"[FAIL] Critical Error initializing AI Engine: {e}")
    ai_workflow = None

print("[SYS] Booting up Whisper Voice Engine...")
try:
    whisper_transcriber = WhisperTranscriber(model_name="base")
    print("[OK] Whisper model loaded. Using transcribe_array() — no ffmpeg required.")
except Exception as e:
    print(f"❌ Critical Error initializing Whisper: {e}")
    whisper_transcriber = None

navigator = TerminalMapNavigator()
journey_planner = JourneyPlannerAgent()
passenger_rag = PassengerRAGEngine()

print("🔑 Loading crew secret keys...")
CrewKeyManager.load_keys()

# ==========================================
# 5. PYDANTIC MODELS (SCHEMAS)
# ==========================================
class NavigationRequest(BaseModel):
    origin: str
    destination: str

class JourneyRequest(BaseModel):
    flight_id: str
    travel_date: str
    flight_time: str = ""
    checked_bags: str
    special_assistance: str

class PassengerQuery(BaseModel):
    query: str

class LoginRequest(BaseModel):
    email: str
    password: str

class RegisterRequest(BaseModel):
    name: str
    email: str
    password: str

class CrewAuthRequest(BaseModel):
    employee_id: str
    password: str
    department: str

class CrewOTPRequest(BaseModel):
    employee_id: str
    code: str

class AdminAuthRequest(BaseModel):
    admin_id: str
    password: str

class AdminOTPRequest(BaseModel):
    admin_id: str
    code: str

class QueryRequest(BaseModel):
    query: str

# ==========================================
# 6. WEBSOCKET MANAGER
# ==========================================
class ConnectionManager:
    def __init__(self):
        self.active_connections: list[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: str):
        for connection in self.active_connections:
            try:
                await connection.send_text(message)
            except Exception as e:
                print(f"⚠️ Error broadcasting to client: {e}")

manager = ConnectionManager()

# ==========================================
# 7. HELPER FUNCTIONS
# ==========================================
def wav_bytes_to_float32(wav_bytes: bytes) -> np.ndarray:
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp.write(wav_bytes)
        tmp_path = tmp.name
    try:
        with wave.open(tmp_path, "rb") as wf:
            n_channels  = wf.getnchannels()
            sample_width = wf.getsampwidth()
            framerate   = wf.getframerate()
            n_frames    = wf.getnframes()
            raw         = wf.readframes(n_frames)
    finally:
        os.remove(tmp_path)

    fmt = {1: "B", 2: "h", 4: "i"}.get(sample_width)
    if fmt is None:
        raise ValueError(f"Unsupported sample width: {sample_width} bytes")

    total_samples = len(raw) // sample_width
    samples = struct.unpack(f"<{total_samples}{fmt}", raw)
    audio = np.array(samples, dtype=np.float32)

    max_val = float(2 ** (8 * sample_width - 1))
    if sample_width == 1:
        audio = (audio - 128.0) / 128.0
    else:
        audio /= max_val

    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)

    if framerate != 16000:
        duration   = len(audio) / framerate
        target_len = int(duration * 16000)
        audio      = np.interp(
            np.linspace(0, len(audio) - 1, target_len),
            np.arange(len(audio)),
            audio,
        ).astype(np.float32)
    return audio

# ==========================================
# 8. REST ENDPOINTS
# ==========================================
@app.post("/api/login")
async def login(request: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == request.email).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    code = TwoFactorManager.generate_code(request.email)
    print(f"\n🔐 [2FA] Verification code for passenger {request.email}: {code}\n")
    
    return {"message": "Credentials verified. A 2FA code has been generated.", "status": "2fa_required", "role": user.role}


class PassengerTwoFARequest(BaseModel):
    email: str
    code: str

@app.post("/api/passenger/verify-2fa")
async def passenger_verify_2fa(request: PassengerTwoFARequest, db: Session = Depends(get_db)):
    """Step 2 of passenger auth: verify the 2FA code and issue JWT."""
    if not TwoFactorManager.verify_code(request.email, request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")
    
    user = db.query(User).filter(User.email == request.email).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
        
    access_token = AuthManager.create_access_token(
        data={"sub": request.email, "role": user.role}
    )
    return {"access_token": access_token, "token_type": "bearer", "role": user.role}

@app.post("/api/register")
async def register(request: RegisterRequest, db: Session = Depends(get_db)):
    """Register a new passenger account."""
    try:
        existing = db.query(User).filter(User.email == request.email).first()
        if existing:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        
        new_user = User(
            name=request.name,
            email=request.email,
            password_hash=AuthManager.get_password_hash(request.password),
            role="passenger",
        )
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        
        access_token = AuthManager.create_access_token(
            data={"sub": new_user.email, "role": new_user.role}
        )
        return {"access_token": access_token, "token_type": "bearer", "role": new_user.role, "message": "Account created successfully."}
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print(f"❌ Registration error: {type(e).__name__}: {e}")
        raise HTTPException(status_code=500, detail=f"Registration failed: {str(e)}")


@app.post("/api/crew/login")
async def crew_login(request: CrewAuthRequest, db: Session = Depends(get_db)):
    """Step 1 of crew auth: validate employee_id, password, and department. Generate OTP."""
    user = db.query(CrewUser).filter(CrewUser.employee_id == request.employee_id).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid Crew ID or Password")
    
    # Optional: verify if user is allowed in the requested department
    # For demo, we just accept the department requested
    
    code = TwoFactorManager.generate_code(request.employee_id)
    print(f"\n🔐 [CREW 2FA] Verification code for {request.employee_id}: {code}\n")
    
    return {"message": "Credentials verified. A 2FA code has been generated.", "status": "2fa_required"}

@app.post("/api/crew/verify-otp")
async def crew_verify_otp(request: CrewOTPRequest, db: Session = Depends(get_db)):
    """Step 2 of crew auth: verify the OTP code and issue JWT."""
    if not TwoFactorManager.verify_code(request.employee_id, request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")
    
    user = db.query(CrewUser).filter(CrewUser.employee_id == request.employee_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
        
    access_token = AuthManager.create_access_token(
        data={"sub": request.employee_id, "role": "crew", "department": user.department}
    )
    return {"access_token": access_token, "token_type": "bearer", "role": "crew", "department": user.department}

@app.post("/api/admin/login")
async def admin_login(request: AdminAuthRequest, db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter(AdminUser.admin_id == request.admin_id).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid Admin ID or Password")
    
    code = TwoFactorManager.generate_code(request.admin_id)
    print(f"\n🔐 [ADMIN 2FA] Verification code for {request.admin_id}: {code}\n")
    return {"message": "Credentials verified. A 2FA code has been generated.", "status": "2fa_required"}

@app.post("/api/admin/verify-otp")
async def admin_verify_otp(request: AdminOTPRequest, db: Session = Depends(get_db)):
    if not TwoFactorManager.verify_code(request.admin_id, request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")
    
    access_token = AuthManager.create_access_token(
        data={"sub": request.admin_id, "role": "admin"}
    )
    return {"access_token": access_token, "token_type": "bearer", "role": "admin"}

@app.get("/api/flights")
async def get_active_flights():
    try:
        frame = ai_workflow.df.copy()
        frame = frame.replace({pd.NA: None})
        for col in frame.select_dtypes(include=["float64"]).columns:
            frame[col] = frame[col].apply(lambda x: None if math.isnan(x) else x)
        return frame.to_dict(orient="records")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch flights: {str(e)}")

@app.post("/api/chat")
async def chat_with_agent(request: QueryRequest):
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty.")
    try:
        result = ai_workflow.run(request.query)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/voice")
async def voice_chat_with_agent(audio: UploadFile = File(...)):
    if whisper_transcriber is None:
        raise HTTPException(status_code=503, detail="Whisper model not loaded — check startup logs.")
    if ai_workflow is None:
        raise HTTPException(status_code=503, detail="AI workflow not loaded — check startup logs.")

    try:
        wav_bytes = await audio.read()
        if len(wav_bytes) < 44:
            raise HTTPException(status_code=400, detail="Audio file too small — ensure the microphone captured audio.")

        audio_array = wav_bytes_to_float32(wav_bytes)
        if audio_array.size == 0:
            raise HTTPException(status_code=400, detail="Audio decoded to empty array — check WAV encoding.")

        transcription_text = whisper_transcriber.transcribe_array(audio_array)
        if not transcription_text or not transcription_text.strip():
            raise HTTPException(status_code=400, detail="Whisper returned empty transcription — speak louder or closer to mic.")

        result = ai_workflow.run(transcription_text)
        result["transcribed_query"] = transcription_text
        return result

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Voice processing failed: {str(e)}")

@app.post("/api/passenger/query")
async def handle_passenger_query(request: PassengerQuery):
    if not request.query.strip():
        raise HTTPException(status_code=400, detail="Query string cannot be empty.")
    try:
        answer = passenger_rag.query(request.query)
        return {"answer": answer}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/passenger/journey-planner")
async def plan_journey(request: JourneyRequest):
    # Determine Domestic vs International
    flight_num_digits = ''.join(filter(str.isdigit, request.flight_id))
    is_international = False
    if flight_num_digits and int(flight_num_digits) % 2 == 0:
        is_international = True

    # Get current time for calculation
    from datetime import datetime, timedelta
    now_str = datetime.now().strftime("%I:%M %p")

    # Simulate boarding time
    try:
        if request.flight_time:
            dt = datetime.strptime(request.flight_time, "%H:%M")
            dt = dt.replace(year=datetime.now().year, month=datetime.now().month, day=datetime.now().day)
            boarding_dt = dt - timedelta(minutes=40)
            simulated_boarding = boarding_dt.strftime("%I:%M %p")
        else:
            now = datetime.now()
            boarding_dt = now + timedelta(hours=2, minutes=30)
            simulated_boarding = boarding_dt.strftime("%I:%M %p")
    except Exception:
        simulated_boarding = "11:45 AM"

    live_queues = {
        "check_in": random.randint(5, 25),
        "security": random.randint(8, 30),
        "walk_to_gate": random.randint(10, 18)
    }

    if is_international:
        live_queues["check_in"] += 15
        live_queues["security"] += 10
        live_queues["immigration"] = random.randint(15, 30)

    try:
        plan = journey_planner.generate_itinerary(
            flight_id=request.flight_id,
            flight_type="International" if is_international else "Domestic",
            current_time_str=now_str,
            boarding_time_str=simulated_boarding,
            live_queues=live_queues,
            checked_bags=request.checked_bags,
            special_assistance=request.special_assistance
        )
        # Pass simulated data back to frontend for display
        plan["terminal"] = "3"
        plan["gate"] = "B" + str(random.randint(1, 25))
        return plan
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Journey Planner Error: {str(e)}")

@app.post("/api/passenger/navigate")
async def get_terminal_route(request: NavigationRequest):
    try:
        route_plan = navigator.find_path(request.origin, request.destination)
        return route_plan
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Graph Engine Exception: {str(e)}")

# ==========================================
# 9. WEBSOCKET ENDPOINT
# ==========================================
@app.websocket("/ws/emergency")
async def emergency_broadcast(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            await manager.broadcast(data)
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        manager.disconnect(websocket)

@app.websocket("/ws/digital-twin")
async def websocket_digital_twin(websocket: WebSocket, db: Session = Depends(get_db)):
    await websocket.accept()
    try:
        while True:
            flights = db.query(Flight).all()
            vehicles = db.query(GroundVehicle).all()
            
            payload = {
                "aircraft": [{"id": f.flight_no, "gate": f.gate, "status": f.status} for f in flights],
                "vehicles": [{"id": v.vehicle_id, "location": v.location, "status": v.status} for v in vehicles]
            }
            
            if not flights and not vehicles:
                payload = {
                    "aircraft": [
                        {"id": "AI302", "gate": "A18", "status": "Boarding"},
                        {"id": "EK500", "gate": "B12", "status": "Taxiing"}
                    ],
                    "vehicles": [
                        {"id": "GPU12", "location": "Stand A3", "status": "Available"},
                        {"id": "TUG4", "location": "Gate A18", "status": "Pushback"}
                    ]
                }
                
            await websocket.send_json(payload)
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        print("Digital Twin WebSocket disconnected")