import React,{useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {api} from '../../services/api';
import {normalizeCommand as norm} from '../../services/voiceCommandRouter';
import {fill,invoke,matchOption,waitForPage} from './registry';
import {plan,paths} from './commands';
import {interviewRequest,parseInterview,questions,missing} from './interview';

const valuesOf=page=>Object.fromEntries(Object.entries(page.fields).map(([k,c])=>[k,c.value]));
const resume=/^(resume|retry|continue)( this| the| my)?( workflow| setup| interview)?$/;
const cancel=/^(cancel|forget|stop)( this| the| my)?( workflow| setup| interview)?$|^continue manually$/;

async function updateLife(step,signal){
  const {resource,title,progress,scope,focus}=step;
  if(scope){
    if(!confirm('Generate a '+scope+' routine for review?')) throw Error('Cancelled.');
    const result=await api('assistant/routines/','POST',{scope,focus_note:focus,approve:false});
    if(!result.routine) throw Error('Check your planner before retrying.');
    return 'Routine generated for review.';
  }
  const url='assistant/'+resource+'s/';
  const list=(await api(url))[resource+'s'];
  signal.throwIfAborted();
  const rows=list.filter(r=>norm(r.title)===norm(title));
  if(rows.length!==1) throw Error('I need one exact '+resource+' title. Check the list.');
  const row=rows[0];
  if(!confirm(progress!=null?'Set '+title+' progress to '+progress+'?':'Complete '+title+'?')) throw Error('Cancelled.');
  const habit=resource==='habit';
  const result=await api(url+row.id+(habit?'/checkin/':'/'),habit?'POST':'PATCH',
    habit?{completed:true}:resource==='task'?{status:'completed'}:{current_value:progress});
  const saved=result[resource];
  if(!saved || !(habit?saved.completed_today:resource==='task'?saved.status==='completed':Number(saved.current_value)===progress))
    throw Error('Could not verify the change. Check the list.');
  return resource+' updated.';
}

export function useWorkflow({open,isAdmin,stop,executeAction,user}){
  const navigate=useNavigate();
  const state=useRef(null),controller=useRef(),busy=useRef(false);
  const [view,render]=useState(null);

  function show(next){state.current=next;render(next)}
  function abort(){controller.current?.abort()}
  useEffect(()=>()=>abort(),[]);
  useEffect(()=>{
    if(!open || state.current) return;
    let live=true;
    api('agent/workflows/').then(rows=>{
      if(live && !busy.current && !state.current && rows?.[0]?.kind==='interview')
        show({...rows[0],paused:true,message:'Resume your saved interview setup?'});
    }).catch(()=>{});
    return ()=>{live=false};
  },[open]);
  useEffect(()=>{
    if(!view?.expires) return;
    const timer=setTimeout(()=>{abort();show(null)},Math.max(0,Date.parse(view.expires)-Date.now()));
    return ()=>clearTimeout(timer);
  },[view?.expires]);

  async function setup(raw,old,signal,proposal){
    const t=norm(raw);
    if(location.pathname!==paths.interview) navigate(paths.interview);
    const page=await waitForPage('interview',signal);
    const actual=valuesOf(page);
    let values={...old?.values};
    if(old?.snapshot && !old.paused) for(const k in actual){
      if(actual[k]!==old.snapshot[k]) values[k]=actual[k];
    }
    if(t==='start again') values={};
    if(/^change (the )?difficulty$/.test(t)) delete values.difficulty;
    if(t.includes('usual interview') || t.includes('usual preferences')){
      const stored=await api('agent/preferences/');
      signal.throwIfAborted();
      for(const k of ['interviewType','difficulty','questionCount','language','durationMinutes']) if(stored[k]) values[k]=stored[k];
    }
    const parsed=parseInterview(raw,page.categories,missing(values));
    const history=t==='start again'?[]:[...(old?.history||[])];
    if(/^(undo|go back one step|previous step)$/.test(t)){
      if(!history.length) throw Error('There is no previous selection.');
      values=history.pop();
    }else{
      if(old && Object.keys(parsed).length) history.push({...values});
      if(t==='use these selections') values=actual;
      if(proposal){
        const {securityMode,...suggestions}=proposal;
        Object.assign(values,suggestions);
      }
      Object.assign(values,parsed);
    }
    const updated=await fill('interview',values,signal);
    const snapshot=valuesOf(updated);
    const request={id:old?.id,values};
    const saved=await api('agent/resolve-field/','POST',request);
    signal.throwIfAborted();
    if(!saved?.id) throw Error('Could not save the interview draft.');
    const message=questions[missing(values)] || 'Review the form and consent choices. Select Check devices and start when ready.';
    show({...saved,kind:'interview',values,history,snapshot,message});
    return message;
  }

  async function run(steps,id,signal){
    const done=[];
    for(const step of steps){
      signal.throwIfAborted();
      let {page,action,fields,options,command,need}=step;
      show({kind:'steps',message:'Step '+(done.length+1)+' of '+steps.length+' · '+(page||command?.action||step.resource||'routine')});
      if(command){
        if(!await executeAction(command.action,command.parameters,id,true)) throw Error('Action cancelled or unavailable.');
        done.push(command.action==='NICKNAME'?'Nickname saved':command.action.replaceAll('_',' ').toLowerCase());
        continue;
      }
      if(!page){done.push(await updateLife(step,signal));window.dispatchEvent(new Event('nexus-life-update'));continue}
      if(page==='admin' && !isAdmin) throw Error('Access denied.');
      if(page==='report' && !location.pathname.startsWith('/interview/report/')) throw Error('Open an interview report first.');
      if(page==='workspace' && !location.pathname.startsWith('/app/')) navigate(paths.chat);
      else if(paths[page] && location.pathname!==paths[page]) navigate(paths[page]);
      const controls=await waitForPage(page,signal,p=>!options || p.options?.length);
      if(page==='admin' && !controls.verified) throw Error('Verify your admin session first.');
      if(need && !controls.fields[need].value.trim()){
        const message='What topic should I research?';
        show({kind:'topic',remaining:steps.slice(done.length),message,expires:new Date(Date.now()+120000).toISOString()});
        return message;
      }
      if(options){
        const ids=options.map(o=>matchOption(controls.options,o,page==='agents'?'agent':'model'));
        if(page!=='arena' && ids.length!==1) throw Error('Select just one option.');
        fields=page==='arena'?{selected:ids}:{[page==='agents'?'agent':'model']:ids[0]};
      }
      if(fields) await fill(page,fields,signal);
      if(page==='workspace' && fields?.search!==undefined)
        await waitForPage(page,signal,p=>p.resultsFor===fields.search);
      done.push(action?await invoke(page,action,undefined,{signal,isAdmin}):fields?'Updated '+Object.keys(fields).join(', '):'Opened '+page);
    }
    show(null);
    return done.map(s=>s.replace(/[.]+$/,'')).join('. ')+'.';
  }

  async function handle(raw,id,proposal){
    if(busy.current) throw Error('A workflow is still running.');
    const t=norm(raw);
    const old=state.current;
    busy.current=true;
    const job=new AbortController();
    controller.current=job;
    try{
      if(proposal?.workflow==='form'){
        const allowed={research:'topic',arena:'prompt',chat:'draft',knowledge:'query',agents:'objective',prompts:'search',saved:'search',workspace:'search'};
        if(!Object.hasOwn(allowed,proposal.page) || allowed[proposal.page]!==proposal.field) throw Error('Invalid form proposal.');
        return await run([{page:proposal.page,fields:{[proposal.field]:proposal.value}}],id,job.signal);
      }
      if(old && cancel.test(t)){
        if(old.id) await api('agent/workflows/'+old.id+'/cancel/','POST',{});
        show(null);
        return 'Workflow cancelled.';
      }
      if(old && /^pause( this)?( workflow| setup)?$/.test(t)){
        show({...old,paused:true,message:'Paused. Say resume or cancel.'});
        return 'Paused.';
      }
      if(old?.kind==='topic' && !/^(open|show|go to) /.test(t) && (!old.paused || resume.test(t))){
        if(old.paused){show({...old,paused:false,message:'What topic should I research?'});return 'What topic should I research?'}
        const [first,...rest]=old.remaining;
        return await run([{...first,need:null,fields:{topic:raw}},...rest],id,job.signal);
      }
      if(proposal || interviewRequest(t) || (old?.kind==='interview' && (!old.paused || resume.test(t)) && !/^(open|go to|show) /.test(t)) ||
        (location.pathname===paths.interview && /^(select|choose|set|increase|change|start interview) /.test(t))){
        return await setup(raw,old?.kind==='interview'?old:null,job.signal,proposal?.values);
      }
      if(old && !old.paused) show({...old,paused:true,message:'Setup paused. Say resume to return.'});
      const steps=plan(raw,location.pathname);
      if(!steps.length) return null;
      return await run(steps,id,job.signal);
    }catch(e){
      if(state.current?.kind==='steps') show(null);
      throw e;
    }finally{busy.current=false}
  }

  async function submit(){
    if(busy.current || location.pathname!==paths.interview) return;
    const draft=state.current;
    if(!draft?.id || draft.paused || missing(draft.values)) return;
    stop();
    busy.current=true;
    const job=new AbortController();
    controller.current=job;
    show({...draft,submitting:true,message:'Checking form and devices…'});
    try{
      const page=await waitForPage('interview',job.signal);
      const values=valuesOf(page);
      const review=JSON.stringify(page.review);
      const saved=await api('agent/resolve-field/','POST',{id:draft.id,values});
      const current=await waitForPage('interview',job.signal);
      if(saved.id!==draft.id || JSON.stringify(valuesOf(current))!==JSON.stringify(values) || JSON.stringify(current.review)!==review)
        throw Error('The form changed. Please review it again.');
      if(!await current.start(draft.id,job.signal)) throw Error('Review the required fields and consent.');
      show(null);
    }catch(e){if(!job.signal.aborted) show({...draft,message:e.message})}
    finally{busy.current=false}
  }
  const control=raw=>handle(raw).catch(e=>show({...state.current,message:e.message}));
  async function remember(clear){
    const current=state.current;
    const {securityMode,...values}=current.values;
    try{
      await api('agent/preferences/',clear?'DELETE':'PUT',clear?undefined:{values});
      if(state.current===current) show({...current,message:clear?'Usual choices removed.':'Usual choices saved without security settings.'});
    }catch(e){if(state.current===current) show({...current,message:e.message})}
  }
  const panel=view && <section aria-label="Workflow" aria-live="polite" className="voice-flow">
    <strong>{view.kind==='interview'?'Interview setup':'Assistant activity'}</strong>
    {view.values && <div className="voice-tags">{Object.entries(view.values).map(([key,v])=>
      <span key={key}>{v==='ai_ml'?'AI/ML':key==='questionCount'?v+' questions':key==='durationMinutes'?v+' min':String(v).replaceAll('_',' ')}</span>)}</div>}
    <p>{view.message.startsWith('Review the form and consent')?'Review permissions before starting.':view.message}</p>
    {!view.submitting && view.kind!=='steps' && <>
      {view.paused && <button className="voice-main" onClick={()=>control('resume')}>Resume</button>}
      {view.kind==='interview' && !view.paused && location.pathname===paths.interview && !missing(view.values) &&
        <button className="voice-main" onClick={submit}>Check devices and start</button>}
      <details>
        <summary>Workflow options</summary>
        {!view.paused && <button onClick={()=>control('pause')}>Pause</button>}
        <button onClick={()=>control('cancel')}>Cancel workflow</button>
        {view.kind==='interview' && !view.paused && location.pathname===paths.interview && <>
          <button onClick={()=>control('use these selections')}>Use form selections</button>
          {!missing(view.values) && <>
            <button onClick={()=>remember(false)}>Remember usual choices</button>
            <button onClick={()=>remember(true)}>Forget usual choices</button>
          </>}
        </>}
      </details>
    </>}
  </section>;
  function manualStart(){
    const draft=state.current;
    if(draft?.kind!=='interview' || draft.paused || !open) return false;
    if(busy.current) return true;
    if(missing(draft.values)) show({...draft,message:'Choose Use form selections to confirm defaults, or cancel the workflow for manual setup.'});
    else submit();
    return true;
  }
  function waiting(){
    const d=state.current;
    return d && !d.paused && (d.kind==='topic' || (d.kind==='interview' && !!missing(d.values)));
  }
  return {handle,panel,abort,manualStart,waiting,message:view?.message};
}
