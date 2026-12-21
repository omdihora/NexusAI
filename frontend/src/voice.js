export function wake(text, nickname) {
  const clean = s => s.toLowerCase().replace(/[.,!?]/g, ' ').trim().replace(/\s+/g, ' ');
  const words = clean(text);
  for (const greeting of ['hi', 'hello', 'hey']) {
    const prefix = greeting + ' ' + clean(nickname);
    if (words === prefix || words.startsWith(prefix + ' ')) return words.slice(prefix.length).trim();
  }
  return null;
}

export function spokenCommand(value, nickname, requireWake) {
  const matched = wake(value, nickname);
  if (matched === null) return requireWake ? null : value.trim();
  if (!matched) return '';
  // Keep punctuation and case in questions sent to chat.
  const words = value.matchAll(/[^.,!?\s]+/gu);
  const first = Array.from(words)[1 + nickname.trim().split(/\s+/).length];
  return first ? value.slice(first.index).trim() : matched;
}

export async function sample(signal, deviceId, onStart) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext) {
    throw new Error('Voice recording requires a secure browser tab with microphone and audio recording support.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({audio: deviceId ? {deviceId:{exact:deviceId}} : true});
  const stop = () => stream.getTracks().forEach(t=>t.stop());
  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', stop);
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    await new Promise((resolve,reject)=>{
      recorder.onstop = resolve;
      recorder.onerror = reject;
      recorder.start();
      onStart?.();
      setTimeout(()=>{if(recorder.state==='recording') recorder.stop()}, 6000);
    });
    stop();
    signal.throwIfAborted();
    const context = new OfflineAudioContext(1, 96000, 16000);
    const blob = new Blob(chunks, {type:recorder.mimeType});
    if (!blob.size) throw new Error('The microphone returned no audio. Check your input device and retry.');
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const pcm = Int16Array.from(buffer.getChannelData(0), n=>Math.max(-1,Math.min(1,n))*32767);
    let raw = '';
    for (const byte of new Uint8Array(pcm.buffer)) raw += String.fromCharCode(byte);
    signal.throwIfAborted();
    return btoa(raw);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
