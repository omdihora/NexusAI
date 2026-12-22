// NexusAI Real-Time Owner Speaker Verification Ring Buffer
// Captures a rolling 16kHz mono Int16 PCM buffer alongside Web Speech API
// so EVERY spoken command is validated against the registered owner's voice
// via POST /api/voice/verify-command/ before execution.

const TARGET_RATE = 16000;
const BUFFER_SECONDS = 5;
const BUFFER_LEN = TARGET_RATE * BUFFER_SECONDS; // 80,000 samples (~5s, accepted range 48k-160k)

function resampleTo16k(input, inputRate) {
  if (inputRate === TARGET_RATE) return input;
  const ratio = inputRate / TARGET_RATE;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] || 0;
    const b = input[idx + 1] !== undefined ? input[idx + 1] : a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function floatToInt16Base64(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? s * 32768 : s * 32767;
  }
  const bytes = new Uint8Array(pcm.buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function createSpeakerGate() {
  let stream = null;
  let ctx = null;
  let source = null;
  let processor = null;
  let ring = new Float32Array(BUFFER_LEN);
  let writePos = 0;
  let filled = false;
  let totalSamples = 0;
  let active = false;

  async function start(deviceId) {
    stop();
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      const audioConstraint = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      };
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      source = ctx.createMediaStreamSource(stream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      ring = new Float32Array(BUFFER_LEN);
      writePos = 0;
      filled = false;
      totalSamples = 0;
      active = true;

      const inputRate = ctx.sampleRate || 48000;
      processor.onaudioprocess = (ev) => {
        if (!active) return;
        const ch0 = ev.inputBuffer.getChannelData(0);
        const resampled = resampleTo16k(ch0, inputRate);
        for (let i = 0; i < resampled.length; i++) {
          ring[writePos] = resampled[i];
          writePos = (writePos + 1) % BUFFER_LEN;
          if (writePos === 0) filled = true;
        }
        totalSamples += resampled.length;
      };

      // Route through muted gain node so script processor runs without echo
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(processor);
      processor.connect(mute);
      mute.connect(ctx.destination);
      return true;
    } catch {
      stop();
      return false;
    }
  }

  function snapshotBase64() {
    if (!active || totalSamples < 16000) return null;
    // Always emit a valid 5s (80,000 sample) array so backend embedding() accepts it
    const out = new Float32Array(BUFFER_LEN);
    if (filled) {
      out.set(ring.subarray(writePos), 0);
      out.set(ring.subarray(0, writePos), BUFFER_LEN - writePos);
    } else {
      // Align collected audio at the tail of the 5s window
      const offset = Math.max(0, BUFFER_LEN - writePos);
      out.set(ring.subarray(0, writePos), offset);
    }
    return floatToInt16Base64(out);
  }

  function stop() {
    active = false;
    try { processor?.disconnect(); } catch {}
    try { source?.disconnect(); } catch {}
    try { ctx?.close(); } catch {}
    try { stream?.getTracks?.().forEach((t) => t.stop()); } catch {}
    processor = null;
    source = null;
    ctx = null;
    stream = null;
  }

  return {
    start,
    stop,
    snapshotBase64,
    isActive: () => active,
    collectedSeconds: () => totalSamples / TARGET_RATE,
  };
}
