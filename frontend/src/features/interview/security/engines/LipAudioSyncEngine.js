export function getMouthOpening(landmarks) {
  const upperLip = landmarks?.[13];
  const lowerLip = landmarks?.[14];
  const leftCorner = landmarks?.[61];
  const rightCorner = landmarks?.[291];

  if (!upperLip || !lowerLip || !leftCorner || !rightCorner) {
    return null;
  }

  const distance = (a, b) =>
    Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

  const mouthWidth = distance(leftCorner, rightCorner);
  if (mouthWidth < 0.0001) return null;

  return distance(upperLip, lowerLip) / mouthWidth;
}

export function correlation(a, b) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(b) ||
    a.length !== b.length ||
    a.length < 10 ||
    !a.every(Number.isFinite) ||
    !b.every(Number.isFinite)
  ) {
    return null;
  }

  const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const meanA = mean(a);
  const meanB = mean(b);

  let numerator = 0;
  let varianceA = 0;
  let varianceB = 0;

  for (let i = 0; i < a.length; i++) {
    const x = a[i] - meanA;
    const y = b[i] - meanB;
    numerator += x * y;
    varianceA += x * x;
    varianceB += y * y;
  }

  const denominator = Math.sqrt(varianceA * varianceB);
  return denominator > 1e-8 ? numerator / denominator : null;
}

export function findBestAlignment(mouthActivity, audioActivity, maxLagSamples = 8) {
  let best = null;
  for (let lag = -maxLagSamples; lag <= maxLagSamples; lag++) {
    const mouth = [];
    const audio = [];
    for (let i = 0; i < mouthActivity.length; i++) {
      const j = i + lag;
      if (j >= 0 && j < audioActivity.length) {
        mouth.push(mouthActivity[i]);
        audio.push(audioActivity[j]);
      }
    }
    const score = correlation(mouth, audio);
    if (score !== null && (!best || score > best.score)) {
      best = { score, lag };
    }
  }
  return best;
}

export class LipAudioSyncEngine {
  constructor({
    windowMs = 5000,
    minimumValidSamples = 25,
    mismatchConfirmationWindows = 3,
    speechThreshold = 0.045,
    mouthDeltaThreshold = 0.012,
  } = {}) {
    this.windowMs = windowMs;
    this.minimumValidSamples = minimumValidSamples;
    this.mismatchConfirmationWindows = mismatchConfirmationWindows;
    this.speechThreshold = speechThreshold;
    this.mouthDeltaThreshold = mouthDeltaThreshold;

    this.samples = [];
    this.consecutiveMismatch = 0;
  }

  push({ timestamp, mouthOpening, audioEnergy, aiSpeaking = false, faceVisible = true }) {
    if (aiSpeaking || !faceVisible) {
      this.samples = [];
      return { status: 'paused', score: null, lag: 0, anomaly: false };
    }
    if (Number.isFinite(mouthOpening) && Number.isFinite(audioEnergy)) {
      this.samples.push({ t: timestamp, mouth: mouthOpening, audio: audioEnergy });
    }
    const cutoff = timestamp - this.windowMs;
    while (this.samples.length && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length < this.minimumValidSamples) {
      return { status: 'monitoring', score: null, lag: 0, anomaly: false };
    }

    const mouthVals = this.samples.map((s) => s.mouth);
    const audioVals = this.samples.map((s) => s.audio);
    const avgAudio = audioVals.reduce((a, b) => a + b, 0) / audioVals.length;
    const mouthSpread = Math.max(...mouthVals) - Math.min(...mouthVals);

    // Only assess when sustained microphone speech energy is present
    if (avgAudio < this.speechThreshold) {
      this.consecutiveMismatch = 0;
      return { status: 'normal', score: null, lag: 0, anomaly: false };
    }

    const best = findBestAlignment(mouthVals, audioVals, 8);
    const speechWithoutLipMotion = mouthSpread < this.mouthDeltaThreshold && avgAudio > this.speechThreshold * 1.35;
    const weakCorr = best && best.score < 0.08 && speechWithoutLipMotion;

    if (weakCorr) {
      this.consecutiveMismatch += 1;
    } else {
      this.consecutiveMismatch = 0;
    }

    return {
      status: this.consecutiveMismatch > 0 ? 'uncertain' : 'normal',
      score: best ? Number(best.score.toFixed(3)) : null,
      lag: best ? best.lag : 0,
      sampleCount: this.samples.length,
      anomaly: this.consecutiveMismatch >= this.mismatchConfirmationWindows,
    };
  }

  reset() {
    this.samples = [];
    this.consecutiveMismatch = 0;
  }
}
