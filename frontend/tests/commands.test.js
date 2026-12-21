import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCommand,detectCommand,processVoiceTranscript,createCommandQueue,interviewAction} from '../src/services/voiceCommandRouter.js';
import {createRecognition} from '../src/services/speechRecognition.js';

test('exact normalized aliases and interview-only command vocabulary',()=>{
  assert.equal(normalizeCommand('  Ｏpen, Settings! '),'open settings');
  for(const phrase of ['open settings','go to settings','show settings','settings kholo','Please open my settings.'])
    assert.equal(detectCommand(phrase).action,'OPEN_SETTINGS');
  assert.equal(detectCommand('Do not open settings').matched,false);
  assert.equal(detectCommand('Start a new chat.').action,'NEW_CHAT');
  assert.equal(detectCommand('Stop listening.').action,'STOP_SPEAKING');
  assert.equal(detectCommand('Create a goal to Read Books.').parameters.value,'Read Books');
  assert.equal(interviewAction('repeat the current question'),'repeat question');
  assert.equal(interviewAction('skip this question'),'skip question');
  assert.equal(interviewAction('end the interview'),'end interview');
  assert.equal(interviewAction('I want to pause interview later'),null);
  assert.equal(interviewAction('open settings'),null);
});
test('direct command bypasses AI and model actions cannot change permissions or supply URLs',async()=>{
  const run=(transcript,result)=>processVoiceTranscript({transcript,askAI:async()=>result,executeAction:async action=>action==='OPEN_SETTINGS'});
  assert.equal((await run('Open settings')).executed,true);
  const ok={type:'ACTION',action:'OPEN_SETTINGS',parameters:{}};
  assert.equal((await run('preferences please where?',ok)).executed,true);
  for(const invalid of [{...ok,action:'OPEN_ADMIN'},{...ok,parameters:{url:'/admin'}},{...ok,action:'__proto__'},null])
    await assert.rejects(run('complex request',invalid));
});
test('concurrent and repeated submissions run once and in order',async()=>{
  const enqueue=createCommandQueue();
  const events=[];
  const action=async()=>{events.push('start');await Promise.resolve();events.push('end')};
  const results=await Promise.all([enqueue('Open settings',action),enqueue('Open Settings.',action),enqueue('home',action)]);
  assert.equal(results[1].duplicate,true);
  assert.deepEqual(events,['start','end','start','end']);
  assert.equal((await enqueue('home',action)).duplicate,true);
});
test('recognizer suppresses interim, duplicate, stale and playback events and never auto-starts after denial',async t=>{
  let starts=0, mic;
  const finals=[],errors=[];
  global.window={speechSynthesis:{speaking:false},SpeechRecognition:class{
    start(){starts++;mic=this;this.onstart()}
    abort(){this.onend()}
  }};
  global.document={hidden:false};
  t.after(()=>{delete global.window;delete global.document});
  const r=createRecognition({onTranscript:x=>finals.push(x),onError:e=>errors.push(e)});
  r.start();r.start();
  assert.equal(starts,1);
  const result=Object.assign([{transcript:'Open settings'}],{isFinal:false});
  const emit=()=>mic.onresult({resultIndex:0,results:[result]});
  emit();result.isFinal=true;
  window.speechSynthesis.speaking=true;emit();assert.deepEqual(finals,[]);
  window.speechSynthesis.speaking=false;emit();emit();
  mic.onend();emit();
  assert.deepEqual(finals,['Open settings']);
  assert.equal(r.isListening(),false);
  const continuous=createRecognition({continuous:true,onError:e=>errors.push(e)});
  continuous.start();mic.onerror({error:'not-allowed'});mic.onend();
  await new Promise(r=>setTimeout(r,400));
  assert.equal(starts,2);
  assert.deepEqual(errors,['not-allowed']);
  delete window.SpeechRecognition;
  assert.equal(createRecognition({onError:e=>errors.push(e)}),null);
  assert.equal(errors.at(-1),'not-supported');
});
