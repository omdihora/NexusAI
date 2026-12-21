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

export function voiceIntent(value) {
  const text = value.toLowerCase().trim().replace(/[.!?]+$/, '').trim();
  if (/^(hi|hello|hey|are you there|can you hear me|are you listening)$/.test(text)) return 'hello';
  if (/^remind me\b/.test(text)) return 'reminder';
  if (/^(please )?(open|go to|launch|take me to)\b/.test(text) ||
      /^(show (my |the )?)?(interview( studio)?|nexus live|life assistant|settings|chat|model arena|knowledge base|agents|research|saved responses)$/.test(text)) return 'navigation';
  if (/^(ask|what|why|when|where|how|who|which|can|could|would|do|does|is|are|tell|explain|describe|give|help|write|summarize|calculate|translate|search|find)\b/.test(text) || value.endsWith('?')) return 'question';
  return 'unsupported';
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
