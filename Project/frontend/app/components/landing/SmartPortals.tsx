"use client";

import React from "react";
import { motion } from "framer-motion";
import { User, Users, Wrench, ArrowRight, PlaneTakeoff, Map, Coffee, ClipboardList, ShieldAlert, FileText, Cpu, ChartColumnBig, Truck } from "lucide-react";

export function SmartPortals() {
  const portals = [
    {
      id: "passenger",
      title: "Passenger Portal",
      description: "Flight tracking, gate navigation, lounges, baggage, transit help.",
      icon: User,
      color: "from-blue-500/20 to-blue-600/5",
      iconColor: "text-blue-400",
      features: [
        { icon: PlaneTakeoff, label: "Live Flights" },
        { icon: Map, label: "Airport Maps" },
        { icon: Coffee, label: "Lounge Access" },
      ],
      link: "/auth?role=passenger",
      btnText: "Open Portal"
    },
    {
      id: "crew",
      title: "Crew Portal",
      description: "Duty roster, turnaround tasks, alerts, documentation.",
      icon: Users,
      color: "from-cyan-500/20 to-cyan-600/5",
      iconColor: "text-cyan-400",
      features: [
        { icon: ClipboardList, label: "Turnaround Tasks" },
        { icon: ShieldAlert, label: "Crew Alerts" },
        { icon: FileText, label: "Documents" },
      ],
      link: "/auth?role=crew",
      btnText: "Open Portal"
    },
    {
      id: "ground",
      title: "Ground Operations",
      description: "Gate allocation, baggage flow, fueling, AI insights.",
      icon: Wrench,
      color: "from-indigo-500/20 to-indigo-600/5",
      iconColor: "text-indigo-400",
      features: [
        { icon: Cpu, label: "AI Insights" },
        { icon: ChartColumnBig, label: "Gate Allocation" },
        { icon: Truck, label: "Baggage Flow" },
      ],
      link: "#dashboard",
      btnText: "Open Dashboard"
    }
  ];

  return (
    <section id="portals" className="w-full py-24 bg-[#070B14]">
      <div className="max-w-6xl mx-auto px-4">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">Dedicated Access Portals</h2>
          <p className="text-neutral-400 max-w-2xl mx-auto">
            Role-based interfaces designed for the specific needs of passengers, crew members, and ground control teams.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {portals.map((portal, index) => {
            const MainIcon = portal.icon;
            return (
              <motion.div
                key={portal.id}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: index * 0.1 }}
                className="group relative flex flex-col bg-[#101826] border border-white/5 rounded-3xl p-8 hover:border-white/20 transition-all duration-300 hover:shadow-[0_0_40px_-15px_rgba(255,255,255,0.1)] overflow-hidden"
              >
                {/* Background Gradient */}
                <div className={`absolute inset-0 bg-gradient-to-br ${portal.color} opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />
                
                <div className="relative z-10 flex-1">
                  <div className={`w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center mb-6 border border-white/5 ${portal.iconColor}`}>
                    <MainIcon size={28} />
                  </div>
                  
                  <h3 className="text-2xl font-semibold text-white mb-3">{portal.title}</h3>
                  <p className="text-neutral-400 text-sm leading-relaxed mb-8">
                    {portal.description}
                  </p>

                  <div className="space-y-3 mb-10">
                    {portal.features.map((feature, i) => {
                      const FeatureIcon = feature.icon;
                      return (
                        <div key={i} className="flex items-center gap-3 text-neutral-300 text-sm font-medium">
                          <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center">
                            <FeatureIcon size={14} className={portal.iconColor} />
                          </div>
                          {feature.label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <a
                  href={portal.link}
                  className="relative z-10 w-full py-4 rounded-xl bg-white/5 hover:bg-white/10 text-white font-medium flex items-center justify-center gap-2 transition-colors border border-white/5 group-hover:border-white/20 mt-auto"
                >
                  {portal.btnText}
                  <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
                </a>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
