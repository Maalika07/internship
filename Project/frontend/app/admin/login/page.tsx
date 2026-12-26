"use client";

import React, { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, User, Lock, ArrowRight, Terminal } from "lucide-react";
import { API_BASE_URL, errorMessage, readError, saveSession } from "../../../lib/api";

type Step = "credentials" | "otp";

export default function AdminLoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("credentials");
  
  // Credentials State
  const [adminId, setAdminId] = useState("");
  const [password, setPassword] = useState("");
  
  // OTP State
  const [otpCode, setOtpCode] = useState(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

  // UI State
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_id: adminId, password }),
      });

      if (!res.ok) {
        throw new Error(await readError(res, "Authentication failed."));
      }

      const data = await res.json();
      if (data.status === "2fa_required") {
        setStep("otp");
        if (data.debug_code) setError(`Demo verification code: ${data.debug_code}`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpCode.join("");
    if (code.length !== 6) {
      setError("Please enter the full 6-digit code.");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_id: adminId, code }),
      });

      if (!res.ok) {
        throw new Error(await readError(res, "Verification failed."));
      }

      const data = await res.json();
      saveSession({ token: data.access_token, role: data.role, name: data.name });

      router.push("/admin");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newCode = [...otpCode];
    newCode[index] = value.slice(-1);
    setOtpCode(newCode);
    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  return (
    <div className="min-h-screen bg-[#050505] flex items-center justify-center font-mono selection:bg-red-500/30 px-4">
      
      {/* Container with red corner accents */}
      <div className="relative w-full max-w-md p-10 bg-[#080808] border border-white/5 shadow-2xl">
        
        {/* Corner Brackets */}
        <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-red-500" />
        <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-red-500" />
        <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-red-500" />
        <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-red-500" />

        {/* Header */}
        <div className="flex flex-col items-center justify-center mb-10 text-center">
          <div className="text-red-500 mb-6 border border-red-500/20 p-3 rounded-xl bg-red-500/5">
            <ShieldCheck size={40} strokeWidth={1.5} />
          </div>
          <h1 className="text-xl tracking-widest text-white font-bold uppercase mb-2">Admin Authentication</h1>
          <p className="text-[10px] tracking-widest text-neutral-500 uppercase">
            {step === "credentials" ? "Provide Initial Credentials" : "Two-Factor Verification"}
          </p>
        </div>

        {error && (
          <div className="mb-6 p-3 bg-red-950/30 border border-red-500/30 text-red-500 text-xs text-center tracking-wider uppercase">
            {error}
          </div>
        )}

        {/* Step 1: Credentials */}
        {step === "credentials" && (
          <form onSubmit={handleCredentialsSubmit} className="space-y-6">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[10px] text-neutral-500 tracking-widest uppercase">
                <User size={12} /> Admin ID
              </label>
              <input
                type="text"
                value={adminId}
                onChange={(e) => setAdminId(e.target.value)}
                placeholder="e.g. ADMIN1"
                required
                className="w-full bg-[#0a0a0a] border border-white/10 text-white p-3 text-sm focus:outline-none focus:border-cyan-400 transition-colors placeholder:text-neutral-700"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[10px] text-neutral-500 tracking-widest uppercase">
                <Lock size={12} /> Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full bg-[#0a0a0a] border border-white/10 text-white p-3 text-sm focus:outline-none focus:border-cyan-400 transition-colors placeholder:text-neutral-700"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-4 bg-[#2a0808] hover:bg-[#3a0b0b] border border-red-900/50 text-red-500 p-3 text-[11px] tracking-widest uppercase flex items-center justify-center gap-3 transition-colors disabled:opacity-50"
            >
              {isLoading ? "Authenticating..." : "Continue"} <ArrowRight size={14} />
            </button>
          </form>
        )}

        {/* Step 2: OTP */}
        {step === "otp" && (
          <form onSubmit={handleOtpSubmit} className="space-y-8">
            <div className="flex justify-center gap-2">
              {otpCode.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => { codeRefs.current[i] = el; }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpChange(i, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(i, e)}
                  className={`w-10 h-12 text-center text-lg rounded bg-[#0a0a0a] border transition-colors outline-none ${
                    digit ? "border-red-500 text-red-400" : "border-white/10 text-white focus:border-cyan-400"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center justify-center gap-2 text-neutral-500 text-[10px] uppercase tracking-widest bg-black/50 p-2 border border-white/5">
              <Terminal size={12} className="text-red-500" />
              <span>Check Server Console</span>
            </div>

            <button
              type="submit"
              disabled={isLoading || otpCode.join("").length !== 6}
              className="w-full bg-[#2a0808] hover:bg-[#3a0b0b] border border-red-900/50 text-red-500 p-3 text-[11px] tracking-widest uppercase flex items-center justify-center gap-3 transition-colors disabled:opacity-50"
            >
              {isLoading ? "Verifying..." : "Authenticate"} <ArrowRight size={14} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
