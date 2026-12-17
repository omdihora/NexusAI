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

export function NexusLogo({ compact = false, size = 30 }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <motion.div
        whileHover={{ scale: 1.06, rotate: -3 }}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className="rounded-xl bg-white border border-[#E5E7EB] p-1 shadow-nexus-xs flex items-center justify-center"
      >
        <NexusMark size={size} />
      </motion.div>
      {!compact && (
        <span className="font-bold tracking-tight text-[18px] leading-none text-[#111827]">
          Nexus<span className="text-[#7C3AED]">AI</span>
        </span>
      )}
    </div>
  );
}

export function NexusLoadingScreen({ label = 'Loading NexusAI…' }) {
  return (
    <div className="h-[100dvh] w-full flex flex-col items-center justify-center gap-3.5 bg-white text-[#111827]">
      <motion.div
        animate={{ scale: [1, 1.05, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        className="w-16 h-16 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-sm flex items-center justify-center p-2.5"
      >
        <NexusMark size={44} />
      </motion.div>
      <p className="text-xs font-medium text-[#6B7280]">{label}</p>
    </div>
  );
}

export function AIOrb({ size = 210 }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      whileHover={{ scale: 1.03 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative flex items-center justify-center select-none animate-nexus-float"
      style={{ width: size, height: size }}
    >
      <div className="absolute inset-0 rounded-full bg-[#7C3AED]/[0.04] border border-[#E5E7EB]" />
      <div className="absolute inset-4 rounded-[44%] border border-[#7C3AED]/20 animate-nexus-spin" />
      <div className="absolute inset-8 rounded-[46%] border border-[#E5E7EB] animate-nexus-spin-reverse" />
      <div className="relative w-28 h-28 rounded-3xl bg-white border border-[#E5E7EB] shadow-nexus-md flex items-center justify-center p-4">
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
