import { useCallback, useEffect, useRef, useState } from 'react';

export function useCamera() {
  const streamRef = useRef(null);
  const mountedRef = useRef(true);
  const [stream, setStream] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (mountedRef.current) setStream(null);
  }, []);

  const startCamera = useCallback(
    async ({ video = true, audio = true, videoDeviceId, audioDeviceId } = {}) => {
      setLoading(true);
      setError(null);
      try {
        stopCamera();
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: video
            ? {
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 24, max: 30 },
                facingMode: 'user',
                ...(videoDeviceId ? { deviceId: { exact: videoDeviceId } } : {}),
              }
            : false,
          audio: audio
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                ...(audioDeviceId ? { deviceId: { exact: audioDeviceId } } : {}),
              }
            : false,
        });
        if (!mountedRef.current) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return null;
        }
        streamRef.current = mediaStream;
        setStream(mediaStream);
        return mediaStream;
      } catch (err) {
        if (mountedRef.current) setError(err?.message || 'Camera or microphone permission denied.');
        return null;
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  return { stream, loading, error, startCamera, stopCamera };
}
