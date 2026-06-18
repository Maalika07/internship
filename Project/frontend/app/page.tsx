"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { 
  Plane, MapPin, Clock, ShieldCheck, MessageSquare, 
  ChevronRight, Calendar, Search, BaggageClaim, Coffee, 
  Stethoscope, Car, HeadphonesIcon, Globe2, ScanFace, 
  FileWarning, Cloud, CheckCircle, ParkingCircle, Navigation,
  CreditCard, FileText
} from "lucide-react";
import Navbar from "./components/Navbar";

const API_BASE_URL = "http://localhost:8000";

const SERVICES = [
  { id: "baggage", title: "Baggage Assistance", icon: BaggageClaim, color: "text-blue-400" },
  { id: "security", title: "Security Rules", icon: ShieldCheck, color: "text-cyan-400" },
  { id: "immigration", title: "Immigration", icon: ScanFace, color: "text-indigo-400" },
  { id: "customs", title: "Customs", icon: FileWarning, color: "text-purple-400" },
  { id: "transit", title: "Transit Help", icon: Globe2, color: "text-teal-400" },
  { id: "lounges", title: "Lounges", icon: Coffee, color: "text-amber-400" },
  { id: "facilities", title: "Airport Facilities", icon: MapPin, color: "text-rose-400" },
  { id: "transport", title: "Transportation", icon: Car, color: "text-emerald-400" },
  { id: "special", title: "Special Assistance", icon: HeadphonesIcon, color: "text-fuchsia-400" },
  { id: "emergency", title: "Emergency Services", icon: Stethoscope, color: "text-red-400" },
  { id: "gst", title: "GST Refunds", icon: CreditCard, color: "text-green-400" },
  { id: "rules", title: "Country Travel Rules", icon: FileText, color: "text-orange-400" }
];

const AI_QUICK_QUESTIONS = [
  "Can I carry a power bank?",
  "How early should I arrive?",
  "Where is the nearest lounge?",
  "Do I need immigration?",
  "What documents are required?",
  "How can I claim GST refund?"
];

export default function PassengerPortal() {
  const [isMounted, setIsMounted] = useState(false);

  // Journey Planner State
  const [flightNo, setFlightNo] = useState("");
  const [travelDate, setTravelDate] = useState("");
  const [flightTime, setFlightTime] = useState("");
  const [checkedBags, setCheckedBags] = useState("No");
  const [specialAssistance, setSpecialAssistance] = useState("No");
  const [journeyPlan, setJourneyPlan] = useState<any>(null);
  const [isPlanning, setIsPlanning] = useState(false);

  // AI Assistant State
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([
    { role: "ai", content: "Hello! I am your AI travel assistant. How can I help you navigate Chennai International Airport today?" }
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Map State
  const [navOrigin, setNavOrigin] = useState("Gate B11");
  const [navDest, setNavDest] = useState("Restaurant");
  const [route, setRoute] = useState<any>(null);
  const [isRouting, setIsRouting] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  const handleGeneratePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flightNo || !travelDate) return;
    
    setIsPlanning(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/passenger/journey-planner`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flight_id: flightNo.toUpperCase(),
          travel_date: travelDate,
          flight_time: flightTime,
          checked_bags: checkedBags,
          special_assistance: specialAssistance
        }),
      });
      if (!res.ok) throw new Error("Planner failed");
      const data = await res.json();
      setJourneyPlan(data);
    } catch (err) {
      console.error(err);
      // Fallback
      setJourneyPlan({
        status: "ON_TIME",
        message: "Your personalized timeline is ready.",
        timeline: [
          { time: "T-180m", action: "Leave Home", details: "Traffic is moderate." },
          { time: "T-120m", action: "Arrive Airport", details: "Head to Terminal 3." },
          { time: "T-110m", action: "Check-In Counter", details: "Drop off checked bags." },
          { time: "T-90m", action: "Security Screening", details: "Queue is approx 15 mins." },
          { time: "T-60m", action: "Lounge / Shopping Time", details: "Relax before your flight." },
          { time: "T-40m", action: "Proceed To Gate", details: "Gate B12." },
          { time: "T-30m", action: "Boarding", details: "Have your pass ready." },
          { time: "T-0m", action: "Departure", details: "Safe travels!" }
        ]
      });
    } finally {
      setIsPlanning(false);
      document.getElementById('journey-result')?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleChatSubmit = async (overrideText?: string) => {
    const text = overrideText || chatInput;
    if (!text.trim()) return;
    
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setChatInput("");
    setIsTyping(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/passenger/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: text }),
      });
      if (!res.ok) throw new Error("Connection failed");
      const data = await res.json();
      setMessages((prev) => [...prev, { role: "ai", content: data.answer }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: "ai", content: "Sorry, the knowledge base is currently unreachable." }]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleServiceClick = (title: string) => {
    document.getElementById('ai-assistant')?.scrollIntoView({ behavior: "smooth" });
    handleChatSubmit(`Tell me about ${title}`);
  };

  if (!isMounted) return null;

  return (
    <div className="min-h-screen bg-[#030712] text-slate-200 font-sans selection:bg-cyan-500/30 overflow-x-hidden">
      <Navbar />

      {/* HERO SECTION */}
      <section className="relative min-h-screen flex flex-col items-center justify-center pt-28 pb-10 overflow-hidden">
        {/* Cinematic Background */}
        <div className="absolute inset-0 z-0">
          <div className="absolute inset-0 bg-[url('/images/airport-bg.jpg')] bg-cover bg-center opacity-20"></div>
          <div className="absolute inset-0 bg-gradient-to-b from-[#030712]/80 via-[#030712]/60 to-[#030712]"></div>
          {/* Animated Flight Paths */}
          <div className="absolute top-1/4 left-0 w-full h-[2px] pointer-events-none opacity-30">
            <motion.div 
              initial={{ x: "-10%", opacity: 0 }}
              animate={{ x: "110%", opacity: [0, 1, 1, 0] }}
              transition={{ repeat: Infinity, duration: 12, ease: "linear" }}
              className="absolute top-0 left-0 flex items-center text-cyan-400"
            >
              <Plane size={24} className="transform rotate-45" />
              <div className="w-96 h-[1px] bg-gradient-to-l from-cyan-400 to-transparent ml-2" />
            </motion.div>
          </div>
        </div>

        {/* Floating Metrics */}
        <div className="absolute top-24 left-0 w-full px-4 md:px-8 z-10 hidden md:flex justify-between pointer-events-none">
          <div className="flex gap-4">
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg p-3 flex items-center gap-3">
              <ShieldCheck className="text-cyan-400 w-5 h-5" />
              <div><p className="text-[10px] text-neutral-400 uppercase">Security Wait</p><p className="text-sm font-bold text-white">12 mins</p></div>
            </div>
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg p-3 flex items-center gap-3">
              <Cloud className="text-blue-400 w-5 h-5" />
              <div><p className="text-[10px] text-neutral-400 uppercase">Weather</p><p className="text-sm font-bold text-white">28°C Clear</p></div>
            </div>
          </div>
          <div className="flex gap-4">
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg p-3 flex items-center gap-3">
              <CheckCircle className="text-emerald-400 w-5 h-5" />
              <div><p className="text-[10px] text-neutral-400 uppercase">Terminal Status</p><p className="text-sm font-bold text-white">Normal</p></div>
            </div>
            <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-lg p-3 flex items-center gap-3">
              <ParkingCircle className="text-amber-400 w-5 h-5" />
              <div><p className="text-[10px] text-neutral-400 uppercase">Parking</p><p className="text-sm font-bold text-white">34% Available</p></div>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-4xl mx-auto px-4 text-center mb-12">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }}>
            <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight text-white mb-4">
              WELCOME TO <br/>
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-500">
                CHENNAI INTERNATIONAL AIRPORT
              </span>
            </h1>
            <p className="text-xl md:text-2xl text-cyan-100 font-light mb-6">
              Your AI-Powered Airport Journey Assistant
            </p>
            <p className="max-w-2xl mx-auto text-sm md:text-base text-neutral-400 leading-relaxed">
              Plan your entire airport experience before leaving home. Get personalized guidance for baggage, security, immigration, customs, lounges, transport, and boarding.
            </p>
          </motion.div>
        </div>

        {/* Primary Action Card */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }} 
          animate={{ opacity: 1, scale: 1 }} 
          transition={{ delay: 0.2, duration: 0.5 }}
          id="journey-planner"
          className="relative z-10 w-full max-w-xl px-4"
        >
          <div className="bg-white/10 backdrop-blur-2xl border border-white/20 rounded-3xl p-8 shadow-2xl">
            <h2 className="text-2xl font-bold text-white mb-6 text-center">Generate My Airport Journey</h2>
            <form onSubmit={handleGeneratePlan} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider mb-2 block">Flight Number</label>
                  <input 
                    type="text" value={flightNo} onChange={(e) => setFlightNo(e.target.value)} 
                    placeholder="e.g. AI204" 
                    className="w-full bg-[#030712]/50 border border-white/10 text-white rounded-xl py-3 px-4 outline-none focus:border-cyan-500 transition-all font-medium placeholder:text-neutral-600"
                    required 
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider mb-2 block">Travel Date</label>
                  <input 
                    type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} 
                    className="w-full bg-[#030712]/50 border border-white/10 text-white rounded-xl py-3 px-4 outline-none focus:border-cyan-500 transition-all font-medium"
                    required 
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider mb-2 block">Flight Time</label>
                  <input 
                    type="time" value={flightTime} onChange={(e) => setFlightTime(e.target.value)} 
                    className="w-full bg-[#030712]/50 border border-white/10 text-white rounded-xl py-3 px-4 outline-none focus:border-cyan-500 transition-all font-medium"
                    required 
                  />
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider mb-2 block">Checked Bags?</label>
                  <select 
                    value={checkedBags} onChange={(e) => setCheckedBags(e.target.value)}
                    className="w-full bg-[#030712]/50 border border-white/10 text-white rounded-xl py-3 px-4 outline-none focus:border-cyan-500 transition-all font-medium"
                  >
                    <option>No</option><option>Yes</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider mb-2 block">Need Special Assistance?</label>
                  <select 
                    value={specialAssistance} onChange={(e) => setSpecialAssistance(e.target.value)}
                    className="w-full bg-[#030712]/50 border border-white/10 text-white rounded-xl py-3 px-4 outline-none focus:border-cyan-500 transition-all font-medium"
                  >
                    <option>No</option><option>Yes</option>
                  </select>
                </div>
              </div>

              <button type="submit" disabled={isPlanning} className="w-full mt-4 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold py-4 rounded-xl transition-all shadow-[0_0_20px_-5px_rgba(6,182,212,0.5)] disabled:opacity-50">
                {isPlanning ? "Analyzing Parameters..." : "Generate My Personalized Journey"}
              </button>
            </form>
          </div>
        </motion.div>
      </section>

      {/* JOURNEY RESULTS SECTION */}
      {journeyPlan && (
        <section id="journey-result" className="py-20 relative bg-gradient-to-b from-[#030712] to-[#0a0f1c]">
          <div className="max-w-4xl mx-auto px-4">
            <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-96 h-96 bg-cyan-600/10 blur-[100px] rounded-full pointer-events-none"></div>
              
              <div className="text-center mb-12 border-b border-white/10 pb-8">
                <h3 className="text-3xl font-bold text-white mb-2">Your Premium Itinerary</h3>
                <p className="text-cyan-400">Flight {flightNo.toUpperCase()} • {journeyPlan.flight_type || "Domestic"} • {travelDate}</p>
                <div className="mt-4 inline-block px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider bg-cyan-500/20 text-cyan-400 border border-cyan-500/50">
                  Terminal {journeyPlan.terminal || "3"} • Gate {journeyPlan.gate || "B12"}
                </div>
              </div>

              <div className="relative border-l-2 border-cyan-900/50 ml-6 pl-10 space-y-12">
                {journeyPlan.timeline?.map((step: any, idx: number) => (
                  <motion.div 
                    initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: idx * 0.15 }}
                    key={idx} className="relative group"
                  >
                    <div className="absolute -left-[49px] top-1 h-4 w-4 rounded-full bg-[#030712] border-2 border-cyan-500 group-hover:bg-cyan-500 group-hover:shadow-[0_0_15px_rgba(6,182,212,0.8)] transition-all"></div>
                    <div className="flex flex-col md:flex-row md:items-baseline gap-2 md:gap-6 mb-2">
                      <div className="font-mono text-sm text-cyan-400 font-bold w-24">{step.time}</div>
                      <div className="font-semibold text-xl text-white">{step.action}</div>
                    </div>
                    <div className="text-neutral-400 md:ml-30">{step.details}</div>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          </div>
        </section>
      )}

      {/* AIRPORT SERVICES SECTION */}
      <section id="services" className="py-24 bg-white/[0.02] border-y border-white/5 relative">
        <div className="max-w-7xl mx-auto px-4">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-5xl font-bold text-white mb-4">Airport Services</h2>
            <p className="text-neutral-400 max-w-2xl mx-auto">Explore world-class amenities. Select any service to instantly consult our AI Knowledge Base.</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
            {SERVICES.map((svc) => (
              <button 
                key={svc.id}
                onClick={() => handleServiceClick(svc.title)}
                className="group p-6 md:p-8 bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl hover:bg-white/10 hover:border-cyan-500/50 hover:shadow-[0_0_30px_-5px_rgba(6,182,212,0.2)] transition-all duration-300 flex flex-col items-center text-center"
              >
                <div className={`w-14 h-14 rounded-full bg-[#030712] border border-white/5 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform ${svc.color} shadow-inner`}>
                  <svc.icon size={26} />
                </div>
                <h3 className="text-sm font-semibold text-neutral-300 group-hover:text-white">{svc.title}</h3>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* AI ASSISTANT SECTION */}
      <section id="ai-assistant" className="py-24 relative">
        <div className="max-w-4xl mx-auto px-4">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-bold text-white mb-2">Ask Airport AI</h2>
            <p className="text-neutral-400 text-sm">Powered by our comprehensive knowledge base</p>
          </div>

          <div className="bg-[#0a0f1c]/80 backdrop-blur-2xl border border-white/10 rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[550px]">
            {/* Chat Area */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {messages.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[80%] p-4 rounded-2xl text-sm leading-relaxed ${
                    msg.role === "user" 
                      ? "bg-gradient-to-r from-cyan-600 to-blue-600 text-white rounded-tr-sm shadow-md" 
                      : "bg-white/5 text-slate-200 border border-white/5 rounded-tl-sm backdrop-blur-md"
                  }`}>
                    {msg.content.split('\n').map((line, i) => <span key={i}>{line}<br/></span>)}
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex justify-start">
                  <div className="bg-white/5 border border-white/5 p-4 rounded-2xl rounded-tl-sm flex gap-2">
                    <span className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce"></span>
                    <span className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce delay-100"></span>
                    <span className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce delay-200"></span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 bg-[#030712] border-t border-white/10">
              <div className="flex gap-2 overflow-x-auto pb-4 scrollbar-hide">
                {AI_QUICK_QUESTIONS.map((chip) => (
                  <button 
                    key={chip} 
                    onClick={() => handleChatSubmit(chip)}
                    className="whitespace-nowrap px-4 py-2 rounded-full bg-white/5 border border-white/10 text-xs text-neutral-400 hover:text-white hover:border-cyan-500/50 transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <form onSubmit={(e) => { e.preventDefault(); handleChatSubmit(); }} className="flex gap-3">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type your question..."
                  className="flex-1 bg-white/5 border border-white/10 text-white rounded-xl px-4 py-3 outline-none focus:border-cyan-500 transition-colors"
                />
                <button 
                  type="submit"
                  disabled={!chatInput.trim() || isTyping}
                  className="bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white p-3 rounded-xl disabled:opacity-50 transition-colors"
                >
                  <ChevronRight size={24} />
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>



    </div>
  );
}