"use client";

import React, { useState } from "react";
import { ShieldCheck, ArrowRight, Lock, Key, User, Activity, Globe, Database, Cpu } from "lucide-react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, errorMessage, readError, saveSession } from "../../../lib/api";

const DEPARTMENTS = [
  { id: "flight_operations", label: "Flight Operations" },
  { id: "ground_handling", label: "Ground Handling" },
  { id: "ramp_operations", label: "Ramp Operations" },
  { id: "baggage_services", label: "Baggage Services" },
  { id: "terminal_operations", label: "Terminal Operations" },
  { id: "security", label: "Security" },
  { id: "cargo_operations", label: "Cargo Operations" },
  { id: "fuel_management", label: "Fuel Management" },
  { id: "aircraft_maintenance", label: "Aircraft Maintenance" },
];

export default function CrewLogin() {
  const router = useRouter();
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  
  // Crew State
  const [crewId, setCrewId] = useState("");
  const [password, setPassword] = useState("");
  const [department, setDepartment] = useState(DEPARTMENTS[0].id);
  const [secretKey, setSecretKey] = useState("");
  
  // Admin State
  const [adminId, setAdminId] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  
  // OTP State
  const [otp, setOtp] = useState("");
  const [debugCode, setDebugCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    
    try {
      const endpoint = isAdminMode ? `${API_BASE_URL}/api/admin/login` : `${API_BASE_URL}/api/crew/login`;
      const body = isAdminMode 
        ? { admin_id: adminId, password: adminPassword }
        : { employee_id: crewId.trim().toUpperCase(), password, department, secret_key: secretKey };
        
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      
      if (!res.ok) throw new Error(await readError(res, "Authentication failed"));
      const data = await res.json();

      if (data.status === "2fa_required") {
        setStep("otp");
        setDebugCode(data.debug_code || "");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    
    try {
      const endpoint = isAdminMode ? `${API_BASE_URL}/api/admin/verify-otp` : `${API_BASE_URL}/api/crew/verify-otp`;
      const body = isAdminMode 
        ? { admin_id: adminId, code: otp }
        : { employee_id: crewId.trim().toUpperCase(), code: otp };
        
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      
      if (!res.ok) throw new Error(await readError(res, "Invalid OTP"));
      const data = await res.json();
      
      saveSession({
        token: data.access_token,
        role: data.role,
        name: data.name,
        department: data.department,
      });
      
      router.push(isAdminMode ? "/admin" : "/crew");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#00050A] text-white flex overflow-hidden font-mono">
      {/* Background Tech Effects */}
      <div
        className="absolute inset-0 opacity-[0.04] pointer-events-none"
        style={{
          backgroundImage:
            "linear-gradient(to right, #22d3ee 1px, transparent 1px), linear-gradient(to bottom, #22d3ee 1px, transparent 1px)",
          backgroundSize: "42px 42px",
        }}
      />
      
      {/* Top Navigation */}
      <div className="absolute top-0 w-full p-6 flex justify-end items-center z-50">
        <button 
          onClick={() => { setIsAdminMode(!isAdminMode); setStep("credentials"); setError(""); }}
          className={`text-[10px] uppercase tracking-widest px-4 py-2 border transition-all ${
            isAdminMode 
              ? "border-red-500 text-red-500 bg-red-500/10" 
              : "border-neutral-700 text-neutral-500 hover:border-white hover:text-white"
          }`}
        >
          {isAdminMode ? "Exit Admin Mode" : "Admin Login"}
        </button>
      </div>

      {/* Left Panel: AOCC Information */}
      <div className="hidden lg:flex w-1/2 flex-col justify-center p-16 relative border-r border-neutral-900 bg-[#00050A] z-10">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_center,rgba(0,200,255,0.4)_0%,transparent_70%)] pointer-events-none"></div>
        
        <div className="mb-12">
          <h1 className="text-3xl font-bold tracking-widest uppercase mb-4 text-transparent bg-clip-text bg-gradient-to-r from-cyan-500 to-blue-500">
            Chennai International Airport
          </h1>
          <h2 className="text-xl tracking-wider text-neutral-300 border-l-4 border-cyan-500 pl-4 py-1">
            Airport Operations Control Center
          </h2>
        </div>
        
        <p className="text-neutral-400 text-sm tracking-wide leading-relaxed max-w-lg mb-12">
          Real-Time Airport Management Platform. Access is strictly restricted to authorized personnel. All connections are monitored and encrypted.
        </p>

        <div className="grid grid-cols-2 gap-6 max-w-lg opacity-60">
          <div className="flex items-center gap-4">
            <Activity className="text-emerald-500" size={20} />
            <span className="text-xs uppercase tracking-wider">Live Telemetry</span>
          </div>
          <div className="flex items-center gap-4">
            <Globe className="text-blue-500" size={20} />
            <span className="text-xs uppercase tracking-wider">Digital Twin Sync</span>
          </div>
          <div className="flex items-center gap-4">
            <Database className="text-fuchsia-500" size={20} />
            <span className="text-xs uppercase tracking-wider">Secure Databases</span>
          </div>
          <div className="flex items-center gap-4">
            <Cpu className="text-amber-500" size={20} />
            <span className="text-xs uppercase tracking-wider">AI Co-Pilot Active</span>
          </div>
        </div>
      </div>

      {/* Right Panel: Login Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8 relative z-10">
        <div className={`w-full max-w-md p-10 border bg-black/50 backdrop-blur-md shadow-2xl relative ${
          isAdminMode ? "border-red-900/50 shadow-[0_0_50px_-10px_rgba(220,38,38,0.2)]" : "border-cyan-900/50 shadow-[0_0_50px_-10px_rgba(6,182,212,0.1)]"
        }`}>
          {/* Top corner accents */}
          <div className={`absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 ${isAdminMode ? "border-red-500" : "border-cyan-500"}`}></div>
          <div className={`absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 ${isAdminMode ? "border-red-500" : "border-cyan-500"}`}></div>
          <div className={`absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 ${isAdminMode ? "border-red-500" : "border-cyan-500"}`}></div>
          <div className={`absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 ${isAdminMode ? "border-red-500" : "border-cyan-500"}`}></div>

          <div className="text-center mb-10">
            <ShieldCheck size={40} className={`mx-auto mb-4 ${isAdminMode ? "text-red-500" : "text-cyan-500"}`} />
            <h3 className="text-lg font-bold tracking-widest uppercase mb-1">
              {isAdminMode ? "Admin Authentication" : "Secure Crew Access"}
            </h3>
            <p className="text-[10px] text-neutral-500 tracking-widest uppercase">
              {step === "credentials" ? "Provide Initial Credentials" : "Two-Factor Verification Required"}
            </p>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/50 text-red-500 p-3 text-xs tracking-wider mb-6 text-center">
              [ERROR] {error}
            </div>
          )}

          {step === "credentials" ? (
            <form onSubmit={handleCredentialSubmit} className="space-y-6">
              {!isAdminMode ? (
                <>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <User size={12} /> Crew ID
                    </label>
                    <input 
                      type="text" 
                      value={crewId} onChange={(e) => setCrewId(e.target.value)} required
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-cyan-500 transition-colors placeholder:text-neutral-700"
                      placeholder="e.g. EMP1001"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <Lock size={12} /> Password
                    </label>
                    <input 
                      type="password" 
                      value={password} onChange={(e) => setPassword(e.target.value)} required
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-cyan-500 transition-colors"
                      placeholder="••••••••"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <Activity size={12} /> Department
                    </label>
                    <select 
                      value={department} onChange={(e) => setDepartment(e.target.value)} required
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-cyan-500 transition-colors appearance-none"
                    >
                      {DEPARTMENTS.map(d => <option key={d.id} value={d.id} className="bg-neutral-900">{d.label}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <Key size={12} /> Department Secret Key <span className="text-neutral-700">(optional)</span>
                    </label>
                    <input 
                      type="password" 
                      value={secretKey} onChange={(e) => setSecretKey(e.target.value)}
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-cyan-500 transition-colors"
                      placeholder="Optional second factor"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <User size={12} /> Admin ID
                    </label>
                    <input 
                      type="text" 
                      value={adminId} onChange={(e) => setAdminId(e.target.value)} required
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-red-500 transition-colors placeholder:text-neutral-700"
                      placeholder="e.g. ADMIN1"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                      <Lock size={12} /> Password
                    </label>
                    <input 
                      type="password" 
                      value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} required
                      className="w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none focus:border-red-500 transition-colors"
                      placeholder="••••••••"
                    />
                  </div>
                </>
              )}
              
              <button 
                type="submit" disabled={loading}
                className={`w-full p-4 mt-4 uppercase tracking-[0.2em] text-xs font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50 ${
                  isAdminMode 
                    ? "bg-red-900/40 text-red-500 hover:bg-red-900/60 border border-red-500/50" 
                    : "bg-cyan-900/40 text-cyan-500 hover:bg-cyan-900/60 border border-cyan-500/50"
                }`}
              >
                {loading ? "Authenticating..." : "Continue"} <ArrowRight size={14} />
              </button>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-6">
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-neutral-500 tracking-widest flex items-center gap-2">
                  <Key size={12} /> One-Time Passcode
                </label>
                <input 
                  type="text" 
                  value={otp} onChange={(e) => setOtp(e.target.value)} required
                  className={`w-full bg-neutral-900/50 border border-neutral-800 text-white p-3 text-sm focus:outline-none transition-colors text-center font-bold tracking-[0.5em] ${
                    isAdminMode ? "focus:border-red-500" : "focus:border-cyan-500"
                  }`}
                  placeholder="000000"
                  maxLength={6}
                />
                <p className="text-[9px] text-neutral-600 mt-2 text-center uppercase tracking-widest">
                  Check secure terminal for the 6-digit code.
                </p>
                {debugCode && (
                  <p className="text-[10px] text-cyan-400 mt-1 text-center tracking-widest">
                    DEMO CODE: {debugCode}
                  </p>
                )}
              </div>
              <button 
                type="submit" disabled={loading}
                className={`w-full p-4 mt-4 uppercase tracking-[0.2em] text-xs font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50 ${
                  isAdminMode 
                    ? "bg-red-500 text-black hover:bg-red-400" 
                    : "bg-cyan-500 text-black hover:bg-cyan-400"
                }`}
              >
                {loading ? "Verifying..." : "Verify Access"}
              </button>
              <button 
                type="button" 
                onClick={() => setStep("credentials")}
                className="w-full text-center text-[10px] uppercase tracking-widest text-neutral-500 hover:text-white mt-4"
              >
                Cancel Authentication
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
