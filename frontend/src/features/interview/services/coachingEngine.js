export class CameraCoachingEngine {
  constructor(config = {}) {
    this.config = {
      yawThreshold: 25,
      pitchThreshold: 20,
      lookAwayDurationMs: 3000,
      faceMissingDurationMs: 2500,
      warningCooldownMs: 12000,
      ...config,
    };
    this.awaySince = null;
    this.missingSince = null;
    this.lastWarningAt = -Infinity;
    this.lastStatus = 'unknown';
  }

  evaluate({ faceVisible, yaw, pitch, timestamp = performance.now() }) {
    const canWarn = timestamp - this.lastWarningAt >= this.config.warningCooldownMs;

    if (!faceVisible) {
      this.awaySince = null;
      this.missingSince ??= timestamp;
      this.lastStatus = 'face_missing';
      if (timestamp - this.missingSince >= this.config.faceMissingDurationMs && canWarn) {
        this.lastWarningAt = timestamp;
        return { type: 'FACE_MISSING', message: 'Please move back into the camera frame.' };
      }
      return null;
    }

    this.missingSince = null;
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) {
      this.awaySince = null;
      this.lastStatus = 'unknown';
      return null;
    }

    const lookingAway = Math.abs(yaw) > this.config.yawThreshold || Math.abs(pitch) > this.config.pitchThreshold;
    if (lookingAway) {
      this.awaySince ??= timestamp;
      this.lastStatus = 'looking_away';
      if (timestamp - this.awaySince >= this.config.lookAwayDurationMs && canWarn) {
        this.lastWarningAt = timestamp;
        return { type: 'CAMERA_ORIENTATION', message: 'Try facing the camera while answering.' };
      }
      return null;
    }

    this.awaySince = null;
    this.lastStatus = 'facing_camera';
    return null;
  }

  reset() {
    this.awaySince = null;
    this.missingSince = null;
    this.lastStatus = 'unknown';
    this.lastWarningAt = -Infinity;
  }
}

export class VisualMetrics {
  constructor() {
    this.validMs = 0;
    this.facingMs = 0;
    this.missingMs = 0;
    this.awayEvents = 0;
    this.previous = null;
  }

  update({ timestamp, faceVisible, facingCamera }) {
    const current = { timestamp, faceVisible, facingCamera };
    if (this.previous) {
      const delta = timestamp - this.previous.timestamp;
      if (delta > 0 && delta <= 500) {
        if (!this.previous.faceVisible) {
          this.missingMs += delta;
        } else if (typeof this.previous.facingCamera === 'boolean') {
          this.validMs += delta;
          if (this.previous.facingCamera) this.facingMs += delta;
        }
      }
      if (this.previous.facingCamera === true && facingCamera === false) {
        this.awayEvents += 1;
      }
    }
    this.previous = current;
  }

  getSummary() {
    return {
      cameraFacingPercentage: this.validMs > 0 ? Math.round((this.facingMs / this.validMs) * 100) : null,
      validObservationSeconds: Number((this.validMs / 1000).toFixed(1)),
      faceMissingSeconds: Number((this.missingMs / 1000).toFixed(1)),
      orientationChanges: this.awayEvents,
    };
  }

  reset() {
    this.validMs = 0;
    this.facingMs = 0;
    this.missingMs = 0;
    this.awayEvents = 0;
    this.previous = null;
  }

  pause() {
    this.previous = null;
  }
}
