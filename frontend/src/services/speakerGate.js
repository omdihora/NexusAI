// NexusAI Real-Time Owner Speaker Verification Ring Buffer
// Keeps a single warm 16kHz mono Int16 PCM ring buffer with gentle peak
// normalization so short laptop-mic commands match enrollment reliably
// without reopening getUserMedia() on every turn.

const TARGET_RATE = 16000;
const BUFFER_SECONDS = 5;
const BUFFER_LEN = TARGET_RATE * BUFFER_SECONDS;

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

function normalizeAndEncodeBase64(samples) {
  // Compute peak so quiet laptop microphones match enrollment loudness cleanly
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const gain = peak > 0.005 && peak < 0.7 ? Math.min(6, 0.75 / peak) : 1;

  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] * gain));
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
  let startingPromise = null;

  async function start(deviceId) {
    // Reuse already-open microphone stream so we never lose the first word!
    if (active && stream && stream.active) {
      if (ctx?.state === 'suspended') {
        try { await ctx.resume(); } catch {}
      }
      return true;
    }
    if (startingPromise) return startingPromise;
    if (!navigator.mediaDevices?.getUserMedia) return false;

    startingPromise = (async () => {
      try {
        const audioConstraint = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        };
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          try { await ctx.resume(); } catch {}
        }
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

        const mute = ctx.createGain();
        mute.gain.value = 0;
        source.connect(processor);
        processor.connect(mute);
        mute.connect(ctx.destination);
        return true;
      } catch {
        stop();
        return false;
      } finally {
        startingPromise = null;
      }
    })();

    return startingPromise;
  }

  function snapshotBase64() {
    if (!active || totalSamples < 16000) return null;
    if (filled) {
      const out = new Float32Array(BUFFER_LEN);
      out.set(ring.subarray(writePos), 0);
      out.set(ring.subarray(0, writePos), BUFFER_LEN - writePos);
      return normalizeAndEncodeBase64(out);
    }
    return normalizeAndEncodeBase64(ring.subarray(0, writePos));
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
