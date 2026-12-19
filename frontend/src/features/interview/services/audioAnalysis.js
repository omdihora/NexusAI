export function createAudioAnalyzer(stream) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx || !stream) return null;

  const context = new AudioCtx();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  function getMetrics() {
    if (context.state === 'suspended') {
      context.resume().catch(() => {});
    }
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const v = samples[i];
      sum += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sum / samples.length);
    const decibels = 20 * Math.log10(Math.max(rms, 0.000001));
    return {
      rms,
      decibels,
      peak,
      level: Math.min(100, Math.round(rms * 280)),
      clipping: peak >= 0.99,
      isSpeech: rms > 0.018,
    };
  }

  async function dispose() {
    try {
      source.disconnect();
      analyser.disconnect();
      if (context.state !== 'closed') await context.close();
    } catch {
      // ignore
    }
  }

  return { context, getMetrics, dispose };
}
