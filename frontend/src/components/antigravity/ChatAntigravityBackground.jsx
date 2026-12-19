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

      updatePreferences();

      mobileQuery.addEventListener(
        "change",
        updatePreferences
      );

      motionQuery.addEventListener(
        "change",
        updatePreferences
      );

      try {
        const canvas =
          document.createElement("canvas");

        const gl = canvas.getContext("webgl2");

        setSupportsWebGL(Boolean(gl));

        gl?.getExtension(
          "WEBGL_lose_context"
        )?.loseContext();
      } catch {
        setSupportsWebGL(false);
      }

      return () => {
        mobileQuery.removeEventListener(
          "change",
          updatePreferences
        );

        motionQuery.removeEventListener(
          "change",
          updatePreferences
        );
      };
    }, []);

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
        {supportsWebGL && !reducedMotion && (
          <Antigravity
            colors={NEXUS_COLORS}
            colorMode="flow"
            count={isMobile ? 400 : 1000}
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
            maxDevicePixelRatio={
              isMobile ? 1 : 1.5
            }
          />
        )}
      </div>
    );
  }
);

export default ChatAntigravityBackground;
