export class PersistentIncidentDetector {
  constructor({
    durationMs = 3000,
    maximumGapMs = 500,
    resetDurationMs = 3000,
  } = {}) {
    this.durationMs = durationMs;
    this.maximumGapMs = maximumGapMs;
    this.resetDurationMs = resetDurationMs;

    this.startedAt = null;
    this.clearSince = null;
    this.lastSampleAt = null;
    this.latched = false;
  }

  update({ active, valid, timestamp = performance.now() }) {
    if (this.lastSampleAt !== null && timestamp - this.lastSampleAt > this.maximumGapMs) {
      this.startedAt = null;
      this.clearSince = null;
    }
    this.lastSampleAt = timestamp;

    if (!valid) {
      this.startedAt = null;
      this.clearSince = null;
      return false;
    }

    if (!active) {
      this.startedAt = null;
      this.clearSince ??= timestamp;
      if (timestamp - this.clearSince >= this.resetDurationMs) {
        this.latched = false;
      }
      return false;
    }

    this.clearSince = null;
    if (this.latched) return false;

    this.startedAt ??= timestamp;
    if (timestamp - this.startedAt >= this.durationMs) {
      this.latched = true;
      return true;
    }
    return false;
  }

  reset() {
    this.startedAt = null;
    this.clearSince = null;
    this.lastSampleAt = null;
    this.latched = false;
  }
}

export class CooldownGate {
  constructor(cooldownMs = 15000) {
    this.cooldownMs = cooldownMs;
    this.lastAt = new Map();
  }

  canTrigger(key, now = performance.now()) {
    const prev = this.lastAt.get(key);
    if (prev !== undefined && now - prev < this.cooldownMs) {
      return false;
    }
    this.lastAt.set(key, now);
    return true;
  }

  clear() {
    this.lastAt.clear();
  }
}
