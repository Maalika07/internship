"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Script from "next/script";
import { useRouter } from "next/navigation";
import { 
  Bot, Users, Activity, Mic, MicOff, Send, 
  Plane, TowerControl, Wrench, Fuel, BaggageClaim, Command, Bell, TriangleAlert as AlertTriangle, LogOut
} from "lucide-react";
import { apiFetch, clearSession, isAuthenticated } from "../../lib/api";

interface CrewFlight {
  id: string;
  route: string;
  gate: string;
  delay: number;
  status: string;
}

/** Enriched dataset record returned by GET /api/flights (fields used here). */
interface RawFlight {
  flight_id: string;
  route?: string;
  gate_id?: string;
  departure_delay_minutes?: number;
}

type ChartInstance = { destroy: () => void };
type ChartConstructor = new (ctx: unknown, config: unknown) => ChartInstance;

interface ChartWindow extends Window {
  Chart?: ChartConstructor;
  webkitAudioContext?: typeof AudioContext;
}

export default function UGOCCDashboard() {
  const router = useRouter();
  // --- DASHBOARD STATE ---
  const [activeTab, setActiveTab] = useState("flight");
  const [currentTime, setCurrentTime] = useState("--:-- --");
  const [broadcastVal, setBroadcastVal] = useState("");
  const [alertText, setAlertText] = useState("SYSTEM: Operations graph standing by. All systems nominal.");
  
  const [activeFlights, setActiveFlights] = useState(0);
  const [criticalDelays, setCriticalDelays] = useState(0);
  const [lastUpdated, setLastUpdated] = useState("Syncing Backend...");
  const [chartsLoaded, setChartsLoaded] = useState(false);
  const [flights, setFlights] = useState<CrewFlight[]>([]);

  const chartsRef = useRef<Record<string, ChartInstance | undefined>>({});

  // --- CHATBOT & VOICE STATE ---
  const [messages, setMessages] = useState<{ role: string; content: string; action?: string }[]>([
    { role: "ai", content: "Autonomous Ground Operations Agent online. I am connected to the Phase 6 LangGraph orchestrator. How can I assist?" }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);

  // --- 1. BACKEND DATA SYNCHRONIZATION ---
  useEffect(() => {
    if (!isAuthenticated(["crew", "admin"])) {
      router.replace("/crew/login");
      return;
    }

    const updateClock = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    };
    updateClock();
    const clockInt = setInterval(updateClock, 1000);

    const fetchBackendData = async () => {
      try {
        const res = await apiFetch("/api/flights");
        if (res.ok) {
          const data: RawFlight[] = await res.json();
          const mappedFlights = data.slice(0, 15).map((f) => {
            const delay = f.departure_delay_minutes ?? 0;
            return {
              id: f.flight_id,
              route: f.route || "Local Traffic",
              gate: f.gate_id || "TBD",
              delay,
              status: delay > 30 ? "critical" : delay > 10 ? "delayed" : "on-time",
            };
          });
          setFlights(mappedFlights);
          setActiveFlights(data.length);
          setCriticalDelays(
            data.filter((f) => (f.departure_delay_minutes ?? 0) > 30).length
          );
          const now = new Date();
          setLastUpdated("Updated " + now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }));
        }
      } catch {
        console.warn("Backend offline. Retrying in background...");
      }
    };
    
    fetchBackendData();
    const simInt = setInterval(fetchBackendData, 15000); 

    return () => { clearInterval(clockInt); clearInterval(simInt); };
  }, [router]);

  // --- 2. SECURE VOICE RECORDING (MediaRecorder -> Backend Whisper) ---
  const toggleListen = async () => {
    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        mediaRecorderRef.current.stop(); 
      }
      setIsListening(false);
      return;
    }

    try {
      // The browser will now only prompt when the user clicks the button
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        audioChunksRef.current = [];
        stream.getTracks().forEach(track => track.stop());
        await sendAudioToBackend(audioBlob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
    } catch {
      alert("Microphone denied. Click the Lock 🔒 icon in the URL bar to Allow access.");
    }
  };

  const sendAudioToBackend = async (audioBlob: Blob) => {
  setIsTyping(true);
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const AudioCtor = (window.AudioContext ||
      (window as ChartWindow).webkitAudioContext) as typeof AudioContext;
    const audioContext = new AudioCtor();
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    const wavBlob = audioBufferToWav(audioBuffer);

    const formData = new FormData();
    formData.append("audio", wavBlob, "voice_query.wav");

    const res = await apiFetch("/api/voice", {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      // FIX: Get the actual error message from the backend
      const errorData = await res.json(); 
      console.error("Backend Error Details:", errorData);
      throw new Error(errorData.detail || "Backend processing failed");
    }
    
    const data = await res.json();
    setMessages((prev) => [...prev, { role: "ai", content: data.final_answer }]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Caught error:", message);
    setMessages((prev) => [...prev, { role: "ai", content: `Error: ${message}` }]);
  } finally {
    setIsTyping(false);
  }
};

// Helper: Converts AudioBuffer to WAV Blob
function audioBufferToWav(buffer: AudioBuffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const data = buffer.getChannelData(0);
  const dataLength = data.length * bytesPerSample;
  
  const bufferView = new ArrayBuffer(44 + dataLength);
  const view = new DataView(bufferView);

  // Write WAV header
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  // Write PCM samples
  let offset = 44;
  for (let i = 0; i < data.length; i++) {
    const s = Math.max(-1, Math.min(1, data[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    offset += 2;
  }
  return new Blob([view], { type: "audio/wav" });
};
  

  // --- 3. CHAT TEXT SUBMISSION (Phase 6 LANGGRAPH) ---
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  const handleChatSubmit = async () => {
    if (!chatInput.trim()) return;
    
    const userText = chatInput.trim();
    setMessages((prev) => [...prev, { role: "user", content: userText }]);
    setChatInput("");
    setIsTyping(true);

    try {
      const res = await apiFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: userText }),
      });

      if (!res.ok) throw new Error("Backend connection failed");
      const data = await res.json();
      
      setMessages((prev) => [
        ...prev, 
        { 
          role: "ai", 
          content: data.final_answer || "Query processed by orchestration agent.", 
          action: data.rl_recommendation?.action || undefined 
        }
      ]);
    } catch (err) {
      console.error(err);
      setMessages((prev) => [...prev, { role: "ai", content: "Error: Connection to AI Engine refused. Verify main.py is running on port 8000." }]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleBroadcast = () => {
    if (!broadcastVal.trim()) return;
    setAlertText("BROADCAST: " + broadcastVal.trim());
    setBroadcastVal("");
  };

  // --- DATA FOR SECONDARY TABS ---
  const statusLabels: Record<string, React.ReactNode> = {
    "on-time": <span className="badge on-time">On Time</span>,
    delayed: <span className="badge delayed">Delayed</span>,
    critical: <span className="badge critical">Critical</span>,
  };

  const logEvents = [
    { time: "12:32", text: "QR297 cleared for pushback", detail: "Gate A12 — Runway 27R", color: "var(--teal)" },
    { time: "12:28", text: "EK204 delay issued", detail: "+22 min — weather hold", color: "var(--amber)" },
    { time: "12:21", text: "AA931 critical alert", detail: "Hydraulic pressure anomaly", color: "var(--red)" },
  ];

  const gates = [
    { num: "A1", flight: "QR297", status: "occupied" }, { num: "A2", flight: "", status: "empty" },
    { num: "A3", flight: "UA871", status: "occupied" }, { num: "A4", flight: "", status: "empty" },
    { num: "A5", flight: "BA112", status: "boarding" }, { num: "A6", flight: "", status: "maint" },
    { num: "A7", flight: "", status: "empty" }, { num: "A8", flight: "LH400", status: "occupied" },
    { num: "A9", flight: "", status: "empty" }, { num: "A10", flight: "SQ317", status: "boarding" },
    { num: "B1", flight: "", status: "empty" }, { num: "B2", flight: "SQ317", status: "occupied" },
    { num: "B3", flight: "", status: "maint" }, { num: "B4", flight: "", status: "empty" },
    { num: "B5", flight: "CX888", status: "boarding" }, { num: "B6", flight: "", status: "empty" },
  ];

  const gateAssigns = [
    { flight: "TK001", gate: "A2", eta: "14:50", pax: 285 },
    { flight: "MH370", gate: "A4", eta: "15:10", pax: 192 },
    { flight: "QF11", gate: "B6", eta: "15:40", pax: 350 },
    { flight: "VS201", gate: "B8", eta: "16:05", pax: 264 },
  ];

  const maintItems = [
    { sev: "critical", icon: "ti-alert-circle", title: "B77W REG-N447BA – Hydraulic System", detail: "Pressure drop detected in System A – Bay 3", eta: "Ongoing", crew: "Crew 7" },
    { sev: "critical", icon: "ti-engine", title: "A321 REG-G2201 – Engine #2 Inspection", detail: "FOD suspected after landing – Bay 1", eta: "90 min", crew: "Crew 2" },
    { sev: "warning", icon: "ti-bolt", title: "B738 REG-D4491 – APU Fault", detail: "Auxiliary power unit diagnostics required", eta: "45 min", crew: "Crew 4" },
    { sev: "routine", icon: "ti-oil", title: "B737 REG-J3320 – Routine Service", detail: "600hr oil change and filter replacement", eta: "1h 00m", crew: "Crew 11" },
  ];

  const sysRisks = [
    { label: "Hydraulics", pct: 42, cls: "fill-amber" },
    { label: "Engines", pct: 28, cls: "fill-amber" },
    { label: "Avionics", pct: 18, cls: "fill-teal" },
    { label: "Landing Gear", pct: 15, cls: "fill-teal" },
    { label: "Pneumatics", pct: 9, cls: "fill-green" },
  ];

  const fuelOps = [
    { truck: "F-03", aircraft: "QR297", gate: "A12", vol: "65,000 kg", etc: "13:38", status: "fueling" },
    { truck: "F-07", aircraft: "SQ317", gate: "B2", vol: "85,000 kg", etc: "13:52", status: "fueling" },
    { truck: "F-11", aircraft: "LH400", gate: "A8", vol: "42,000 kg", etc: "14:05", status: "fueling" },
  ];

  const belts = [
    { id: "Belt 1", flight: "QR297", bags: 312, done: 285, rate: 48 },
    { id: "Belt 2", flight: "BA112", bags: 280, done: 280, rate: 0 },
    { id: "Belt 3", flight: "EK204", bags: 390, done: 142, rate: 62 },
  ];

  const bagFlights = [
    { flight: "QR297", total: 260, loaded: 238, status: "loading" },
    { flight: "SQ317", total: 195, loaded: 195, status: "loaded" },
    { flight: "LH400", total: 310, loaded: 87, status: "loading" },
  ];

  // --- CHART RENDERING ---
  useEffect(() => {
    const Chart = (window as ChartWindow).Chart;
    if (!chartsLoaded || !Chart) return;
    
    const monoFamily =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--font-jetbrains")
        .trim() || "monospace";

    const chartDefaults = {
      color: "rgba(79,70,229,0.8)",
      gridColor: "rgba(79,70,229,0.06)",
      textColor: "#a3a3a3",
      tickFont: { family: monoFamily, size: 11 },
    };

    const makeChart = (id: string, type: string, labels: string[], data: number[], color: string, label: string) => {
      const ctx = document.getElementById(id) as HTMLCanvasElement;
      if (!ctx) return;
      chartsRef.current[id]?.destroy();
      chartsRef.current[id] = new Chart(ctx, {
        type,
        data: {
          labels,
          datasets: [{
            label, data,
            backgroundColor: color || "rgba(79,70,229,0.15)",
            borderColor: color ? color.replace("0.15", "0.9") : "rgba(79,70,229,0.9)",
            borderWidth: 2, fill: type === "line", tension: 0.4,
            pointRadius: 3, pointBackgroundColor: "#4f46e5",
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { grid: { color: chartDefaults.gridColor }, ticks: { color: chartDefaults.textColor, font: chartDefaults.tickFont } },
            y: { grid: { color: chartDefaults.gridColor }, ticks: { color: chartDefaults.textColor, font: chartDefaults.tickFont } },
          },
        },
      });
    };

    if (activeTab === "flight") makeChart("throughputChart", "line", ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00"], [42, 68, 81, 77, 92, 87], "rgba(79,70,229,0.15)", "Flights");
    if (activeTab === "gate") makeChart("gateChart", "bar", ["T-A", "T-B", "T-C", "T-D", "T-E"], [88, 72, 65, 91, 58], "rgba(59,130,246,0.2)", "Utilization %");
    if (activeTab === "maint") makeChart("riskChart", "line", ["Jan", "Feb", "Mar", "Apr", "May", "Jun"], [18, 22, 19, 25, 20, 24], "rgba(245,158,11,0.15)", "Risk %");
    if (activeTab === "fuel") makeChart("fuelChart", "line", ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00"], [280, 310, 265, 390, 415, 350, 420, 388], "rgba(249,115,22,0.15)", "k gal/hr");
    if (activeTab === "bag") makeChart("bagChart", "bar", ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00"], [2800, 3400, 3100, 3900, 4200, 3700], "rgba(168,85,247,0.2)", "Bags/hr");
  }, [chartsLoaded, activeTab]);

  return (
    <div className="flex h-screen w-full bg-[#050505] overflow-hidden font-sans text-[#f5f5f5]">
      {/* Chart.js runtime (fonts are provided globally by next/font in the root layout) */}
      <Script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js" strategy="afterInteractive" onLoad={() => setChartsLoaded(true)} />

      {/* Raw CSS Injection */}
      <style dangerouslySetInnerHTML={{__html: `
        :root {
          --bg: #030712; --bg2: #080c14; --bg3: rgba(255, 255, 255, 0.02); --bg4: rgba(255, 255, 255, 0.04);
          --border: rgba(6, 182, 212, 0.15); --border2: rgba(6, 182, 212, 0.3);
          --teal: #06b6d4; --teal2: #0891b2; --teal3: rgba(6, 182, 212, 0.1);
          --amber: #f59e0b; --red: #ef4444; --blue: #3b82f6; --green: #10b981;
          --text: #f8fafc; --text2: #94a3b8; --text3: #64748b;
          --mono: var(--font-jetbrains), monospace; --sans: var(--font-inter), sans-serif;
        }
        body { background-color: var(--bg); background-image: radial-gradient(circle at 50% 0%, rgba(6, 182, 212, 0.15) 0%, transparent 50%), radial-gradient(circle at 100% 100%, rgba(59, 130, 246, 0.1) 0%, transparent 50%); color: var(--text); }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        
        .topbar { display: flex; align-items: center; justify-content: space-between; padding: 0 24px; height: 56px; background: var(--bg2); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 100; }
        .logo { display: flex; align-items: center; gap: 10px; }
        .logo-icon { width: 32px; height: 32px; background: var(--teal3); border: 1px solid var(--border2); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: var(--teal); font-size: 16px; }
        .logo-text { font-weight: 700; font-size: 17px; color: var(--teal); letter-spacing: 0.04em; }
        .logo-sub { font-size: 11px; color: var(--text2); letter-spacing: 0.06em; text-transform: uppercase; }
        
        .status-badge { display: flex; align-items: center; gap: 7px; background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.3); border-radius: 6px; padding: 6px 14px; font-size: 13px; color: #22c55e; font-weight: 500; }
        .status-dot { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; animation: pulse 2s infinite; }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
        
        .clock { font-family: var(--mono); font-size: 14px; color: var(--text2); }
        .nav { display: flex; align-items: center; gap: 2px; padding: 0 24px; height: 48px; background: var(--bg2); border-bottom: 1px solid var(--border); }
        .nav-btn { display: flex; align-items: center; gap: 7px; padding: 6px 16px; border-radius: 6px; border: none; background: transparent; color: var(--text2); font-family: var(--sans); font-size: 13px; font-weight: 500; cursor: pointer; transition: all 0.15s; letter-spacing: 0.01em; }
        .nav-btn:hover { background: var(--teal3); color: var(--text); }
        .nav-btn.active { background: var(--teal); color: #050505; font-weight: 700; }
        
        .alert-bar { display: flex; align-items: center; justify-content: space-between; padding: 8px 24px; background: rgba(245,158,11,0.06); border-bottom: 1px solid rgba(245,158,11,0.2); gap: 16px; }
        .broadcast-input { background: var(--bg3); border: 1px solid var(--border); border-radius: 6px; padding: 6px 12px; color: var(--text); font-size: 13px; width: 260px; outline: none; }
        .broadcast-input:focus { border-color: var(--teal2); }
        .broadcast-btn { background: var(--teal); border: none; border-radius: 6px; padding: 7px 14px; color: #050505; font-weight: 700; font-size: 13px; cursor: pointer; display: flex; align-items: center; gap: 6px; }
        
        .main { padding: 20px 24px; }
        .section-label { font-size: 11px; color: var(--text3); letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 4px; }
        .section-title { font-size: 26px; font-weight: 700; color: var(--text); margin-bottom: 20px; }
        
        .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 24px; }
        .kpi-card { background: var(--bg3); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--border); border-radius: 16px; padding: 20px; display: flex; flex-direction: column; position: relative; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); box-shadow: 0 4px 24px -4px rgba(0,0,0,0.5); overflow: hidden; }
        .kpi-card:hover { transform: translateY(-4px); box-shadow: 0 12px 32px -4px rgba(6, 182, 212, 0.2); border-color: var(--border2); }
        .kpi-card::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px; background: linear-gradient(90deg, transparent, var(--teal), transparent); opacity: 0; transition: opacity 0.3s; }
        .kpi-card:hover::before { opacity: 1; }
        .kpi-card.teal::before { background: linear-gradient(90deg, transparent, var(--teal), transparent); }
        .kpi-card.amber::before { background: linear-gradient(90deg, transparent, var(--amber), transparent); }
        .kpi-card.orange::before { background: linear-gradient(90deg, transparent, #f97316, transparent); }
        .kpi-card.blue::before { background: linear-gradient(90deg, transparent, var(--blue), transparent); }
        .kpi-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
        .kpi-label { font-size: 13px; color: var(--text2); font-weight: 600; letter-spacing: 0.03em; text-transform: uppercase; }
        .kpi-icon { width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 18px; box-shadow: inset 0 0 10px rgba(255,255,255,0.05); }
        .kpi-icon.teal { background: linear-gradient(135deg, rgba(6,182,212,0.2), rgba(6,182,212,0.05)); color: var(--teal); border: 1px solid rgba(6,182,212,0.2); }
        .kpi-icon.amber { background: linear-gradient(135deg, rgba(245,158,11,0.2), rgba(245,158,11,0.05)); color: var(--amber); border: 1px solid rgba(245,158,11,0.2); }
        .kpi-icon.orange { background: linear-gradient(135deg, rgba(249,115,22,0.2), rgba(249,115,22,0.05)); color: #f97316; border: 1px solid rgba(249,115,22,0.2); }
        .kpi-icon.blue { background: linear-gradient(135deg, rgba(59,130,246,0.2), rgba(59,130,246,0.05)); color: var(--blue); border: 1px solid rgba(59,130,246,0.2); }
        .kpi-value { font-size: 32px; font-weight: 800; font-family: var(--mono); color: var(--text); text-shadow: 0 0 20px rgba(255,255,255,0.1); }
        .kpi-sub { font-size: 12px; color: var(--text2); margin-top: 6px; }
        
        .panel-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
        .panel-grid.three { grid-template-columns: 2fr 1fr 1fr; }
        .panel { background: var(--bg3); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--border); border-radius: 16px; overflow: hidden; box-shadow: 0 8px 32px -8px rgba(0,0,0,0.5); transition: border-color 0.3s; }
        .panel:hover { border-color: rgba(6, 182, 212, 0.25); }
        .panel-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(0,0,0,0.2); }
        .panel-title { font-size: 15px; font-weight: 700; color: var(--text); letter-spacing: 0.02em; }
        .panel-sub { font-size: 12px; color: var(--text2); }
        .panel-body { padding: 20px; }
        
        .ft { width: 100%; border-collapse: collapse; font-size: 13px; }
        .ft thead tr { border-bottom: 1px solid var(--border); }
        .ft th { padding: 8px 10px; text-align: left; color: var(--text2); font-weight: 500; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; }
        .ft td { padding: 10px 10px; border-bottom: 1px solid rgba(79,70,229,0.05); vertical-align: middle; }
        .ft tr:hover td { background: rgba(79,70,229,0.03); }
        .flight-id { font-family: var(--mono); font-weight: 600; color: var(--teal); font-size: 13px; }
        
        .badge { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 4px; }
        .badge.on-time { background: rgba(34,197,94,0.12); color: #22c55e; }
        .badge.delayed { background: rgba(245,158,11,0.12); color: var(--amber); }
        .badge.critical { background: rgba(239,68,68,0.12); color: var(--red); }
        .badge.boarding { background: rgba(59,130,246,0.12); color: var(--blue); }
        .badge.pending { background: rgba(120,120,120,0.12); color: #888; }
        .badge.fueling { background: rgba(249,115,22,0.12); color: #f97316; }
        .badge.loaded { background: rgba(34,197,94,0.12); color: #22c55e; }
        .badge.loading { background: rgba(59,130,246,0.12); color: var(--blue); }

        .timeline { display: flex; flex-direction: column; gap: 0; }
        .tl-item { display: flex; gap: 12px; padding: 10px 0; border-bottom: 1px solid rgba(79,70,229,0.05); }
        .tl-time { font-family: var(--mono); font-size: 12px; color: var(--text2); min-width: 55px; }
        .tl-dot-col { display: flex; flex-direction: column; align-items: center; gap: 0; }
        .tl-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; }
        .tl-line { width: 1px; flex: 1; background: var(--border); margin: 3px 0; }
        .tl-text { font-size: 13px; color: var(--text); }
        .tl-detail { font-size: 11px; color: var(--text2); margin-top: 2px; }
        
        .chart-wrap { position: relative; width: 100%; height: 200px; }
        
        .gate-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
        .gate-card { border-radius: 8px; padding: 10px 8px; text-align: center; border: 1px solid; transition: all 0.15s; }
        .gate-card.occupied { background: rgba(79,70,229,0.08); border-color: rgba(79,70,229,0.3); }
        .gate-card.boarding { background: rgba(59,130,246,0.08); border-color: rgba(59,130,246,0.3); }
        .gate-card.empty { background: var(--bg4); border-color: var(--border); }
        .gate-card.maint { background: rgba(168,85,247,0.08); border-color: rgba(168,85,247,0.3); }
        .gate-num { font-family: var(--mono); font-size: 14px; font-weight: 700; }
        .gate-card.occupied .gate-num { color: var(--teal); }
        .gate-card.boarding .gate-num { color: var(--blue); }
        .gate-card.empty .gate-num { color: var(--text3); }
        .gate-card.maint .gate-num { color: #a855f7; }
        .gate-flight { font-size: 10px; color: var(--text2); margin-top: 3px; font-family: var(--mono); }
        .gate-status { font-size: 10px; margin-top: 4px; text-transform: capitalize; }
        .gate-card.occupied .gate-status { color: var(--teal); }
        .gate-card.boarding .gate-status { color: var(--blue); }
        .gate-card.empty .gate-status { color: var(--text3); }
        .gate-card.maint .gate-status { color: #a855f7; }

        .maint-list { display: flex; flex-direction: column; gap: 8px; }
        .maint-item { display: flex; gap: 12px; align-items: flex-start; padding: 12px; background: var(--bg4); border-radius: 8px; border-left: 3px solid; }
        .maint-item.critical { border-left-color: var(--red); }
        .maint-item.warning { border-left-color: var(--amber); }
        .maint-item.routine { border-left-color: var(--blue); }
        .maint-item.ok { border-left-color: var(--green); }
        .mi-icon { width: 32px; height: 32px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 15px; flex-shrink: 0; }
        .maint-item.critical .mi-icon { background: rgba(239,68,68,0.12); color: var(--red); }
        .maint-item.warning .mi-icon { background: rgba(245,158,11,0.12); color: var(--amber); }
        .maint-item.routine .mi-icon { background: rgba(59,130,246,0.12); color: var(--blue); }
        .maint-item.ok .mi-icon { background: rgba(34,197,94,0.12); color: var(--green); }
        .mi-info { flex: 1; }
        .mi-title { font-size: 13px; font-weight: 600; color: var(--text); margin-bottom: 2px; }
        .mi-detail { font-size: 11px; color: var(--text2); }
        .mi-right { text-align: right; }
        .mi-eta { font-family: var(--mono); font-size: 12px; color: var(--text); }
        .mi-crew { font-size: 11px; color: var(--text2); }

        .fuel-meter { display: flex; flex-direction: column; gap: 10px; }
        .fuel-row { display: flex; align-items: center; gap: 10px; }
        .fuel-label { font-size: 12px; color: var(--text2); min-width: 90px; }
        .fuel-track { flex: 1; height: 8px; background: var(--bg4); border-radius: 4px; overflow: hidden; }
        .fuel-fill { height: 100%; border-radius: 4px; }
        .fuel-val { font-family: var(--mono); font-size: 12px; color: var(--text); min-width: 42px; text-align: right; }

        .belt-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .belt-card { background: var(--bg4); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
        .belt-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
        .belt-id { font-family: var(--mono); font-size: 13px; font-weight: 700; color: var(--teal); }
        .belt-flight { font-size: 11px; color: var(--text2); }
        .belt-body { display: flex; flex-direction: column; gap: 6px; }
        .belt-stat { display: flex; justify-content: space-between; font-size: 12px; }
        .belt-key { color: var(--text2); }
        .belt-num { font-family: var(--mono); font-weight: 600; color: var(--text); }

        .progress-bar { width: 100%; height: 4px; background: var(--bg4); border-radius: 2px; overflow: hidden; }
        .progress-fill { height: 100%; border-radius: 2px; transition: width 0.5s; }
        .fill-green { background: #22c55e; }
        .fill-amber { background: var(--amber); }
        .fill-teal { background: var(--teal); }

        /* Custom Scrollbar for Dashboard areas */
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(79,70,229,0.3); border-radius: 4px; }
      `}} />

      {/* ===== LEFT COLUMN: UGOCC MAIN DASHBOARD ===== */}
      <div className="flex-1 h-full overflow-y-auto relative custom-scrollbar bg-[#050505]">
        
        <div className="topbar">
          <div className="logo">
            <div className="logo-icon"><Command size={18} /></div>
            <div>
              <div className="logo-text">UGOCC</div>
              <div className="logo-sub">Unified Command</div>
            </div>
          </div>
          <div className="clock">{currentTime}</div>
          <div className="status-badge"><span className="status-dot"></span>Nominal</div>
        </div>

        <nav className="nav" role="navigation">
          <button className={`nav-btn ${activeTab === "flight" ? "active" : ""}`} onClick={() => setActiveTab("flight")}>
            <Plane size={16} /> Flight Ops
          </button>
          <button className={`nav-btn ${activeTab === "gate" ? "active" : ""}`} onClick={() => setActiveTab("gate")}>
            <TowerControl size={16} /> Gate Control
          </button>
          <button className={`nav-btn ${activeTab === "maint" ? "active" : ""}`} onClick={() => setActiveTab("maint")}>
            <Wrench size={16} /> Maintenance
          </button>
          <button className={`nav-btn ${activeTab === "fuel" ? "active" : ""}`} onClick={() => setActiveTab("fuel")}>
            <Fuel size={16} /> Fueling
          </button>
          <button className={`nav-btn ${activeTab === "bag" ? "active" : ""}`} onClick={() => setActiveTab("bag")}>
            <BaggageClaim size={16} /> Baggage
          </button>
        </nav>

        <div className="alert-bar">
          <div className="flex items-center gap-2 text-amber-500 font-medium text-[13px]">
            <Bell size={16} /> {alertText}
          </div>
          <div className="broadcast-row flex flex-wrap items-center gap-3">
            <input 
              className="broadcast-input" 
              placeholder="Broadcast alert to all units..." 
              value={broadcastVal}
              onChange={(e) => setBroadcastVal(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleBroadcast()}
            />
            <button className="broadcast-btn" onClick={handleBroadcast}>
              <Send size={14} /> Broadcast
            </button>
            <Link href="/" className="broadcast-btn bg-[#0f172a] text-white border-transparent hover:bg-[#111827]">
              <Users size={14} /> Passenger Portal
            </Link>
            <button
              className="broadcast-btn bg-[#2a0808] text-red-400 border border-red-900/50 hover:bg-[#3a0b0b]"
              onClick={() => { clearSession(); router.replace("/crew/login"); }}
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>

        <div className="main">
          {/* ===== 1. FLIGHT OPS TABS ===== */}
          {activeTab === "flight" && (
            <div>
              <div className="section-label">Smart Airport Operations</div>
              <div className="section-title">Flight Routing Matrix</div>
              
              <div className="kpi-grid">
                <div className="kpi-card teal">
                  <div className="kpi-top">
                    <span className="kpi-label">Active Flights</span>
                    <div className="kpi-icon teal"><Plane size={20} /></div>
                  </div>
                  <div className="kpi-value">{activeFlights.toLocaleString()}</div>
                  <div className="kpi-sub">{lastUpdated}</div>
                </div>
                <div className="kpi-card amber">
                  <div className="kpi-top">
                    <span className="kpi-label">Critical Delays</span>
                    <div className="kpi-icon amber"><AlertTriangle size={20} /></div>
                  </div>
                  <div className="kpi-value">{criticalDelays}</div>
                  <div className="kpi-sub">Graph analysis detected</div>
                </div>
                <div className="kpi-card blue">
                  <div className="kpi-top">
                    <span className="kpi-label">Graph DB Sync</span>
                    <div className="kpi-icon blue"><Activity size={20} /></div>
                  </div>
                  <div className="kpi-value text-blue-400">ONLINE</div>
                  <div className="kpi-sub">Port 8000 Active</div>
                </div>
              </div>

              <div className="panel-grid three">
                <div className="panel">
                  <div className="panel-header">
                    <div>
                      <div className="panel-title">Operations Board</div>
                      <div className="panel-sub">Sourced from Graph Database</div>
                    </div>
                  </div>
                  <div className="panel-body p-0 overflow-y-auto max-h-[400px] custom-scrollbar">
                    <table className="ft w-full">
                      <thead className="bg-[#050505] sticky top-0 shadow-md">
                        <tr><th className="pl-4">Flight</th><th>Route</th><th>Gate</th><th>Delay</th><th>Status</th></tr>
                      </thead>
                      <tbody>
                        {flights.length === 0 ? (
                          <tr><td colSpan={5} className="text-center py-8 text-[#a3a3a3] animate-pulse">Syncing AI Brain...</td></tr>
                        ) : (
                          flights.map((f, i) => (
                            <tr key={i}>
                              <td className="pl-4"><span className="flight-id">{f.id}</span></td>
                              <td style={{ fontSize: "12px", color: "var(--text2)" }}>{f.route}</td>
                              <td style={{ fontFamily: "var(--mono)", fontSize: "12px", color: "var(--text)" }}>{f.gate}</td>
                              <td style={{ fontFamily: "var(--mono)", fontSize: "12px", color: f.delay > 30 ? "var(--red)" : "var(--text)" }}>
                                {f.delay > 0 ? `+${f.delay}m` : "—"}
                              </td>
                              <td>{statusLabels[f.status]}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <div><div className="panel-title">System Log</div><div className="panel-sub">Real-time alerts</div></div>
                  </div>
                  <div className="panel-body">
                    <div className="timeline">
                      {logEvents.map((e, i) => (
                        <div className="tl-item" key={i}>
                          <span className="tl-time">{e.time}</span>
                          <div className="tl-dot-col">
                            <div className="tl-dot" style={{ background: e.color }}></div>
                            {i < logEvents.length - 1 && <div className="tl-line"></div>}
                          </div>
                          <div>
                            <div className="tl-text">{e.text}</div>
                            <div className="tl-detail">{e.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <div><div className="panel-title">Throughput</div><div className="panel-sub">Historical flow</div></div>
                  </div>
                  <div className="panel-body">
                    <div className="chart-wrap">
                      <canvas id="throughputChart"></canvas>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===== 2. GATE CONTROL TAB ===== */}
          {activeTab === "gate" && (
            <div>
              <div className="section-label">Terminal Operations</div>
              <div className="section-title">Gate Control</div>
              <div className="kpi-grid">
                <div className="kpi-card teal">
                  <div className="kpi-top"><span className="kpi-label">Gates In Use</span><div className="kpi-icon teal"><TowerControl size={20} /></div></div>
                  <div className="kpi-value">34</div><div className="kpi-sub">of 50 gates total</div>
                </div>
                <div className="kpi-card blue">
                  <div className="kpi-top"><span className="kpi-label">Boarding Now</span><div className="kpi-icon blue"><Users size={20} /></div></div>
                  <div className="kpi-value">8</div><div className="kpi-sub">gates boarding</div>
                </div>
                <div className="kpi-card amber">
                  <div className="kpi-top"><span className="kpi-label">Maintenance Hold</span><div className="kpi-icon amber"><AlertTriangle size={20} /></div></div>
                  <div className="kpi-value">3</div><div className="kpi-sub">gates blocked</div>
                </div>
                <div className="kpi-card orange">
                  <div className="kpi-top"><span className="kpi-label">Available</span><div className="kpi-icon orange"><Plane size={20} /></div></div>
                  <div className="kpi-value">13</div><div className="kpi-sub">ready for assignment</div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div><div className="panel-title">Terminal A – Gate Map</div><div className="panel-sub">Live gate status</div></div>
                  <div className="flex gap-4 text-xs text-[#a3a3a3]">
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#4f46e5] rounded-full opacity-60"></span>Occupied</span>
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#3b82f6] rounded-full opacity-60"></span>Boarding</span>
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#a855f7] rounded-full opacity-60"></span>Maintenance</span>
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#525252] rounded-full opacity-60"></span>Empty</span>
                  </div>
                </div>
                <div className="panel-body">
                  <div className="gate-grid">
                    {gates.map((g, i) => (
                      <div key={i} className={`gate-card ${g.status}`}>
                        <div className="gate-num">{g.num}</div>
                        <div className="gate-flight">{g.flight || "—"}</div>
                        <div className="gate-status">{g.status}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="panel-grid" style={{ marginTop: "16px" }}>
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Upcoming Assignments</div></div>
                  <div className="panel-body p-0 overflow-y-auto max-h-[300px] custom-scrollbar">
                    <table className="ft">
                      <thead className="bg-[#050505] sticky top-0"><tr><th className="pl-4">Flight</th><th>Gate</th><th>ETA</th><th>Pax</th><th>Action</th></tr></thead>
                      <tbody>
                        {gateAssigns.map((a, i) => (
                          <tr key={i}>
                            <td className="pl-4"><span className="flight-id">{a.flight}</span></td>
                            <td style={{ fontFamily: "var(--mono)", fontSize: "12px" }}>{a.gate}</td>
                            <td style={{ fontFamily: "var(--mono)", fontSize: "12px" }}>{a.eta}</td>
                            <td style={{ fontSize: "12px", color: "var(--text2)" }}>{a.pax}</td>
                            <td><span className="badge on-time">Assign</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Gate Utilization</div><div className="panel-sub">Today</div></div>
                  <div className="panel-body">
                    <div className="chart-wrap"><canvas id="gateChart"></canvas></div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===== 3. MAINTENANCE TAB ===== */}
          {activeTab === "maint" && (
            <div>
              <div className="section-label">Ground Equipment</div>
              <div className="section-title">Maintenance Center</div>
              <div className="kpi-grid">
                <div className="kpi-card amber">
                  <div className="kpi-top"><span className="kpi-label">Open Work Orders</span><div className="kpi-icon amber"><Wrench size={20} /></div></div>
                  <div className="kpi-value">1,512</div><div className="kpi-sub">20% avg risk</div>
                </div>
                <div className="kpi-card teal">
                  <div className="kpi-top"><span className="kpi-label">Resolved Today</span><div className="kpi-icon teal"><Activity size={20} /></div></div>
                  <div className="kpi-value">247</div><div className="kpi-sub">+12% vs yesterday</div>
                </div>
                <div className="kpi-card orange">
                  <div className="kpi-top"><span className="kpi-label">Critical Items</span><div className="kpi-icon orange"><AlertTriangle size={20} /></div></div>
                  <div className="kpi-value">18</div><div className="kpi-sub">require immediate attention</div>
                </div>
                <div className="kpi-card blue">
                  <div className="kpi-top"><span className="kpi-label">Technicians On Shift</span><div className="kpi-icon blue"><Users size={20} /></div></div>
                  <div className="kpi-value">84</div><div className="kpi-sub">across 6 bays</div>
                </div>
              </div>

              <div className="panel-grid">
                <div className="panel">
                  <div className="panel-header">
                    <div><div className="panel-title">Active Work Orders</div><div className="panel-sub">Priority sorted</div></div>
                  </div>
                  <div className="panel-body max-h-[350px] overflow-y-auto custom-scrollbar">
                    <div className="maint-list">
                      {maintItems.map((m, i) => (
                        <div key={i} className={`maint-item ${m.sev}`}>
                          <div className="mi-icon"><Wrench size={16} /></div>
                          <div className="mi-info">
                            <div className="mi-title">{m.title}</div>
                            <div className="mi-detail">{m.detail}</div>
                          </div>
                          <div className="mi-right">
                            <div className="mi-eta">{m.eta}</div>
                            <div className="mi-crew">{m.crew}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Risk by System</div><div className="panel-sub">Fleet-wide</div></div>
                  <div className="panel-body">
                    <div className="chart-wrap"><canvas id="riskChart"></canvas></div>
                    <div style={{ marginTop: "14px" }}>
                      <div className="fuel-meter">
                        {sysRisks.map((s, i) => (
                          <div className="fuel-row" key={i}>
                            <span className="fuel-label">{s.label}</span>
                            <div className="fuel-track"><div className={`fuel-fill ${s.cls}`} style={{ width: `${s.pct}%` }}></div></div>
                            <span className="fuel-val">{s.pct}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===== 4. FUELING TAB ===== */}
          {activeTab === "fuel" && (
            <div>
              <div className="section-label">Ground Services</div>
              <div className="section-title">Fueling Operations</div>
              <div className="kpi-grid">
                <div className="kpi-card teal">
                  <div className="kpi-top"><span className="kpi-label">Total Dispensed</span><div className="kpi-icon teal"><Fuel size={20} /></div></div>
                  <div className="kpi-value">2.4M</div><div className="kpi-sub">gallons – JetA1</div>
                </div>
                <div className="kpi-card blue">
                  <div className="kpi-top"><span className="kpi-label">Active Trucks</span><div className="kpi-icon blue"><Activity size={20} /></div></div>
                  <div className="kpi-value">22</div><div className="kpi-sub">of 30 fleet</div>
                </div>
                <div className="kpi-card amber">
                  <div className="kpi-top"><span className="kpi-label">Awaiting Fuel</span><div className="kpi-icon amber"><Plane size={20} /></div></div>
                  <div className="kpi-value">7</div><div className="kpi-sub">aircraft queued</div>
                </div>
                <div className="kpi-card orange">
                  <div className="kpi-top"><span className="kpi-label">Avg Fuel Time</span><div className="kpi-icon orange"><TowerControl size={20} /></div></div>
                  <div className="kpi-value">18m</div><div className="kpi-sub">target: 15m</div>
                </div>
              </div>

              <div className="panel-grid">
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Tank Levels</div><div className="panel-sub">Storage facility</div></div>
                  <div className="panel-body">
                    <div className="fuel-meter">
                      <div className="fuel-row"><span className="fuel-label">Tank Alpha</span><div className="fuel-track"><div className="fuel-fill fill-teal" style={{ width: "82%" }}></div></div><span className="fuel-val">82%</span></div>
                      <div className="fuel-row"><span className="fuel-label">Tank Bravo</span><div className="fuel-track"><div className="fuel-fill fill-teal" style={{ width: "67%" }}></div></div><span className="fuel-val">67%</span></div>
                      <div className="fuel-row"><span className="fuel-label">Tank Charlie</span><div className="fuel-track"><div className="fuel-fill fill-amber" style={{ width: "34%" }}></div></div><span className="fuel-val">34%</span></div>
                      <div className="fuel-row"><span className="fuel-label">Tank Delta</span><div className="fuel-track"><div className="fuel-fill fill-teal" style={{ width: "91%" }}></div></div><span className="fuel-val">91%</span></div>
                      <div className="fuel-row"><span className="fuel-label">SAF Blend</span><div className="fuel-track"><div className="fuel-fill fill-blue" style={{ width: "55%" }}></div></div><span className="fuel-val">55%</span></div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-[#4f46e5]/20 text-xs text-amber-500">
                      ⚠ Tank Charlie below 40% threshold — resupply scheduled 16:30
                    </div>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Active Fueling Ops</div></div>
                  <div className="panel-body p-0 overflow-y-auto max-h-[250px] custom-scrollbar">
                    <table className="ft">
                      <thead className="bg-[#050505] sticky top-0"><tr><th className="pl-4">Truck</th><th>Aircraft</th><th>Gate</th><th>Volume</th><th>ETC</th><th>Status</th></tr></thead>
                      <tbody>
                        {fuelOps.map((f, i) => (
                          <tr key={i}>
                            <td className="pl-4 font-mono text-[#4f46e5]">{f.truck}</td>
                            <td><span className="flight-id">{f.aircraft}</span></td>
                            <td className="font-mono">{f.gate}</td>
                            <td className="text-[#a3a3a3]">{f.vol}</td>
                            <td className="font-mono">{f.etc}</td>
                            <td>{f.status === "fueling" ? <span className="badge fueling">Fueling</span> : <span className="badge pending">Queued</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="panel mt-4">
                <div className="panel-header"><div className="panel-title">Fueling Rate – Last 8 Hours</div></div>
                <div className="panel-body"><div className="chart-wrap"><canvas id="fuelChart"></canvas></div></div>
              </div>
            </div>
          )}

          {/* ===== 5. BAGGAGE TAB ===== */}
          {activeTab === "bag" && (
            <div>
              <div className="section-label">Ground Handling</div>
              <div className="section-title">Baggage Operations</div>
              <div className="kpi-grid">
                <div className="kpi-card teal">
                  <div className="kpi-top"><span className="kpi-label">Bags Processed</span><div className="kpi-icon teal"><BaggageClaim size={20} /></div></div>
                  <div className="kpi-value">48,320</div><div className="kpi-sub">today</div>
                </div>
                <div className="kpi-card amber">
                  <div className="kpi-top"><span className="kpi-label">Mishandled</span><div className="kpi-icon amber"><AlertTriangle size={20} /></div></div>
                  <div className="kpi-value">12</div><div className="kpi-sub">0.025% rate</div>
                </div>
                <div className="kpi-card blue">
                  <div className="kpi-top"><span className="kpi-label">Active Belts</span><div className="kpi-icon blue"><Activity size={20} /></div></div>
                  <div className="kpi-value">18</div><div className="kpi-sub">of 24 carousel systems</div>
                </div>
                <div className="kpi-card orange">
                  <div className="kpi-top"><span className="kpi-label">Security Holds</span><div className="kpi-icon orange"><Command size={20} /></div></div>
                  <div className="kpi-value">3</div><div className="kpi-sub">pending clearance</div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header"><div className="panel-title">Carousel Status</div><div className="panel-sub">All active belts</div></div>
                <div className="panel-body">
                  <div className="belt-grid">
                    {belts.map((b, i) => {
                      const pct = Math.round((b.done / b.bags) * 100);
                      const fillCls = pct === 100 ? "fill-green" : pct > 70 ? "fill-teal" : "fill-amber";
                      return (
                        <div className="belt-card" key={i}>
                          <div className="belt-header">
                            <span className="belt-id">{b.id}</span>
                            <span className="belt-flight">{b.flight}</span>
                          </div>
                          <div className="progress-bar mb-2"><div className={`progress-fill ${fillCls}`} style={{ width: `${pct}%` }}></div></div>
                          <div className="belt-body">
                            <div className="belt-stat"><span className="belt-key">Collected</span><span className="belt-num">{b.done}/{b.bags}</span></div>
                            <div className="belt-stat"><span className="belt-key">Rate</span><span className="belt-num">{b.rate > 0 ? b.rate + "/min" : "Complete"}</span></div>
                            <div className="belt-stat"><span className="belt-key">Progress</span><span className="belt-num">{pct}%</span></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="panel-grid mt-4">
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Loading Progress</div></div>
                  <div className="panel-body p-0 overflow-y-auto max-h-[300px] custom-scrollbar">
                    <table className="ft">
                      <thead className="bg-[#050505] sticky top-0"><tr><th className="pl-4">Flight</th><th>Total Bags</th><th>Loaded</th><th>Progress</th><th>Status</th></tr></thead>
                      <tbody>
                        {bagFlights.map((f, i) => {
                          const pct = Math.round((f.loaded / f.total) * 100);
                          const fc = pct === 100 ? "fill-green" : pct > 50 ? "fill-teal" : "fill-amber";
                          return (
                            <tr key={i}>
                              <td className="pl-4"><span className="flight-id">{f.flight}</span></td>
                              <td className="font-mono">{f.total}</td>
                              <td className="font-mono">{f.loaded}</td>
                              <td className="min-w-[100px]">
                                <div className="progress-bar"><div className={`progress-fill ${fc}`} style={{ width: `${pct}%` }}></div></div>
                                <span className="text-[11px] text-[#a3a3a3]">{pct}%</span>
                              </td>
                              <td>{f.status === "loaded" ? <span className="badge loaded">Loaded</span> : f.status === "loading" ? <span className="badge loading">Loading</span> : <span className="badge pending">Pending</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="panel">
                  <div className="panel-header"><div className="panel-title">Throughput</div></div>
                  <div className="panel-body"><div className="chart-wrap"><canvas id="bagChart"></canvas></div></div>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* ===== RIGHT COLUMN: ALWAYS-ON AI CHATBOT (PHASE 6 & 7 LINK) ===== */}
      <aside className="w-[420px] h-full flex-shrink-0 bg-[#030712]/80 backdrop-blur-3xl border-l border-cyan-500/20 flex flex-col shadow-[-20px_0_50px_rgba(6,182,212,0.1)] z-50">
        
        <div className="h-16 border-b border-[#4f46e5]/20 bg-[#050505] flex items-center justify-between px-6 shrink-0">
          <div className="flex items-center gap-3">
            <div className="bg-[#4f46e5]/10 p-2 rounded-lg border border-[#4f46e5]/30 text-[#4f46e5]">
              <Bot size={20} />
            </div>
            <div>
              <h2 className="font-bold text-[#f5f5f5] text-[15px]">AI Copilot</h2>
              <p className="text-[10px] text-[#4f46e5] font-mono tracking-widest">LANGGRAPH + RL ENGINE</p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-green-500/10 px-2 py-1 rounded border border-green-500/20">
             <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
             <span className="text-[10px] font-bold text-green-500">LIVE</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 custom-scrollbar">
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
              <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center border shadow-sm ${
                msg.role === "user" ? "bg-[#1a1a1a] border-white/10 text-[#a3a3a3]" : "bg-[#4f46e5] border-[#4f46e5] text-[#050505]"
              }`}>
                {msg.role === "user" ? <Users size={14} /> : <Bot size={14} />}
              </div>
              
              <div className={`flex flex-col max-w-[85%] ${msg.role === "user" ? "items-end" : "items-start"}`}>
                <div className={`px-4 py-3 text-[14px] leading-relaxed shadow-md ${
                  msg.role === "user"
                  ? "bg-[#1a1a1a] text-[#f5f5f5] border border-white/10 rounded-2xl rounded-tr-sm font-medium"
                  : "bg-[#111111] text-[#f5f5f5] border border-[#4f46e5]/30 rounded-2xl rounded-tl-sm"
                }`}>
                  {msg.content}
                </div>
                
                {msg.action && (
                  <div className="mt-3 flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[12px] font-mono px-3 py-2.5 rounded-lg w-full shadow-sm">
                    <Activity size={16} className="flex-shrink-0" />
                    <span><strong className="text-white">RL ACTION:</strong> {msg.action}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
          
          {isTyping && (
            <div className="flex gap-3 items-center">
              <div className="w-8 h-8 rounded-full bg-[#4f46e5]/20 border border-[#4f46e5]/40 text-[#4f46e5] flex items-center justify-center">
                <Bot size={14} />
              </div>
              <div className="bg-[#111111] border border-[#4f46e5]/20 rounded-full px-4 py-2 flex gap-1 shadow-md">
                <span className="w-1.5 h-1.5 bg-[#4f46e5] rounded-full animate-bounce"></span>
                <span className="w-1.5 h-1.5 bg-[#4f46e5] rounded-full animate-bounce" style={{ animationDelay: "0.2s" }}></span>
                <span className="w-1.5 h-1.5 bg-[#4f46e5] rounded-full animate-bounce" style={{ animationDelay: "0.4s" }}></span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="p-5 bg-[#030712]/90 border-t border-cyan-500/20 shrink-0 shadow-[0_-10px_30px_rgba(0,0,0,0.5)]">
          <div className="flex items-end gap-2 bg-white/5 border border-cyan-500/30 rounded-2xl p-2 focus-within:border-cyan-400 transition-all shadow-inner backdrop-blur-md">
            
            <button 
              onClick={toggleListen}
              className={`p-3 rounded-xl transition-all duration-300 ${
                isListening 
                ? "bg-red-500 text-white shadow-[0_0_20px_rgba(239,68,68,0.6)] animate-pulse scale-105" 
                : "bg-white/10 text-slate-300 hover:bg-cyan-500/20 hover:text-cyan-400 hover:scale-105"
              }`}
              title="Toggle Voice Input"
            >
              {isListening ? <Mic size={20} /> : <MicOff size={20} />}
            </button>
            
            <textarea
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleChatSubmit();
                }
              }}
              placeholder={isListening ? "Recording... Click mic to send." : "Ask AI Copilot to analyze operations..."}
              className="flex-1 bg-transparent text-[14px] text-[#f5f5f5] placeholder-[#a3a3a3]/60 outline-none resize-none min-h-[44px] max-h-[120px] py-2.5 px-2"
              rows={1}
            />

            <button
              onClick={handleChatSubmit}
              disabled={!chatInput.trim() || isTyping}
              className="p-3 bg-[#4f46e5] text-[#050505] rounded-lg hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-[0_0_10px_rgba(79,70,229,0.2)]"
            >
              <Send size={20} className="ml-0.5" />
            </button>
          </div>
          <div className="text-center mt-3 flex items-center justify-center gap-2">
            <span className="text-[10px] text-[#a3a3a3] font-mono font-medium">SECURE CONNECTION: PORT 8000</span>
          </div>
        </div>
      </aside>
    </div>
  );
}