export class InterviewSilenceController {
  constructor({ timeoutMs = 10000, onTimeout, onTick }) {
    Object.assign(this, { timeoutMs, onTimeout, onTick });
  }
  start() {
    this.stop();
    const deadline = performance.now() + this.timeoutMs;
    this.onTick?.(Math.ceil(this.timeoutMs / 1000));
    this.timer = setInterval(() => {
      const left = Math.max(0, deadline - performance.now());
      this.onTick?.(Math.ceil(left / 1000));
      if (!left) {
        this.stop();
        this.onTimeout();
      }
    }, 100);
  }
  stop() { clearInterval(this.timer); }
  onSpeechDetected() { this.stop(); }
  dispose() { this.stop(); }
}
