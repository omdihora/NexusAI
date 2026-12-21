import React, { useEffect, useRef } from 'react';
import { ShieldAlert, AlertTriangle } from 'lucide-react';
import './security.css';

export default function SecurityWarningModal({ warning, onAcknowledge }) {
  const btnRef = useRef(null);

  useEffect(() => {
    if (warning) {
      btnRef.current?.focus?.();
    }
  }, [warning]);

  if (!warning) return null;

  const limited = warning.title !== 'Standard interview warning';
  const finalWarning = limited && warning.warningNumber === 2;

  return (
    <div
      className="security-warning-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="security-warning-title"
    >
      <div className={finalWarning ? 'security-warning-card final' : 'security-warning-card'}>
        <ShieldAlert size={48} className="sec-icon" />

        <h2 id="security-warning-title">
          {warning.title || (finalWarning ? 'FINAL SECURITY WARNING' : 'SECURITY WARNING')}
        </h2>

        <p>{warning.message}</p>

        {limited && <><div className="warning-counter">
          {warning.warningNumber} / 3
        </div>

        <p className="inline-flex items-center justify-center gap-1.5 text-xs text-[#9393A8]">
          <AlertTriangle size={14} />
          {warning.remainingWarnings} {warning.remainingWarnings === 1 ? 'warning' : 'warnings'} remaining
        </p></>}

        <button ref={btnRef} type="button" onClick={onAcknowledge}>
          Acknowledge and Continue
        </button>
      </div>
    </div>
  );
}
