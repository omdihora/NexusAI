import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { clearPendingLoginSplash, hasPendingLoginSplash, LOGIN_SPLASH_VIDEO_URL } from './LoginSplashScreen';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Embedded animated NexusAI centerpiece for the main AI Chat welcome screen.
 * - Uses the watermark-free WebM video derived from the user's exact uploaded MP4.
 * - Seamlessly blended into the #050507 Obsidian canvas with ambient aurora glow.
 * - Plays automatically ONCE per successful login (never restarts on re-render or refresh).
 * - Retains the final frame on completion and falls back cleanly to static /nexus-mark.png.
 */
export default function NexusVideoCenterpiece({
  shouldAutoPlay = false,
  onPlayed,
  videoSrc = LOGIN_SPLASH_VIDEO_URL,
}) {
  const videoRef = useRef(null);
  const startedRef = useRef(false);
  const [useStaticFallback, setUseStaticFallback] = useState(() => prefersReducedMotion());

  useEffect(() => {
    if (useStaticFallback || startedRef.current) return;
    const vid = videoRef.current;
    if (!vid) return;

    const playNow = shouldAutoPlay || hasPendingLoginSplash();
    if (playNow) {
      startedRef.current = true;
      clearPendingLoginSplash();
      onPlayed?.();
      vid.currentTime = 0;
      const p = vid.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setUseStaticFallback(true);
        });
      }
    }
  }, [shouldAutoPlay, onPlayed, useStaticFallback]);

  const handleLoadedData = () => {
    const vid = videoRef.current;
    if (!vid || startedRef.current) return;
    // On ordinary page refresh / revisit (not fresh login), display the final frame cleanly without replaying.
    if (vid.duration && Number.isFinite(vid.duration)) {
      try {
        vid.currentTime = Math.max(0, vid.duration - 0.05);
      } catch {
        // ignore seek error on partial buffers
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto flex items-center justify-center w-[196px] sm:w-[290px] lg:w-[330px] aspect-video select-none"
    >
      {/* Subtle ambient aurora lighting behind the centerpiece */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 sm:-inset-10 rounded-full opacity-75 blur-3xl"
        style={{
          background:
            'radial-gradient(circle at 42% 45%, rgba(157, 92, 255, 0.28), transparent 58%), radial-gradient(circle at 62% 55%, rgba(66, 217, 255, 0.16), transparent 55%)',
        }}
      />

      {useStaticFallback ? (
        <div className="relative w-24 h-24 sm:w-32 sm:h-32 rounded-3xl bg-[#101014]/90 border border-white/10 shadow-aurora-md flex items-center justify-center p-4">
          <img
            src="/nexus-mark.png"
            alt="NexusAI"
            className="w-full h-full object-contain"
            draggable={false}
          />
        </div>
      ) : (
        <div className="relative w-full h-full overflow-hidden rounded-3xl aurora-video-blend">
          <video
            ref={videoRef}
            src={videoSrc}
            muted
            playsInline
            preload="auto"
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            controlsList="nodownload nofullscreen noremoteplayback"
            onLoadedData={handleLoadedData}
            onError={() => setUseStaticFallback(true)}
            className="w-full h-full object-contain pointer-events-none"
          />
        </div>
      )}
    </motion.div>
  );
}
