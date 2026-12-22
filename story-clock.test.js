const {test}=require('node:test'),assert=require('node:assert/strict');const K=require('./story-domain/kernel/clock');
const source={sourceId:'fixture',quote:'测试资料：第0日23:50开始；三天后交还。'};
function fixture(extra={}){return K.create({epochDate:'2020-02-29',anchors:[{id:'origin',label:'第0日午夜',day:0,minute:0,source},{id:'now',label:'第0日23:50',day:0,minute:1430,source},{id:'deep',label:'年代未明的远古',day:null,minute:null,source}],currentId:'now',commitments:[{id:'lease',kind:'deadline',label:'交还',originId:'origin',afterDays:3,mutable:false,source},{id:'answer',kind:'promise',label:'答复',originId:'origin',afterDays:3,mutable:true,source},{id:'plan',kind:'plan',label:'打算拜访',originId:'origin',afterDays:1,mutable:true,source}],...extra},'test-project');}
const move=(mode,extra={})=>({mode,anchorId:null,days:0,minutes:0,atMinute:null,years:0,durationMinutes:0,label:'测试场景',...extra});
const act=(type,id,extra={})=>({type,id,kind:'promise',label:'测试承诺',elapsedMinutes:0,days:null,mutable:true,...extra});
function scene(s,d,id='scene-test',acts=[]){const t=K.enter(s,d,id);return K.commit(s,t,[{text:'测试正文，人物在本场明确作出相应决定。',timeActions:acts}]);}
test('cross midnight carries the clock while each deadline retains its own origin',()=>{
 const before=fixture(),t=K.enter(before,move('advance',{minutes:20}),'cross');assert.deepEqual({day:t.start.day,minute:t.start.minute},{day:1,minute:10});assert.equal(t.view.commitments[0].remainingDays,2);assert.equal(before.current.day,0);
 const after=K.commit(before,t,[{text:'十分钟后，钟显示零点十分。'}]);assert.equal(after.current.day,1);assert.deepEqual(after.commitments[0].origin,before.commitments[0].origin);
});
test('plans and promises do not become occurred events simply because their dates pass',()=>{
 const s=scene(fixture(),move('advance',{days:5}));assert.ok(s.commitments.every(c=>c.status==='open'));assert.equal(K.describe(s).commitments.find(c=>c.id==='plan').expired,true);assert.ok(!s.events.some(e=>e.type==='fulfill'));
});
test('postponement moves the old due date and keeps origin and original duration immutable',()=>{
 const s=fixture(),after=scene(s,move('advance',{days:1}),'postpone',[act('postpone','answer',{days:2})]);const c=after.commitments.find(c=>c.id==='answer');assert.equal(c.due.day,5);assert.equal(c.origin.day,0);assert.equal(c.originalAfterDays,3);assert.equal(c.revisions[0].previous.day,3);
 assert.throws(()=>scene(s,move('continue'),'fixed',[act('postpone','lease',{days:1})]),/不可延期/);
 const forged=structuredClone(after);forged.commitments[1].due.day=8;assert.throws(()=>K.validate(forged,'test-project'),/重置/);
});
test('a new promise made after midnight starts there, not at the previous scene day',()=>{
 const after=scene(fixture(),move('continue',{durationMinutes:30}),'night',[act('declare','new',{elapsedMinutes:20,days:3})]);const c=after.commitments.find(c=>c.id==='new');assert.equal(c.origin.day,1);assert.equal(c.origin.minute,10);assert.equal(c.due.day,4);assert.equal(after.current.minute,20);
});
test('flashback and nested flashforward return to saved main time without advancing its obligations',()=>{
 const base=fixture(),past=scene(base,move('flashback',{days:-10000}),'past'),future=scene(past,move('flashforward',{days:20000}),'future');assert.equal(future.stack.length,2);
 const pastAgain=scene(future,move('return'),'back-past'),present=scene(pastAgain,move('return'),'present');assert.deepEqual(present.current,base.current);assert.deepEqual(present.commitments,base.commitments);assert.equal(present.stack.length,0);
 assert.throws(()=>K.enter(base,move('return'),'bad'),/返回/);assert.throws(()=>K.enter(base,move('advance',{days:-1}),'bad'),/倒叙/);
});
test('calendar leaps can span centuries and uncertain ancient eras stay uncalculated',()=>{
 const s=fixture(),year=K.enter(s,move('cut',{years:1}),'year');assert.equal(year.view.start.date,'2021-02-28');const century=K.enter(s,move('cut',{years:200}),'century');assert.equal(century.view.start.date,'2220-02-29');
 const ancient=scene(s,move('flashback',{anchorId:'deep'}),'ancient');assert.equal(ancient.current.day,null);assert.equal(K.describe(ancient).commitments[0].remainingDays,null);assert.deepEqual(scene(ancient,move('return'),'return').current,s.current);
 const noCalendar=fixture({epochDate:null});assert.throws(()=>K.enter(noCalendar,move('cut',{years:100}),'guess'),/日历/);
});
test('clock commit is project isolated, source bound and cannot replay on an edited clock',()=>{
 const s=fixture(),t=K.enter(s,move('continue'),'x');assert.throws(()=>K.validate(s,'other'),/本项目/);const changed=structuredClone(s);changed.current.day++;assert.throws(()=>K.commit(changed,t,[{text:'原文'}]),/已变化/);
 const done=K.commit(s,t,[{text:'实际正文'}]);assert.equal(done.events.at(-1).source.quote,'实际正文');assert.equal(s.events.length,0);
});

test('explicit same-anchor continuation is valid and a new scene may choose a clock hour without inventing its past hour',()=>{
 const s=fixture();assert.equal(K.enter(s,move('continue',{anchorId:'now'}),'same').start.minute,1430);
 const coarse=fixture();coarse.current.minute=null;coarse.anchors.find(a=>a.id==='now').minute=null;
 const t=K.enter(coarse,move('advance',{atMinute:900,durationMinutes:30}),'afternoon');assert.equal(t.start.minute,900);assert.equal(t.end.minute,930);assert.equal(coarse.current.minute,null);
 assert.throws(()=>K.enter(coarse,move('advance',{minutes:420}),'invented'),/小时/);
});
test('deadline scene targets use program-computed due anchors and displayed dates cannot be relabeled by a scene name',()=>{
 const s=fixture(),t=K.enter(s,move('cut',{anchorId:'$due:lease',label:'错误声称第一天'}),'due');assert.equal(t.start.day,3);assert.equal(t.view.start.date,'2020-03-03');assert.ok(!t.view.start.label.includes('第一天'));
 assert.equal(K.enter(s,move('continue',{anchorId:'now',atMinute:1430}),'same-point').start.minute,1430);
 const changed=scene(s,move('continue'),'extend',[act('postpone','answer',{days:2})]);assert.equal(K.enter(changed,move('cut',{anchorId:'$due:answer'}),'answer').start.day,5);
});
