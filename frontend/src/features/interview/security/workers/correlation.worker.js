// Dedicated Web Worker for normalized audio-video cross-correlation & lag alignment.
// Keeps continuous window math off the main UI thread.

function correlation(a, b) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(b) ||
    a.length !== b.length ||
    a.length < 10
  ) {
    return null;
  }

  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) return null;
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / a.length;
  const meanB = sumB / b.length;

  let num = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - meanA;
    const y = b[i] - meanB;
    num += x * y;
    varA += x * x;
    varB += y * y;
  }
  const den = Math.sqrt(varA * varB);
  return den > 1e-8 ? num / den : null;
}

function findBestAlignment(mouthActivity, audioActivity, maxLagSamples = 8) {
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

self.onmessage = (event) => {
  const { requestId, mouthVals, audioVals, maxLagSamples = 8 } = event.data || {};
  const best = findBestAlignment(mouthVals || [], audioVals || [], maxLagSamples);
  self.postMessage({
    requestId,
    score: best ? Number(best.score.toFixed(3)) : null,
    lag: best ? best.lag : 0,
  });
};
