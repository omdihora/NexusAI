import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export const LOGIN_SPLASH_VIDEO_URL = '/assets/gemini_generated_video_e87ffefd.mp4';
const SPLASH_SESSION_KEY = 'nexus_login_splash_pending';

export function markLoginSplashPending() {
  try {
    sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function hasPendingLoginSplash() {
  try {
    return sessionStorage.getItem(SPLASH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPendingLoginSplash() {
  try {
    sessionStorage.removeItem(SPLASH_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export default function LoginSplashScreen({
  show,
  onComplete,
  videoSrc = LOGIN_SPLASH_VIDEO_URL,
}) {
  const videoRef = useRef(null);
  const completedRef = useRef(false);
  const fallbackTimerRef = useRef(null);
  const [useFallback, setUseFallback] = useState(false);

  const finishOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearPendingLoginSplash();
    if (fallbackTimerRef.current) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    onComplete?.();
  }, [onComplete]);

  const activateFallback = useCallback(() => {
    setUseFallback(true);
    if (fallbackTimerRef.current) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = window.setTimeout(() => {
      finishOnce();
    }, 1000);
  }, [finishOnce]);

  useEffect(() => {
    if (!show) {
      completedRef.current = false;
      setUseFallback(false);
      if (fallbackTimerRef.current) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      return undefined;
    }

    completedRef.current = false;
    // Consume the one-shot marker immediately so a page refresh mid-splash never replays it.
    clearPendingLoginSplash();

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (prefersReducedMotion()) {
      activateFallback();
      return () => {
        document.body.style.overflow = prevOverflow;
        if (fallbackTimerRef.current) {
          window.clearTimeout(fallbackTimerRef.current);
          fallbackTimerRef.current = null;
        }
      };
    }

    const vid = videoRef.current;
    if (vid) {
      vid.currentTime = 0;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          activateFallback();
        });
      }
    } else {
      activateFallback();
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      if (fallbackTimerRef.current) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };
  }, [show, activateFallback]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="nexus-login-splash"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } }}
          className="fixed inset-0 z-[9999] bg-black flex items-center justify-center overflow-hidden select-none"
          style={{ width: '100vw', height: '100dvh', backgroundColor: '#000000' }}
          aria-hidden="true"
        >
          {useFallback ? (
            <motion.img
              src="/nexus-mark.png"
              alt=""
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.03 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="w-28 h-28 sm:w-36 sm:h-36 object-contain pointer-events-none"
            />
          ) : (
            <video
              ref={videoRef}
              src={videoSrc}
              autoPlay
              muted
              playsInline
              preload="auto"
              controls={false}
              disablePictureInPicture
              disableRemotePlayback
              controlsList="nodownload nofullscreen noremoteplayback"
              onEnded={finishOnce}
              onError={activateFallback}
              onAbort={activateFallback}
              className="w-full h-full max-w-full max-h-full object-contain bg-black pointer-events-none"
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
