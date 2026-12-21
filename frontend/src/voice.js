export function wake(text, nickname) {
  const clean = s => s.toLowerCase().replace(/[.,!?]/g, ' ').trim().replace(/\s+/g, ' ');
  const words = clean(text);
  for (const greeting of ['hi', 'hello', 'hey']) {
    const prefix = greeting + ' ' + clean(nickname);
    if (words === prefix || words.startsWith(prefix + ' ')) return words.slice(prefix.length).trim();
  }
  return null;
}

export async function sample(signal, deviceId) {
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
      setTimeout(()=>{if(recorder.state==='recording') recorder.stop()}, 6000);
    });
    stop();
    signal.throwIfAborted();
    const context = new OfflineAudioContext(1, 96000, 16000);
    const buffer = await context.decodeAudioData(await new Blob(chunks).arrayBuffer());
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
