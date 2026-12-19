import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const RAD_TO_DEG = 180 / Math.PI;
let faceLandmarker = null;
let initPromise = null;

export async function initializeFaceModel() {
  if (faceLandmarker) return faceLandmarker;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: '/mediapipe/models/face_landmarker.task',
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.6,
      minFacePresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    });
    return faceLandmarker;
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

export function analyzeFace(video, timestamp = performance.now()) {
  if (!faceLandmarker || !video || video.readyState < 2) return null;
  return faceLandmarker.detectForVideo(video, timestamp);
}

export function disposeFaceModel() {
  try {
    faceLandmarker?.close();
  } catch {
    // ignore
  }
  faceLandmarker = null;
}

export function estimateHeadPose(matrixData, layout = 'column-major') {
  if (!matrixData || matrixData.length !== 16) return null;
  const at = (row, col) => (layout === 'column-major' ? matrixData[col * 4 + row] : matrixData[row * 4 + col]);
  const normalize = (v) => {
    const len = Math.hypot(...v);
    if (!Number.isFinite(len) || len < 1e-8) return null;
    return v.map((x) => x / len);
  };
  const x = normalize([at(0, 0), at(1, 0), at(2, 0)]);
  const y = normalize([at(0, 1), at(1, 1), at(2, 1)]);
  const z = normalize([at(0, 2), at(1, 2), at(2, 2)]);
  if (!x || !y || !z) return null;
  const pitch = Math.atan2(y[2], z[2]);
  const yaw = Math.asin(Math.max(-1, Math.min(1, -x[2])));
  const roll = Math.atan2(x[1], x[0]);
  return {
    yaw: yaw * RAD_TO_DEG,
    pitch: pitch * RAD_TO_DEG,
    roll: roll * RAD_TO_DEG,
  };
}

export function smoothValue(previous, current, alpha = 0.22) {
  return previous == null ? current : previous + alpha * (current - previous);
}

export function getBlendshapeScores(result) {
  const categories = result?.faceBlendshapes?.[0]?.categories;
  if (!categories) return null;
  return Object.fromEntries(categories.map((c) => [c.categoryName, c.score]));
}

export function getFacialMovementMetrics(scores) {
  if (!scores) return null;
  const avg = (l, r) => (Number.isFinite(l) && Number.isFinite(r) ? (l + r) / 2 : null);
  return {
    smileRelatedMovement: avg(scores.mouthSmileLeft, scores.mouthSmileRight),
    blinkRelatedMovement: avg(scores.eyeBlinkLeft, scores.eyeBlinkRight),
    jawOpening: scores.jawOpen ?? null,
    eyebrowMovement: scores.browInnerUp ?? null,
  };
}

export function startVisionLoop({ video, analyze, onResult, onError, fps = 12 }) {
  let frameId = null;
  let active = true;
  let lastProcessedAt = -Infinity;
  let lastVideoTime = -1;
  const interval = 1000 / Math.max(1, fps);

  function tick(timestamp) {
    if (!active) return;
    if (
      !document.hidden &&
      video &&
      video.readyState >= 2 &&
      video.currentTime !== lastVideoTime &&
      timestamp - lastProcessedAt >= interval
    ) {
      lastProcessedAt = timestamp;
      lastVideoTime = video.currentTime;
      try {
        const result = analyze(video, timestamp);
        if (result) onResult(result, timestamp);
      } catch (err) {
        onError?.(err);
      }
    }
    frameId = requestAnimationFrame(tick);
  }

  frameId = requestAnimationFrame(tick);
  return () => {
    active = false;
    if (frameId !== null) cancelAnimationFrame(frameId);
  };
}
