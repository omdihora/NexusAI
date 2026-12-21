import test from 'node:test';
import assert from 'node:assert/strict';
import {wake, spokenCommand, voiceIntent} from './src/voice.js';
import {InterviewSilenceController} from './src/features/interview/services/interviewSilenceController.js';

test('wake phrase requires complete leading words',()=>{
  assert.equal(wake('Hey Nova!', 'Nova'), '');
  assert.equal(wake('Hi, Nova open settings', 'nova'), 'open settings');
  for(const s of ['Hi November','Hello Novalee','she said hi Nova','hi Nexus'])
    assert.equal(wake(s,'Nova'),null);
});
test('deadline fires once, speech and cleanup cancel it', t=>{
  let now=0, count=0;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setInterval']});
  const timer=new InterviewSilenceController({onTimeout:()=>count++});
  timer.start();
  now=9999;t.mock.timers.tick(9900);
  assert.equal(count,0);
  now=10000;t.mock.timers.tick(500);
  assert.equal(count,1);
  timer.start();timer.onSpeechDetected();
  now+=11000;t.mock.timers.tick(500);
  timer.start();timer.dispose();
  now+=11000;t.mock.timers.tick(500);
  assert.equal(count,1);
});

test('direct speech works without a greeting and wake mode stays gated',()=>{
  assert.equal(spokenCommand('Can you hear me?', 'Nexus', false),'Can you hear me?');
  assert.equal(spokenCommand('Open settings', 'Nexus', true),null);
  assert.equal(spokenCommand('Hi Nexus!', 'Nexus', true),'');
  assert.equal(spokenCommand('Hey, Nexus! What is 3.14?', 'Nexus', true),'What is 3.14?');
  assert.equal(spokenCommand('Hello Blue Sky, open settings.', 'Blue Sky', false),'open settings.');
});

test('greetings, questions and commands take separate paths',()=>{
  assert.equal(voiceIntent('Can you hear me?'),'hello');
  assert.equal(voiceIntent('Why is the sky blue?'),'question');
  assert.equal(voiceIntent('Ask what time it is'),'question');
  assert.equal(voiceIntent('Open settings.'),'navigation');
  assert.equal(voiceIntent('Remind me to study in 5 minutes.'),'reminder');
  assert.equal(voiceIntent('delete account'),'unsupported');
});
