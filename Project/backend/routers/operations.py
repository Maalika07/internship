from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from typing import List
from pydantic import BaseModel
import pandas as pd
from pathlib import Path
import tempfile
import os
import imageio_ffmpeg
import shutil

# Inject bundled ffmpeg binary into PATH for whisper
_ffmpeg_src = imageio_ffmpeg.get_ffmpeg_exe()
_ffmpeg_dir = os.path.dirname(_ffmpeg_src)
_ffmpeg_exe = os.path.join(_ffmpeg_dir, "ffmpeg.exe")
if not os.path.exists(_ffmpeg_exe):
    try:
        shutil.copy(_ffmpeg_src, _ffmpeg_exe)
    except:
        pass
os.environ["PATH"] += os.pathsep + _ffmpeg_dir

# Reload trigger 2
from Project.backend.database import get_db
from Project.backend.models import (Flight, Gate, Baggage, Turnaround, 
                                    GroundVehicle, FuelRecord, SecurityAlert, CargoShipment, 
                                    MaintenanceWorkOrder, TerminalStatus)

router = APIRouter(prefix="/api/ops", tags=["operations"])

# Lazy loaded globals
voice_ai_instance = None
ops_dataset = None

def get_voice_ai():
    global voice_ai_instance
    if voice_ai_instance is None:
        try:
            from Project.backend.services.Phase_7_voice_ai import AirportVoiceAI
            voice_ai_instance = AirportVoiceAI(whisper_model="base", enable_tts=True, refresh_kb=False)
        except Exception as e:
            print("Failed to load Voice AI:", e)
    return voice_ai_instance

def get_ops_dataset():
    global ops_dataset
    if ops_dataset is None:
        csv_path = Path("d:/AI_Internship/Project/backend/services/realistic_airport_dataset_improved.csv")
        if csv_path.exists():
            ops_dataset = pd.read_csv(csv_path).fillna("").head(50).to_dict(orient="records")
        else:
            ops_dataset = []
    return ops_dataset


# Pydantic models for responses
class FlightResponse(BaseModel):
    flight_no: str
    airline: str
    status: str
    gate: str
    terminal: str
    arrival: str
    departure: str
    class Config:
        orm_mode = True

class OpsQueryRequest(BaseModel):
    query: str

class BroadcastMessage(BaseModel):
    id: str
    team: str
    message: str
    timestamp: str

class TurnaroundUpdate(BaseModel):
    flight: str
    field: str
    value: bool

broadcast_messages = []
turnaround_override = {}

# We can create more response models, or just return dicts. We will use dicts for brevity in the demo.

@router.get("/flights")
def get_flights(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "flight_no": row["flight_id"],
            "airline": row["flight_id"][:2],
            "status": "Delayed" if float(row.get("arrival_delay_minutes", 0) or 0) > 0 else "On Time",
            "gate": row["gate"],
            "terminal": "T1" if "A" in row["gate"] else "T2" if "B" in row["gate"] else "T3",
            "arrival": row["timestamp"].split(" ")[1][:5] if " " in row["timestamp"] else "00:00",
            "departure": row["timestamp"].split(" ")[1][:5] if " " in row["timestamp"] else "00:00",
            "aircraft": row["aircraft_type"]
        } for row in data[:15]
    ]

@router.get("/gates")
def get_gates(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "gate_id": row["gate"],
            "status": "Occupied",
            "flight": row["flight_id"],
            "aircraft": row["aircraft_type"]
        } for row in data[:10]
    ]

@router.get("/baggage")
def get_baggage(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "bag_id": f"BG-{row['flight_id']}-{i}",
            "flight": row["flight_id"],
            "status": "Delayed" if float(row.get("baggage_delay_minutes", 0) or 0) > 0 else "Processing",
            "belt": f"B{i%5+1}",
            "delay_mins": row.get("baggage_delay_minutes", 0)
        } for i, row in enumerate(data[:12])
    ]

@router.get("/turnaround")
def get_turnaround(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    base = []
    for row in data[:10]:
        base.append({
            "flight": row["flight_id"],
            "cleaning": True,
            "catering": True,
            "fueling": False,
            "boarding": False,
            "pushback": False
        })
    for item in base:
        if item["flight"] in turnaround_override:
            item.update(turnaround_override[item["flight"]])
    return base

@router.post("/turnaround/update")
def update_turnaround(req: TurnaroundUpdate):
    if req.flight not in turnaround_override:
        turnaround_override[req.flight] = {}
    turnaround_override[req.flight][req.field] = req.value
    return {"status": "success"}

@router.get("/ramp")
def get_ramp(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "vehicle_id": f"TUG-{row['gate']}",
            "status": "In Use" if row["staff_availability"] != "High" else "Available",
            "location": f"Gate {row['gate']}",
            "staff_avail": row["staff_availability"]
        } for row in data[:10]
    ]

@router.get("/fuel")
def get_fuel(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "aircraft": row["aircraft_type"],
            "flight": row["flight_id"],
            "fuel_required": 5000 + (len(row["flight_id"]) * 1000),
            "fuel_loaded": 2000 + (int(float(row.get("fuel_trucks_available", 0) or 0)) * 500),
            "status": "Completed" if float(row.get("fuel_trucks_available", 0) or 0) > 4 else "In Progress"
        } for row in data[:10]
    ]

@router.get("/security")
def get_security(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "alert_id": f"SEC-{100+i}",
            "type": "Crowd Congestion" if row["peak_hour"] == 1 else "Routine Check",
            "location": f"Terminal {'1' if 'A' in row['gate'] else '2' if 'B' in row['gate'] else '3'} Security",
            "severity": "High" if row["peak_hour"] == 1 and int(float(row["passenger_count"] or 0)) > 200 else "Low",
            "passengers": row["passenger_count"]
        } for i, row in enumerate(data[:8])
    ]

@router.get("/cargo")
def get_cargo(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "cargo_id": f"CG-{row['flight_id']}",
            "shipment": "General Freight" if i%2==0 else "Priority Medical",
            "status": "Loaded" if float(row.get("baggage_delay_minutes", 0) or 0) == 0 else "Pending",
            "destination": row["flight_id"]
        } for i, row in enumerate(data[:8])
    ]

@router.get("/maintenance")
def get_maintenance(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "aircraft": row["aircraft_type"],
            "flight": row["flight_id"],
            "issue": "Routine Inspection" if i%3!=0 else "Engine Check",
            "priority": "High" if float(row.get("delay_probability", 0) or 0) > 0.3 else "Low",
            "status": "In Progress"
        } for i, row in enumerate(data[:6])
    ]

@router.get("/terminal")
def get_terminal(db: Session = Depends(get_db)):
    data = get_ops_dataset()
    if not data:
        return []
    return [
        {
            "terminal": "T1",
            "security_wait": int(sum([float(r["passenger_count"] or 0) for r in data[:5]]) / 50),
            "immigration_wait": 10,
            "occupancy": min(100, int(sum([float(r["passenger_count"] or 0) for r in data[:5]]) / 20))
        },
        {
            "terminal": "T2",
            "security_wait": int(sum([float(r["passenger_count"] or 0) for r in data[5:10]]) / 50),
            "immigration_wait": 15,
            "occupancy": min(100, int(sum([float(r["passenger_count"] or 0) for r in data[5:10]]) / 20))
        }
    ]

@router.post("/query")
def ops_ai_query(request: OpsQueryRequest):
    """Simulated Crew Operations AI Assistant -> Phase 7 Voice AI pipeline"""
    try:
        vai = get_voice_ai()
        if vai:
            # run_text utilizes the workflow and text-to-speech
            result = vai.run_text(request.query)
            ans = result.get("final_answer", "Analysis complete but no answer generated.")
            return {"answer": ans}
        else:
            return {"answer": "Voice AI subsystem unavailable. Check logs."}
    except Exception as e:
        return {"answer": f"AOCC Copilot error: {e}"}

@router.post("/voice-query")
async def ops_voice_query(file: UploadFile = File(...)):
    """Accepts audio blob, transcribes using Whisper, and runs Phase 7 Voice AI"""
    try:
        vai = get_voice_ai()
        if not vai:
            return {"answer": "Voice AI subsystem unavailable.", "query": ""}
            
        with tempfile.NamedTemporaryFile(delete=False, suffix=".webm") as tmp:
            tmp.write(await file.read())
            tmp_path = tmp.name
            
        # Transcribe directly to capture the raw text
        result_dict = vai.transcriber.transcribe_file(tmp_path)
        raw_text = result_dict.get("text", "")
        
        # Process through the AI pipeline and speak
        result = vai.process_query(raw_text)
        if result:
            console_out = vai.formatter.format_console(result, raw_text)
            print(console_out)
            spoken = vai.formatter.format_voice(result)
            vai.tts.speak(spoken)
            
        os.unlink(tmp_path)
        ans = result.get("final_answer", "Analysis complete but no answer generated.") if result else "Could not process audio."
        
        return {"answer": ans, "query": raw_text}
    except Exception as e:
        return {"answer": f"AOCC Copilot error: {e}", "query": "Audio Processing Error"}

@router.get("/broadcasts")
def get_broadcasts():
    return broadcast_messages

@router.post("/broadcasts")
def add_broadcast(msg: BroadcastMessage):
    broadcast_messages.append(msg.dict())
    return {"status": "success"}

@router.delete("/broadcasts/{msg_id}")
def delete_broadcast(msg_id: str):
    global broadcast_messages
    broadcast_messages = [m for m in broadcast_messages if m["id"] != msg_id]
    return {"status": "success"}
