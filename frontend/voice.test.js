import test from 'node:test';
import assert from 'node:assert/strict';
import {wake} from './src/voice.js';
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
