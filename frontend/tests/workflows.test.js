import test from 'node:test';
import assert from 'node:assert/strict';
import {plan} from '../src/features/voice-agent/commands.js';
import {parseInterview,missing} from '../src/features/voice-agent/interview.js';
import {matchOption} from '../src/features/voice-agent/registry.js';

test('interview corrections retain valid choices',()=>{
  const category=[{id:'ai_ml',label:'AI / ML Interview'}];
  const values=parseInterview('Start AI/ML interview with five questions',category);
  assert.equal(missing(values),'difficulty');
  Object.assign(values,parseInterview('Advanced, and change the questions to ten',category));
  assert.deepEqual(values,{difficulty:'advanced',questionCount:10,interviewType:'ai_ml'});
  assert.equal(missing(values),'securityMode');
  assert.equal(parseInterview('Use Standard instead',category).securityMode,'standard');
  assert.throws(()=>parseInterview('Use 99 questions',category));
});
test('dependent life commands use the task title and time',()=>{
  const [open,task,reminder]=plan('Open Life Assistant, create a task to study Python and remind me tomorrow at 8 AM.','/');
  assert.equal(open.page,'life');
  assert.equal(task.command.parameters.value,'study Python');
  assert.equal(reminder.command.parameters.value,'study Python tomorrow at 8 AM');
});
test('resolve only registered context and unambiguous models',()=>{
  assert.throws(()=>plan('Click delete everything','/app/settings'));
  assert.throws(()=>plan('Submit this form','/admin'));
  assert.throws(()=>matchOption([{names:['Test model']},{names:['Test model 2']}],'Test','model'));
  assert.equal(plan('Submit this form','/app/research')[0].action,'run');
  assert.equal(plan('Open Settings, change the theme to dark, change your nickname to Jarvis and set the AI language to Hindi.','/').length,4);
});
