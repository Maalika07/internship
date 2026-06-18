"use client";

import Link from "next/link";
import { Plane } from "lucide-react";

export default function Navbar() {
  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <header className="fixed top-0 w-full z-50 py-4 bg-[#030712]/80 backdrop-blur-2xl border-b border-white/5">
      <div className="max-w-7xl mx-auto px-4 md:px-8 flex items-center justify-between">
        
        {/* Left: Chennai International Airport Logo */}
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center shadow-[0_0_15px_rgba(6,182,212,0.4)]">
            <Plane className="text-white h-5 w-5" />
          </div>
          <div className="hidden sm:block">
            <h1 className="text-white font-bold tracking-widest text-sm uppercase">Chennai</h1>
            <p className="text-cyan-400 text-[10px] uppercase tracking-[0.2em]">International Airport</p>
          </div>
        </div>

        {/* Center: Main Links */}
        <nav className="hidden lg:flex items-center gap-8 text-xs font-semibold uppercase tracking-wider text-neutral-400">
          <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="hover:text-cyan-400 transition-colors">Home</button>
          <button onClick={() => scrollTo('journey-planner')} className="hover:text-cyan-400 transition-colors">Journey Planner</button>
          <button onClick={() => scrollTo('services')} className="hover:text-cyan-400 transition-colors">Airport Services</button>
          <button onClick={() => scrollTo('ai-assistant')} className="hover:text-cyan-400 transition-colors">AI Assistant</button>
        </nav>

        {/* Right: Small Secondary Crew Login */}
        <div className="flex items-center gap-4">
          <Link href="/crew/login" className="text-[10px] uppercase font-bold tracking-wider text-neutral-500 hover:text-white px-3 py-1.5 rounded-full border border-white/10 hover:border-white/30 transition-all">
            Crew Login
          </Link>
        </div>
      </div>
    </header>
  );
}
