// One playback channel for the assistant and chat read-aloud.
const pending=[];
let playing=null;
function pump(){
  if(playing || !pending.length) return;
  const item=playing=pending.shift();
  let timer;
  const finish=()=>{
    if(playing!==item) return;
    clearTimeout(timer);
    playing=null;
    item.done();
    pump();
  };
  item.finish=finish;
  try {
    const utterance=new SpeechSynthesisUtterance(item.text);
    Object.assign(utterance,item.options,{onend:finish,onerror:finish});
    window.speechSynthesis.speak(utterance);
    // Some engines omit end after a platform-level cancellation.
    if(playing===item) timer=setInterval(()=>{
      if(!window.speechSynthesis?.speaking && !window.speechSynthesis?.pending) finish();
    },800);
  } catch { finish(); }
}
export function playSpeech(text,options,done){
  pending.push({text,options,done});
  pump();
}
export function cancelSpeech(){
  const cancelled=pending.splice(0);
  const item=playing;
  if(item){
    try { window.speechSynthesis?.cancel(); } finally { item.finish(); }
  }
  for(const entry of cancelled) entry.done();
}
