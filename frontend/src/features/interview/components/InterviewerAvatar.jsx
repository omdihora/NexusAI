import React from 'react';
import { motion } from 'framer-motion';

export default function InterviewerAvatar({ speaking = false, statusText = '' }) {
  return (
    <div className="interviewer-avatar">
      <motion.div
        className="interviewer-orbit"
        animate={speaking ? { scale: [1, 1.09, 1], opacity: [0.55, 1, 0.55] } : { scale: 1, opacity: 0.45 }}
        transition={{ duration: 1.4, repeat: speaking ? Infinity : 0 }}
      />
      <img src="/assets/nexus-logo.png" alt="Nexus AI Interviewer" />
      <div className="interviewer-waveform" aria-hidden="true">
        {Array.from({ length: 16 }, (_, idx) => (
          <motion.span
            key={idx}
            animate={{ height: speaking ? [6, 14 + (idx % 5) * 5, 6] : 5 }}
            transition={{ duration: 0.65, delay: idx * 0.04, repeat: speaking ? Infinity : 0 }}
          />
        ))}
      </div>
      <p className="relative z-10 text-xs font-medium text-[#C8C8D8]">
        {statusText || (speaking ? 'AI Interviewer Speaking…' : 'Nexus AI Interviewer')}
      </p>
    </div>
  );
}
