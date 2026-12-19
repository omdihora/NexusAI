let model = null;
let loadingPromise = null;

export async function initializeObjectDetector() {
  if (model) return model;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const tf = await import('@tensorflow/tfjs');
    const cocoSsd = await import('@tensorflow-models/coco-ssd');
    try {
      await tf.setBackend('webgl');
      await tf.ready();
    } catch {
      await tf.setBackend('cpu');
      await tf.ready();
    }
    model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    return model;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

export async function detectObjects(video) {
  if (!model || !video || video.readyState < 2) {
    return [];
  }
  return model.detect(video, 20, 0.5);
}

export function getSecurityObjects(
  predictions,
  prohibitedClasses = ['cell phone', 'book', 'laptop'],
  minimumConfidence = 0.80
) {
  return (predictions || []).filter(
    (item) => prohibitedClasses.includes(item.class) && item.score >= minimumConfidence
  );
}

export function countDetectedPeople(predictions, threshold = 0.80) {
  return (predictions || []).filter(
    (item) => item.class === 'person' && item.score >= threshold
  ).length;
}

export function disposeObjectDetector() {
  try {
    model?.dispose?.();
  } finally {
    model = null;
    loadingPromise = null;
  }
}
