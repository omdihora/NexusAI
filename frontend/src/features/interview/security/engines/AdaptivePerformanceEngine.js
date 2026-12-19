export const PERFORMANCE_PROFILES = {
  HIGH: {
    id: 'HIGH',
    label: 'High',
    faceFPS: 25,
    objectDetectionFPS: 5,
    enableSileroVad: true,
    enableWorkers: true,
  },
  BALANCED: {
    id: 'BALANCED',
    label: 'Balanced',
    faceFPS: 15,
    objectDetectionFPS: 3,
    enableSileroVad: true,
    enableWorkers: true,
  },
  LOW: {
    id: 'LOW',
    label: 'Low',
    faceFPS: 8,
    objectDetectionFPS: 1,
    enableSileroVad: false,
    enableWorkers: true,
  },
};

export class AdaptivePerformanceEngine {
  constructor(initialProfile = 'BALANCED') {
    this.profile = PERFORMANCE_PROFILES[initialProfile] || PERFORMANCE_PROFILES.BALANCED;
    this.objectLatencies = [];
    this.faceLatencies = [];
    this.maxSamples = 20;
    this.lastSwitchAt = 0;
    this.switchCooldownMs = 10000;
  }

  recordObjectLatency(ms) {
    if (!Number.isFinite(ms) || ms < 0) return this.profile;
    this.objectLatencies.push(ms);
    if (this.objectLatencies.length > this.maxSamples) this.objectLatencies.shift();
    return this._evaluate();
  }

  recordFaceLatency(ms) {
    if (!Number.isFinite(ms) || ms < 0) return this.profile;
    this.faceLatencies.push(ms);
    if (this.faceLatencies.length > this.maxSamples) this.faceLatencies.shift();
    return this._evaluate();
  }

  _median(arr) {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  _evaluate() {
    const now = performance.now();
    if (now - this.lastSwitchAt < this.switchCooldownMs) return this.profile;
    if (this.objectLatencies.length < 5 && this.faceLatencies.length < 10) return this.profile;

    const medObj = this._median(this.objectLatencies);
    const medFace = this._median(this.faceLatencies);

    let next = this.profile.id;
    if (medObj > 450 || medFace > 95) {
      next = 'LOW';
    } else if (medObj > 180 || medFace > 45) {
      next = 'BALANCED';
    } else if (this.objectLatencies.length >= 8 && medObj < 110 && medFace < 28) {
      next = 'HIGH';
    }

    if (next !== this.profile.id) {
      this.profile = PERFORMANCE_PROFILES[next];
      this.lastSwitchAt = now;
    }
    return this.profile;
  }

  getMetrics() {
    return {
      profile: this.profile.id,
      faceFPS: this.profile.faceFPS,
      objectDetectionFPS: this.profile.objectDetectionFPS,
      medianObjectLatencyMs: Math.round(this._median(this.objectLatencies)),
      medianFaceLatencyMs: Math.round(this._median(this.faceLatencies)),
    };
  }
}
