import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

export function NexusLogo({ compact = false }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <motion.div
        whileHover={{ rotate: 180, scale: 1.06 }}
        transition={{ duration: 0.45 }}
        className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-400 flex items-center justify-center text-white shadow-lg shadow-violet-500/25"
      >
        <Sparkles className="w-5 h-5" />
      </motion.div>
      {!compact && (
        <span className="font-bold tracking-tight text-lg">
          NEXUS<span className="text-violet-400 ml-0.5">AI</span>
        </span>
      )}
    </div>
  );
}

export function AIOrb({ size = 240 }) {
  return (
    <motion.div
      whileHover={{ scale: 1.05 }}
      className="relative flex items-center justify-center select-none animate-nexus-float"
      style={{ width: size, height: size }}
    >
      <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-violet-600/25 via-indigo-500/20 to-cyan-400/25 blur-2xl" />
      <div className="absolute inset-2 rounded-[42%] border border-violet-400/50 animate-nexus-spin" />
      <div className="absolute inset-6 rounded-[44%] border border-cyan-400/40 animate-nexus-spin-reverse" />
      <div className="absolute inset-11 rounded-[46%] border border-indigo-400/50 animate-nexus-spin" />
      <div className="relative w-24 h-24 rounded-full bg-gradient-to-br from-violet-500 via-indigo-600 to-cyan-400 flex items-center justify-center shadow-2xl shadow-violet-500/40">
        <Sparkles className="w-10 h-10 text-white" />
      </div>
    </motion.div>
  );
}

export function ParticleField() {
  const dots = Array.from({ length: 18 }, (_, i) => ({
    id: i,
    left: `${(i * 19 + 7) % 94}%`,
    top: `${(i * 29 + 11) % 88}%`,
    delay: (i % 5) * 0.6,
    duration: 4 + (i % 4),
  }));

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {dots.map((d) => (
        <motion.span
          key={d.id}
          initial={{ opacity: 0.15, y: 0 }}
          animate={{ opacity: [0.15, 0.55, 0.15], y: [-8, 8, -8] }}
          transition={{ duration: d.duration, delay: d.delay, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute w-1.5 h-1.5 rounded-full bg-violet-400/60"
          style={{ left: d.left, top: d.top }}
        />
      ))}
    </div>
  );
}
