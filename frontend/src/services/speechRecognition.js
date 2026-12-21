export const isSpeechRecognitionSupported = () => typeof window !== 'undefined' &&
  Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

export async function microphonePermission() {
  try { return (await navigator.permissions.query({name:'microphone'})).state; }
  catch { return 'unknown'; }
}

let owner;
export function createSpeechRecognition({
  language='en-IN', onSpeech, onFinal, onTranscript=onFinal, onInterim, onStatus,
  onError, onEnd, onRestart, continuous=false, onPermission,
}) {
  if (!isSpeechRecognitionSupported()) { onError?.('not-supported'); return null; }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let requested=false, active=false, native=null, retry=null, generation=0, restarts=0;
  const current = instance => requested && native===instance;
  function stop(reason='idle') {
    ++generation;
    clearTimeout(retry);
    retry=null;
    const old=native;
    requested=active=false;
    native=null;
    if (owner===controller) owner=null;
    try { old?.abort(); } catch {}
    onSpeech?.(false);
    onInterim?.('');
    onStatus?.(reason);
  }
  function fail(code) {
    stop('error');
    if (code==='not-allowed') onPermission?.('denied');
    onError?.(code);
  }
  async function restart(token) {
    const permission=await microphonePermission();
    if (!requested || token!==generation) return;
    onPermission?.(permission);
    if (permission==='denied') return fail('not-allowed');
    if (permission==='prompt' || document.hidden) { stop(); onEnd?.(); return; }
    onRestart?.(++restarts);
    begin();
  }
  function begin() {
    if (native || !requested) return;
    onStatus?.(restarts?'restarting':'starting');
    try {
      const rec=new Recognition();
      native=rec;
      rec.lang=language;
      rec.continuous=true;
      rec.interimResults=true;
      rec.maxAlternatives=1;
      const finals=new Set();
      rec.onstart=()=>{
        if (!current(rec)) return;
        active=true;
        onStatus?.('listening');
        microphonePermission().then(p=>{if(current(rec)) onPermission?.(p)});
      };
      rec.onspeechstart=()=>{if(current(rec)) onSpeech?.(true)};
      rec.onspeechend=()=>{if(current(rec)) onSpeech?.(false)};
      rec.onresult=event=>{
        if (!current(rec) || window.speechSynthesis?.speaking) return;
        const partial=[];
        for(let i=event.resultIndex ?? 0;i<event.results.length && current(rec);i++){
          const result=event.results[i];
          const text=result[0]?.transcript?.trim();
          if(!text) continue;
          if(!result.isFinal) partial.push(text);
          else if(!finals.has(i)){ finals.add(i); onTranscript?.(text); }
        }
        if(current(rec)) onInterim?.(partial.join(' '));
      };
      rec.onerror=e=>{
        if (!current(rec) || e.error==='no-speech') return;
        fail(e.error || 'unknown');
      };
      rec.onend=()=>{
        if(!current(rec)) return;
        native=null;
        active=false;
        onSpeech?.(false);
        onInterim?.('');
        if(!continuous){ stop(); onEnd?.(); return; }
        onStatus?.('restarting');
        const token=generation;
        retry=setTimeout(()=>restart(token),300);
      };
      rec.start();
    } catch (err) { fail(err.name==='NotAllowedError'?'not-allowed':'start-failed'); }
  }
  const controller={
    start(){
      if(requested) return;
      owner?.release();
      owner=controller;
      requested=true;
      begin();
    },
    release(){stop();onEnd?.()},
    stop:()=>stop(), abort:()=>stop(), dispose:()=>stop(),
    restart(){stop();controller.start()},
    isListening:()=>active && requested,
  };
  return controller;
}
export const createRecognition=createSpeechRecognition;
