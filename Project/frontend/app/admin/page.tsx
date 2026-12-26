"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck, LogOut, Plane, RefreshCw, TrendingUp, Users, Clock,
  type LucideIcon,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area
} from "recharts";
import {
  apiFetch,
  clearSession,
  isAuthenticated,
} from "../../lib/api";
import { useMounted } from "../../lib/hooks";
import type { TerminalItem, SecurityItem } from "../../lib/types";

const COLORS = ["#06b6d4", "#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#8b5cf6"];

interface FlightSummary {
  date: string;
  total_flights: number;
  arrivals: number;
  departures: number;
  delayed: number;
  on_time_pct: number;
  avg_delay_mins: number;
  total_passengers: number;
  weather_distribution: Record<string, number>;
}

interface FlightRow {
  flight_no: string;
  aircraft: string;
  gate: string;
  terminal: string;
  time: string;
  type: string;
  status: string;
  passengers: number;
  weather: string;
}

export default function AdminDashboard() {
  const router = useRouter();
  const isMounted = useMounted();
  const [summary, setSummary] = useState<FlightSummary[]>([]);
  const [flights, setFlights] = useState<FlightRow[]>([]);
  const [terminals, setTerminals] = useState<TerminalItem[]>([]);
  const [security, setSecurity] = useState<SecurityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [clock, setClock] = useState("");

  useEffect(() => {
    if (!isAuthenticated(["admin"])) {
      router.push("/admin/login");
      return;
    }

    const tick = () =>
      setClock(new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    tick();
    const clockInt = setInterval(tick, 1000);

    const load = async () => {
      try {
        const [s, f, t, sec] = await Promise.all([
          apiFetch("/api/ops/flights/summary"),
          apiFetch("/api/ops/flights/by-date"),
          apiFetch("/api/ops/terminal"),
          apiFetch("/api/ops/security"),
        ]);
        if (s.ok) setSummary(await s.json());
        if (f.ok) setFlights(await f.json());
        if (t.ok) setTerminals(await t.json());
        if (sec.ok) setSecurity(await sec.json());
      } catch {
        /* backend offline — dashboard shows empty states */
      } finally {
        setLoading(false);
      }
    };
    load();
    const dataInt = setInterval(load, 30000);

    return () => { clearInterval(clockInt); clearInterval(dataInt); };
  }, [router]);

  if (!isMounted) return null;

  const handleLogout = () => {
    clearSession();
    router.push("/admin/login");
  };

  const totals = summary.reduce(
    (acc, d) => ({
      flights: acc.flights + d.total_flights,
      passengers: acc.passengers + d.total_passengers,
      delayed: acc.delayed + d.delayed,
    }),
    { flights: 0, passengers: 0, delayed: 0 }
  );
  const onTime = summary.length
    ? (summary.reduce((a, d) => a + d.on_time_pct, 0) / summary.length).toFixed(1)
    : "—";

  const weatherData = summary.length
    ? Object.entries(
        summary[summary.length - 1].weather_distribution || {}
      ).map(([name, value]) => ({ name, value }))
    : [];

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
        <div className="flex items-center gap-4">
          <span className="text-[10px] text-neutral-500 tracking-widest uppercase hidden sm:block">{clock}</span>
          <Link
            href="/ground-ops"
            className="px-4 py-2 bg-white/5 hover:bg-white/10 text-neutral-300 text-[10px] uppercase tracking-widest border border-white/10 transition-colors"
          >
            Operations Center
          </Link>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-4 py-2 bg-red-950/30 hover:bg-red-900/50 text-red-500 text-[10px] uppercase tracking-widest border border-red-500/20 transition-colors"
          >
            <LogOut size={14} /> Disconnect
          </button>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto p-6 md:p-10 space-y-8">

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard icon={Plane} label="Total Flights" value={totals.flights} accent="text-cyan-400" />
          <KpiCard icon={Users} label="Passengers" value={totals.passengers.toLocaleString()} accent="text-emerald-400" />
          <KpiCard icon={Clock} label="Delayed Flights" value={totals.delayed} accent="text-amber-400" />
          <KpiCard icon={TrendingUp} label="On-Time Performance" value={`${onTime}%`} accent="text-blue-400" />
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-[#0a0a0a] border border-white/5 p-5">
            <h3 className="text-[10px] tracking-widest text-neutral-500 uppercase mb-4">Daily Flight Volume</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={summary}>
                  <defs>
                    <linearGradient id="arrGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.5} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="depGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.5} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                  <XAxis dataKey="date" stroke="#555" fontSize={10} tickFormatter={(v: string) => String(v).slice(5)} />
                  <YAxis stroke="#555" fontSize={10} />
                  <Tooltip contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Area type="monotone" dataKey="arrivals" stroke="#06b6d4" fill="url(#arrGrad)" name="Arrivals" />
                  <Area type="monotone" dataKey="departures" stroke="#10b981" fill="url(#depGrad)" name="Departures" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#0a0a0a] border border-white/5 p-5">
            <h3 className="text-[10px] tracking-widest text-neutral-500 uppercase mb-4">Latest Weather Mix</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={weatherData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={4}>
                    {weatherData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Terminal + Security */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#0a0a0a] border border-white/5 p-5">
            <h3 className="text-[10px] tracking-widest text-neutral-500 uppercase mb-4">Terminal Load</h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={terminals}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                  <XAxis dataKey="terminal" stroke="#555" fontSize={10} />
                  <YAxis stroke="#555" fontSize={10} />
                  <Tooltip contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 12 }} />
                  <Bar dataKey="security_wait" fill="#06b6d4" name="Security wait (min)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="occupancy" fill="#8b5cf6" name="Occupancy (%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#0a0a0a] border border-white/5 p-5">
            <h3 className="text-[10px] tracking-widest text-neutral-500 uppercase mb-4">Security Watchlist</h3>
            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {security.length === 0 && <p className="text-[10px] text-neutral-600 uppercase tracking-widest">No alerts — all clear</p>}
              {security.map((s, i) => (
                <div key={i} className="flex items-center justify-between border border-white/5 px-3 py-2">
                  <div>
                    <p className="text-[11px] text-white tracking-wider">{s.type}</p>
                    <p className="text-[9px] text-neutral-500 uppercase tracking-widest">{s.location}</p>
                  </div>
                  <span className={`text-[9px] px-2 py-1 uppercase tracking-widest border ${
                    s.severity === "High"
                      ? "text-red-500 border-red-500/30 bg-red-950/30"
                      : "text-neutral-500 border-white/10"
                  }`}>
                    {s.severity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Flights Table */}
        <div className="bg-[#0a0a0a] border border-white/5 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[10px] tracking-widest text-neutral-500 uppercase">Latest Flight Movements</h3>
            <span className="flex items-center gap-2 text-[9px] text-neutral-600 uppercase tracking-widest">
              <RefreshCw size={10} className={loading ? "animate-spin" : ""} /> Auto-refresh 30s
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-[9px] uppercase tracking-widest text-neutral-600 border-b border-white/5">
                  <th className="pb-2 pr-4">Flight</th>
                  <th className="pb-2 pr-4">Aircraft</th>
                  <th className="pb-2 pr-4">Gate</th>
                  <th className="pb-2 pr-4">Time</th>
                  <th className="pb-2 pr-4">Type</th>
                  <th className="pb-2 pr-4">Pax</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {flights.map((f, i) => (
                  <tr key={i} className="text-[11px] border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="py-2 pr-4 text-white font-bold">{f.flight_no}</td>
                    <td className="py-2 pr-4">{f.aircraft}</td>
                    <td className="py-2 pr-4">{f.gate}</td>
                    <td className="py-2 pr-4">{f.time}</td>
                    <td className="py-2 pr-4 text-neutral-500">{f.type}</td>
                    <td className="py-2 pr-4">{f.passengers}</td>
                    <td className="py-2">
                      <span className={`text-[9px] px-2 py-1 uppercase tracking-widest border ${
                        f.status === "Delayed"
                          ? "text-red-500 border-red-500/30 bg-red-950/30"
                          : "text-emerald-500 border-emerald-500/30 bg-emerald-950/30"
                      }`}>
                        {f.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {flights.length === 0 && !loading && (
              <p className="text-[10px] text-neutral-600 uppercase tracking-widest py-4 text-center">
                Backend offline — start FastAPI on port 8000
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, accent }: { icon: LucideIcon; label: string; value: React.ReactNode; accent: string }) {
  return (
    <div className="bg-[#0a0a0a] border border-white/5 p-5 relative overflow-hidden group">
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      <div className={`mb-3 ${accent}`}><Icon size={20} /></div>
      <h3 className="text-2xl text-white font-bold">{value}</h3>
      <p className="text-[9px] text-neutral-500 tracking-widest uppercase mt-1">{label}</p>
    </div>
  );
}