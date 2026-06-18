"use client";

import React from "react";
import { motion } from "framer-motion";
import { Plane, Users, Calendar, Clock, ArrowRight } from "lucide-react";

export function HeroSection() {
  const stats = [
    { label: "Flights Today", value: "248", icon: Plane, color: "text-blue-400" },
    { label: "On-Time %", value: "98.5%", icon: Clock, color: "text-emerald-400" },
    { label: "Active Gates", value: "42", icon: Calendar, color: "text-cyan-400" },
    { label: "Crew Status", value: "Optimal", icon: Users, color: "text-indigo-400" },
  ];

  return (
    <section className="relative w-full pt-32 pb-20 flex flex-col items-center justify-center overflow-hidden">
      {/* Background Graphic elements */}
      <div className="absolute inset-0 z-0 pointer-events-none flex items-center justify-center">
        <div className="w-[1200px] h-[600px] bg-[url('/images/hero-pattern.svg')] opacity-20 bg-no-repeat bg-center bg-contain mix-blend-screen" />
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-cyan-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="z-10 text-center max-w-4xl px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-sm font-medium mb-8"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
          </span>
          UGOCC Platform v2.0 Live
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="text-5xl md:text-7xl font-bold tracking-tight text-white mb-6"
        >
          Unified Ground <br className="hidden md:block" />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-cyan-400">
            Operations Center
          </span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="text-lg md:text-xl text-neutral-400 mb-10 max-w-2xl mx-auto"
        >
          AI-powered command center for seamless aviation operations, passenger journey assistance, and crew management.
        </motion.p>

        {/* Action Buttons */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.3 }}
          className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-16"
        >
          <a
            href="#dashboard"
            className="w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-medium transition-all shadow-[0_0_30px_-5px_rgba(59,130,246,0.5)] flex items-center justify-center gap-2 group"
          >
            Launch Operations Dashboard
            <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
          </a>
          <a
            href="#portals"
            className="w-full sm:w-auto px-8 py-4 bg-white/5 hover:bg-white/10 border border-white/10 text-white rounded-xl font-medium transition-all flex items-center justify-center gap-2"
          >
            Access Portals
          </a>
        </motion.div>

        {/* Live Stats */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto"
        >
          {stats.map((stat, i) => {
            const Icon = stat.icon;
            return (
              <div
                key={i}
                className="bg-[#101826]/80 backdrop-blur-md border border-white/5 rounded-2xl p-6 flex flex-col items-center justify-center text-center hover:border-white/10 transition-colors"
              >
                <div className={`mb-3 ${stat.color} bg-white/5 p-3 rounded-xl`}>
                  <Icon size={24} />
                </div>
                <h3 className="text-3xl font-bold text-white mb-1 font-mono">{stat.value}</h3>
                <p className="text-sm text-neutral-400">{stat.label}</p>
              </div>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
