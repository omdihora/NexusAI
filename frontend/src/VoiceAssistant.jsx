import React, {useEffect, useRef, useState} from 'react';
import {useLocation, useNavigate} from 'react-router-dom';
import {Mic} from 'lucide-react';
import {useAuth} from './context/AuthContext';
import {api} from './services/api';
import {createSpeechRecognition} from './features/interview/services/speechRecognition';
import {wake, sample} from './voice';

export default function VoiceAssistant() {
  const {user} = useAuth();
  const {pathname} = useLocation();
  if (!user || !/^\/(app|interview|live|admin)(\/|$)/.test(pathname) ||
      /^\/(interview\/practice|live\/session)/.test(pathname)) return null;
  return <Panel key={user.id} staff={user.is_staff}/>;
}

function Panel({staff}) {
  const navigate = useNavigate();
  const [open, show] = useState(false);
  const [prefs, set] = useState(null);
  const [status, say] = useState('Ready');
  const [text, display] = useState('');
  const [listening, listen] = useState(false);
  const [enrolled, enroll] = useState(false);
  const [pending, prompt] = useState(null);
  const [busy, working] = useState(false);
  const [devices, list] = useState([]);
  const [device, select] = useState('');
  const [profiles, showProfiles] = useState(null);
  const rec = useRef();
  const turn = useRef(0);
  const capture = useRef();
  const speaking = useRef(false);
  function stop() {
    turn.current++;
    rec.current?.abort();
    capture.current?.abort();
    if (speaking.current) window.speechSynthesis?.cancel();
    speaking.current = false;
    listen(false);
    say('Microphone off');
  }
  useEffect(()=>{
    const hide = ()=>{if(document.hidden) stop()};
    document.addEventListener('visibilitychange',hide);
    return ()=>{document.removeEventListener('visibilitychange',hide); stop()};
  },[]);
  async function run(fn) {
    working(true);
    try { await fn() }
    catch(e) {
      const hints = {
        NotAllowedError:'Allow microphone access for this site, then press Record again.',
        NotFoundError:'No microphone found. Connect a microphone and retry.',
        NotReadableError:'The microphone is busy. Close other recording apps and retry.',
        AbortError:'Recording stopped.',
      };
      say(hints[e.name] || e.response?.data?.error || e.message || 'Please try again');
    }
    finally { working(false) }
  }
  function launch() {
    show(true);
    run(async()=>{
      set(await api('voice/preferences/'));
      enroll((await api('voice/profile/')).enrolled);
      list((await navigator.mediaDevices?.enumerateDevices() || []).filter(d=>d.kind==='audioinput'));
    });
  }
  function reply(message, id) {
    if(id!==turn.current) return;
    say(message);
    const resume = ()=>{speaking.current=false; if(id===turn.current && prefs.continuous && !document.hidden) start()};
    if (!prefs.spoken || !window.speechSynthesis) return resume();
    const voice = new SpeechSynthesisUtterance(message.slice(0,700));
    Object.assign(voice,{lang:prefs.language,rate:prefs.rate,pitch:prefs.pitch,onend:resume});
    speaking.current=true;
    window.speechSynthesis.speak(voice);
  }
  async function execute(command,id) {
    rec.current?.abort();
    listen(false);
    say('Processing');
    const changes = {'speak in hindi':{language:'hi-IN'},'speak in gujarati':{language:'gu-IN'},
      'speak in english':{language:'en-IN'}, 'speak more slowly':{rate:Math.max(.5,prefs.rate-.2)}};
    if(Object.hasOwn(changes,command.toLowerCase())){
      const saved = await api('voice/preferences/','PATCH',changes[command.toLowerCase()]);
      set(saved);
      return say('Voice preferences updated');
    }
    if (/^ask /i.test(command)) {
      if (!window.confirm('Send this question through your existing chat provider? Chat retention rules apply.\n'+command)) return say('Cancelled');
      const chat = await api('conversations/','POST',{is_temporary:true});
      if(id!==turn.current) return;
      const answer = await api('conversations/'+chat.id+'/','POST',{message:command.slice(4),is_temporary:true});
      return reply(answer.content,id);
    }
    const data = {text:command};
    if (/^remind me/i.test(command)) {
      if(!window.confirm('Create reminder? '+command)) return say('Cancelled');
      data.confirmed=true;
    }
    const action = await api('voice/commands/execute/','POST',data);
    if(id!==turn.current) return;
    if(action.route) navigate(action.route);
    reply(action.route ? 'Opening '+action.target : 'Reminder created',id);
  }
  function start() {
    stop();
    const id=turn.current;
    let until=0;
    say(prefs.wake?'Listening for Hi '+prefs.nickname:'Listening for a command');
    const engine=createSpeechRecognition({
      language:prefs.language,
      onError:code=>{if(id===turn.current){stop();say('Speech unavailable: '+code)}},
      onFinal:value=>{
        if(id!==turn.current || window.speechSynthesis?.speaking || document.hidden) return;
        const command = prefs.wake && Date.now()>until ? wake(value,prefs.nickname) : value;
        if(command===null) return;
        display(value);
        if(!command){until=Date.now()+8000;say('Listening for a command for 8 seconds');return}
        run(()=>execute(command,id));
      }
    });
    if(engine){rec.current=engine;listen(true);engine.start()}
  }
  async function finishEnrollment() {
    await api('voice/enrollment/complete/','POST',{});
    enroll(true);
    prompt(null);
    say('Voice enrolled. Press Verify voice and speak for six seconds to try it.');
  }
  function record() {
    stop();
    run(async()=>{
      capture.current=new AbortController();
      say('Waiting for microphone access');
      const pcm=await sample(capture.current.signal,device,()=>say('Recording now. Read the phrase aloud for six seconds.'));
      say('Checking sample');
      if(!pending) return say((await api('voice/verify/','POST',{pcm})).status);
      const next=await api('voice/enrollment/sample/','POST',{pcm});
      if(next.samples===3){
        prompt(next);
        await finishEnrollment();
      } else {prompt(next);say('Sample accepted')}
    });
  }
  const update = patch => set({...prefs,...patch});
  return <aside className="fixed bottom-5 right-5 z-50 text-sm text-white">
    {!open ? <button onClick={launch} aria-label="Voice assistant" className="rounded-full bg-indigo-600 shadow-lg p-3"><Mic/></button> :
    <section className="w-80 max-w-[92vw] max-h-[80vh] overflow-auto rounded-2xl bg-slate-950 border border-indigo-400/40 shadow-xl p-4 space-y-3 [&_button]:rounded-lg [&_button]:bg-indigo-800 [&_button]:p-2 [&_input]:bg-slate-800 [&_select]:bg-slate-800">
      <button className="float-right" onClick={()=>{stop();show(false)}}>Close</button>
      <h2 className="font-bold text-lg">{prefs?.nickname || 'Voice assistant'}</h2>
      <p role="status">{status}</p><p>{text}</p>
      <button onClick={stop}>Mute / stop speech</button>
      {prefs && <fieldset disabled={busy} className="space-y-3 disabled:opacity-70">
        <button onClick={start}><Mic className={listening?'animate-pulse inline':'inline'}/> Listen</button>
        <p>Browser recognition may send speech to your browser provider. Keep this tab visible. Try “Hi {prefs.nickname}, open settings”, “remind me to read in 5 minutes” or “ask why is the sky blue”.</p>
        <details onToggle={e=>{if(e.currentTarget.open) stop()}}>
          <summary>Voice settings</summary>
          <label>Nickname <input value={prefs.nickname} onChange={e=>update({nickname:e.target.value})}/></label>
          <label className="block">Language <select value={prefs.language} onChange={e=>update({language:e.target.value})}>{['en-IN','en-US','hi-IN','gu-IN'].map(l=><option key={l}>{l}</option>)}</select></label>
          {Object.entries({wake:'Require Hi, Hey or Hello + nickname',continuous:'Resume after replies',spoken:'Speak replies',history:'Save command categories'}).map(([k,v])=><label className="block" key={k}><input type="checkbox" checked={prefs[k]} onChange={e=>update({[k]:e.target.checked})}/> {v}</label>)}
          {['rate','pitch'].map(k=><label key={k} className="block">{k} <input type="range" min=".5" max="2" step=".1" value={prefs[k]} onChange={e=>update({[k]:+e.target.value})}/></label>)}
          <button onClick={()=>run(async()=>{stop();set(await api('voice/preferences/','PATCH',prefs));say('Saved')})}>Save</button>
          <button onClick={()=>run(async()=>{await api('voice/commands/history/','DELETE');say('History cleared')})}>Clear history</button>
        </details>
        <details><summary>Speaker profile · {enrolled?'Enrolled':'Optional'}</summary>
          <p>Three samples go to the server for processing. Only encrypted voice features are retained. This check can be fooled by replay or synthesized speech.</p>
          <select aria-label="Sample microphone" value={device} onChange={e=>select(e.target.value)}><option value="">Default microphone</option>{devices.map((d,i)=><option key={i} value={d.deviceId}>{d.label || 'Mic '+(i+1)}</option>)}</select>
          <button onClick={()=>run(async()=>{stop();say('Preparing voice enrollment');prompt(await api('voice/enrollment/start/','POST',{consent:true}));say('Read the phrase aloud after pressing Record')})}>{pending?'Restart enrollment':'I consent to voice enrollment'}</button>
          <p aria-live="polite" className="my-2 text-indigo-200">{status}</p>
          {pending && pending.samples < 3 && <p>{pending.phrase}</p>}
          {pending?.samples===3
            ? <button onClick={()=>run(finishEnrollment)}>Retry saving voice profile</button>
            : (pending || enrolled) && <button onClick={record}>{pending?'Record '+(pending.samples+1)+'/3':'Verify voice'}</button>}
          <button onClick={()=>run(async()=>{if(confirm('Delete voice profile?')){stop();await api('voice/profile/','DELETE');prompt(null);enroll(false);say('Deleted')}})}>Delete profile</button>
        </details>
        {staff && <details><summary>Voice administration</summary>
          <button onClick={()=>run(async()=>{
            const stats=await api('admin/voice/statistics/');
            const rows=await api('admin/voice/profiles/');
            showProfiles({...stats,rows});
          })}>Refresh profile metadata</button>
          {profiles && <div><p>{profiles.profiles} profiles / {profiles.commands} saved commands</p>
            {profiles.rows.map(row=><div key={row.user_id} className="border-t py-2 break-words">
              User {row.user_id} ? {row.samples} samples
              <p>{row.model}</p><p>Enrolled {new Date(row.updated_at).toLocaleString()}</p>
              <p>Last match {row.last_verified ? new Date(row.last_verified).toLocaleString() : 'Unavailable'}</p>
            </div>)}
          </div>}
        </details>}
      </fieldset>}
    </section>}
  </aside>;
}
