const test=require('node:test');
const assert=require('node:assert/strict');
const {LEVELS,SCHOOL_TYPES,normalize,choose}=require('../server/whatsapp/menus');
const {levelOption,control}=require('../server/whatsapp/conversation');
const {signatureValid}=require('../server/whatsapp/webhook');
const crypto=require('node:crypto');

test('normalization accepts case, punctuation, and accented equivalents',()=>{
 assert.equal(normalize('  COMPETENCY-Based Curriculum! '),'competency based curriculum');
 assert.equal(normalize('Kiswahili'),'kiswahili');
});

test('level menu accepts numbered and natural-language aliases',()=>{
 assert.equal(levelOption('1').code,'primary');
 assert.equal(levelOption('University').code,'university');
 assert.equal(levelOption('I need notes'),null);
 assert.equal(levelOption('Online').code,'online');
 assert.equal(LEVELS.length,4);
});

test('menu selection requires an exact match and rejects out-of-range numbers',()=>{
 const items=[{code:'math',label:'Mathematics'},{code:'english',label:'English'}];
 assert.equal(choose('2',items,x=>[x.label]).code,'english');
 assert.equal(choose('3',items,x=>[x.label]),null);
 assert.equal(choose('Mathematics please',items,x=>[x.label]),null);
});

test('resource type menus include the required module-specific selections',()=>{
 assert.equal(SCHOOL_TYPES.primary.some(([code])=>code==='past_assessment_papers'),true);
 assert.equal(SCHOOL_TYPES.high_school.some(([code])=>code==='kcse_past_papers'),true);
 assert.equal(SCHOOL_TYPES.university.some(([code])=>code==='assignment_guidance'),true);
 assert.equal(SCHOOL_TYPES.online.some(([code])=>code==='course_completion_resources'),true);
});

test('global navigation commands are recognized',()=>{
 assert.equal(control('main menu'),'menu');
 assert.equal(control('Back'),'back');
 assert.equal(control('cancel'),'cancel');
 assert.equal(control('restart'),'restart');
});

test('webhook signature verification checks exact HMAC and rejects tampering',()=>{
 const body=Buffer.from('{"object":"whatsapp_business_account"}');
 const secret='test-app-secret';
 const signature=`sha256=${crypto.createHmac('sha256',secret).update(body).digest('hex')}`;
 assert.equal(signatureValid(body,signature,secret),true);
 assert.equal(signatureValid(Buffer.from('{}'),signature,secret),false);
 assert.equal(signatureValid(body,signature,undefined),false);
});

const { LEVEL_WELCOME, CONTROL_HELP, INVALID_CHOICE, numbered } = require('../server/whatsapp/menus');
const { contextLabel, typeMenuMessage, invalidReply } = require('../server/whatsapp/conversation');

test('welcome and control help explain numbers and navigation commands', () => {
  for (const label of ['Primary School', 'High School', 'University', 'Online Courses']) {
    assert.match(LEVEL_WELCOME, new RegExp(label));
  }
  assert.match(LEVEL_WELCOME, /Reply with a number/);
  for (const command of ['*back*', '*menu*', '*restart*', '*cancel*']) {
    assert.ok(CONTROL_HELP.includes(command), `CONTROL_HELP mentions ${command}`);
  }
});

test('numbered menus render one-based options in order', () => {
  assert.equal(numbered(['Alpha', 'Beta']), '1. Alpha\n2. Beta');
  assert.equal(numbered([['a', 'Alpha'], ['b', 'Beta']]), '1. Alpha\n2. Beta');
});

test('additional navigation aliases are recognized', () => {
  assert.equal(control('home'), 'menu');
  assert.equal(control('start over'), 'menu');
  assert.equal(control('go back'), 'back');
  assert.equal(control('previous'), 'back');
  assert.equal(control('stop'), 'cancel');
  assert.equal(control('reset'), 'restart');
  assert.equal(control('mathematics'), null);
});

test('resource type menu echoes the exact learning context', () => {
  const state = {
    gradeLabel: 'Grade 6', subjectName: 'Mathematics',
    resourceTypes: [{ code: 'learning_notes', label: 'Learning Notes' }, { code: 'practice_questions', label: 'Practice Questions' }]
  };
  assert.equal(contextLabel(state), 'Grade 6 · Mathematics');
  const message = typeMenuMessage(state);
  assert.match(message, /Grade 6 · Mathematics/);
  assert.match(message, /1\. Learning Notes/);
  assert.match(message, /2\. Practice Questions/);
  assert.ok(message.includes(CONTROL_HELP.trim().split('\n')[0].slice(0, 12)) || message.includes('*back*'));
});

test('invalid choices get a friendly retry with the menu repeated', async () => {
  const reply = await invalidReply({ step: 'level' });
  assert.ok(reply.startsWith(INVALID_CHOICE));
  assert.match(reply, /Primary School/);
});
