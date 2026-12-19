import { getCsrfToken, resolveApiUrl } from '../../../services/api';

export async function streamLiveConversation({ path, payload, signal, onDelta, onMeta, onDone }) {
  const url = resolveApiUrl(path);
  const csrf = getCsrfToken();
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(csrf ? { 'X-CSRFToken': csrf } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok || !response.body) {
    throw new Error(`Streaming failed (HTTP ${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const evt of events) {
        const data = evt
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('\n');
        if (!data) continue;
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }
        if (parsed.type === 'meta') onMeta?.(parsed);
        if (parsed.type === 'delta' && parsed.text) onDelta?.(parsed.text);
        if (parsed.type === 'error') throw new Error(parsed.message || 'Response unavailable');
        if (parsed.type === 'done') {
          onDone?.(parsed);
          return;
        }
      }
    }
    onDone?.({});
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function captureCameraFrameBase64(video) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error('Camera unavailable');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}
