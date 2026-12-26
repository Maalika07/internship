from __future__ import annotations

import logging
import os
import shutil
import threading
import uuid
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Literal, Optional

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

# Bundle imageio-ffmpeg into PATH so Whisper can decode browser audio formats.
try:
    import imageio_ffmpeg

    _ffmpeg_src = imageio_ffmpeg.get_ffmpeg_exe()
    _ffmpeg_dir = os.path.dirname(_ffmpeg_src)
    _ffmpeg_exe = os.path.join(_ffmpeg_dir, "ffmpeg.exe")
    if not os.path.exists(_ffmpeg_exe):
        try:
            shutil.copy(_ffmpeg_src, _ffmpeg_exe)
        except OSError:
            pass
    os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + _ffmpeg_dir
except Exception:  # optional dependency
    pass

try:
    from backend.database import get_db
    from backend.services.phase_8_auth import require_roles
except ImportError:  # direct execution from backend/
    from database import get_db
    from services.phase_8_auth import require_roles

logger = logging.getLogger(__name__)

DATASET_PATH = Path(__file__).resolve().parent.parent / "services" / "realistic_airport_dataset_improved.csv"
MAX_AUDIO_BYTES = 25 * 1024 * 1024

router = APIRouter(prefix="/api/ops", tags=["operations"])

_voice_ai_instance = None
_voice_ai_lock = threading.Lock()


def get_voice_ai():
    global _voice_ai_instance
    if _voice_ai_instance is not None:
        return _voice_ai_instance
    with _voice_ai_lock:
        if _voice_ai_instance is None:
            try:
                from backend.services.phase_7_voice_ai import AirportVoiceAI

                _voice_ai_instance = AirportVoiceAI(
                    whisper_model=os.getenv("WHISPER_MODEL", "base"),
                    enable_tts=False,
                    refresh_kb=False,
                )
            except Exception as exc:
                logger.warning("Voice AI unavailable: %s", exc)
    return _voice_ai_instance


@lru_cache(maxsize=1)
def _load_dataset() -> pd.DataFrame:
    if not DATASET_PATH.exists():
        logger.warning("Operations dataset not found at %s", DATASET_PATH)
        return pd.DataFrame()
    return pd.read_csv(DATASET_PATH).fillna("")


def get_ops_dataset() -> list[dict]:
    return _load_dataset().head(50).to_dict(orient="records")


def _direction(flight_id: str) -> str:
    """Deterministic arrival/departure split so repeated reads stay consistent."""
    return "Arrival" if (sum(ord(ch) for ch in str(flight_id)) % 2 == 0) else "Departure"


def _terminal_for_gate(gate: str) -> str:
    letter = str(gate)[:1].upper()
    return {"A": "T1", "B": "T2", "C": "T3"}.get(letter, "T3")


def _to_float(value, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


# ----------------------------------------------------------------------
# Schemas
# ----------------------------------------------------------------------
class OpsQueryRequest(BaseModel):
    query: str = Field(min_length=1)


class BroadcastMessage(BaseModel):
    id: str = ""
    team: str = "General"
    message: str = Field(min_length=1)
    timestamp: str = ""


class TurnaroundUpdate(BaseModel):
    flight: str = Field(min_length=1)
    field: Literal["cleaning", "catering", "fueling", "boarding", "pushback"]
    value: bool


ops_writer = require_roles("crew", "admin")

broadcast_messages: list[dict] = []
turnaround_override: dict[str, dict] = {}
_state_lock = threading.Lock()


# ----------------------------------------------------------------------
# Read endpoints
# ----------------------------------------------------------------------
@router.get("/flights")
def get_flights(db: Optional[Session] = Depends(get_db)):
    rows = get_ops_dataset()
    flights = []
    for row in rows[:15]:
        gate = str(row["gate"])
        flights.append(
            {
                "flight_no": row["flight_id"],
                "airline": str(row["flight_id"])[:2],
                "status": "Delayed" if _to_float(row.get("arrival_delay_minutes")) > 0 else "On Time",
                "gate": gate,
                "terminal": _terminal_for_gate(gate),
                "arrival": str(row["timestamp"]).split(" ")[-1][:5],
                "departure": str(row["timestamp"]).split(" ")[-1][:5],
                "aircraft": row["aircraft_type"],
                "type": _direction(row["flight_id"]),
            }
        )
    return flights


@router.get("/flights/summary")
def get_flights_summary():
    frame = _load_dataset()
    if frame.empty:
        return []

    frame = frame.copy()
    frame["date"] = frame["timestamp"].astype(str).str.split(" ").str[0]
    frame["direction"] = frame["flight_id"].apply(_direction)
    frame["departure_delay"] = frame["actual_turnaround_delay_minutes"].apply(_to_float)
    frame["arrival_delay"] = frame["arrival_delay_minutes"].apply(_to_float)

    summary = []
    for date, group in frame.groupby("date"):
        total = len(group)
        delayed = int(((group["departure_delay"] > 0) | (group["arrival_delay"] > 0)).sum())
        summary.append(
            {
                "date": date,
                "total_flights": total,
                "arrivals": int((group["direction"] == "Arrival").sum()),
                "departures": int((group["direction"] == "Departure").sum()),
                "delayed": delayed,
                "on_time_pct": round(((total - delayed) / total) * 100, 1) if total else 100.0,
                "avg_delay_mins": round(float(group["departure_delay"].mean()), 1) if total else 0.0,
                "total_passengers": int(group["passenger_count"].apply(_to_float).sum()),
                "weather_distribution": group["weather_condition"].value_counts().to_dict(),
            }
        )
    return sorted(summary, key=lambda item: item["date"])


@router.get("/flights/by-date")
def get_flights_by_date(date: str = ""):
    frame = _load_dataset()
    if frame.empty:
        return []

    frame = frame.copy()
    frame["date"] = frame["timestamp"].astype(str).str.split(" ").str[0]
    if date:
        filtered = frame[frame["date"] == date]
    else:
        latest = frame["date"].max()
        filtered = frame[frame["date"] == latest].sort_values("timestamp").head(30)

    flights = []
    for _, row in filtered.iterrows():
        arrival_delay = _to_float(row.get("arrival_delay_minutes"))
        departure_delay = _to_float(row.get("actual_turnaround_delay_minutes"))
        gate = str(row["gate"])
        flights.append(
            {
                "flight_no": row["flight_id"],
                "airline": str(row["flight_id"])[:2],
                "aircraft": row["aircraft_type"],
                "gate": gate,
                "terminal": _terminal_for_gate(gate),
                "time": str(row["timestamp"]).split(" ")[-1][:5],
                "type": _direction(row["flight_id"]),
                "flight_category": row.get("flight_type", "Domestic"),
                "arrival_delay": arrival_delay,
                "departure_delay": departure_delay,
                "status": "Delayed" if (arrival_delay > 0 or departure_delay > 0) else "On Time",
                "passengers": int(_to_float(row.get("passenger_count"))),
                "weather": row.get("weather_condition", "Clear"),
                "staff_availability": row.get("staff_availability", "Medium"),
            }
        )
    return flights


@router.get("/gates")
def get_gates(db: Optional[Session] = Depends(get_db)):
    return [
        {
            "gate_id": row["gate"],
            "status": "Occupied",
            "flight": row["flight_id"],
            "aircraft": row["aircraft_type"],
            "terminal": _terminal_for_gate(row["gate"]),
        }
        for row in get_ops_dataset()[:10]
    ]


@router.get("/baggage")
def get_baggage(db: Optional[Session] = Depends(get_db)):
    return [
        {
            "bag_id": f"BG-{row['flight_id']}-{index}",
            "flight": row["flight_id"],
            "status": "Delayed" if _to_float(row.get("baggage_delay_minutes")) > 0 else "Processing",
            "belt": f"B{index % 5 + 1}",
            "delay_mins": row.get("baggage_delay_minutes", 0),
        }
        for index, row in enumerate(get_ops_dataset()[:12])
    ]


@router.get("/turnaround")
def get_turnaround(db: Optional[Session] = Depends(get_db)):
    with _state_lock:
        overrides = {flight: dict(values) for flight, values in turnaround_override.items()}

    rows = []
    for row in get_ops_dataset()[:10]:
        item = {
            "flight": row["flight_id"],
            "cleaning": True,
            "catering": True,
            "fueling": False,
            "boarding": False,
            "pushback": False,
        }
        item.update(overrides.get(row["flight_id"], {}))
        rows.append(item)
    return rows


@router.post("/turnaround/update")
def update_turnaround(req: TurnaroundUpdate, _: dict = Depends(ops_writer)):
    with _state_lock:
        turnaround_override.setdefault(req.flight, {})[req.field] = req.value
    return {"status": "success", "flight": req.flight, "field": req.field}


@router.get("/ramp")
def get_ramp(db: Optional[Session] = Depends(get_db)):
    return [
        {
            "vehicle_id": f"TUG-{row['gate']}",
            "status": "In Use" if row["staff_availability"] != "High" else "Available",
            "location": f"Gate {row['gate']}",
            "staff_avail": row["staff_availability"],
        }
        for row in get_ops_dataset()[:10]
    ]


@router.get("/fuel")
def get_fuel(db: Optional[Session] = Depends(get_db)):
    rows = []
    for row in get_ops_dataset()[:10]:
        trucks = int(_to_float(row.get("fuel_trucks_available")))
        rows.append(
            {
                "aircraft": row["aircraft_type"],
                "flight": row["flight_id"],
                "fuel_required": 5000 + len(str(row["flight_id"])) * 1000,
                "fuel_loaded": 2000 + trucks * 500,
                "status": "Completed" if trucks > 4 else "In Progress",
            }
        )
    return rows


@router.get("/security")
def get_security(db: Optional[Session] = Depends(get_db)):
    rows = []
    for index, row in enumerate(get_ops_dataset()[:8]):
        peak = int(_to_float(row.get("peak_hour")))
        passengers = int(_to_float(row.get("passenger_count")))
        rows.append(
            {
                "alert_id": f"SEC-{100 + index}",
                "type": "Crowd Congestion" if peak else "Routine Check",
                "location": f"Terminal {_terminal_for_gate(row['gate']).replace('T', '')} Security",
                "severity": "High" if (peak and passengers > 200) else "Low",
                "passengers": passengers,
            }
        )
    return rows


@router.get("/cargo")
def get_cargo(db: Optional[Session] = Depends(get_db)):
    return [
        {
            "cargo_id": f"CG-{row['flight_id']}",
            "shipment": "General Freight" if index % 2 == 0 else "Priority Medical",
            "status": "Loaded" if _to_float(row.get("baggage_delay_minutes")) == 0 else "Pending",
            "destination": row["flight_id"],
        }
        for index, row in enumerate(get_ops_dataset()[:8])
    ]


@router.get("/maintenance")
def get_maintenance(db: Optional[Session] = Depends(get_db)):
    return [
        {
            "aircraft": row["aircraft_type"],
            "flight": row["flight_id"],
            "issue": "Routine Inspection" if index % 3 != 0 else "Engine Check",
            "priority": "High" if _to_float(row.get("delay_probability")) > 0.3 else "Low",
            "status": "In Progress",
        }
        for index, row in enumerate(get_ops_dataset()[:6])
    ]


@router.get("/terminal")
def get_terminal(db: Optional[Session] = Depends(get_db)):
    data = get_ops_dataset()
    rows = []
    for index, terminal in enumerate(("T1", "T2")):
        chunk = data[index * 5:(index + 1) * 5]
        passenger_total = sum(_to_float(row.get("passenger_count")) for row in chunk)
        rows.append(
            {
                "terminal": terminal,
                "security_wait": int(passenger_total / 50) if chunk else 0,
                "immigration_wait": 10 if terminal == "T1" else 15,
                "occupancy": min(100, int(passenger_total / 20)) if chunk else 0,
            }
        )
    return rows


# ----------------------------------------------------------------------
# AI query endpoints
# ----------------------------------------------------------------------
@router.post("/query")
def ops_ai_query(request: OpsQueryRequest, _: dict = Depends(ops_writer)):
    voice_ai = get_voice_ai()
    workflow = getattr(voice_ai, "workflow", None)
    if workflow is None:
        raise HTTPException(status_code=503, detail="Operations assistant is unavailable.")
    try:
        result = workflow.run(request.query.strip())
        return {"answer": result.get("final_answer", "No answer generated.")}
    except Exception as exc:
        logger.exception("Operations query failed")
        raise HTTPException(status_code=500, detail="Operations query failed.") from exc


@router.post("/query/stream")
def ops_ai_query_stream(request: OpsQueryRequest, _: dict = Depends(ops_writer)):
    """Server-Sent Events stream of the AOCC Copilot answer."""

    def event_generator():
        workflow = getattr(get_voice_ai(), "workflow", None)
        if workflow is None:
            yield "data: Operations assistant is unavailable.\n\n"
            yield "data: [DONE]\n\n"
            return
        try:
            for chunk in workflow.run_streaming(request.query.strip()):
                for line in str(chunk).splitlines() or [""]:
                    yield f"data: {line}\n\n"
            yield "data: [DONE]\n\n"
        except Exception as exc:
            logger.exception("Streaming query failed")
            yield "data: Query failed.\n\n"
            yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/voice-query")
async def ops_voice_query(file: UploadFile = File(...), _: dict = Depends(ops_writer)):
    voice_ai = get_voice_ai()
    if voice_ai is None:
        raise HTTPException(status_code=503, detail="Voice assistant is unavailable.")

    payload = await file.read()
    if len(payload) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds the 25 MB limit.")
    if not payload:
        raise HTTPException(status_code=400, detail="Audio file is empty.")

    suffix = Path(file.filename or "").suffix or ".webm"
    try:
        raw_text = voice_ai.transcribe_bytes(payload, suffix=suffix)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Voice transcription failed")
        raise HTTPException(status_code=500, detail="Transcription failed.") from exc

    if not raw_text.strip():
        raise HTTPException(status_code=422, detail="No speech was detected in the audio.")

    result = voice_ai.process_query(raw_text)
    if not result:
        raise HTTPException(status_code=422, detail="Could not process the transcribed query.")

    return {
        "answer": result.get("final_answer", "No answer generated."),
        "query": raw_text,
    }


# ----------------------------------------------------------------------
# Broadcasts
# ----------------------------------------------------------------------
@router.get("/broadcasts")
def get_broadcasts():
    with _state_lock:
        return [dict(item) for item in broadcast_messages]


@router.post("/broadcasts")
def add_broadcast(msg: BroadcastMessage, _: dict = Depends(ops_writer)):
    entry = {
        "id": msg.id or uuid.uuid4().hex[:12],
        "team": msg.team or "General",
        "message": msg.message.strip(),
        "timestamp": msg.timestamp or datetime.now().isoformat(timespec="seconds"),
    }
    with _state_lock:
        broadcast_messages.append(entry)
    return entry


@router.delete("/broadcasts/{msg_id}")
def delete_broadcast(msg_id: str, _: dict = Depends(ops_writer)):
    global broadcast_messages
    with _state_lock:
        before = len(broadcast_messages)
        broadcast_messages = [item for item in broadcast_messages if item["id"] != msg_id]
        deleted = before - len(broadcast_messages)
    if not deleted:
        raise HTTPException(status_code=404, detail="Broadcast not found.")
    return {"status": "success", "deleted": deleted}
