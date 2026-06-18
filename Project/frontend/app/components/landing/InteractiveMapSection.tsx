"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { MapPin, Search, Coffee, Luggage, Navigation2, CheckCircle2 } from "lucide-react";

export function InteractiveMapSection() {
  const [searchQuery, setSearchQuery] = useState("");

  return (
    <section className="w-full py-24 bg-[#070B14]">
      <div className="max-w-7xl mx-auto px-4">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">Interactive Terminal Map</h2>
          <p className="text-neutral-400 max-w-2xl mx-auto">
            Navigate the airport seamlessly with our digital twin. Find gates, lounges, and amenities instantly.
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-8 items-start">
          {/* Map Controls & POIs */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="w-full lg:w-1/3 bg-[#101826] border border-white/5 rounded-3xl p-6"
          >
            {/* Search */}
            <div className="relative mb-8">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" size={18} />
              <input
                type="text"
                placeholder="Find Gate A12, Lounges..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#070B14] border border-white/10 rounded-xl py-3 pl-12 pr-4 text-white text-sm outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 transition-all placeholder:text-neutral-600"
              />
            </div>

            <h3 className="text-sm font-semibold text-neutral-400 mb-4 uppercase tracking-wider">Points of Interest</h3>
            <div className="space-y-2 mb-8">
              <button className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors border border-transparent hover:border-white/10 group">
                <div className="flex items-center gap-3 text-neutral-300 group-hover:text-white transition-colors">
                  <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg"><Navigation2 size={16} /></div>
                  <span className="text-sm font-medium">Departure Gates</span>
                </div>
                <CheckCircle2 size={16} className="text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>
              <button className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors border border-transparent hover:border-white/10 group">
                <div className="flex items-center gap-3 text-neutral-300 group-hover:text-white transition-colors">
                  <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg"><Coffee size={16} /></div>
                  <span className="text-sm font-medium">Premium Lounges</span>
                </div>
              </button>
              <button className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors border border-transparent hover:border-white/10 group">
                <div className="flex items-center gap-3 text-neutral-300 group-hover:text-white transition-colors">
                  <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg"><Luggage size={16} /></div>
                  <span className="text-sm font-medium">Baggage Claim</span>
                </div>
              </button>
            </div>

            <div className="p-4 bg-cyan-500/10 border border-cyan-500/20 rounded-xl">
              <p className="text-xs text-cyan-300 font-medium flex items-center gap-2">
                <MapPin size={14} /> Currently showing Terminal 3
              </p>
            </div>
          </motion.div>

          {/* Map Display Placeholder */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="w-full lg:w-2/3 h-[500px] bg-[#101826] border border-white/5 rounded-3xl relative overflow-hidden group"
          >
            {/* Animated Grid Background */}
            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10" />
            <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-transparent via-cyan-500/5 to-transparent scanline" />
            
            {/* Map Graphics Simulation */}
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="relative w-full max-w-lg aspect-[16/9] border-2 border-cyan-500/20 rounded-3xl bg-[#070B14]/80 backdrop-blur-sm flex items-center justify-center shadow-[0_0_50px_rgba(6,182,212,0.1)]">
                {/* Simulated Path */}
                <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg">
                  <path d="M 50 150 Q 150 150 200 100 T 400 120" fill="transparent" stroke="rgba(6,182,212,0.4)" strokeWidth="3" strokeDasharray="6 6" className="animate-[dash_20s_linear_infinite]" />
                </svg>
                
                {/* Node */}
                <div className="absolute left-[50px] top-[140px] w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center shadow-[0_0_15px_rgba(59,130,246,0.8)]">
                  <div className="w-2 h-2 bg-white rounded-full"></div>
                </div>
                {/* Destination Node */}
                <div className="absolute right-[80px] top-[110px] w-6 h-6 bg-cyan-500 rounded-full flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.8)]">
                  <MapPin size={12} className="text-white" />
                </div>
                
                <p className="text-cyan-400/50 text-sm font-mono tracking-widest uppercase">Interactive Map Module</p>
              </div>
            </div>

            {/* Controls overlay */}
            <div className="absolute bottom-6 right-6 flex flex-col gap-2">
              <button className="w-10 h-10 bg-[#070B14] border border-white/10 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition-colors">+</button>
              <button className="w-10 h-10 bg-[#070B14] border border-white/10 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition-colors">-</button>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
