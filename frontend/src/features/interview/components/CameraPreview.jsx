import React, { useEffect, useRef } from 'react';
import { CameraOff } from 'lucide-react';

export default function CameraPreview({ stream, videoRefExternal, cameraEnabled = true, statusLabel = '', faceVisible = null }) {
  const localRef = useRef(null);
  const videoRef = videoRefExternal || localRef;

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.srcObject = cameraEnabled && stream ? stream : null;
    }
    return () => {
      if (video) video.srcObject = null;
    };
  }, [stream, cameraEnabled, videoRef]);

  return (
    <div className="interview-camera">
      {cameraEnabled && stream ? (
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="interview-camera-video"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#9393A8] text-xs">
          <CameraOff className="w-8 h-8 opacity-60" />
          <span>Camera disabled</span>
        </div>
      )}
      <div className="absolute top-3 left-3 flex items-center gap-2">
        <span className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-[11px] font-medium text-[#F4F4F8]">
          You
        </span>
        {faceVisible !== null && cameraEnabled && (
          <span
            className={`px-2.5 py-1 rounded-full backdrop-blur-md border text-[11px] font-medium ${
              faceVisible
                ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
            }`}
          >
            {statusLabel || (faceVisible ? 'Facing camera' : 'Face not visible')}
          </span>
        )}
      </div>
    </div>
  );
}
