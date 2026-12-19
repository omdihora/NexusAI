export class CameraIntegrityEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.prevFrameData = null;
    this.lastVideoTime = -1;
    this.staleSince = null;
    this.darkSince = null;
  }

  _ensureCanvas() {
    if (!this.canvas && typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 64;
      this.canvas.height = 48;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    }
  }

  check({ video, stream, now = performance.now() }) {
    const videoTrack = stream?.getVideoTracks?.()[0] || null;
    const audioTrack = stream?.getAudioTracks?.()[0] || null;

    const cameraDisconnected = !videoTrack || videoTrack.readyState !== 'live' || videoTrack.muted;
    const micDisconnected = !audioTrack || audioTrack.readyState !== 'live' || audioTrack.muted;

    if (cameraDisconnected || !video || video.readyState < 2) {
      return {
        cameraOk: false,
        micOk: !micDisconnected,
        frozen: false,
        obstructed: false,
        issue: cameraDisconnected ? 'CAMERA_DISCONNECTED' : 'VIDEO_INTERRUPTED',
      };
    }

    let frozen = false;
    let obstructed = false;

    this._ensureCanvas();
    if (this.ctx) {
      try {
        this.ctx.drawImage(video, 0, 0, 64, 48);
        const frame = this.ctx.getImageData(0, 0, 64, 48).data;

        let lumaSum = 0;
        let diffSum = 0;
        const pixels = 64 * 48;
        for (let i = 0; i < frame.length; i += 4) {
          const luma = 0.299 * frame[i] + 0.587 * frame[i + 1] + 0.114 * frame[i + 2];
          lumaSum += luma;
          if (this.prevFrameData) {
            diffSum += Math.abs(frame[i] - this.prevFrameData[i]);
          }
        }
        const avgLuma = lumaSum / pixels;
        const avgDiff = this.prevFrameData ? diffSum / pixels : 10;
        this.prevFrameData = new Uint8ClampedArray(frame);

        if (avgLuma < 12) {
          this.darkSince ??= now;
          obstructed = now - this.darkSince > 3000;
        } else {
          this.darkSince = null;
        }

        if (video.currentTime === this.lastVideoTime || avgDiff < 0.08) {
          this.staleSince ??= now;
          frozen = now - this.staleSince > 4500;
        } else {
          this.staleSince = null;
        }
        this.lastVideoTime = video.currentTime;
      } catch {
        // Ignore cross-origin/transient draw errors
      }
    }

    let issue = null;
    if (obstructed) issue = 'CAMERA_OBSTRUCTED';
    else if (frozen) issue = 'VIDEO_INTERRUPTED';
    else if (micDisconnected) issue = 'MICROPHONE_DISCONNECTED';

    return {
      cameraOk: !obstructed && !frozen,
      micOk: !micDisconnected,
      frozen,
      obstructed,
      issue,
    };
  }

  reset() {
    this.prevFrameData = null;
    this.lastVideoTime = -1;
    this.staleSince = null;
    this.darkSince = null;
  }
}
