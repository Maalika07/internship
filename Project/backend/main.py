from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import sys
import wave
import zlib
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from dotenv import load_dotenv

load_dotenv(PROJECT_ROOT / ".env")

import numpy as np
import pandas as pd
import uvicorn
from fastapi import (
    Depends,
    FastAPI,
    File,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import Base, DATABASE_IN_USE, SessionLocal, engine, get_db
from backend.models import (  # noqa: F401 - registers SQLAlchemy metadata
    AdminUser,
    CrewUser,
    Flight,
    GroundVehicle,
    TerminalStatus,
)
from backend.routers import operations
from backend.services.common import load_airport_dataset
from backend.services.phase_6_agent_workflow import AirportAgenticWorkflow
from backend.services.phase_7_voice_ai import WhisperTranscriber
from backend.services.phase_8_auth import (
    AuthManager,
    CrewKeyManager,
    TwoFactorManager,
    User,
    get_optional_user,
    normalize_department,
)
from backend.services.phase_9_passenger_rag import PassengerRAGEngine
from backend.services.phase_10_journey import JourneyPlannerAgent
from backend.services.phase_11_navigation import TerminalMapNavigator

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
logger = logging.getLogger(__name__)

MAX_AUDIO_BYTES = 25 * 1024 * 1024
EXPOSE_2FA_CODES = os.getenv("EXPOSE_2FA_CODES", "0") == "1"

try:
    Base.metadata.create_all(bind=engine)
except Exception as exc:  # database permissions or schema conflict
    logger.warning("Could not create database tables (%s).", exc)


# ==========================================
# Engine bootstrapping (each component optional)
# ==========================================
def _try_init(name: str, factory):
    try:
        instance = factory()
        logger.info("%s ready.", name)
        return instance
    except Exception as exc:
        logger.warning("%s unavailable (%s).", name, exc)
        return None


logger.info("Booting the UGOCC operations engine ...")
ai_workflow = _try_init("Agent workflow", AirportAgenticWorkflow)
whisper_transcriber = _try_init(
    "Whisper transcriber",
    lambda: WhisperTranscriber(model_name=os.getenv("WHISPER_MODEL", "base")),
)
navigator = _try_init("Terminal navigator", TerminalMapNavigator)
journey_planner = _try_init("Journey planner", JourneyPlannerAgent)
passenger_rag = _try_init("Passenger RAG", PassengerRAGEngine)
CrewKeyManager.load_keys()


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    for closer in (navigator, getattr(ai_workflow, "graph_intelligence", None)):
        if closer is not None and hasattr(closer, "close"):
            try:
                closer.close()
            except Exception:
                pass


# ==========================================
# FastAPI app + CORS
# ==========================================
app = FastAPI(
    title="Smart Airport UGOCC API",
    description="Unified Ground Operations Command Center backend for Chennai (MAA).",
    version="2.0.0",
    lifespan=lifespan,
)

_cors_env = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000",
)
allowed_origins = [origin.strip() for origin in _cors_env.split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials="*" not in allowed_origins,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(operations.router)


# ==========================================
# Schemas
# ==========================================
class NavigationRequest(BaseModel):
    origin: str = Field(min_length=1)
    destination: str = Field(min_length=1)


class JourneyRequest(BaseModel):
    flight_id: str = Field(min_length=2)
    travel_date: str = ""
    flight_time: str = ""
    checked_bags: str = "No"
    special_assistance: str = "No"


class PassengerQuery(BaseModel):
    query: str = Field(min_length=1)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3)
    password: str = Field(min_length=1)


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=6, max_length=128)


class PassengerTwoFARequest(BaseModel):
    email: str
    code: str


class CrewAuthRequest(BaseModel):
    employee_id: str
    password: str
    department: str = ""
    secret_key: str = ""


class CrewOTPRequest(BaseModel):
    employee_id: str
    code: str


class CrewKeyRequest(BaseModel):
    email: str = ""
    department: str
    secret_key: str


class CrewKeyTwoFARequest(BaseModel):
    email: str
    code: str


class AdminAuthRequest(BaseModel):
    admin_id: str
    password: str


class AdminOTPRequest(BaseModel):
    admin_id: str
    code: str


class QueryRequest(BaseModel):
    query: str = Field(min_length=1)


# ==========================================
# Helpers
# ==========================================
def _clean_email(value: str) -> str:
    email = (value or "").strip().lower()
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=422, detail="A valid email address is required.")
    return email


def _otp_key(scope: str, value: str) -> str:
    return f"{scope}:{value.strip().lower()}"


def _issue_code(scope: str, value: str, label: str) -> dict:
    key = _otp_key(scope, value)
    code = TwoFactorManager.generate_code(key)
    logger.info("[2FA] %s verification code: %s", label, code)
    payload = {
        "message": "Credentials verified. A 2FA code has been generated.",
        "status": "2fa_required",
    }
    if EXPOSE_2FA_CODES:
        payload["debug_code"] = code
    return payload


def _token_for(subject: str, role: str, **extra) -> dict:
    data = {"sub": subject, "role": role, **extra}
    token = AuthManager.create_access_token(data)
    return {"access_token": token, "token_type": "bearer", "role": role, **extra}


def _stable_int(value: str) -> int:
    return zlib.crc32(str(value).encode("utf-8"))


def wav_bytes_to_float32(wav_bytes: bytes) -> np.ndarray:
    """Decode PCM WAV bytes into a mono float32 array at 16 kHz."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        n_channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        framerate = wf.getframerate()
        raw = wf.readframes(wf.getnframes())

    dtype = {1: np.uint8, 2: "<i2", 4: "<i4"}.get(sample_width)
    if dtype is None:
        raise ValueError(f"Unsupported sample width: {sample_width} bytes")

    audio = np.frombuffer(raw, dtype=dtype).astype(np.float32)
    if sample_width == 1:
        audio = (audio - 128.0) / 128.0
    else:
        audio = audio / float(2 ** (8 * sample_width - 1))

    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)

    if framerate != 16000 and audio.size:
        duration = audio.size / framerate
        target_len = max(1, int(duration * 16000))
        audio = np.interp(
            np.linspace(0, audio.size - 1, target_len),
            np.arange(audio.size),
            audio,
        ).astype(np.float32)
    return audio


def _flights_payload() -> list[dict]:
    frame = load_airport_dataset()
    return json.loads(frame.to_json(orient="records", date_format="iso"))


# ==========================================
# Health + service metadata
# ==========================================
@app.get("/")
def root() -> dict:
    return {
        "service": "Smart Airport UGOCC API",
        "airport": "Chennai International (MAA)",
        "version": app.version,
        "docs": "/docs",
    }


@app.get("/api/health")
def health() -> dict:
    database_ok = True
    database_error = None
    try:
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT 1")
    except Exception as exc:
        database_ok = False
        database_error = exc.__class__.__name__

    components = {
        "database": {"ok": database_ok, "backend": DATABASE_IN_USE},
        "agent_workflow": {"ok": ai_workflow is not None},
        "whisper": {"ok": bool(whisper_transcriber and whisper_transcriber.available)},
        "navigator": {
            "ok": navigator is not None,
            "backend": "neo4j" if getattr(navigator, "driver", None) else "local_graph",
        },
        "journey_planner": {"ok": journey_planner is not None},
        "passenger_rag": {"ok": passenger_rag is not None},
        "llm_configured": bool(os.getenv("GROQ_API_KEY")),
    }
    if database_error:
        components["database"]["error"] = database_error

    essential = components["database"]["ok"] and components["agent_workflow"]["ok"]
    return {
        "status": "ok" if essential else "degraded",
        "components": components,
    }


# ==========================================
# Passenger authentication
# ==========================================
@app.post("/api/login")
async def login(request: LoginRequest, db: Session = Depends(get_db)):
    email = _clean_email(request.email)
    user = db.query(User).filter(User.email == email).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    payload = _issue_code("passenger", email, f"passenger {email}")
    payload["role"] = user.role
    return payload


@app.post("/api/passenger/verify-2fa")
async def passenger_verify_2fa(
    request: PassengerTwoFARequest, db: Session = Depends(get_db)
):
    email = _clean_email(request.email)
    if not TwoFactorManager.verify_code(_otp_key("passenger", email), request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")

    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    return _token_for(email, user.role, name=user.name)


@app.post("/api/register")
async def register(request: RegisterRequest, db: Session = Depends(get_db)):
    email = _clean_email(request.email)
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    try:
        user = User(
            name=request.name.strip(),
            email=email,
            password_hash=AuthManager.get_password_hash(request.password),
            role="passenger",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    except Exception as exc:
        db.rollback()
        logger.exception("Registration failed")
        raise HTTPException(status_code=500, detail="Registration failed.") from exc

    return _token_for(
        user.email, user.role, name=user.name, message="Account created successfully."
    )


# ==========================================
# Crew authentication
# ==========================================
@app.post("/api/crew/login")
async def crew_login(request: CrewAuthRequest, db: Session = Depends(get_db)):
    employee_id = request.employee_id.strip().upper()
    user = db.query(CrewUser).filter(CrewUser.employee_id == employee_id).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid Crew ID or password")

    if request.department:
        requested = normalize_department(request.department)
        assigned = normalize_department(user.department or "")
        if assigned and requested != assigned:
            raise HTTPException(
                status_code=403,
                detail=f"Crew ID {employee_id} is not assigned to this department.",
            )

    if request.secret_key and not CrewKeyManager.validate_key(
        user.department or request.department, request.secret_key
    ):
        raise HTTPException(status_code=401, detail="Invalid department secret key")

    payload = _issue_code("crew", employee_id, f"crew {employee_id}")
    payload["department"] = user.department
    return payload


@app.post("/api/crew/verify-otp")
async def crew_verify_otp(request: CrewOTPRequest, db: Session = Depends(get_db)):
    employee_id = request.employee_id.strip().upper()
    if not TwoFactorManager.verify_code(_otp_key("crew", employee_id), request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")

    user = db.query(CrewUser).filter(CrewUser.employee_id == employee_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Crew member not found.")

    return _token_for(
        employee_id,
        "crew",
        name=user.name,
        department=user.department,
    )


@app.post("/api/crew/verify-key")
async def crew_verify_key(request: CrewKeyRequest):
    """Department-secret-key login used by the crew portal quick-access flow."""
    department = normalize_department(request.department)
    if not department:
        raise HTTPException(status_code=422, detail="Department is required.")
    if not CrewKeyManager.validate_key(department, request.secret_key):
        raise HTTPException(status_code=401, detail="Invalid department secret key")

    label = request.email or department
    payload = _issue_code("crew_dept", department, f"department {department}")
    payload["department"] = department
    payload["email"] = label
    return payload


@app.post("/api/crew/verify-2fa")
async def crew_verify_2fa(request: CrewKeyTwoFARequest):
    department = normalize_department(request.email)
    if not TwoFactorManager.verify_code(_otp_key("crew_dept", department), request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")

    return _token_for(
        f"department:{department}",
        "crew",
        name=department.replace("_", " ").title(),
        department=department,
    )


# ==========================================
# Admin authentication
# ==========================================
@app.post("/api/admin/login")
async def admin_login(request: AdminAuthRequest, db: Session = Depends(get_db)):
    admin_id = request.admin_id.strip().upper()
    user = db.query(AdminUser).filter(AdminUser.admin_id == admin_id).first()
    if not user or not AuthManager.verify_password(request.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid Admin ID or password")

    payload = _issue_code("admin", admin_id, f"admin {admin_id}")
    payload["name"] = user.name
    return payload


@app.post("/api/admin/verify-otp")
async def admin_verify_otp(request: AdminOTPRequest, db: Session = Depends(get_db)):
    admin_id = request.admin_id.strip().upper()
    if not TwoFactorManager.verify_code(_otp_key("admin", admin_id), request.code):
        raise HTTPException(status_code=401, detail="Invalid or expired verification code.")

    user = db.query(AdminUser).filter(AdminUser.admin_id == admin_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Admin account not found.")

    return _token_for(admin_id, "admin", name=user.name)


# ==========================================
# Flight data + agent endpoints
# ==========================================
@app.get("/api/flights")
def get_active_flights():
    try:
        return _flights_payload()
    except Exception as exc:
        logger.exception("Failed to load flight dataset")
        raise HTTPException(status_code=500, detail="Failed to fetch flights.") from exc


@app.post("/api/chat")
def chat_with_agent(request: QueryRequest, _: dict = Depends(get_optional_user)):
    if ai_workflow is None:
        raise HTTPException(status_code=503, detail="Agent workflow is unavailable.")
    try:
        return ai_workflow.run(request.query.strip())
    except Exception as exc:
        logger.exception("Agent query failed")
        raise HTTPException(status_code=500, detail="Agent query failed.") from exc


@app.post("/api/voice")
async def voice_chat_with_agent(
    audio: UploadFile = File(...), _: dict = Depends(get_optional_user)
):
    if whisper_transcriber is None:
        raise HTTPException(status_code=503, detail="Whisper transcriber is unavailable.")
    if ai_workflow is None:
        raise HTTPException(status_code=503, detail="Agent workflow is unavailable.")

    payload = await audio.read()
    if len(payload) < 44:
        raise HTTPException(status_code=400, detail="Audio file is too small.")
    if len(payload) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds the 25 MB limit.")

    try:
        try:
            audio_array = wav_bytes_to_float32(payload)
            transcription = whisper_transcriber.transcribe_array(audio_array)
        except (wave.Error, ValueError):
            suffix = Path(audio.filename or "").suffix or ".webm"
            transcription = whisper_transcriber.transcribe_bytes(payload, suffix=suffix)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Voice transcription failed")
        raise HTTPException(status_code=500, detail="Voice processing failed.") from exc

    if not transcription.strip():
        raise HTTPException(status_code=422, detail="No speech was detected in the audio.")

    try:
        result = ai_workflow.run(transcription)
    except Exception as exc:
        logger.exception("Agent query failed after transcription")
        raise HTTPException(status_code=500, detail="Agent query failed.") from exc
    result["transcribed_query"] = transcription
    return result


# ==========================================
# Passenger services
# ==========================================
@app.post("/api/passenger/query")
def handle_passenger_query(request: PassengerQuery):
    if passenger_rag is None:
        raise HTTPException(status_code=503, detail="Passenger assistant is unavailable.")
    return {"answer": passenger_rag.query(request.query.strip())}


def _live_queues(db: Session, terminal: str) -> dict:
    status = (
        db.query(TerminalStatus)
        .filter(TerminalStatus.terminal == terminal)
        .first()
    )
    if status:
        return {
            "check_in": max(3, int((status.security_wait or 10) // 2)),
            "security": max(3, int(status.security_wait or 10)),
            "immigration": max(0, int(status.immigration_wait or 0)),
            "walk_to_gate": 12,
        }
    return {}


@app.post("/api/passenger/journey-planner")
def plan_journey(request: JourneyRequest, db: Session = Depends(get_db)):
    if journey_planner is None:
        raise HTTPException(status_code=503, detail="Journey planner is unavailable.")

    flight_id = request.flight_id.strip().upper()
    seed = _stable_int(flight_id)

    dataset = load_airport_dataset()
    match = dataset[dataset["flight_id"].astype(str).str.upper() == flight_id]
    if not match.empty:
        flight_type = str(match.iloc[0].get("flight_type") or "Domestic")
    else:
        flight_type = "International" if seed % 2 == 0 else "Domestic"
    is_international = "international" in flight_type.lower()

    terminal = "T2" if is_international else "T1"
    queues = _live_queues(db, terminal)
    if not queues:
        queues = {
            "check_in": 8 + seed % 15,
            "security": 6 + (seed >> 3) % 18,
            "immigration": (12 + (seed >> 5) % 18) if is_international else 0,
            "walk_to_gate": 8 + (seed >> 7) % 10,
        }

    now = datetime.now()
    boarding_dt = now + timedelta(hours=2, minutes=30)
    if request.flight_time:
        try:
            scheduled = datetime.strptime(request.flight_time, "%H:%M").replace(
                year=now.year, month=now.month, day=now.day
            )
            if scheduled <= now:
                scheduled += timedelta(days=1)
            boarding_dt = scheduled - timedelta(minutes=40)
        except ValueError:
            logger.warning("Invalid flight_time '%s'; using default boarding time.", request.flight_time)

    plan = journey_planner.generate_itinerary(
        flight_id=flight_id,
        flight_type=flight_type,
        current_time_str=now.strftime("%I:%M %p"),
        boarding_time_str=boarding_dt.strftime("%I:%M %p"),
        live_queues=queues,
        checked_bags=request.checked_bags,
        special_assistance=request.special_assistance,
    )
    gate_prefix = "B" if is_international else "A"
    plan["terminal"] = terminal.replace("T", "")
    plan["gate"] = f"{gate_prefix}{1 + (seed >> 9) % 25}"
    plan["flight_type"] = flight_type
    plan["live_queues"] = queues
    return plan


@app.post("/api/passenger/navigate")
def get_terminal_route(request: NavigationRequest):
    if navigator is None:
        raise HTTPException(status_code=503, detail="Navigation service is unavailable.")
    try:
        return navigator.find_path(request.origin.strip(), request.destination.strip())
    except Exception as exc:
        logger.exception("Navigation failed")
        raise HTTPException(status_code=500, detail="Navigation service error.") from exc


# ==========================================
# WebSockets
# ==========================================
class ConnectionManager:
    def __init__(self) -> None:
        self.active_connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self.active_connections.discard(websocket)

    async def broadcast(self, message: str) -> None:
        for connection in list(self.active_connections):
            try:
                await connection.send_text(message)
            except Exception:
                self.disconnect(connection)


manager = ConnectionManager()


@app.websocket("/ws/emergency")
async def emergency_broadcast(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            await manager.broadcast(data)
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket)


def _digital_twin_payload() -> dict:
    aircraft: list[dict] = []
    vehicles: list[dict] = []

    try:
        with SessionLocal() as db:
            flights = db.query(Flight).limit(50).all()
            vehicles_rows = db.query(GroundVehicle).limit(50).all()
        aircraft = [
            {"id": flight.flight_no, "gate": flight.gate, "status": flight.status}
            for flight in flights
        ]
        vehicles = [
            {"id": vehicle.vehicle_id, "location": vehicle.location, "status": vehicle.status}
            for vehicle in vehicles_rows
        ]
    except Exception as exc:
        logger.debug("Digital twin database read failed: %s", exc)

    if not aircraft:
        try:
            frame = load_airport_dataset().head(6)
            aircraft = [
                {
                    "id": str(row["flight_id"]),
                    "gate": str(row["gate"]),
                    "status": "Delayed" if float(row.get("departure_delay_minutes", 0) or 0) > 0 else "On Time",
                }
                for _, row in frame.iterrows()
            ]
        except Exception:
            aircraft = [
                {"id": "AI302", "gate": "A18", "status": "Boarding"},
                {"id": "EK500", "gate": "B12", "status": "Taxiing"},
            ]

    if not vehicles:
        vehicles = [
            {"id": "GPU12", "location": "Stand A3", "status": "Available"},
            {"id": "TUG4", "location": "Gate A18", "status": "Pushback"},
        ]

    return {"aircraft": aircraft, "vehicles": vehicles}


@app.websocket("/ws/digital-twin")
async def websocket_digital_twin(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            await websocket.send_json(_digital_twin_payload())
            await asyncio.sleep(2)
    except WebSocketDisconnect:
        logger.debug("Digital twin client disconnected")
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    if os.getenv("RELOAD", "0") == "1":
        uvicorn.run("backend.main:app", host=host, port=port, reload=True)
    else:
        uvicorn.run(app, host=host, port=port)
