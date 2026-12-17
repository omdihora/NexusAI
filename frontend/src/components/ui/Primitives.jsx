import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { NEXUS_TOKENS } from '../../styles/tokens';

export function PageTransition({ children, className = '' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: NEXUS_TOKENS.motion.easeOut }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function SurfaceCard({ children, className = '', hover = false, ...props }) {
  return (
    <div
      className={`bg-white border border-[#E5E7EB] rounded-2xl shadow-nexus-xs ${
        hover ? 'transition duration-150 hover:border-[#D1D5DB] hover:shadow-nexus-sm' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

const BADGE_STYLES = {
  neutral: 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]',
  violet: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-700 border-rose-200',
  info: 'bg-sky-50 text-sky-700 border-sky-200',
};

export function Badge({ children, tone = 'neutral', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
        BADGE_STYLES[tone] || BADGE_STYLES.neutral
      } ${className}`}
    >
      {children}
    </span>
  );
}

const ALERT_STYLES = {
  error: {
    wrap: 'bg-rose-50 border-rose-200 text-rose-800',
    Icon: AlertCircle,
    iconColor: 'text-rose-600',
  },
  success: {
    wrap: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-600',
  },
  warning: {
    wrap: 'bg-amber-50 border-amber-200 text-amber-900',
    Icon: TriangleAlert,
    iconColor: 'text-amber-600',
  },
  info: {
    wrap: 'bg-[#F5F3FF] border-[#DDD6FE] text-[#4C1D95]',
    Icon: Info,
    iconColor: 'text-[#7C3AED]',
  },
};

export function AlertBanner({ tone = 'info', children, action = null, className = '' }) {
  const cfg = ALERT_STYLES[tone] || ALERT_STYLES.info;
  const IconCmp = cfg.Icon;
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${cfg.wrap} ${className}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <div className="flex items-start gap-2 min-w-0">
        <IconCmp className={`w-4 h-4 shrink-0 mt-0.5 ${cfg.iconColor}`} />
        <div className="min-w-0 leading-relaxed">{children}</div>
      </div>
      {action}
    </motion.div>
  );
}

export function SkeletonLoader({ lines = 3, className = '' }) {
  return (
    <div className={`space-y-2.5 animate-pulse ${className}`} aria-hidden="true">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="h-3 rounded-full bg-[#F3F4F6]"
          style={{ width: idx === lines - 1 ? '62%' : idx % 2 === 0 ? '92%' : '78%' }}
        />
      ))}
    </div>
  );
}
