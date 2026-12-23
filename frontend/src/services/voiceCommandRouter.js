import { correctTranscript } from './wisprCorrection.js';

export function normalizeCommand(text) {
  return String(text || '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Only these local destinations may be selected by speech or the model.
export const destinations = {
  OPEN_SETTINGS: ['/app/settings', 'Settings', 'settings kholo', 'settings ma jao', 'preferences', 'change my settings'],
  OPEN_HOME: ['/', 'Home', 'go home', 'home page'],
  OPEN_CHAT: ['/app/chat', 'Chat'],
  OPEN_INTERVIEW: ['/interview', 'Interview Studio', 'interview'],
  OPEN_INTERVIEW_SETUP: ['/interview/setup', 'Interview setup', 'start an interview'],
  OPEN_INTERVIEW_HISTORY: ['/interview/history', 'Interview history'],
  OPEN_INTERVIEW_PROGRESS: ['/interview/progress', 'Interview progress'],
  OPEN_LIVE: ['/live', 'Nexus Live', 'start live conversation', 'live'],
  OPEN_LIVE_HISTORY: ['/live/history', 'Live history'],
  OPEN_LIVE_SETTINGS: ['/live/settings', 'Live settings'],
  OPEN_HISTORY: ['/app/chat', 'Chat history', 'history', 'conversation history'],
  OPEN_LIFE_ASSISTANT: ['/app/assistant', 'Life Assistant', 'assistant'],
  OPEN_ADMIN: ['/admin', 'Admin console', 'admin panel', 'admin dashboard'],
  OPEN_AGENTS: ['/app/agents', 'Agents', 'AI agents'],
  OPEN_ARENA: ['/app/arena', 'Model Arena', 'arena'],
  OPEN_RESEARCH: ['/app/research', 'Research'],
  OPEN_KNOWLEDGE: ['/app/knowledge', 'Knowledge Base'],
  OPEN_PROMPTS: ['/app/prompts', 'Prompt library', 'prompts'],
  OPEN_SAVED: ['/app/saved', 'Saved responses', 'saved'],
};
for (const tab of ['memory','planner','reminders','goals','habits','productivity','journal','personality','privacy']) {
  destinations['OPEN_'+tab.toUpperCase()] = ['/app/assistant?tab='+tab, tab];
}

const exact = new Map();
for (const [action,[, ...names]] of Object.entries(destinations)) {
  for (const name of names) exact.set(normalizeCommand(name),action);
}
for (const [action,phrases] of Object.entries({
  NEW_CHAT:['new chat','start a new chat','start new chat','open new chat'],
  GO_BACK:['go back','previous page'],
  STOP_SPEAKING:['stop listening','stop voice assistant','stop the assistant','turn off the microphone','mute microphone','stop speaking','stop talking','be quiet'],
  HELLO:['hi','hello','hey','can you hear me','are you there','are you listening'],
  SLOWER:['speak more slowly','speak slower'],
  HINDI:['speak in hindi'], GUJARATI:['speak in gujarati'], ENGLISH:['speak in english'],
  OPEN_PLANNER:['show my schedule','show today s schedule','open tasks'],
  OPEN_PRODUCTIVITY:['show my productivity report'],
})) for (const phrase of phrases) exact.set(phrase,action);

const writes = [
  ['CREATE_REMINDER', /^remind me (?:to )?(.+)$/i],
  ['CREATE_GOAL', /^(?:add|create|set) (?:a |my |new )?goal(?: to| called)?[: ]+(.+)$/i],
  ['CREATE_HABIT', /^(?:add|create|start) (?:a |new )?habit(?: to| called)?[: ]+(.+)$/i],
  ['CREATE_TASK', /^(?:add|create) (?:a |new )?task(?: to| called)?[: ]+(.+)$/i],
  ['SAVE_MEMORY', /^remember (?:that )?(.+)$/i],
  ['SAVE_JOURNAL', /^(?:add |create )?(?:a )?journal entry[: ]+(.+)$/i],
  ['NICKNAME', /^(?:change your nickname to|your name is|call yourself) (.+)$/i],
];

export function detectCommand(transcript, userId) {
  const cleaned = correctTranscript(transcript, userId).corrected;
  const text = normalizeCommand(cleaned).replace(/^(?:can you|could you|would you|i want to|please)\s+/,'').replace(/ please$/,'');
  const target = text.replace(/^(open|show|launch|go to|take me to|navigate to|change|view) (?:the |my )?/,'');
  const action = exact.get(text) || exact.get(target);
  if (action) return {matched:true, action, corrected: cleaned};
  for (const [id,pattern] of writes) {
    const match = cleaned.trim().replace(/[.!?]+$/,'').match(pattern);
    if (match) return {matched:true, action:id, parameters:{value:match[1].trim()}, corrected: cleaned};
  }
  return {matched:false,action:'GENERAL_CONVERSATION', corrected: cleaned};
}

export function interviewAction(phrase) {
  const text = normalizeCommand(phrase).replace(/ (?:the |this )?(?:current )?(question|interview)$/, ' $1');
  return ['repeat question','pause interview','resume interview','skip question','end interview'].includes(text) ? text : null;
}

export function validModelAction(result) {
  return result?.type === 'ACTION' && typeof result.action === 'string' &&
    Object.hasOwn(destinations,result.action) && result.action !== 'OPEN_ADMIN' &&
    result.parameters && Object.getPrototypeOf(result.parameters) === Object.prototype &&
    Object.keys(result.parameters).length === 0;
}

export async function processVoiceTranscript({transcript,executeAction,askAI,onStatus,onIntent,current=()=>true}) {
  if (!transcript?.trim() || !current()) return;
  onStatus?.('PROCESSING');
  try {
    let command = detectCommand(transcript);
    onIntent?.(command.action);
    if (!command.matched) {
      const result = await askAI(transcript);
      if (!current()) return;
      if (result?.type === 'CONVERSATION' && typeof result.response === 'string' && result.response.trim()) return result;
      if (!validModelAction(result)) throw new Error('Unrecognized assistant response.');
      command = result;
      onIntent?.(command.action);
    }
    if (!current()) return;
    const executed = await executeAction(command.action,command.parameters || {});
    return {type:'COMMAND',action:command.action,executed};
  } finally { if(current()) onStatus?.('READY'); }
}

export function createCommandQueue() {
  let tail = Promise.resolve();
  const inFlight = new Set();
  const recent = new Map();
  return (text,run)=>{
    const key = normalizeCommand(text);
    const now = Date.now();
    for (const [id,time] of recent) if(now-time>=1500) recent.delete(id);
    if (!key || inFlight.has(key) || recent.has(key)) return Promise.resolve({duplicate:true});
    inFlight.add(key);
    const task = tail.then(run).finally(()=>{inFlight.delete(key);recent.set(key,Date.now())});
    tail = task.catch(()=>{});
    return task;
  };
}
