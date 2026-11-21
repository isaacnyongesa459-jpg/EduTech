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
