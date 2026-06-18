"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area } from "recharts";
import { Activity, Clock, AlertTriangle, ShieldCheck } from "lucide-react";

const flightData = [
  { time: "00:00", flights: 12 },
  { time: "04:00", flights: 8 },
  { time: "08:00", flights: 45 },
  { time: "12:00", flights: 68 },
  { time: "16:00", flights: 52 },
  { time: "20:00", flights: 38 },
  { time: "23:59", flights: 18 },
];

export function DashboardPreview() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <section id="dashboard" className="w-full py-24 bg-[#101826] relative overflow-hidden">
      {/* Decorative gradient */}
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-blue-500/50 to-transparent" />
      
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex flex-col md:flex-row items-end justify-between mb-12">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">Real-Time Operations</h2>
            <p className="text-neutral-400 max-w-xl">
              Live telemetry, predictive analytics, and turnaround management in a single pane of glass.
            </p>
          </div>
          <div className="mt-6 md:mt-0 flex items-center gap-2 px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-emerald-400 text-sm font-medium">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            System Health: Optimal
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Chart */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="lg:col-span-2 bg-[#070B14] border border-white/5 rounded-2xl p-6"
          >
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <Activity size={18} className="text-blue-400" />
                Flight Traffic Volume
              </h3>
              <select className="bg-white/5 border border-white/10 text-white text-sm rounded-lg px-3 py-1.5 outline-none">
                <option>Today</option>
                <option>Yesterday</option>
                <option>Last 7 Days</option>
              </select>
            </div>
            <div className="h-[300px] w-full">
              {mounted && (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={flightData}>
                    <defs>
                      <linearGradient id="colorFlights" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
                    <XAxis dataKey="time" stroke="#94A3B8" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#94A3B8" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#101826', borderColor: '#ffffff10', borderRadius: '8px', color: '#fff' }}
                      itemStyle={{ color: '#3B82F6' }}
                    />
                    <Area type="monotone" dataKey="flights" stroke="#3B82F6" strokeWidth={2} fillOpacity={1} fill="url(#colorFlights)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </motion.div>

          {/* Right Column Widgets */}
          <div className="space-y-6">
            {/* Turnaround Timer */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.1 }}
              className="bg-[#070B14] border border-white/5 rounded-2xl p-6"
            >
              <h3 className="text-sm font-semibold text-neutral-400 mb-4 flex items-center gap-2">
                <Clock size={16} />
                Critical Turnaround (Flight AI-204)
              </h3>
              <div className="flex items-end gap-3 mb-2">
                <span className="text-4xl font-mono font-bold text-white">14:28</span>
                <span className="text-neutral-500 font-mono mb-1">MIN REMAINING</span>
              </div>
              <div className="w-full bg-white/5 rounded-full h-2 mb-4">
                <div className="bg-gradient-to-r from-warning to-danger h-2 rounded-full w-[65%]" style={{ backgroundImage: 'linear-gradient(to right, #F59E0B, #EF4444)' }}></div>
              </div>
              <p className="text-xs text-neutral-400">Baggage loading delayed by 4 mins.</p>
            </motion.div>

            {/* AI Insights */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.2 }}
              className="bg-gradient-to-br from-[#070B14] to-indigo-900/20 border border-indigo-500/20 rounded-2xl p-6"
            >
              <h3 className="text-sm font-semibold text-indigo-300 mb-4 flex items-center gap-2">
                <ShieldCheck size={16} />
                AI Recommendation
              </h3>
              <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle size={18} className="text-warning shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-medium text-white mb-1">Gate Conflict Predicted</h4>
                    <p className="text-xs text-neutral-300 leading-relaxed">
                      Reallocate Flight EY-802 to Gate B14 to prevent tarmac hold. Probability of delay: 84%.
                    </p>
                    <button className="mt-3 px-3 py-1.5 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 text-xs font-medium rounded-lg transition-colors">
                      Apply Reallocation
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
