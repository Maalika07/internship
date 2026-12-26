"use client";

import React, { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Navbar from "../components/Navbar";
import { API_BASE_URL, errorMessage, readError, saveSession } from "../../lib/api";
import { useMounted } from "../../lib/hooks";
import {
  Plane, Lock, Mail, ArrowRight, ArrowLeft, ShieldCheck,
  User, Users, Wrench, Fuel, Package, Shield, Terminal,
  Truck, Luggage, ChevronRight, UserPlus, LogIn, KeyRound,
  CircleCheck as CheckCircle2, type LucideIcon
} from "lucide-react";

// ─── Crew department definitions ───
const DEPARTMENTS = [
  { id: "ground_handling",       label: "Ground Handling",       icon: Wrench,   color: "#22d3ee" },
  { id: "ramp_operations",      label: "Ramp Operations",       icon: Truck,    color: "#a78bfa" },
  { id: "baggage_services",     label: "Baggage Services",      icon: Luggage,  color: "#f97316" },
  { id: "fuel_management",      label: "Fuel Management",       icon: Fuel,     color: "#facc15" },
  { id: "aircraft_maintenance", label: "Aircraft Maintenance",  icon: Wrench,   color: "#34d399" },
  { id: "terminal_operations",  label: "Terminal Operations",   icon: Terminal, color: "#60a5fa" },
  { id: "flight_operations",    label: "Flight Operations",     icon: Plane,    color: "#f472b6" },
  { id: "cargo_operations",     label: "Cargo Operations",      icon: Package,  color: "#fb923c" },
  { id: "security",             label: "Security",              icon: Shield,   color: "#e879f9" },
];

// ─── Step enum ───
type Step =
  | "role_select"
  | "passenger_auth"
  | "passenger_2fa"
  | "crew_department"
  | "crew_credentials"
  | "crew_2fa";

// ═══════════════════════════════════════════
//  EXTRACTED SUB-COMPONENTS (stable references)
// ═══════════════════════════════════════════

function PageShell({ children, showBack = false, onBack, direction }: {
  children: React.ReactNode;
  showBack?: boolean;
  onBack?: () => void;
  direction: "forward" | "back";
}) {
  return (
    <div className="min-h-screen bg-[#050505] flex flex-col justify-center items-center font-sans text-neutral-300 relative overflow-hidden selection:bg-cyan-500/30">
      <Navbar />
      {/* Professional subtle background lighting */}
      <div className="absolute top-[-20%] left-[-10%] w-[800px] h-[800px] bg-blue-500/5 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] bg-blue-500/5 rounded-full blur-[100px] pointer-events-none" />

      <div className="w-full max-w-md relative z-10 px-4">
        {showBack && (
          <button
            onClick={onBack}
            className="flex items-center gap-2 text-neutral-500 hover:text-white transition-colors mb-6 group"
          >
            <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
            <span className="text-sm font-medium">Back</span>
          </button>
        )}
        <div
          className={`bg-[#0a0a0a]/80 backdrop-blur-2xl border border-white/5 rounded-2xl p-8 shadow-2xl shadow-black/50 ${
            direction === "forward" ? "login-slide-in-right" : "login-slide-in-left"
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col mb-8 login-fade-in-up">
      <div className="w-12 h-12 bg-white/5 border border-white/10 rounded-xl flex items-center justify-center text-white mb-5 shadow-sm">
        <Plane size={24} />
      </div>
      <h1 className="text-2xl font-semibold text-white tracking-tight">{title}</h1>
      <p className="text-sm text-neutral-400 mt-1.5 flex items-center gap-1.5">
        <ShieldCheck size={14} className="text-indigo-400" /> {subtitle}
      </p>
    </div>
  );
}

function ErrorBanner({ error }: { error: string }) {
  if (!error) return null;
  return (
    <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm p-3 rounded-lg mb-5 text-center login-fade-in-up">
      {error}
    </div>
  );
}

function SuccessBanner({ success }: { success: string }) {
  if (!success) return null;
  return (
    <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm p-3 rounded-lg mb-5 text-center flex items-center justify-center gap-2 login-fade-in-up">
      <CheckCircle2 size={16} /> {success}
    </div>
  );
}

function InputField({
  icon: Icon,
  label,
  ...props
}: { icon: LucideIcon; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-neutral-400">{label}</label>
      <div className="relative">
        <Icon className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
        <input
          {...props}
          className="w-full bg-[#111] border border-white/10 text-white rounded-lg py-2.5 pl-10 pr-4 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all placeholder:text-neutral-600 text-sm"
        />
      </div>
    </div>
  );
}

function PrimaryButton({
  children,
  ...props
}: { children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="w-full bg-white text-black font-medium py-2.5 rounded-lg hover:bg-neutral-200 transition-all flex items-center justify-center gap-2 mt-6 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm text-sm"
    >
      {children}
    </button>
  );
}

// ═══════════════════════════════════════════
//  MAIN LOGIN PAGE COMPONENT
// ═══════════════════════════════════════════

export default function LoginPage() {
  const router = useRouter();
  const isMounted = useMounted();
  // Derive the initial step from the ?role= query param once, instead of
  // setting state from an effect after mount (avoids a cascading render).
  const [step, setStep] = useState<Step>(() => {
    if (typeof window === "undefined") return "role_select";
    const role = new URLSearchParams(window.location.search).get("role");
    if (role === "passenger") return "passenger_auth";
    if (role === "crew") return "crew_department";
    return "role_select";
  });
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  // ─── Passenger state ───
  const [isSignUp, setIsSignUp] = useState(true);
  const [passengerName, setPassengerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // ─── Crew state ───
  const [crewId, setCrewId] = useState("");
  const [crewPassword, setCrewPassword] = useState("");
  const [selectedDept, setSelectedDept] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [twoFACode, setTwoFACode] = useState(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);

  // ─── Shared state ───
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // ─── Navigation helpers ───
  const goTo = (next: Step, dir: "forward" | "back" = "forward") => {
    setDirection(dir);
    setError("");
    setSuccess("");
    setStep(next);
  };

  const goBack = () => {
    setError("");
    setSuccess("");
    switch (step) {
      case "passenger_auth":
      case "crew_department":
        goTo("role_select", "back");
        break;
      case "passenger_2fa":
        goTo("passenger_auth", "back");
        break;
      case "crew_credentials":
        goTo("crew_department", "back");
        break;
      case "crew_2fa":
        goTo("crew_credentials", "back");
        break;
    }
  };

  // ─── Passenger Sign Up ───
  const handlePassengerSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: passengerName, email, password }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, "Registration failed."));
      }
      const data = await res.json();
      saveSession({ token: data.access_token, role: data.role, name: data.name });
      router.push("/");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // ─── Passenger Sign In ───
  const handlePassengerSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, "Invalid email or password."));
      }
      const data = await res.json();
      if (data.status === "2fa_required") {
        setTwoFACode(["", "", "", "", "", ""]);
        goTo("passenger_2fa");
        if (data.debug_code) setSuccess(`Demo verification code: ${data.debug_code}`);
      } else {
        saveSession({ token: data.access_token, role: data.role, name: data.name });
        router.push(data.role.toLowerCase() === "passenger" ? "/" : "/crew");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // ─── Passenger: Verify 2FA ───
  const handlePassengerTwoFA = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = twoFACode.join("");
    if (code.length !== 6) {
      setError("Please enter the full 6-digit code.");
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/passenger/verify-2fa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, "Verification failed."));
      }
      const data = await res.json();
      saveSession({ token: data.access_token, role: data.role, name: data.name });
      router.push(data.role.toLowerCase() === "passenger" ? "/" : "/crew");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // ─── Crew: Credentials + department secret key ───
  const handleCrewCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/crew/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee_id: crewId.trim().toUpperCase(),
          password: crewPassword,
          department: selectedDept,
          secret_key: secretKey,
        }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, "Crew authentication failed."));
      }
      const data = await res.json();
      setTwoFACode(["", "", "", "", "", ""]);
      goTo("crew_2fa");
      if (data.debug_code) setSuccess(`Demo verification code: ${data.debug_code}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // ─── Crew: Verify OTP ───
  const handleCrewTwoFA = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = twoFACode.join("");
    if (code.length !== 6) {
      setError("Please enter the full 6-digit code.");
      return;
    }
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/crew/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee_id: crewId.trim().toUpperCase(), code }),
      });
      if (!res.ok) {
        throw new Error(await readError(res, "Verification failed."));
      }
      const data = await res.json();
      saveSession({
        token: data.access_token,
        role: data.role,
        name: data.name,
        department: data.department,
      });
      router.push("/crew");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // ─── 2FA digit input handler ───
  const handle2FAChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newCode = [...twoFACode];
    newCode[index] = value.slice(-1);
    setTwoFACode(newCode);
    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    }
  };

  const handle2FAKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !twoFACode[index] && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }
  };

  if (!isMounted) return null;

  // ═══════════════════════════════════
  //  STEP 1: ROLE SELECTION
  // ═══════════════════════════════════
  if (step === "role_select") {
    return (
      <PageShell direction={direction} onBack={goBack}>
        <Header title="Smart Airport" subtitle="Secure System Access" />

        <p className="text-neutral-500 text-sm mb-6">Select your access portal</p>

        <div className="grid grid-cols-2 gap-4">
          {/* Passenger Card */}
          <button
            onClick={() => goTo("passenger_auth")}
            className="group relative role-card rounded-xl p-6 text-left transition-all duration-300"
            id="role-passenger"
          >
            <div className="w-10 h-10 mb-4 bg-white/5 rounded-lg flex items-center justify-center text-white group-hover:bg-white/10 transition-colors">
              <User size={20} />
            </div>
            <h3 className="text-white font-medium text-sm mb-1">Passenger</h3>
            <p className="text-neutral-500 text-xs">Traveler portal</p>
            <ChevronRight size={16} className="absolute top-4 right-4 text-neutral-600 group-hover:text-white transition-colors" />
          </button>

          {/* Crew Card */}
          <button
            onClick={() => goTo("crew_department")}
            className="group relative role-card rounded-xl p-6 text-left transition-all duration-300"
            id="role-crew"
          >
            <div className="w-10 h-10 mb-4 bg-white/5 rounded-lg flex items-center justify-center text-white group-hover:bg-white/10 transition-colors">
              <Users size={20} />
            </div>
            <h3 className="text-white font-medium text-sm mb-1">Crew Member</h3>
            <p className="text-neutral-500 text-xs">Operations portal</p>
            <ChevronRight size={16} className="absolute top-4 right-4 text-neutral-600 group-hover:text-white transition-colors" />
          </button>
        </div>
      </PageShell>
    );
  }

  // ═══════════════════════════════════
  //  STEP 2a: PASSENGER AUTH
  // ═══════════════════════════════════
  if (step === "passenger_auth") {
    return (
      <PageShell showBack direction={direction} onBack={goBack}>
        <Header
          title={isSignUp ? "Create Account" : "Welcome Back"}
          subtitle={isSignUp ? "Join as a passenger" : "Sign in to continue"}
        />

        {/* Toggle tabs */}
        <div className="flex bg-[#0a0f14] rounded-xl p-1 mb-6 border border-[#334155]/50">
          <button
            onClick={() => { setIsSignUp(true); setError(""); }}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
              isSignUp
                ? "bg-[#20c8a0]/15 text-[#20c8a0] border border-[#20c8a0]/30"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <UserPlus size={16} /> Sign Up
          </button>
          <button
            onClick={() => { setIsSignUp(false); setError(""); }}
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
              !isSignUp
                ? "bg-[#20c8a0]/15 text-[#20c8a0] border border-[#20c8a0]/30"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <LogIn size={16} /> Sign In
          </button>
        </div>

        <ErrorBanner error={error} />
        <SuccessBanner success={success} />

        {isSignUp ? (
          /* ─── Sign Up Form ─── */
          <form onSubmit={handlePassengerSignUp} className="space-y-4">
            <InputField icon={User} label="Full Name" type="text" value={passengerName} onChange={(e) => setPassengerName(e.target.value)} required placeholder="John Doe" />
            <InputField icon={Mail} label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
            <InputField icon={Lock} label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="••••••••" />
            <InputField icon={Lock} label="Confirm Password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required placeholder="••••••••" />
            <PrimaryButton type="submit" disabled={isLoading}>
              {isLoading ? "Creating Account..." : <><span>Create Account</span> <ArrowRight size={18} /></>}
            </PrimaryButton>
          </form>
        ) : (
          /* ─── Sign In Form ─── */
          <form onSubmit={handlePassengerSignIn} className="space-y-4">
            <InputField icon={Mail} label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
            <InputField icon={Lock} label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="••••••••" />
            <PrimaryButton type="submit" disabled={isLoading}>
              {isLoading ? "Authenticating..." : <><span>Sign In</span> <ArrowRight size={18} /></>}
            </PrimaryButton>
          </form>
        )}
      </PageShell>
    );
  }

  // ═══════════════════════════════════
  //  STEP 2a.1: PASSENGER 2FA
  // ═══════════════════════════════════
  if (step === "passenger_2fa") {
    return (
      <PageShell showBack direction={direction} onBack={goBack}>
        <Header title="Two-Step Verification" subtitle="Enter the 6-digit security code" />

        <div className="flex items-center justify-center gap-2 mb-6 text-neutral-400 text-sm bg-[#111] p-3 rounded-lg border border-white/5">
          <Terminal size={14} className="text-indigo-400" />
          <span>Code sent to <strong className="text-white text-xs">{email}</strong></span>
        </div>

        <ErrorBanner error={error} />
        <SuccessBanner success={success} />

        <form onSubmit={handlePassengerTwoFA} className="space-y-6">
          <div className="flex justify-center gap-2">
            {twoFACode.map((digit, i) => (
              <input
                key={i}
                ref={(el) => { codeRefs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={digit}
                onChange={(e) => handle2FAChange(i, e.target.value)}
                onKeyDown={(e) => handle2FAKeyDown(i, e)}
                className={`w-12 h-14 text-center text-lg font-semibold rounded-lg border outline-none transition-all ${
                  digit
                    ? "bg-white/5 border-indigo-500 text-white"
                    : "bg-[#111] border-white/10 text-white focus:border-indigo-500 focus:bg-white/5"
                }`}
              />
            ))}
          </div>

          <p className="text-xs text-center text-neutral-500 mt-4">
            Check the backend terminal console for your code (demo mode)
          </p>

          <PrimaryButton type="submit" disabled={isLoading || twoFACode.join("").length !== 6}>
            {isLoading ? "Verifying..." : <><ShieldCheck size={16} /> <span>Authenticate</span></>}
          </PrimaryButton>
        </form>
      </PageShell>
    );
  }

  // ═══════════════════════════════════
  //  STEP 2b: CREW DEPARTMENT SELECT
  // ═══════════════════════════════════
  if (step === "crew_department") {
    return (
      <PageShell showBack direction={direction} onBack={goBack}>
        <Header title="Crew Access" subtitle="Select your department" />
        <ErrorBanner error={error} />

        {/* Department grid */}
        <div className="grid grid-cols-3 gap-3 mt-4">
          {DEPARTMENTS.map((dept, i) => {
            const Icon = dept.icon;
            const isSelected = selectedDept === dept.id;
            return (
              <button
                key={dept.id}
                onClick={() => setSelectedDept(dept.id)}
                className={`group relative rounded-xl p-3 text-center transition-all duration-200 border ${
                  isSelected
                    ? "bg-white/10 border-white/30 shadow-lg"
                    : "bg-[#111] border-white/5 hover:border-white/20 hover:bg-white/5"
                }`}
                style={{ animationDelay: `${i * 0.04}s` }}
                id={`dept-${dept.id}`}
              >
                <div
                  className="w-8 h-8 mx-auto mb-2 rounded-lg flex items-center justify-center transition-colors text-white"
                  style={isSelected ? {} : { opacity: 0.7 }}
                >
                  <Icon size={18} />
                </div>
                <p className="text-[10px] text-neutral-300 font-medium leading-tight uppercase tracking-wide">{dept.label}</p>
                {isSelected && (
                  <div className="absolute top-1.5 right-1.5">
                    <CheckCircle2 size={12} className="text-white" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <PrimaryButton
          disabled={!selectedDept}
          onClick={() => { if (selectedDept) goTo("crew_credentials"); }}
        >
          <span>Continue</span> <ArrowRight size={16} />
        </PrimaryButton>
      </PageShell>
    );
  }

  // ═══════════════════════════════════
  //  STEP 3b: CREW CREDENTIALS
  // ═══════════════════════════════════
  if (step === "crew_credentials") {
    const dept = DEPARTMENTS.find(d => d.id === selectedDept);
    return (
      <PageShell showBack direction={direction} onBack={goBack}>
        <Header title="Crew Sign In" subtitle="Employee ID, password and department key" />

        {dept && (
          <div className="flex items-center justify-center gap-3 mb-6 bg-[#0a0f14] rounded-xl py-3 px-4 border border-[#334155]/40">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${dept.color}20`, color: dept.color }}>
              <dept.icon size={18} />
            </div>
            <span className="text-sm text-slate-300 font-medium">{dept.label}</span>
          </div>
        )}

        <ErrorBanner error={error} />
        <SuccessBanner success={success} />

        <form onSubmit={handleCrewCredentials} className="space-y-4">
          <InputField
            icon={User}
            label="Employee ID"
            type="text"
            value={crewId}
            onChange={(e) => setCrewId(e.target.value)}
            required
            placeholder="e.g. EMP1001"
          />
          <InputField
            icon={Lock}
            label="Password"
            type="password"
            value={crewPassword}
            onChange={(e) => setCrewPassword(e.target.value)}
            required
            placeholder="••••••••"
          />
          <InputField
            icon={KeyRound}
            label="Department Secret Key"
            type="password"
            value={secretKey}
            onChange={(e) => setSecretKey(e.target.value)}
            required
            placeholder="Enter your department key"
          />
          <p className="text-xs text-slate-500 ml-1">
            Secret keys are issued by your department administrator.
          </p>
          <PrimaryButton type="submit" disabled={isLoading}>
            {isLoading ? "Verifying..." : <><span>Continue</span> <ArrowRight size={18} /></>}
          </PrimaryButton>
        </form>
      </PageShell>
    );
  }

  // ═══════════════════════════════════
  //  STEP 4b: CREW 2FA VERIFICATION
  // ═══════════════════════════════════
  if (step === "crew_2fa") {
    return (
      <PageShell showBack direction={direction} onBack={goBack}>
        <Header title="Two-Step Verification" subtitle="Enter the 6-digit security code" />

        <div className="flex items-center justify-center gap-2 mb-6 text-neutral-400 text-sm bg-[#111] p-3 rounded-lg border border-white/5">
          <Terminal size={14} className="text-indigo-400" />
          <span>Verification code issued for <strong className="text-white uppercase text-xs">{crewId || "your account"}</strong></span>
        </div>

        <ErrorBanner error={error} />
        <SuccessBanner success={success} />

        <form onSubmit={handleCrewTwoFA} className="space-y-6">
          {/* 6-digit code boxes */}
          <div className="flex justify-center gap-2">
            {twoFACode.map((digit, i) => (
              <input
                key={i}
                ref={(el) => { codeRefs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={digit}
                onChange={(e) => handle2FAChange(i, e.target.value)}
                onKeyDown={(e) => handle2FAKeyDown(i, e)}
                className={`w-12 h-14 text-center text-lg font-semibold rounded-lg border outline-none transition-all ${
                  digit
                    ? "bg-white/5 border-indigo-500 text-white"
                    : "bg-[#111] border-white/10 text-white focus:border-indigo-500 focus:bg-white/5"
                }`}
              />
            ))}
          </div>

          <p className="text-xs text-center text-neutral-500 mt-4">
            Check the backend terminal console for your code (demo mode)
          </p>

          <PrimaryButton type="submit" disabled={isLoading || twoFACode.join("").length !== 6}>
            {isLoading ? "Verifying..." : <><ShieldCheck size={16} /> <span>Authenticate</span></>}
          </PrimaryButton>
        </form>
      </PageShell>
    );
  }

  return null;
}
