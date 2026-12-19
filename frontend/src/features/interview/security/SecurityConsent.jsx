import React from 'react';
import { ShieldCheck, Info } from 'lucide-react';
import SecurityCalibration from './SecurityCalibration';

export default function SecurityConsent({
  mode,
  consentAccepted,
  onChangeConsent,
  accommodations,
  onChangeAccommodations,
}) {
  if (mode !== 'strict') return null;

  const toggleAcc = (key) => {
    onChangeAccommodations?.({ ...accommodations, [key]: !accommodations?.[key] });
  };

  return (
    <div className="p-4 rounded-2xl border border-amber-500/35 bg-amber-500/[0.06] space-y-3 text-xs text-[#E5E5F0]">
      <div className="flex items-start gap-2.5">
        <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-sm text-[#F4F4F8]">
            Strict Proctored Interview Rules &amp; Three-Warning Policy
          </div>
          <p className="text-[#B5B5C9] mt-1 leading-relaxed">
            This mode monitors camera visibility, calibrated head orientation, lip-audio correlation, mobile phones,
            additional people (via browser-side COCO-SSD), tab switching, and fullscreen exits. Video and audio are
            processed <strong>locally in your browser</strong>; raw video is never uploaded by default. After{' '}
            <strong>3 distinct confirmed warnings</strong>, the interview terminates automatically.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
        <div className="p-2.5 rounded-xl bg-[#101016] border border-white/[0.07]">
          <div className="font-semibold text-emerald-400 mb-1">Permitted</div>
          <div className="text-[#9393A8]">Primary computer, headphones, glasses, assistive/accessibility equipment.</div>
        </div>
        <div className="p-2.5 rounded-xl bg-[#101016] border border-white/[0.07]">
          <div className="font-semibold text-rose-400 mb-1">Prohibited</div>
          <div className="text-[#9393A8]">Mobile phones, secondary laptops/books, another person in frame, tab switching.</div>
        </div>
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9393A8] flex items-center gap-1">
          <Info className="w-3.5 h-3.5" /> Optional Accessibility Accommodations
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-[#C8C8D8]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(accommodations?.allowHeadMovement)}
              onChange={() => toggleAcc('allowHeadMovement')}
              className="accent-[#7C3AED]"
            />
            Extended head movement tolerance
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(accommodations?.disableLipSyncCheck)}
              onChange={() => toggleAcc('disableLipSyncCheck')}
              className="accent-[#7C3AED]"
            />
            Skip lip-audio sync check
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(accommodations?.noFullscreen)}
              onChange={() => toggleAcc('noFullscreen')}
              className="accent-[#7C3AED]"
            />
            Allow non-fullscreen mode
          </label>
        </div>
      </div>

      <SecurityCalibration />

      <label className="flex items-start gap-2 pt-2 border-t border-white/[0.08] cursor-pointer">
        <input
          type="checkbox"
          checked={consentAccepted}
          onChange={(e) => onChangeConsent?.(e.target.checked)}
          className="mt-0.5 accent-[#7C3AED]"
        />
        <span className="text-[#F4F4F8] leading-snug">
          I understand and consent to local browser proctoring for this mock interview, including the automatic
          termination policy after 3 confirmed security warnings.
        </span>
      </label>
    </div>
  );
}
