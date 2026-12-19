/**
 * Silero VAD (ONNX Runtime Web via @ricky0123/vad-web) with automatic
 * fallback to Web Audio RMS energy when WASM/ONNX assets cannot load.
 * Always reports the real activeEngine identifier.
 */
export class SileroVadEngine {
  constructor({ onSpeechChange } = {}) {
    this.onSpeechChange = onSpeechChange;
    this.vad = null;
    this.activeEngine = 'initializing'; // 'silero-vad-onnx' | 'web-audio-rms-fallback' | 'disabled'
    this.speechActive = false;
    this.speechProbability = 0;
    this.disposed = false;
    this.error = null;
  }

  async initialize({ preferSilero = true, stream = null } = {}) {
    if (this.disposed) return this.activeEngine;
    if (!preferSilero) {
      this.activeEngine = 'web-audio-rms-fallback';
      return this.activeEngine;
    }

    try {
      const vadMod = await import('@ricky0123/vad-web');
      if (this.disposed) return 'disabled';
      const MicVAD = vadMod.MicVAD || vadMod.default?.MicVAD;
      if (!MicVAD) {
        throw new Error('MicVAD export unavailable');
      }

      const opts = {
        baseAssetPath: '/vad/',
        onnxWASMBasePath: '/vad/',
        model: 'v5',
        startOnLoad: true,
        processorType: 'auto',
        positiveSpeechThreshold: 0.55,
        negativeSpeechThreshold: 0.35,
        minSpeechFrames: 3,
        preSpeechPadFrames: 1,
        redemptionFrames: 6,
        ortConfig: (ort) => {
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.simd = true;
        },
        getStream: async () => {
          if (stream && stream.getAudioTracks().some((t) => t.readyState === 'live')) {
            return stream;
          }
          return navigator.mediaDevices.getUserMedia({
            audio: {
              channelCount: 1,
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        },
        pauseStream: async () => {
          // Never stop the shared interview camera/microphone stream
        },
        resumeStream: async (existing) => existing || stream,
        onSpeechStart: () => {
          this.speechActive = true;
          this.speechProbability = 0.85;
          this.onSpeechChange?.({ active: true, probability: this.speechProbability });
        },
        onSpeechEnd: () => {
          this.speechActive = false;
          this.speechProbability = 0.05;
          this.onSpeechChange?.({ active: false, probability: this.speechProbability });
        },
        onFrameProcessed: (probs) => {
          const p = Number(probs?.isSpeech ?? 0);
          if (Number.isFinite(p)) {
            this.speechProbability = p;
          }
        },
      };

      this.vad = await MicVAD.new(opts);
      if (this.disposed) {
        this.vad?.destroy?.();
        this.vad = null;
        return 'disabled';
      }
      this.vad.start();
      this.activeEngine = 'silero-vad-onnx';
      this.error = null;
      return this.activeEngine;
    } catch (err) {
      this.error = err?.message || 'Silero VAD unavailable';
      this.vad = null;
      this.activeEngine = 'web-audio-rms-fallback';
      return this.activeEngine;
    }
  }

  getState(rmsNormalized = 0) {
    if (this.activeEngine === 'silero-vad-onnx') {
      // Combine Silero probability with Web Audio RMS energy for robustness
      const combined = Math.min(1, this.speechProbability * 0.75 + Math.min(1, rmsNormalized * 1.6) * 0.25);
      return {
        engine: this.activeEngine,
        speechActive: this.speechActive || this.speechProbability >= 0.55,
        speechProbability: Number(combined.toFixed(3)),
        audioEnergy: Number(rmsNormalized.toFixed(3)),
      };
    }

    // Fallback: calibrated Web Audio RMS threshold
    const active = rmsNormalized >= 0.08;
    return {
      engine: 'web-audio-rms-fallback',
      speechActive: active,
      speechProbability: Number(Math.min(1, rmsNormalized * 2.2).toFixed(3)),
      audioEnergy: Number(rmsNormalized.toFixed(3)),
    };
  }

  pause() {
    try {
      this.vad?.pause?.();
    } catch {
      // ignore
    }
  }

  resume() {
    try {
      this.vad?.start?.();
    } catch {
      // ignore
    }
  }

  dispose() {
    this.disposed = true;
    try {
      this.vad?.pause?.();
      this.vad?.destroy?.();
    } catch {
      // ignore
    }
    this.vad = null;
    this.activeEngine = 'disabled';
  }
}
