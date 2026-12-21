import {normalizeCommand as norm,detectCommand,destinations} from '../../services/voiceCommandRouter.js';

export const paths={life:'/app/assistant',chat:'/app/chat',arena:'/app/arena',research:'/app/research',settings:'/app/settings',
  agents:'/app/agents',knowledge:'/app/knowledge',prompts:'/app/prompts',saved:'/app/saved',live:'/live',
  admin:'/admin',interview:'/interview/setup'};
export function context(path){
  return Object.keys(paths).find(k=>paths[k]===path) || (path.startsWith('/interview/report/')?'report':'');
}
const buttons={
  'save these settings':['settings','save'],'save settings':['settings','save'],'send message':['chat','send'],
  'regenerate response':['chat','retry'],'save response':['chat','save'],'start comparison':['arena','run'],
  'run agent':['agents','run'],'open agent builder':['agents','builder'],'add source':['research','source'],
  'open research report':['research','report'],'create prompt':['prompts','create'],'edit first prompt':['prompts','edit'],
  'use first prompt':['prompts','first'],'save prompt':['prompts','save'],'close this dialog':['prompts','close'],
  'open saved response':['saved','first'],'remove first saved response':['saved','remove'],
  'download my report':['report','download'],'start live session':['live','start'],
  'enable live microphone':['live','microphone'],'stop playback':['live','stop'],
};
const language={english:'en',hindi:'hi',gujarati:'gu',french:'fr',spanish:'es',german:'de',automatic:'auto'};
export function plan(raw,path){
  let here=context(path),lastTask,lastHabit;
  const clauses=raw.trim().replace(/[.!?]+$/,'').split(/(?:,\s*|\s+(?:and |then )+)(?=(?:then |and )?(?:open|start|run|select|choose|set|change|turn|save|add|create|complete|remind|send|enter|search|click|press|submit|use|show|compare|enable|disable)\b)/i);
  const steps=[];
  for(let part of clauses){
    part=part.replace(/^(and |then |please )+/i,'').trim();
    const t=norm(part).replace(/^(click|press) (?:the )?/,'');
    const add=(page,fields,action,extra={})=>{
      if(paths[page]) here=page;
      steps.push({page,fields,action,...extra});
    };
    let m;
    const cmd=detectCommand(part);
    if(Object.hasOwn(buttons,t)) add(buttons[t][0],null,buttons[t][1]);
    else if(/^(submit (this |the )?form|continue|next|submit|save|run)$/.test(t)){
      const key={settings:'save',chat:'send',research:'run',arena:'run',agents:'run',prompts:'save',knowledge:'run'}[here];
      if(!key || /^(next|continue)$/.test(t)) throw Error('That control is unavailable here. Name the specific action.');
      add(here,null,key);
    }
    else if(/^open (?:the )?first (result|conversation)$/.test(t)) add(['saved','prompts'].includes(here)?here:'workspace',null,'first');
    else if(/^clear (the )?search$/.test(t)) add(['saved','prompts'].includes(here)?here:'workspace',{search:''});
    else if((m=part.match(/^search (?:my )?(conversation history|history|chats|chat history|prompts|saved responses|knowledge base|documents)(?: for)? (.+)/i))){
      const page=({prompts:'prompts','saved responses':'saved',documents:'knowledge','knowledge base':'knowledge'})[norm(m[1])]||'workspace';
      add(page,{[page==='knowledge'?'query':'search']:m[2]},page==='knowledge'?'run':null);
    }
    else if(/^(?:turn on |(?:change|set) (?:the )?theme to )?dark(?: mode)?$/.test(t)) add('settings',{tab:'appearance'},'dark');
    else if(/\b(light mode|theme to light)\b/.test(t)) throw Error('Only dark mode is available.');
    else if((m=t.match(/^(?:set|change) (?:the )?(?:ai |response )?language to (\w+)$/))) add('workspace',{responseLanguage:language[m[1]]});
    else if((m=t.match(/^(?:open|show|select) (general|appearance|security|privacy|ai)(?: tab| settings)?$/)) && (here==='settings'||t.endsWith(' settings'))) add('settings',{tab:m[1]});
    else if((m=t.match(/^(enable|disable) reduced motion$/))) add('settings',{tab:'appearance',reducedMotion:m[1]==='enable'});
    else if((m=t.match(/^set font size to (small|medium|large)$/))) add('settings',{tab:'appearance',fontSize:{small:'sm',medium:'md',large:'lg'}[m[1]]});
    else if((m=part.match(/^(start|run|set|change|open) (?:a )?(?:deep )?research(?: topic)?(?: on| about| to| for)?(?: (.+))?$/i))){
      if(!m[2] && norm(m[1])==='open') add('research');
      else add('research',m[2]?{topic:m[2]}:null,/start|run/i.test(m[1])?'run':null,{need:m[2]?null:'topic'});
    }
    else if((m=part.match(/^(?:select|choose|compare|use) (?:the )?(models? |agent )?(.+)$/i)) && (m[1]||['agents','arena'].includes(here))){
      const page=/agent/i.test(m[1])?'agents':/models /i.test(m[1])?'arena':m[1]?'workspace':here;
      add(page,null,null,{options:m[2].split(/\s+(?:and|versus|vs)\s+|,\s*/i)});
    }
    else if((m=part.match(/^(?:set|enter|type|send) (?:the )?(comparison prompt|prompt title|prompt content|prompt|message|objective|agent task)(?: to)? (.+)$/i))){
      const key={'comparison prompt':'prompt','prompt title':'title','prompt content':'content',objective:'objective','agent task':'objective'}[norm(m[1])] || (here==='arena'?'prompt':'draft');
      add(({prompt:'arena',title:'prompts',content:'prompts',draft:'chat',objective:'agents'})[key],{[key]:m[2]},/^send/i.test(part)?'send':null);
    }
    else if((m=t.match(/^set (?:chat )?mode to (chat|concise|deep)$/))) add('chat',{mode:m[1]});
    else if((m=t.match(/^(enable|disable) (?:the )?sidebar$/))) add('workspace',{sidebar:m[1]==='enable'});
    else if((m=t.match(/^set search mode to (auto|always|off)$/))) add('research',{searchMode:m[1]});
    else if((m=t.match(/^(enable|disable) (?:the )?knowledge base$/))) add(here==='agents'?'agents':'research',{[here==='agents'?'rag':'useKb']:m[1]==='enable'});
    else if((m=t.match(/^(enable|disable) answer generation$/))) add('knowledge',{answer:m[1]==='enable'});
    else if((m=t.match(/^show (all|favorite) prompts$/))) add('prompts',{favorites:m[1]==='favorite'});
    else if((m=t.match(/^(mute|unmute) live speaker$/))) add('live',{muted:m[1]==='mute'});
    else if((m=t.match(/^set live language to (english|hindi|gujarati)$/))) add('live',{language:language[m[1]]+'-IN'});
    else if((m=part.match(/^filter (?:admin )?users (?:by |for )?(.+)$/i))) add('admin',{section:'users',query:m[1]});
    else if((m=t.match(/^show admin (\w+)$/))) add('admin',{section:m[1]});
    else if((m=part.match(/^(?:complete|finish|mark) (?:my |the )?(task|habit) (.+?)(?: as complete)?$/i))) steps.push({resource:norm(m[1]),title:m[2]});
    else if(t==='complete it' && lastHabit) steps.push({resource:'habit',title:lastHabit});
    else if((m=part.match(/^update goal (.+?) progress to (\d+)$/i))) steps.push({resource:'goal',title:m[1],progress:Number(m[2])});
    else if((m=t.match(/^create (?:a )?(daily|weekly|monthly) routine(?: for (.+))?$/))) steps.push({scope:m[1],focus:m[2]});
    else if((m=part.match(/^(?:create|add) (?:a )?reminder (?:to )?(.+)$/i))) steps.push({command:detectCommand('remind me '+m[1])});
    else if(cmd.matched && clauses.length>1){
      if(cmd.action==='CREATE_TASK') lastTask=cmd.parameters.value;
      if(cmd.action==='CREATE_HABIT') lastHabit=cmd.parameters.value;
      if(cmd.action==='CREATE_REMINDER' && lastTask && /^(tomorrow|today|at |in )/i.test(cmd.parameters.value)) cmd.parameters.value=lastTask+' '+cmd.parameters.value;
      const dest=destinations[cmd.action];
      if(dest && context(dest[0])) add(context(dest[0]));
      else if(dest||cmd.parameters||cmd.action==='NEW_CHAT') steps.push({command:cmd});
      else throw Error('Please give that command separately.');
    }
    else if(clauses.length>1 || /^(click|press|submit) /i.test(part)) throw Error('I could not identify every control. Please name one at a time.');
    else return [];
  }
  return steps;
}
