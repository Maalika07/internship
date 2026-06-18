"use client";

import React, { useState, useEffect } from "react";
import { 
  PlaneTakeoff, Luggage, ShieldAlert, Wrench, Fuel, 
  Truck, Building2, Box, ArrowLeft, Activity, 
  Map as MapIcon, RotateCcw, AlertTriangle, Users, Clock, AlertCircle, MessageSquare, X, Send, Mic, MicOff
} from "lucide-react";
import Link from "next/link";
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area, LineChart, Line
} from "recharts";

const API_BASE_URL = "http://localhost:8000";

const DEPARTMENTS = [
  { id: "flight", name: "Flight Operations Control", icon: PlaneTakeoff, color: "text-blue-500" },
  { id: "baggage", name: "Baggage Services", icon: Luggage, color: "text-amber-500" },
  { id: "terminal", name: "Terminal Operations", icon: Building2, color: "text-emerald-500" },
  { id: "security", name: "Security Operations", icon: ShieldAlert, color: "text-red-500" },
  { id: "ground", name: "Ground Handling", icon: Truck, color: "text-cyan-500" },
  { id: "ramp", name: "Ramp Operations", icon: Activity, color: "text-fuchsia-500" },
  { id: "fuel", name: "Fuel Operations", icon: Fuel, color: "text-orange-500" },
  { id: "maintenance", name: "Aircraft Maintenance", icon: Wrench, color: "text-slate-400" },
  { id: "cargo", name: "Cargo Operations", icon: Box, color: "text-indigo-500" }
];

const COLORS = ['#06b6d4', '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6'];

export default function GroundOpsGateway() {
  const [activeView, setActiveView] = useState<string | null>(null); // "digital-twin" or department id
  const [userDeptId, setUserDeptId] = useState<string | null>(null);
  
  // Data States
  const [flights, setFlights] = useState<any[]>([]);
  const [baggage, setBaggage] = useState<any[]>([]);
  const [turnaround, setTurnaround] = useState<any[]>([]);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [terminal, setTerminal] = useState<any[]>([]);
  const [security, setSecurity] = useState<any[]>([]);
  const [ramp, setRamp] = useState<any[]>([]);
  const [fuel, setFuel] = useState<any[]>([]);
  const [cargo, setCargo] = useState<any[]>([]);
  
  // Digital Twin WebSocket Data
  const [twinData, setTwinData] = useState<{ aircraft: any[], vehicles: any[] }>({ aircraft: [], vehicles: [] });

  // Broadcast State
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [newBroadcast, setNewBroadcast] = useState("");

  // Assistant & Broadcast Modal States
  const [showAI, setShowAI] = useState(false);
  const [aiQuery, setAiQuery] = useState("");
  const [aiMessages, setAiMessages] = useState<{role: string, text: string}[]>([
    {role: "ai", text: "AOCC Copilot online. How can I assist with operations?"}
  ]);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);

  useEffect(() => {
    // Initial fetches
    fetchData();
    const interval = setInterval(fetchData, 5000);
    
    const userDept = localStorage.getItem("department");
    if (userDept) {
      const matched = DEPARTMENTS.find(d => d.name.toLowerCase().includes(userDept.toLowerCase()) || userDept.toLowerCase().includes(d.name.split(' ')[0].toLowerCase()));
      if (matched) {
        setActiveView(matched.id);
        setUserDeptId(matched.id);
      }
    }
    
    // Setup WebSocket for Digital Twin
    const ws = new WebSocket(`ws://localhost:8000/ws/digital-twin`);
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setTwinData(data);
    };

    return () => {
      clearInterval(interval);
      ws.close();
    };
  }, []);

  const fetchData = async () => {
    try {
      const [fRes, bRes, tRes, mRes, termRes, broadRes, secRes, rRes, fuelRes, cRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/ops/flights`),
        fetch(`${API_BASE_URL}/api/ops/baggage`),
        fetch(`${API_BASE_URL}/api/ops/turnaround`),
        fetch(`${API_BASE_URL}/api/ops/maintenance`),
        fetch(`${API_BASE_URL}/api/ops/terminal`),
        fetch(`${API_BASE_URL}/api/ops/broadcasts`),
        fetch(`${API_BASE_URL}/api/ops/security`),
        fetch(`${API_BASE_URL}/api/ops/ramp`),
        fetch(`${API_BASE_URL}/api/ops/fuel`),
        fetch(`${API_BASE_URL}/api/ops/cargo`),
      ]);
      setFlights(await fRes.json());
      setBaggage(await bRes.json());
      setTurnaround(await tRes.json());
      setMaintenance(await mRes.json());
      setTerminal(await termRes.json());
      setBroadcasts(await broadRes.json());
      setSecurity(await secRes.json());
      setRamp(await rRes.json());
      setFuel(await fuelRes.json());
      setCargo(await cRes.json());
    } catch (e) {
      console.error("Error fetching ops data", e);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBroadcast.trim()) return;
    
    const userDept = localStorage.getItem("department") || "System Admin";
    const msg = {
      id: Math.random().toString(36).substr(2, 9),
      team: userDept,
      message: newBroadcast,
      timestamp: new Date().toLocaleTimeString()
    };
    
    setNewBroadcast("");
    
    try {
      await fetch(`${API_BASE_URL}/api/ops/broadcasts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(msg)
      });
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    try {
      await fetch(`${API_BASE_URL}/api/ops/broadcasts/${id}`, { method: "DELETE" });
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleTurnaroundToggle = async (flightId: string, field: string, currentValue: boolean) => {
    // Optimistic update
    setTurnaround(prev => prev.map(t => t.flight === flightId ? { ...t, [field]: !currentValue } : t));
    try {
      await fetch(`${API_BASE_URL}/api/ops/turnaround/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flight: flightId, field, value: !currentValue })
      });
    } catch (e) {
      console.error(e);
      // Revert on error
      setTurnaround(prev => prev.map(t => t.flight === flightId ? { ...t, [field]: currentValue } : t));
    }
  };

  const handleAiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuery.trim()) return;
    
    const userQ = aiQuery;
    setAiMessages(prev => [...prev, { role: "user", text: userQ }]);
    setAiQuery("");
    setIsAiLoading(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/ops/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: userQ })
      });
      const data = await res.json();
      setAiMessages(prev => [...prev, { role: "ai", text: data.answer }]);
    } catch (err) {
      setAiMessages(prev => [...prev, { role: "ai", text: "Connection to Copilot lost." }]);
    } finally {
      setIsAiLoading(false);
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          stream.getTracks().forEach(track => track.stop());
          
          setIsAiLoading(true);
          setAiMessages(prev => [...prev, { role: "user", text: "🎤 [Processing Audio...]" }]);
          
          const formData = new FormData();
          formData.append("file", audioBlob, "query.webm");
          
          try {
            const res = await fetch(`${API_BASE_URL}/api/ops/voice-query`, {
              method: "POST",
              body: formData,
            });
            const data = await res.json();
            
            setAiMessages(prev => {
              const newMsgs = [...prev];
              newMsgs[newMsgs.length - 1] = { role: "user", text: `🎤 "${data.query}"` };
              return [...newMsgs, { role: "ai", text: data.answer }];
            });
          } catch (e) {
            setAiMessages(prev => {
              const newMsgs = [...prev];
              newMsgs[newMsgs.length - 1] = { role: "user", text: `🎤 [Audio Failed]` };
              return [...newMsgs, { role: "ai", text: "Failed to process audio query." }];
            });
          } finally {
            setIsAiLoading(false);
          }
        };

        mediaRecorder.start();
        setIsRecording(true);
      } catch (err) {
        console.error("Microphone access denied:", err);
        alert("Please allow microphone access to use Voice Mode.");
      }
    }
  };

  const currentDepartment = DEPARTMENTS.find(d => d.id === activeView);

  const renderDigitalTwin = () => {
    return (
      <div className="absolute inset-0 bg-[#00050A] p-6 overflow-hidden flex flex-col">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl text-white font-mono uppercase tracking-widest flex items-center gap-2">
            <MapIcon className="text-cyan-500" /> Airport Digital Twin
          </h2>
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-500 border border-cyan-500/30 px-3 py-1 rounded bg-cyan-500/10">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span> LIVE WEBSOCKET SYNC
          </div>
        </div>
        
        {/* Map Container */}
        <div className="flex-1 border border-neutral-800 rounded-xl relative overflow-hidden bg-[#030712]">
          <div className="absolute inset-0 bg-[url('/images/map-grid.png')] opacity-10 bg-center bg-cover pointer-events-none"></div>
          
          {/* Simulated Apron Elements */}
          <div className="absolute top-1/2 left-0 w-full h-[2px] bg-neutral-800/50"></div>
          <div className="absolute top-1/4 left-1/4 w-[50%] h-[50%] border-2 border-neutral-800/50 rounded-full opacity-20"></div>

          {/* Render Aircraft */}
          {twinData.aircraft.map((ac, idx) => (
            <div key={idx} 
                 className="absolute transition-all duration-1000 ease-in-out flex flex-col items-center"
                 style={{ 
                   left: `${20 + (idx * 30)}%`, 
                   top: `${30 + (idx * 15)}%` 
                 }}>
              <PlaneTakeoff size={32} className={ac.status === "Boarding" ? "text-emerald-500" : "text-blue-500 animate-pulse"} />
              <div className="bg-black/80 border border-neutral-700 text-[9px] font-mono p-1 rounded mt-1 text-center whitespace-nowrap">
                <span className="text-white font-bold">{ac.id}</span><br/>
                <span className="text-neutral-400">{ac.gate} | {ac.status}</span>
              </div>
            </div>
          ))}

          {/* Render Vehicles */}
          {twinData.vehicles.map((v, idx) => (
            <div key={idx} 
                 className="absolute transition-all duration-1000 ease-in-out flex items-center gap-1"
                 style={{ 
                   left: `${60 - (idx * 20)}%`, 
                   top: `${70 - (idx * 10)}%` 
                 }}>
              <Truck size={16} className="text-amber-500" />
              <span className="text-[8px] font-mono text-amber-400 bg-amber-500/10 px-1 border border-amber-500/20">{v.id}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderTurnaroundCmd = () => {
    return (
      <div className="p-6 space-y-6">
        <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-4 border-b border-white/10 pb-2">Turnaround Command Center</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {turnaround.map((t, idx) => {
            const stages = [
              { name: "cleaning", label: "Cleaning", state: t.cleaning },
              { name: "catering", label: "Catering", state: t.catering },
              { name: "fueling", label: "Fueling", state: t.fueling },
              { name: "boarding", label: "Boarding", state: t.boarding },
              { name: "pushback", label: "Pushback", state: t.pushback },
            ];
            const completed = stages.filter(s => s.state).length;
            const progress = (completed / stages.length) * 100;
            
            return (
              <div key={idx} className="bg-[#111827]/80 border border-white/5 rounded-xl p-5 shadow-lg">
                <div className="flex justify-between items-center mb-4">
                  <span className="text-xl font-mono font-bold text-cyan-400 flex items-center gap-2">
                    <PlaneTakeoff size={20} /> Flight {t.flight}
                  </span>
                  <span className="text-xs font-mono bg-neutral-800 text-neutral-300 px-2 py-1 rounded">
                    T- {45 - completed * 8} mins
                  </span>
                </div>
                
                {/* Progress Bar */}
                <div className="w-full bg-neutral-900 h-2 rounded-full mb-6 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-500" style={{ width: `${progress}%` }}></div>
                </div>

                <div className="space-y-3">
                  {stages.map(s => (
                    <div key={s.name} className="flex justify-between items-center text-sm font-mono">
                      <span className="text-neutral-400">{s.label}</span>
                      <button 
                        onClick={() => handleTurnaroundToggle(t.flight, s.name, s.state)}
                        className={`px-2 py-0.5 rounded text-xs border transition-colors ${
                          s.state 
                            ? 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20' 
                            : 'text-amber-500 border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 animate-pulse hover:animate-none'
                        }`}
                      >
                        {s.state ? 'Completed' : 'Pending'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderDashboard = () => {
    if (activeView === "digital-twin") return renderDigitalTwin();
    
    switch (activeView) {
      case "flight":
        return (
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-[#111827] border border-blue-900/50 p-4 rounded-lg flex flex-col justify-center">
                <span className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest mb-1">Active Flights</span>
                <span className="text-blue-400 font-mono text-3xl">{flights.length}</span>
              </div>
              <div className="bg-[#111827] border border-red-900/50 p-4 rounded-lg flex flex-col justify-center">
                <span className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest mb-1">Delayed</span>
                <span className="text-red-400 font-mono text-3xl flex gap-2">0</span>
              </div>
              <div className="bg-[#111827] border border-cyan-900/50 p-4 rounded-lg flex flex-col justify-center">
                <span className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest mb-1">On-Time %</span>
                <span className="text-cyan-400 font-mono text-3xl">100%</span>
              </div>
              <div className="bg-[#111827] border border-emerald-900/50 p-4 rounded-lg flex flex-col justify-center">
                <span className="text-neutral-500 text-[10px] font-bold uppercase tracking-widest mb-1">Total Pax</span>
                <span className="text-emerald-400 font-mono text-3xl">340</span>
              </div>
            </div>
            {/* Live Flight Board */}
            <div className="bg-[#111827]/80 border border-white/5 rounded-xl p-5">
              <h3 className="text-sm font-mono text-white tracking-widest uppercase mb-4 border-b border-white/10 pb-2">Live Flight Board</h3>
              <table className="w-full text-left text-sm font-mono">
                <thead className="text-neutral-500 uppercase text-[10px]">
                  <tr><th>Flight</th><th>Airline</th><th>Terminal</th><th>Gate</th><th>Arrival</th><th>Departure</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {flights.map((f, i) => (
                    <tr key={i} className="border-b border-white/5 text-neutral-300">
                      <td className="py-3 font-bold text-white">{f.flight_no}</td>
                      <td>{f.airline}</td>
                      <td>{f.terminal}</td>
                      <td><span className="bg-neutral-800 px-2 py-1 rounded border border-neutral-700">{f.gate}</span></td>
                      <td>{f.arrival}</td>
                      <td>{f.departure}</td>
                      <td><span className="text-cyan-400">{f.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      
      case "ground":
      case "ramp":
        return renderTurnaroundCmd();
        
      case "maintenance":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Active Work Orders</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {maintenance.map((m, i) => (
                <div key={i} className="bg-[#111827] border border-white/5 p-5 rounded-xl flex justify-between items-center">
                  <div>
                    <h4 className="text-cyan-400 font-mono font-bold text-lg mb-1">{m.aircraft}</h4>
                    <p className="text-sm text-neutral-400">{m.issue}</p>
                  </div>
                  <div className="text-right font-mono">
                    <div className={`text-xs px-2 py-1 rounded border mb-2 inline-block ${
                      m.priority === 'High' ? 'text-red-400 border-red-500/30 bg-red-500/10' : 'text-amber-400 border-amber-500/30 bg-amber-500/10'
                    }`}>
                      {m.priority} Priority
                    </div>
                    <div className="text-white text-sm">{m.status}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      
      case "baggage":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Baggage Operations Network</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {baggage.map((b, i) => (
                <div key={i} className="bg-[#111827] border border-white/5 p-5 rounded-xl">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-amber-500 font-mono font-bold">{b.bag_id}</span>
                    <span className={`text-xs px-2 py-1 rounded border font-mono ${b.status === 'Delayed' ? 'text-red-400 border-red-500/30 bg-red-500/10' : 'text-amber-400 border-amber-500/30 bg-amber-500/10'}`}>
                      {b.status}
                    </span>
                  </div>
                  <div className="text-sm font-mono text-neutral-400 space-y-1">
                    <div className="flex justify-between"><span>Flight:</span><span className="text-white">{b.flight}</span></div>
                    <div className="flex justify-between"><span>Belt:</span><span className="text-white">{b.belt}</span></div>
                    {b.delay_mins > 0 && <div className="flex justify-between text-red-400 mt-2"><span>Delay:</span><span>{b.delay_mins} mins</span></div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
        
      case "security":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Security Alerts & Telemetry</h3>
            <div className="grid grid-cols-1 gap-4">
              {security.map((s, i) => (
                <div key={i} className={`bg-[#111827] border p-5 rounded-xl flex justify-between items-center ${s.severity === 'High' ? 'border-red-500/50' : 'border-white/5'}`}>
                  <div className="flex items-center gap-4">
                    <div className={`p-3 rounded-full ${s.severity === 'High' ? 'bg-red-500/20 text-red-500' : 'bg-neutral-800 text-neutral-400'}`}>
                      <ShieldAlert size={20} />
                    </div>
                    <div>
                      <h4 className="text-white font-mono font-bold text-lg">{s.type}</h4>
                      <p className="text-sm text-neutral-400 font-mono">{s.location} | Active Pax: {s.passengers}</p>
                    </div>
                  </div>
                  <div className={`text-xs px-3 py-1 rounded border font-mono ${s.severity === 'High' ? 'text-red-400 border-red-500/30 bg-red-500/10 animate-pulse' : 'text-neutral-400 border-neutral-700'}`}>
                    {s.severity} Priority
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
        
      case "fuel":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Fuel Operations Status</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {fuel.map((f, i) => (
                <div key={i} className="bg-[#111827] border border-white/5 p-5 rounded-xl shadow-lg">
                  <div className="flex justify-between items-center mb-4">
                    <span className="text-orange-400 font-mono font-bold text-lg flex items-center gap-2"><Fuel size={18} /> {f.flight} ({f.aircraft})</span>
                    <span className={`text-xs px-2 py-1 rounded border font-mono ${f.status === 'Completed' ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'text-orange-400 border-orange-500/30 bg-orange-500/10'}`}>
                      {f.status}
                    </span>
                  </div>
                  <div className="w-full bg-neutral-900 h-2 rounded-full mb-2 overflow-hidden">
                    <div className="h-full bg-orange-500 transition-all duration-500" style={{ width: `${(f.fuel_loaded / f.fuel_required) * 100}%` }}></div>
                  </div>
                  <div className="flex justify-between text-xs font-mono text-neutral-400">
                    <span>{f.fuel_loaded} L</span>
                    <span>{f.fuel_required} L</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
        
      case "cargo":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Cargo Manifests</h3>
            <table className="w-full text-left text-sm font-mono bg-[#111827]/80 rounded-xl overflow-hidden">
              <thead className="bg-white/5 text-neutral-400 uppercase text-[10px]">
                <tr><th className="p-4">Cargo ID</th><th>Shipment Type</th><th>Destination</th><th>Status</th></tr>
              </thead>
              <tbody>
                {cargo.map((c, i) => (
                  <tr key={i} className="border-b border-white/5 text-neutral-300 hover:bg-white/5 transition-colors">
                    <td className="p-4 font-bold text-indigo-400">{c.cargo_id}</td>
                    <td>{c.shipment}</td>
                    <td>{c.destination}</td>
                    <td>
                      <span className={`text-[10px] px-2 py-1 rounded border ${c.status === 'Loaded' ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10'}`}>
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        
      case "terminal":
        return (
          <div className="p-6">
            <h3 className="text-lg font-mono text-white tracking-widest uppercase mb-6 border-b border-white/10 pb-2">Terminal Flow Control</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {terminal.map((t, i) => (
                <div key={i} className="bg-[#111827] border border-white/5 p-6 rounded-xl flex flex-col gap-6">
                  <div className="flex justify-between items-center">
                    <h4 className="text-emerald-400 font-mono font-bold text-2xl tracking-widest uppercase">Terminal {t.terminal}</h4>
                    <span className="text-xs font-mono text-neutral-500 uppercase tracking-widest">Live Flow</span>
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-black/50 p-3 rounded text-center border border-white/5">
                      <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider mb-2">Occupancy</div>
                      <div className={`text-2xl font-mono ${t.occupancy > 80 ? 'text-red-400' : 'text-emerald-400'}`}>{t.occupancy}%</div>
                    </div>
                    <div className="bg-black/50 p-3 rounded text-center border border-white/5">
                      <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider mb-2">Sec Wait</div>
                      <div className="text-2xl font-mono text-white">{t.security_wait}m</div>
                    </div>
                    <div className="bg-black/50 p-3 rounded text-center border border-white/5">
                      <div className="text-[10px] font-mono text-neutral-500 uppercase tracking-wider mb-2">Imm Wait</div>
                      <div className="text-2xl font-mono text-white">{t.immigration_wait}m</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      
      default:
        // Generic fallback for other departments
        if (!currentDepartment) return null;
        return (
          <div className="flex flex-col items-center justify-center h-[60vh] text-center">
            <currentDepartment.icon size={64} className={`${currentDepartment.color} opacity-20 mb-6`} />
            <h2 className="text-2xl text-white font-mono tracking-widest uppercase mb-2">{currentDepartment.name}</h2>
            <p className="text-neutral-500 font-mono text-sm max-w-md">
              Live telemetry link established. Metrics are currently nominal. Real-time graphs will populate during active incidents.
            </p>
          </div>
        );
    }
  };

  return (
    <main className="min-h-screen bg-[#030712] text-slate-200 font-sans selection:bg-cyan-500/30">
      {/* AOCC BANNER */}
      <header className="bg-black border-b border-neutral-900 px-6 py-4 sticky top-0 z-50 flex justify-between items-center">
        <div>
          <h1 className="text-white font-mono font-bold tracking-[0.2em] text-sm md:text-base uppercase">Chennai AOCC</h1>
          <h2 className="text-cyan-500 font-mono text-[10px] tracking-widest mt-1 uppercase">Command Center Secure Link</h2>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/crew/login" className="text-neutral-500 hover:text-white transition-colors text-xs font-mono uppercase">Terminate Session</Link>
        </div>
      </header>

      {!activeView ? (
        // DASHBOARD SELECTION GRID
        <div className="max-w-6xl mx-auto px-4 py-12">
          <div className="flex justify-between items-end mb-12 border-b border-white/5 pb-6">
            <div>
              <h3 className="text-white text-3xl font-light tracking-wide mb-2">Welcome, Commander.</h3>
              <p className="text-neutral-500 font-mono text-xs tracking-widest uppercase">Select operational vector</p>
            </div>
            <button 
              onClick={() => setActiveView("digital-twin")}
              className="bg-blue-600/20 border border-blue-500/50 text-blue-400 hover:bg-blue-600/40 hover:text-white px-6 py-3 rounded-lg flex items-center gap-2 transition-all font-mono text-sm uppercase tracking-wider"
            >
              <MapIcon size={18} /> Launch Digital Twin
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {DEPARTMENTS.map((dept) => (
              <button 
                key={dept.id}
                onClick={() => setActiveView(dept.id)}
                className="group relative bg-[#0a0f1c] border border-white/5 hover:border-cyan-500/50 p-8 flex flex-col items-start transition-all duration-300 overflow-hidden text-left"
              >
                <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808005_1px,transparent_1px),linear-gradient(to_bottom,#80808005_1px,transparent_1px)] bg-[size:14px_14px] pointer-events-none"></div>
                <dept.icon className={`w-8 h-8 ${dept.color} mb-6 relative z-10 opacity-70 group-hover:opacity-100 group-hover:scale-110 transition-all`} />
                <h4 className="text-white font-mono text-sm font-bold tracking-widest uppercase relative z-10">
                  {dept.name}
                </h4>
                <div className="mt-4 flex items-center gap-2 text-[10px] font-mono text-neutral-500 uppercase tracking-widest group-hover:text-cyan-400 transition-colors">
                  <Activity size={10} /> Enter Module
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        // ACTIVE VIEW
        <div className="flex h-[calc(100vh-76px)]">
          {/* SIDEBAR */}
          <div className="w-64 bg-[#0a0f1c] border-r border-white/5 hidden md:flex flex-col overflow-y-auto z-20">
            <div className="p-4 border-b border-white/5 text-neutral-500 text-[10px] uppercase tracking-widest font-bold">
              Operations Array
            </div>
            {DEPARTMENTS.map(dept => (
              <button 
                key={dept.id} 
                onClick={() => setActiveView(dept.id)}
                className={`p-4 border-b border-white/5 flex items-center gap-3 transition-colors text-left ${activeView === dept.id ? 'bg-cyan-900/20 border-l-2 border-l-cyan-500' : 'hover:bg-white/5'}`}
              >
                <dept.icon size={16} className={dept.color} />
                <span className={`text-xs font-mono uppercase tracking-widest ${activeView === dept.id ? 'text-white' : 'text-neutral-400'}`}>{dept.name}</span>
              </button>
            ))}
          </div>

          {/* MAIN CONTENT */}
          <div className="flex-1 flex flex-col relative">
            <div className="bg-[#0a0f1c] border-b border-white/5 px-6 py-3 flex items-center justify-between z-10">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setActiveView(null)}
                  className="p-1.5 hover:bg-white/5 rounded text-neutral-400 hover:text-white transition-colors flex items-center gap-2"
                >
                  <ArrowLeft size={16} /> <span className="text-[10px] uppercase font-bold tracking-wider">Matrix</span>
                </button>
                <div className="h-4 w-px bg-white/10"></div>
                {activeView === "digital-twin" ? (
                  <h2 className="text-white font-mono tracking-widest uppercase text-xs font-bold flex items-center gap-2">
                    <MapIcon size={14} className="text-blue-500" /> Digital Twin Array
                  </h2>
                ) : (
                  <h2 className="text-white font-mono tracking-widest uppercase text-xs font-bold flex items-center gap-2">
                    {currentDepartment && <currentDepartment.icon size={14} className={currentDepartment.color} />}
                    {currentDepartment?.name}
                  </h2>
                )}
              </div>
              
              <div className="font-mono text-[9px] text-neutral-500 tracking-widest uppercase flex items-center gap-4">
                <span>Sync Protocol: Active</span>
                <div className="flex items-center gap-2 text-emerald-500 bg-emerald-500/10 px-2 py-1 rounded border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping"></span> Live
                </div>
              </div>
            </div>
            
            <div className="flex-1 overflow-hidden bg-[#030712] relative flex flex-col md:flex-row">
              <div className="flex-1 overflow-auto">
                {renderDashboard()}
              </div>

              {/* AI COPILOT FIXED PANEL */}
              <div className="w-full md:w-80 bg-[#0a0f1c] border-l border-cyan-500/20 flex flex-col border-t md:border-t-0">
                <div className="p-4 border-b border-cyan-500/20 bg-[#111827]">
                  <h3 className="text-cyan-400 font-mono text-xs uppercase tracking-widest font-bold flex items-center gap-2">
                    <Activity size={14} className="animate-pulse" /> AOCC Copilot (Phase 1-7)
                  </h3>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {aiMessages.map((msg, idx) => (
                    <div key={idx} className={`text-xs font-mono p-3 rounded-lg ${msg.role === 'ai' ? 'bg-cyan-900/20 text-cyan-100 border border-cyan-500/20 ml-0 mr-4' : 'bg-neutral-800 text-white ml-4 mr-0'}`}>
                      {msg.text}
                    </div>
                  ))}
                  {isAiLoading && <div className="text-cyan-500 text-[10px] font-mono animate-pulse">Processing telemetry...</div>}
                </div>
                <form onSubmit={handleAiSubmit} className="p-4 border-t border-cyan-500/20 bg-[#111827] flex flex-col gap-2">
                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      value={aiQuery} 
                      onChange={(e) => setAiQuery(e.target.value)} 
                      placeholder="Query operations..." 
                      className="flex-1 bg-black/50 border border-neutral-800 text-white font-mono text-xs p-3 rounded focus:outline-none focus:border-cyan-500"
                    />
                    <button 
                      type="button" 
                      onClick={toggleRecording}
                      className={`p-3 rounded transition-all ${isRecording ? 'bg-red-500/20 text-red-500 animate-pulse border border-red-500/50' : 'bg-neutral-800 text-neutral-400 hover:text-white border border-neutral-700'}`}
                      title="Voice Mode"
                    >
                      {isRecording ? <Mic size={16} /> : <MicOff size={16} />}
                    </button>
                  </div>
                  <button type="submit" className="w-full bg-cyan-600 hover:bg-cyan-500 text-black font-bold font-mono text-[10px] uppercase tracking-widest p-2 rounded transition-colors">
                    Query Copilot
                  </button>
                </form>
              </div>
            </div>
          
          {/* BROADCAST TOGGLE & WINDOW */}
          <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end">
            {showAI && (
              <div className="bg-[#0a0f1c]/95 border border-amber-500/30 backdrop-blur-xl w-80 h-96 rounded-2xl mb-4 shadow-[0_0_40px_rgba(245,158,11,0.15)] flex flex-col overflow-hidden">
                <div className="bg-amber-900/40 p-3 border-b border-amber-500/30 flex justify-between items-center">
                  <h4 className="text-amber-400 font-mono text-xs tracking-widest uppercase font-bold flex items-center gap-2">
                    <AlertCircle size={12} className="text-amber-500" /> Comm Link
                  </h4>
                  <button onClick={() => setShowAI(false)} className="text-neutral-400 hover:text-white"><X size={14}/></button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {broadcasts.map((b, i) => (
                    <div key={i} className="bg-[#111827] border border-white/10 rounded-lg p-3">
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-cyan-400 text-[10px] font-mono uppercase tracking-widest font-bold">{b.team}</span>
                        <span className="text-neutral-500 text-[9px] font-mono">{b.timestamp}</span>
                      </div>
                      <p className="text-white text-xs font-sans mb-3">{b.message}</p>
                      <button 
                        onClick={() => handleDeleteBroadcast(b.id)}
                        className="w-full py-1.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-[10px] font-mono uppercase tracking-widest hover:bg-emerald-500/20 transition-colors"
                      >
                        Resolve / Clear
                      </button>
                    </div>
                  ))}
                  {broadcasts.length === 0 && (
                    <div className="text-center text-neutral-600 text-[10px] font-mono uppercase tracking-widest mt-10">No active broadcasts</div>
                  )}
                </div>
                {userDeptId === activeView ? (
                  <form onSubmit={handleSendBroadcast} className="p-3 border-t border-white/5 flex gap-2">
                    <input 
                      type="text" 
                      value={newBroadcast} 
                      onChange={(e) => setNewBroadcast(e.target.value)} 
                      placeholder="Enter broadcast message..." 
                      className="flex-1 bg-black/50 border border-neutral-800 text-white font-mono text-xs p-2 rounded focus:outline-none focus:border-amber-500"
                    />
                    <button type="submit" disabled={!newBroadcast.trim()} className="bg-amber-600 hover:bg-amber-500 text-black px-3 rounded disabled:opacity-50 transition-colors">
                      <Send size={16}/>
                    </button>
                  </form>
                ) : (
                  <div className="p-3 border-t border-white/5 bg-[#111827] text-center text-[10px] font-mono text-neutral-500 uppercase tracking-widest">
                    Broadcast restricted to {currentDepartment?.name}
                  </div>
                )}
              </div>
            )}
            <button 
              onClick={() => setShowAI(!showAI)}
              className="bg-amber-600 hover:bg-amber-500 text-black w-12 h-12 rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(245,158,11,0.4)] transition-transform hover:scale-110"
            >
              <AlertCircle size={20} />
            </button>
          </div>
          </div>
        </div>
      )}
    </main>
  );
}
