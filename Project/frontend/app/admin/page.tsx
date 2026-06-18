"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, LogOut, AlertTriangle, Users, Activity, Settings, Database } from "lucide-react";

export default function AdminDashboard() {
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    const role = localStorage.getItem("user_role");
    const token = localStorage.getItem("ugocc_token");

    if (!token || role !== "admin") {
      router.push("/admin/login");
    }
  }, [router]);

  if (!isMounted) return null;

  const handleLogout = () => {
    localStorage.removeItem("ugocc_token");
    localStorage.removeItem("user_role");
    router.push("/admin/login");
  };

  return (
    <div className="min-h-screen bg-[#050505] font-mono text-neutral-300">
      
      {/* Top Navigation */}
      <nav className="border-b border-white/5 bg-[#0a0a0a] px-6 py-4 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="text-red-500 bg-red-500/10 p-2 rounded-lg border border-red-500/20">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="text-white font-bold tracking-widest text-sm uppercase">Global Administration</h1>
            <p className="text-[10px] text-neutral-500 tracking-widest uppercase">Level 5 Security Clearance</p>
          </div>
        </div>
        
        <button 
          onClick={handleLogout}
          className="flex items-center gap-2 px-4 py-2 bg-red-950/30 hover:bg-red-900/50 text-red-500 text-[10px] uppercase tracking-widest border border-red-500/20 transition-colors"
        >
          <LogOut size={14} /> Disconnect
        </button>
      </nav>

      <main className="max-w-7xl mx-auto p-6 md:p-12 space-y-8">
        
        {/* Banner Alert */}
        <div className="bg-amber-950/20 border-l-4 border-amber-500 p-4 flex items-start gap-3">
          <AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-amber-500 text-xs font-bold uppercase tracking-widest mb-1">Under Construction</h3>
            <p className="text-amber-500/70 text-[10px] uppercase tracking-wider">
              The full administration panel is currently being provisioned. Standard management modules are disabled.
            </p>
          </div>
        </div>

        {/* Dashboard Grid Placeholder */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <ModuleCard icon={Users} title="Personnel Management" status="Offline" />
          <ModuleCard icon={Activity} title="System Telemetry" status="Offline" />
          <ModuleCard icon={Database} title="Database Operations" status="Offline" />
          <ModuleCard icon={Settings} title="Global Configurations" status="Offline" />
        </div>

      </main>
    </div>
  );
}

function ModuleCard({ icon: Icon, title, status }: { icon: any, title: string, status: string }) {
  return (
    <div className="bg-[#0a0a0a] border border-white/5 p-6 opacity-50 relative overflow-hidden group cursor-not-allowed">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      <div className="text-neutral-500 mb-4">
        <Icon size={24} />
      </div>
      <h3 className="text-xs text-white font-bold tracking-widest uppercase mb-1">{title}</h3>
      <p className="text-[10px] text-red-500/70 tracking-widest uppercase flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" /> {status}
      </p>
    </div>
  );
}
