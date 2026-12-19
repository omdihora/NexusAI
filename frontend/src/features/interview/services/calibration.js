export function median(values) {
  const valid = (values || []).filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2 ? valid[middle] : (valid[middle - 1] + valid[middle]) / 2;
}

export function calibrateHeadPose(samples, minSamples = 25) {
  const valid = (samples || []).filter(
    (s) => Number.isFinite(s?.yaw) && Number.isFinite(s?.pitch) && Number.isFinite(s?.roll)
  );
  if (valid.length < minSamples) {
    return { calibrated: false, reason: 'Insufficient valid samples', sampleCount: valid.length };
  }
  return {
    calibrated: true,
    sampleCount: valid.length,
    yaw: median(valid.map((s) => s.yaw)),
    pitch: median(valid.map((s) => s.pitch)),
    roll: median(valid.map((s) => s.roll)),
  };
}

export function normalizeHeadPose(current, baseline) {
  if (!baseline?.calibrated || !current) return null;
  return {
    yaw: current.yaw - baseline.yaw,
    pitch: current.pitch - baseline.pitch,
    roll: current.roll - baseline.roll,
  };
}

export class RollingMedian {
  constructor(size = 7) {
    this.size = Math.max(1, size);
    this.values = [];
  }

  update(value) {
    if (!Number.isFinite(value)) return null;
    this.values.push(value);
    if (this.values.length > this.size) this.values.shift();
    return median(this.values);
  }

  reset() {
    this.values = [];
  }
}

export function classifyOrientation({
  calibrated,
  faceVisible,
  yaw,
  pitch,
  trackingReliable,
  yawThreshold = 25,
  pitchThreshold = 20,
}) {
  if (!faceVisible) return 'FACE_MISSING';
  if (!calibrated || !trackingReliable || !Number.isFinite(yaw) || !Number.isFinite(pitch)) {
    return 'UNCERTAIN';
  }
  if (Math.abs(yaw) > yawThreshold || Math.abs(pitch) > pitchThreshold) {
    return 'FACING_AWAY';
  }
  return 'FACING_CAMERA';
}
