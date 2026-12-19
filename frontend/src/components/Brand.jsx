import React from 'react';
import { motion } from 'framer-motion';

export function NexusMark({ size = 32, className = '' }) {
  return (
    <img
      src="/nexus-mark.png"
      alt="NexusAI"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`object-contain select-none shrink-0 ${className}`}
      draggable={false}
    />
  );
}

export function NexusLogo({ compact = false, size = 28 }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <motion.div
        whileHover={{ scale: 1.06, rotate: -2 }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className="rounded-xl bg-[#1B1B24]/90 border border-white/10 p-1 shadow-aurora-sm flex items-center justify-center"
      >
        <NexusMark size={size} />
      </motion.div>
      {!compact && (
        <span className="font-semibold tracking-tight text-[17px] leading-none text-[#F4F4F8]">
          Nexus<span className="bg-gradient-to-r from-[#9D5CFF] via-[#5367FF] to-[#42D9FF] bg-clip-text text-transparent">AI</span>
        </span>
      )}
    </div>
  );
}

export function NexusLoadingScreen({ label = 'Loading NexusAI…' }) {
  return (
    <div className="h-[100dvh] w-full flex flex-col items-center justify-center gap-3.5 obsidian-canvas text-[#F4F4F8]">
      <motion.div
        animate={{ scale: [1, 1.05, 1] }}
        transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}
        className="w-16 h-16 rounded-2xl bg-[#1B1B24]/90 border border-white/10 shadow-aurora-md flex items-center justify-center p-2.5"
      >
        <NexusMark size={44} />
      </motion.div>
      <p className="text-xs font-medium text-[#9393A8]">{label}</p>
    </div>
  );
}

export function AIOrb({ size = 220 }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      whileHover={{ scale: 1.03 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative flex items-center justify-center select-none animate-nexus-float"
      style={{ width: size, height: size }}
    >
      <div
        aria-hidden="true"
        className="absolute -inset-4 rounded-full blur-2xl opacity-60"
        style={{
          background:
            'radial-gradient(circle, rgba(157,92,255,0.28) 0%, rgba(83,103,255,0.12) 48%, transparent 72%)',
        }}
      />
      <div className="absolute inset-0 rounded-full border border-white/[0.08]" />
      <div className="absolute inset-4 rounded-[44%] border border-[#9D5CFF]/30 animate-nexus-spin" />
      <div className="absolute inset-8 rounded-[46%] border border-[#42D9FF]/20 animate-nexus-spin-reverse" />
      <div className="relative w-28 h-28 rounded-3xl bg-[#101014]/95 border border-white/12 shadow-aurora-md flex items-center justify-center p-4">
        <img
          src="/nexus-mark.png"
          alt="NexusAI mark"
          className="w-full h-full object-contain"
          draggable={false}
        />
      </div>
    </motion.div>
  );
}

export function ParticleField() {
  return null;
}
