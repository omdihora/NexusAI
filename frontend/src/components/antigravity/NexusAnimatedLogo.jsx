import { useEffect, useRef, useState } from "react";
import { clearPendingLoginSplash, hasPendingLoginSplash, LOGIN_SPLASH_VIDEO_URL } from "../LoginSplashScreen";
import "./NexusAnimatedLogo.css";

function NexusAnimatedLogo({
  shouldPlay = false,
  onComplete,
  videoSrc = LOGIN_SPLASH_VIDEO_URL,
  posterSrc = "/assets/nexus-logo.png",
}) {
  const videoRef = useRef(null);
  const completedRef = useRef(false);

  const [showVideo, setShowVideo] = useState(
    () => Boolean(shouldPlay || hasPendingLoginSplash())
  );

  const finish = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    clearPendingLoginSplash();
    setShowVideo(false);
    onComplete?.();
  };

  useEffect(() => {
    const playNow = Boolean(shouldPlay || hasPendingLoginSplash());
    if (!playNow) {
      setShowVideo(false);
      return;
    }

    completedRef.current = false;

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      finish();
      return;
    }

    clearPendingLoginSplash();
    setShowVideo(true);
  }, [shouldPlay]);

  useEffect(() => {
    if (!showVideo || !videoRef.current) return;
    const video = videoRef.current;
    video.currentTime = 0;
    video.play().catch(() => {
      finish();
    });
  }, [showVideo]);

  return (
    <div className="nexus-animated-logo">
      {showVideo ? (
        <video
          ref={videoRef}
          className="nexus-logo-video"
          src={videoSrc}
          poster={posterSrc}
          autoPlay
          muted
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          onEnded={finish}
          onError={finish}
          aria-label="NexusAI animated logo"
        />
      ) : (
        <img
          className="nexus-logo-static"
          src={posterSrc}
          alt="NexusAI"
        />
      )}
    </div>
  );
}

export default NexusAnimatedLogo;
