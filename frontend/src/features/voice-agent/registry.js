import {useLayoutEffect} from 'react';
import {z} from 'zod';
import {normalizeCommand} from '../../services/voiceCommandRouter.js';

const pages=new Map();
const changes=new EventTarget();
const notify=()=>changes.dispatchEvent(new Event('change'));

export function useAgentPage(name,definition){
  useLayoutEffect(()=>{
    const entry={...definition,name,path:window.location.pathname};
    pages.set(name,entry);
    notify();
    return ()=>{if(pages.get(name)===entry) pages.delete(name)};
  });
}

export function waitForPage(name,signal,condition=()=>true){
  return new Promise((resolve,reject)=>{
    const finish=(error,page)=>{
      clearTimeout(timer);
      changes.removeEventListener('change',check);
      signal?.removeEventListener('abort',cancel);
      if(error) reject(error); else resolve(page);
    };
    const cancel=()=>finish(new Error('Workflow cancelled.'));
    const check=()=>{
      const page=pages.get(name);
      if(signal?.aborted) return cancel();
      if(page && page.path===window.location.pathname && page.ready!==false && condition(page)) finish(null,page);
    };
    const timer=setTimeout(()=>finish(new Error('The '+name+' controls are not ready. Retry or continue manually.')),12000);
    changes.addEventListener('change',check);
    signal?.addEventListener('abort',cancel,{once:true});
    check();
  });
}

export const text=z.string().trim().min(1).max(4000);
export const field=(value,set,schema=text)=>({value,set,schema});
export const choice=(value,set,options)=>field(value,set,z.custom(v=>options.includes(v),'Choose one of: '+options.join(', ')));
export const toggle=(value,set)=>field(value,set,z.boolean());

export async function fill(name,values,signal){
  const page=await waitForPage(name,signal);
  signal.throwIfAborted();
  if(page.busy) throw Error('The form is busy.');
  const entries=Object.entries(values).map(([key,value])=>{
    const control=page.fields?.[key];
    if(!control?.set) throw Error('Unavailable field: '+key);
    const parsed=control.schema.safeParse(value);
    if(!parsed.success) throw Error('Invalid '+key+'. '+parsed.error.issues[0].message);
    return [key,parsed.data,control];
  });
  for(const [,value,control] of entries) control.set(value);
  const updated=await waitForPage(name,signal,p=>entries.every(([key,value])=>
    JSON.stringify(p.fields[key]?.value)===JSON.stringify(value)));
  for(const [key] of entries){
    const input=document.querySelector('[data-agent-field="'+name+'.'+key+'"]');
    input?.animate?.([{boxShadow:'0 0 0 3px #a78bfa'},{boxShadow:'none'}],1800);
  }
  return updated;
}

export function button(description,execute,{enabled=true,confirm=false,admin=false,schema=z.undefined()}={}){
  return {description,execute,enabled,confirm,admin,schema};
}

export async function invoke(name,key,value,{signal,isAdmin}){
  const page=await waitForPage(name,signal);
  signal.throwIfAborted();
  const act=page.actions?.[key];
  if(!act?.execute || page.busy || !act.enabled) throw Error('That control is unavailable. Check this page first.');
  if(act.admin && !isAdmin) throw Error('Access denied.');
  const params=act.schema.parse(value);
  if(act.confirm && !window.confirm(act.description+'?')) throw Error('Cancelled.');
  signal.throwIfAborted();
  const verified=await act.execute(params);
  if(!verified) throw Error('Could not confirm '+act.description+'. Check the page for details.');
  return typeof verified==='string'?verified:act.description;
}

export function matchOption(options,phrase,label){
  const wanted=normalizeCommand(phrase);
  if(!wanted) throw Error('Which '+label+'?');
  const exact=options.filter(o=>o.names.some(n=>normalizeCommand(n)===wanted));
  const matches=exact.length?exact:options.filter(o=>o.names.some(n=>normalizeCommand(n).includes(wanted)));
  if(matches.length!==1) throw Error(matches.length?'Several '+label+' options match. Say the full name.':'No available '+label+' matched '+phrase+'.');
  return matches[0].value;
}
