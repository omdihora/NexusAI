import { useEffect, useState, memo } from "react";
import Antigravity from "./Antigravity";
import "./ChatAntigravityBackground.css";

const NEXUS_COLORS = [
  "#8B5CF6",
  "#2C64ED",
  "#FFFFFF"
];

const ChatAntigravityBackground = memo(
  function ChatAntigravityBackground({
    hasMessages = false
  }) {
    const [isMobile, setIsMobile] = useState(
      () => typeof window !== "undefined" &&
        window.innerWidth < 768
    );
    const [lowMemory] = useState(
      () => typeof navigator !== "undefined" &&
        typeof navigator.deviceMemory === "number" &&
        navigator.deviceMemory <= 4
    );
    const [tabVisible, setTabVisible] = useState(
      () => typeof document === "undefined" || !document.hidden
    );

    const [reducedMotion, setReducedMotion] =
      useState(false);

    const [supportsWebGL, setSupportsWebGL] =
      useState(false);

    useEffect(() => {
      const mobileQuery = window.matchMedia(
        "(max-width: 767px)"
      );

      const motionQuery = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      );

      const updatePreferences = () => {
        setIsMobile(mobileQuery.matches);
        setReducedMotion(motionQuery.matches);
      };

      const onVisibility = () => {
        setTabVisible(!document.hidden);
      };

      updatePreferences();

      mobileQuery.addEventListener("change", updatePreferences);
      motionQuery.addEventListener("change", updatePreferences);
      document.addEventListener("visibilitychange", onVisibility);

      try {
        const canvas = document.createElement("canvas");
        const gl = canvas.getContext("webgl2");
        setSupportsWebGL(Boolean(gl));
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        setSupportsWebGL(false);
      }

      return () => {
        mobileQuery.removeEventListener("change", updatePreferences);
        motionQuery.removeEventListener("change", updatePreferences);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }, []);

    const particleCount = isMobile ? 300 : lowMemory ? 380 : hasMessages ? 520 : 850;

    return (
      <div
        className={
          `chat-antigravity-background ${
            hasMessages
              ? "conversation-active"
              : "welcome-active"
          }`
        }
        aria-hidden="true"
      >
        {supportsWebGL && !reducedMotion && tabVisible && (
          <Antigravity
            colors={NEXUS_COLORS}
            colorMode="flow"
            count={particleCount}
            magnetRadius={18}
            ringRadius={16}
            particleSize={1}
            autoAnimate
            clickRipple={!hasMessages && !isMobile}
            colorSpeed={0.035}
            particleShape="capsule"
            particleVariance={0.3}
            fieldMode="repel"
            fieldStrength={10}
            waveAmplitude={0.7}
            waveCount={3}
            waveSpeed={0.25}
            rotationSpeed={0}
            pulseSpeed={2}
            depthFactor={0.25}
            ambient={0.12}
            lerpSpeed={0.05}
            clickBurst={false}
            interactive={!isMobile}
            intro
            lightMode={false}
            opacity={0.85}
            maxDevicePixelRatio={isMobile || lowMemory ? 1 : 1.5}
          />
        )}
      </div>
    );
  }
);

export default ChatAntigravityBackground;
