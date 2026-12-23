import {useWorkflow} from './features/voice-agent/useWorkflow';
import React, {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {useLocation} from 'react-router-dom';
import {Mic, Square, X, SlidersHorizontal, AudioLines} from 'lucide-react';
import './voiceDock.css';
import {useAuth} from './context/AuthContext';
import {api} from './services/api';
import {createSpeechRecognition, isSpeechRecognitionSupported, microphonePermission} from './services/speechRecognition';
import {spokenCommand, wake} from './voice';
import {createCommandQueue, detectCommand, processVoiceTranscript} from './services/voiceCommandRouter';
import {useVoiceActions} from './hooks/useVoiceActions';
import {playSpeech, cancelSpeech} from './services/assistantSpeech';
import {getBrowserPrefs, parseBrowserCommand, sendToExtension} from './services/browserBridge';
import {createSpeakerGate} from './services/speakerGate';
import {correctTranscript} from './services/wisprCorrection';

const VoiceContext=createContext(null);
export const useVoiceAssistant=()=>useContext(VoiceContext);

export function VoiceAssistantProvider({children}) {
  const {user,isAdmin} = useAuth();
  const {pathname} = useLocation();
  const controls=useRef(null);
  const dictate=useRef(null);
  const [recording,setRecording]=useState(false);
  const [liveOwned,setLiveOwned]=useState(false);
  const blocked = /^\/(interview\/practice|live\/session)(\/|$)/.test(pathname) || liveOwned;
  return <VoiceContext.Provider value={{controls,recording,setLiveOwned,dictate}}>
    {children}
    {user && !blocked && !pathname.startsWith('/auth') &&
      <Panel key={user.id} user={user} staff={user.is_staff} isAdmin={isAdmin}
        controls={controls} setRecording={setRecording} dictate={dictate}/>}
  </VoiceContext.Provider>;
}

function Panel({user,isAdmin,staff,controls,setRecording,dictate}) {
  const location=useLocation();
  const storageKey='nexus.voice.sessionSeconds.'+user.id;
  const [seconds,setSeconds]=useState(()=>Number(localStorage.getItem(storageKey))||0);
  const session=useRef(null);
  const suspended=useRef(null);
  const retries=useRef(0);
  const [debug,setDebug]=useState({state:'idle',mode:'OFF',restarts:0});
  const trace=patch=>{if(import.meta.env.DEV) setDebug(d=>({...d,...patch}))};
  const latest=useRef({});
  const queue=useRef(createCommandQueue());
  const activeTimer=useRef();
  const restarts=useRef(0);
  const settingsRef=useRef();
  const current=id=>id===turn.current && !document.hidden;
  const [open, show] = useState(false);
  const [prefs, set] = useState(null);
  const [status, say] = useState('Ready');
  const [text, display] = useState('');
  const [listening, listen] = useState(false);
  const [enrolled, enroll] = useState(false);
  const [ownerOnly, setOwnerOnly] = useState(true);
  const [voiceModelReady, setVoiceModelReady] = useState(false);
  const [busy, working] = useState(false);
  const [profiles, showProfiles] = useState(null);
  const rec = useRef();
  const bargeRef = useRef();
  const gateRef = useRef(null);
  const turn = useRef(0);
  const speaking = useRef(false);
  const timeout = useRef();
  const [answer, setAnswer] = useState('');
  const [fallbackLink, setFallbackLink] = useState(null);
  const [lastCommand, setLastCommand] = useState('');
  const [voiceState, setVoiceState] = useState('IDLE');
  function stop() {
    workflow.abort();
    session.current=null;
    suspended.current=null;
    turn.current++;
    clearTimeout(timeout.current);
    rec.current?.abort();
    bargeRef.current?.abort();
    bargeRef.current=null;
    clearTimeout(activeTimer.current);
    if (speaking.current) cancelSpeech();
    trace({state:'idle',mode:'OFF',phase:'READY'});
    speaking.current = false;
    listen(false);
    display('');
    say('Microphone off');
  }
  useEffect(()=>{
    function visibility(){
      if(document.hidden){
        const previous=session.current;
        stop();
        gateRef.current?.stop();
        if(previous?.continuous){
          suspended.current=previous;
          say('Listening paused while the tab is hidden.');
        }
      } else if(suspended.current){
        latest.current.start(suspended.current.standby);
      }
    }
    document.addEventListener('visibilitychange',visibility);
    return ()=>document.removeEventListener('visibilitychange',visibility);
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
  async function launch(direct=false) {
    show(true);
    if(direct && prefs){ start(false); return; }
    if (busy) return;
    const id=turn.current;
    await run(async()=>{
      const saved=await api('voice/preferences/');
      if(!current(id)) return;
      set(saved);
      latest.current.prefs=saved;
      if(direct) start(false);
      api('voice/status/').then(st=>{
        const isEnrolled = Boolean(st.enrolled);
        const isOwnerOnly = st.settings?.owner_only_commands !== false;
        enroll(isEnrolled);
        setOwnerOnly(isOwnerOnly);
        setVoiceModelReady(Boolean(st.model_available));
        if (isEnrolled && isOwnerOnly) {
          if (!gateRef.current) gateRef.current = createSpeakerGate();
          gateRef.current.start().catch(() => {});
        }
      }).catch(()=>{
        api('voice/profile/').then(profile=>enroll(profile.enrolled)).catch(()=>{});
      });
    });
  }
  function stopBargeIn() {
    if (bargeRef.current) {
      try { bargeRef.current.abort(); } catch {}
      bargeRef.current = null;
    }
  }
  function reply(message,id,afterSpeech){
    if(!current(id)) return;
    setAnswer(message);
    const p=latest.current.prefs;
    const resume=()=>{
      stopBargeIn();
      if(!current(id)) return;
      speaking.current=false;
      if(afterSpeech) afterSpeech();
      else if(session.current?.continuous || workflow.waiting()) latest.current.start(false);
      else {session.current=null;say('Microphone off. Tap the orb to continue.')}
    };
    if(!p.spoken || !window.speechSynthesis) return resume();
    say('Speaking');
    speaking.current=true;
    // Barge-in listener: say "stop" mid-reply to immediately interrupt & resume listening
    stopBargeIn();
    if (isSpeechRecognitionSupported()) {
      const stopWordRe = /\b(stop|quiet|shut up|pause|cancel|enough|hold on|be quiet|stop speaking|stop talking|ruk|bas|band karo)\b/i;
      let barged = false;
      const onHear = (chunk) => {
        if (barged || !speaking.current || !current(id)) return;
        const txt = String(chunk || '').trim();
        if (!txt) return;
        if (stopWordRe.test(txt) || /(બંધ\s*કરો|રોકો|रुक|बंद\s*करो|बस)/.test(txt)) {
          barged = true;
          stopBargeIn();
          cancelSpeech();
          speaking.current = false;
          trace({ intent: 'BARGE_IN_STOP', final: txt });
          say('Listening');
          setTimeout(() => {
            if (current(id)) latest.current.start(false);
          }, 90);
        }
      };
      const barge = createSpeechRecognition({
        language: p.language || 'en-IN',
        continuous: true,
        onInterim: onHear,
        onFinal: onHear,
        onError: () => {},
        onEnd: () => {},
        onStatus: () => {},
      });
      if (barge) {
        bargeRef.current = barge;
        try { barge.start(); } catch {}
      }
    }
    playSpeech(message.slice(0,700),{lang:p.language,rate:p.rate,pitch:p.pitch},resume);
  }
  const executeAction=useVoiceActions({user,isAdmin,speak:reply,stop,prefs,current,
    onPreferences:saved=>{set(saved);latest.current.prefs=saved}});
  const workflow=useWorkflow({open,user,isAdmin,stop,executeAction});
  async function execute(rawCommand,id){
    const correctedObj = correctTranscript(rawCommand, user.id);
    const command = correctedObj.corrected;
    setLastCommand(command);
    setVoiceState('VALIDATING_COMMAND');
    const pcmSnapshot = gateRef.current?.isActive?.() ? gateRef.current.snapshotBase64() : null;
    rec.current?.abort();
    clearTimeout(activeTimer.current);
    listen(false);

    // STRICT OWNER-ONLY SPEAKER VALIDATION: block unrecognized voices before ANY command runs
    if (latest.current.enrolled && latest.current.ownerOnly) {
      if (!latest.current.voiceModelReady) {
        setVoiceState('ERROR');
        trace({ intent: 'OWNER_VERIFY_UNAVAILABLE', result: false });
        reply('Voice verification model is unavailable on the server. Owner-only command blocked for security.', id);
        return;
      }
      if (!pcmSnapshot) {
        setVoiceState('ERROR');
        trace({ intent: 'OWNER_VERIFY_NO_AUDIO', result: false });
        reply('Microphone warming up — please speak your command again once.', id);
        return;
      }
      setVoiceState('VERIFYING_SPEAKER');
      say('Verifying your voice…');
      try {
        const vRes = await api('voice/verify-command/', 'POST', { pcm: pcmSnapshot });
        if (!current(id)) return;
        if (!vRes?.verified) {
          setVoiceState('ERROR');
          trace({ intent: 'OWNER_VERIFY_REJECTED', result: false });
          reply('Voice not recognized. Only the registered owner can give commands.', id);
          return;
        }
        trace({ intent: 'OWNER_VERIFY_OK', result: true });
      } catch (err) {
        if (!current(id)) return;
        setVoiceState('ERROR');
        trace({ intent: 'OWNER_VERIFY_BLOCKED', error: err?.message, result: false });
        reply(err?.message || 'Voice not recognized. Only the registered owner can give commands.', id);
        return;
      }
    }
    setVoiceState('EXECUTING');
    if (correctedObj.changed) {
      trace({ raw: rawCommand, corrected: command });
    }

    if(/^dictate\s+/i.test(command) && dictate.current){
      dictate.current(command.replace(/^dictate\s+/i,''));
      setAnswer('Dictated into the chat draft.');
      if(session.current?.continuous) latest.current.start(false);
      else stop();
      return;
    }
    const browserCmd = parseBrowserCommand(command, user.id);
    const bPrefs = getBrowserPrefs();
    if (browserCmd && bPrefs.externalEnabled && (browserCmd.category !== 'MEDIA_CONTROL' || bPrefs.mediaEnabled)) {
      setFallbackLink(null);
      say('Processing');
      try {
        const res = await sendToExtension({ actions: browserCmd.actions });
        if (!current(id)) return;
        trace({ intent: browserCmd.category, selected: browserCmd.actions.map((a) => a.type).join(','), result: res.ok });
        if (res.ok) {
          if (latest.current.prefs?.history) api('voice/commands/history/', 'POST', { intent: browserCmd.category }).catch(() => {});
          reply(browserCmd.label, id);
        } else if (res.missingExtension && browserCmd.fallbackUrl) {
          const popup = window.open(browserCmd.fallbackUrl, '_blank', 'noopener,noreferrer');
          setFallbackLink(browserCmd.fallbackUrl);
          reply(
            popup
              ? `${browserCmd.label} (Opened directly; connect the NexusAI extension in Settings for full tab control.)`
              : `${browserCmd.label} Popup was blocked — tap the link below to open it.`,
            id
          );
        } else if (res.missingExtension) {
          setFallbackLink(null);
          reply('Browser extension not connected. Connect it in Settings to run browser actions.', id);
        } else {
          reply(res.error || 'Could not execute that browser command.', id);
        }
      } catch (err) {
        if (current(id)) reply(err?.message || 'Could not execute that browser command.', id);
      }
      return;
    }
    setFallbackLink(null);
    say('Processing');
    try {
      const result=await queue.current(command,async()=>{
        if(!current(id)) return;
        const response=await workflow.handle(command,id);
        if(response) return {type:'CONVERSATION',response};
        return processVoiceTranscript({
        transcript:command,current:()=>current(id),
        onIntent:intent=>trace({intent}),
        onStatus:phase=>trace({phase}),
        executeAction:(action,params)=>{
          trace({selected:action});
          return latest.current.executeAction(action,params,id);
        },
        askAI:async transcript=>{
          const proposal=await api('agent/interpret/','POST',{transcript});
          if(['interview','form'].includes(proposal.workflow) && current(id))
            return {type:'CONVERSATION',response:await workflow.handle(transcript,id,proposal)};
          return proposal;
        },
      })});
      if(!result) return;
      if(result.executed && latest.current.prefs?.history) api('voice/commands/history/','POST',{intent:result.action}).catch(()=>{});
      trace({result:result.duplicate?'duplicate':result.type==='COMMAND'?result.executed:'response'});
      if(result.duplicate && current(id)) latest.current.start(false);
      else if(result.type==='CONVERSATION') reply(result.response,id);
    } catch(error) {
      trace({error:error.message,result:false,phase:'READY'});
      if(current(id)) reply(error.message || 'Please try again.',id);
    }
  }
  function start(standby=false){
    stop();
    const p=latest.current.prefs;
    if(!p || document.hidden) return;
    const id=turn.current;
    const continuous=latest.current.seconds===0 || p.continuous;
    session.current={continuous,standby};
    const waiting='Listening for Hi '+p.nickname;
    let handled=false;
    let active=!standby;
    let pendingWake=false;
    let started=false;
    const resetActive=()=>{
      clearTimeout(activeTimer.current);
      active=true;
      session.current.standby=false;
      trace({mode:'ACTIVE'});
      say('Listening. Speak now.');
      if(!latest.current.seconds) return;
      activeTimer.current=setTimeout(()=>{
        if(!current(id)||handled) return;
        if(!p.wake){ stop(); return; }
        active=false;
        session.current.standby=true;
        trace({mode:'STANDBY'});
        say(waiting);
      },latest.current.seconds*1000);
    };
    const fail=code=>{
      if(id!==turn.current || handled) return;
      if(continuous && ['network','aborted'].includes(code) && current(id)){
        clearTimeout(activeTimer.current);
        clearTimeout(timeout.current);
        const delay=Math.min(30,2**Math.min(retries.current++,5));
        trace({error:code,state:'reconnecting'});
        say('Microphone interrupted. Retrying in '+delay+' seconds.');
        timeout.current=setTimeout(async()=>{
          const permission=await microphonePermission();
          if(!current(id)) return;
          if(permission==='denied' || permission==='prompt') return fail('not-allowed');
          restarts.current++;
          trace({restarts:restarts.current});
          latest.current.start(!active);
        },delay*1000);
        return;
      }
      stop();
      trace({error:code,state:'error'});
      const hints={
        'not-allowed':'Allow microphone access for this site, then press Talk now.',
        'service-not-allowed':'Browser speech service blocked. Try Chrome with speech recognition enabled.',
        'audio-capture':'Check your default microphone and close other recording apps.',
        'not-supported':'Speech recognition is unavailable in this browser. Try Chrome.',
        network:'Browser transcription lost its connection. Check your network and retry.',
        timeout:'Microphone did not start. Check site permissions and press Talk now again.',
      };
      say(hints[code] || 'Speech recognition stopped: '+code);
    };
    function speechBegan(){
      if(pendingWake){clearTimeout(timeout.current);pendingWake=false}
      if(active && current(id) && !handled) resetActive();
    }
    say('Listening...');
    trace({mode:standby?'STANDBY':'ACTIVE',phase:'READY',error:null});
    timeout.current=setTimeout(()=>fail('timeout'),6000);
    const engine=createSpeechRecognition({
      language:p.language,continuous,
      onPermission:permission=>trace({permission}),
      onRestart:()=>trace({restarts:++restarts.current}),
      onError:fail,
      onEnd:()=>{if(current(id) && !handled && !pendingWake) stop()},
      onStatus:state=>{
        if(id!==turn.current) return;
        trace({state});
        listen(state==='listening');
        if(state==='restarting') say('Restarting microphone...');
        if(state!=='listening') return;
        if(!pendingWake) clearTimeout(timeout.current);
        if(!started && active) resetActive();
        else say(active?'Listening. Speak now.':waiting);
        started=true;
      },
      onSpeech:value=>{trace({speech:value});if(value) speechBegan()},
      onInterim:value=>{
        trace({interim:value});
        if(value && current(id) && !handled){speechBegan();display(value)}
      },
      onFinal:value=>{
        if(!current(id)||handled||speaking.current) return;
        retries.current=0;
        display('');
        const command=spokenCommand(value,p.nickname,!active);
        trace({final:value,wake:wake(value,p.nickname)!==null,interim:''});
        if(detectCommand(command ?? value).action==='STOP_SPEAKING'){
          handled=true;
          stop();
          trace({intent:'STOP_SPEAKING',selected:'STOP_SPEAKING',result:true});
          return;
        }
        if(command===null){say(waiting);return}
        session.current.standby=false;
        clearTimeout(timeout.current);
        if(!command){
          resetActive();
          pendingWake=true;
          timeout.current=setTimeout(()=>{
            if(!current(id)||handled||!pendingWake) return;
            handled=true;
            rec.current?.abort();
            clearTimeout(activeTimer.current);
            reply("Yes, I'm listening.",id,()=>latest.current.start(false));
          },150);
          return;
        }
        handled=true;
        setAnswer('');
        latest.current.execute(command,id);
      }
    });
    if(engine){
      rec.current=engine;
      engine.start();
      if(latest.current.enrolled && latest.current.ownerOnly){
        if(!gateRef.current) gateRef.current = createSpeakerGate();
        gateRef.current.start().catch(()=>{});
      }
    }
  }

  useLayoutEffect(()=>{
    latest.current={prefs,seconds,start,execute,executeAction,enrolled,ownerOnly,voiceModelReady};
    controls.current={
      manualStart:workflow.manualStart,
      toggle:()=>session.current?stop():launch(true),
      settings:async()=>{stop();await launch(false);requestAnimationFrame(()=>{if(settingsRef.current)settingsRef.current.open=true})},
      stop,
      read:(message,options,done)=>{
        const previous=session.current;
        stop();
        session.current=previous;
        const id=turn.current;
        speaking.current=true;
        playSpeech(message,options,()=>{
          done();
          if(!current(id))return;
          speaking.current=false;
          if(previous?.continuous) latest.current.start(previous.standby);
          else session.current=null;
        });
      },
    };
  });
  useLayoutEffect(()=>()=>{controls.current=null;gateRef.current?.stop();stop()},[]);
  useEffect(()=>{setRecording(listening)},[listening,setRecording]);
  useEffect(()=>()=>setRecording(false),[setRecording]);
  useEffect(()=>{if(import.meta.env.DEV) microphonePermission().then(permission=>trace({permission}))},[]);
  const update = patch => {stop();set({...prefs,...patch})};
  const phase=status==='Speaking'?'speaking':status==='Processing'?'thinking':listening?'listening':session.current?'connecting':'idle';
  const active=phase!=='idle';
  const caption=text || (answer!==workflow.message && answer);
  return <aside className="voice-dock" data-phase={phase}>
    {!open ? <button onClick={()=>launch(true)} aria-label="Voice assistant" className="voice-launch"><AudioLines/></button> :
    <>
    {open && <div className="voice-aura" data-active={active ? 'true' : 'false'} aria-hidden="true"/>}
    <section className="voice-card">
      <header>
        <button
          type="button"
          className="voice-orb"
          aria-label={active ? 'Restart listening' : 'Start listening'}
          title={active ? 'Listening — click to stop' : 'Click to talk'}
          onClick={() => { if (active) { stop(); setAnswer(''); setFallbackLink(null); } else { setAnswer(''); setFallbackLink(null); start(false); } }}
        ><AudioLines size={24}/></button>
        <div className="voice-title">
          <h2>{prefs?.nickname || 'Voice assistant'}</h2>
          <p role="status">{status==='Listening. Speak now.'?'Listening':status==='Processing'?'Thinking':status}</p>
        </div>
        {active && <button className="voice-stop" aria-label="Stop listening" title="Stop listening" onClick={()=>{stop();setAnswer('')}}><Square size={14} fill="currentColor"/></button>}
        <button aria-label="Close" title="Close" onClick={()=>{stop();gateRef.current?.stop();setAnswer('');show(false)}}><X size={18}/></button>
      </header>
      {caption && <div className="voice-caption">
        <div>{caption}</div>
        {fallbackLink && (
          <a
            href={fallbackLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block mt-1.5 text-xs underline text-indigo-300 hover:text-indigo-200"
          >
            Open link directly
          </a>
        )}
      </div>}
      {lastCommand && !listening && (
        <div className="flex items-center gap-1.5 mt-1.5 px-1">
          <input
            type="text"
            value={lastCommand}
            onChange={(e) => setLastCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && lastCommand.trim()) {
                execute(lastCommand.trim(), turn.current);
              }
            }}
            aria-label="Edit recognized command"
            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-white/90 focus:outline-none focus:border-violet-400"
          />
          <button
            type="button"
            onClick={() => lastCommand.trim() && execute(lastCommand.trim(), turn.current)}
            className="px-2 py-1 rounded-lg bg-violet-600/80 hover:bg-violet-500 text-[10px] font-semibold text-white shrink-0"
          >
            Retry
          </button>
        </div>
      )}
      {workflow.panel}
      {import.meta.env.DEV && <details><summary>Voice diagnostics</summary>
        <pre className="whitespace-pre-wrap break-all">{JSON.stringify({...debug,supported:isSpeechRecognitionSupported(),route:location.pathname+location.search},null,2)}</pre>
      </details>}
      {prefs && <fieldset disabled={busy}>
        {prefs.wake && (
          <div className="voice-tools">
            <button onClick={()=>{setAnswer('');start(true)}}>Listen for Hi {prefs.nickname}</button>
          </div>
        )}
        <details ref={settingsRef} onToggle={e=>{if(e.currentTarget.open) stop()}}>
          <summary><SlidersHorizontal size={14}/> Voice settings</summary>
          <p>Keep this tab visible. Your browser may send speech to its provider. Unmatched requests may use Gemini or OpenRouter.</p>
          <label className="block">Listening duration
            <select value={seconds} onChange={e=>{setSeconds(+e.target.value);localStorage.setItem(storageKey,e.target.value)}}>
              <option value="0">Until I stop</option>
              {[15,30,45,60,90].map(n=><option key={n} value={n}>{n} seconds</option>)}
            </select>
          </label>
          <label>Nickname <input value={prefs.nickname} onChange={e=>update({nickname:e.target.value})}/></label>
          <label className="block">Language <select value={prefs.language} onChange={e=>update({language:e.target.value})}>{['en-IN','en-US','hi-IN','gu-IN'].map(l=><option key={l}>{l}</option>)}</select></label>
          {Object.entries({wake:'Require greeting + nickname in standby',...(seconds?{continuous:'Resume after replies in timed mode'}:{}),spoken:'Speak replies',history:'Save command categories'}).map(([k,v])=><label className="block" key={k}><input type="checkbox" checked={prefs[k]} onChange={e=>update({[k]:e.target.checked})}/> {v}</label>)}
          {['rate','pitch'].map(k=><label key={k} className="block">{k} <input type="range" min=".5" max="2" step=".1" value={prefs[k]} onChange={e=>update({[k]:+e.target.value})}/></label>)}
          <button onClick={()=>run(async()=>{stop();set(await api('voice/preferences/','PATCH',prefs));say('Saved')})}>Save</button>
          <button onClick={()=>run(async()=>{await api('voice/commands/history/','DELETE');say('History cleared')})}>Clear history</button>
        <details><summary>Speaker profile · {enrolled?'Enrolled':'Set up in Settings'}</summary>
          <p>Register or manage Voice ID strictly inside Settings → Security. Unrecognized voices are blocked from Voice ID login and owner-only commands.</p>
          {enrolled && <button onClick={()=>run(async()=>{if(confirm('Delete voice profile?')){stop();await api('voice/profile/','DELETE');enroll(false);say('Deleted')}})}>Delete profile</button>}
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
        </details>
      </fieldset>}
    </section>
    </>}
  </aside>;
}
