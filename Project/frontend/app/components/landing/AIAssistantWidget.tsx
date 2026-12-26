"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { MessageSquare, X, Send, Bot, Sparkles } from "lucide-react";

export function AIAssistantWidget() {
  const [isOpen, setIsOpen] = useState(false);

  const quickPrompts = [
    "Where is the nearest lounge?",
    "Can I carry a power bank?",
    "How do I transfer at Delhi Airport?",
    "Route from security to Gate B24",
  ];

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="mb-4 w-[350px] bg-[#101826]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl shadow-black overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-cyan-600 p-4 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center">
                  <Bot size={18} className="text-white" />
                </div>
                <div>
                  <h4 className="text-white font-semibold text-sm">Airport AI</h4>
                  <p className="text-blue-100 text-xs flex items-center gap-1">
                    <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full inline-block" /> Online
                  </p>
                </div>
              </div>
              <button onClick={() => setIsOpen(false)} className="text-white/80 hover:text-white transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Chat Area */}
            <div className="p-4 h-[320px] overflow-y-auto flex flex-col gap-4 bg-gradient-to-b from-transparent to-[#070B14]/50">
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-blue-500/20 border border-blue-500/30 flex items-center justify-center shrink-0">
                  <Bot size={16} className="text-blue-400" />
                </div>
                <div className="bg-white/5 border border-white/5 rounded-2xl rounded-tl-none p-3 text-sm text-neutral-200">
                  <p className="mb-2">Hello! I&apos;m your UGOCC Assistant.</p>
                  <p>How can I help you navigate or manage operations today?</p>
                </div>
              </div>

              {/* Quick Prompts */}
              <div className="mt-auto flex flex-wrap gap-2">
                {quickPrompts.map((prompt, i) => (
                  <button
                    key={i}
                    className="px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 text-cyan-300 text-xs rounded-full transition-colors text-left"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {/* Input Area */}
            <div className="p-3 border-t border-white/5 bg-[#070B14]">
              <div className="relative flex items-center">
                <input
                  type="text"
                  placeholder="Ask anything..."
                  className="w-full bg-[#101826] border border-white/10 rounded-full py-2.5 pl-4 pr-12 text-sm text-white outline-none focus:border-cyan-500/50 transition-colors"
                />
                <button className="absolute right-2 w-8 h-8 bg-blue-500 hover:bg-blue-400 rounded-full flex items-center justify-center text-white transition-colors">
                  <Send size={14} className="ml-0.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105 ${
          isOpen ? 'bg-[#101826] border border-white/10 text-white' : 'bg-gradient-to-tr from-blue-600 to-cyan-500 text-white'
        }`}
      >
        {isOpen ? <X size={24} /> : (
          <div className="relative">
            <MessageSquare size={24} />
            <Sparkles size={12} className="absolute -top-1 -right-2 text-yellow-300" />
          </div>
        )}
      </button>
    </div>
  );
}
