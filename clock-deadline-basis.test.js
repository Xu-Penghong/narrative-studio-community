const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('./story-domain/kernel/clock');
const projectId='synthetic-deadline-project';
const source={sourceId:'synthetic-terms',quote:'合成资料：晚间作出约定，两个次晨安排分别有明确的钟点。'};
const anchor=(id,day,minute)=>({id,label:id,day,minute,source});
const commitment=(id,deadline,extra={})=>({id,kind:'plan',label:id,originId:'meeting',deadline,mutable:true,source,...extra});
function input(commitments){return {epochDate:'2040-01-31',anchors:[anchor('meeting',0,1260),anchor('early',1,450),anchor('later',1,480),anchor('start',2,600),anchor('unknown',null,null)],currentId:'meeting',commitments};}
const fixed=(id,atId,extra)=>commitment(id,{kind:'fixed',atId},extra);
const change=(id,days,status='accepted',at={day:0,minute:1320})=>({id,days,status,at,source});
const movement=(mode,extra={})=>({mode,anchorId:null,days:0,minutes:0,years:0,atMinute:null,durationMinutes:0,label:'合成场景',...extra});

test('a known clock hour survives an unknown date without fabricating a day or rejecting partial information',()=>{
 const material=input([]);material.anchors.push(anchor('unlocated-hour',null,680));material.commitments=[fixed('appointment','unlocated-hour')];
 const before=K.create(material,projectId),after=K.postpone(before,change('appointment',2));
 for(const state of [before,after]){
  assert.deepEqual(state.commitments[0].due,{day:null,minute:680});assert.equal(K.displayPoint(state,state.commitments[0].due).label,'日期未定 11:20');
  assert.equal(K.compare(state.commitments[0].due,{day:0,minute:680}),null);assert.deepEqual(K.validate(JSON.parse(JSON.stringify(state)),projectId),state);
 }
 assert.equal(after.commitments[0].revisions[0].days,2);assert.deepEqual(K.originalDue(after,after.commitments[0]),{day:null,minute:680});
 assert.throws(()=>K.shift({day:null,minute:680},{minutes:20}),/未知时刻/);
 assert.throws(()=>K.shift({day:null,minute:680},{days:1}),/未知时刻/);
});

test('fixed deadlines retain different morning hours independently of the evening agreement',()=>{
 const material=input([fixed('arrive','early'),fixed('register','later')]),before=structuredClone(material);
 const state=K.create(material,projectId);
 assert.deepEqual(material,before);
 assert.deepEqual(state.commitments.map(c=>c.origin.minute),[1260,1260]);
 assert.deepEqual(state.commitments.map(c=>c.due),[{day:1,minute:450},{day:1,minute:480}]);
 assert.deepEqual(state.commitments.map(c=>K.originalDue(state,c)),[{day:1,minute:450},{day:1,minute:480}]);
 assert.equal(K.displayPoint(state,state.commitments[0].due).label,'2040-02-01 07:30');
 assert.equal(K.displayPoint(state,state.commitments[1].due).label,'2040-02-01 08:00');
 assert.deepEqual(K.validate(JSON.parse(JSON.stringify(state)),projectId),state);
 assert.ok(state.commitments.every(c=>c.status==='open'));
});

test('elapsed deadlines use their stated start while changes are ordered from agreement occurrence',()=>{
 const before=K.create(input([commitment('loan',{kind:'elapsed',fromId:'start',days:3},{kind:'promise'})]),projectId),snapshot=structuredClone(before);
 const c=before.commitments[0];
 assert.deepEqual(c.due,{day:5,minute:600});
 assert.equal(c.origin.day,0);
 // The agreement may be changed before the future loan begins. Its start
 // is arithmetic input, not evidence that the agreement occurred later.
 const after=K.postpone(before,change('loan',1));
 assert.deepEqual(after.commitments[0].due,{day:6,minute:600});
 assert.deepEqual(K.originalDue(after,after.commitments[0]),{day:5,minute:600});
 assert.deepEqual(before,snapshot);
 assert.throws(()=>K.postpone(before,change('loan',1,'accepted',{day:0,minute:1200})),/早于原约定/);
});

test('fixed deadline proposals do not change due and accepted extensions start from the old due',()=>{
 const start=K.create(input([fixed('arrive','early')]),projectId);
 const proposed=K.postpone(start,change('arrive',2,'proposed'));
 assert.deepEqual(proposed.commitments[0].due,{day:1,minute:450});
 assert.deepEqual(proposed.commitments[0].revisions[0].due,{day:3,minute:450});
 const accepted=K.postpone(proposed,change('arrive',1,'accepted',{day:1,minute:0}));
 assert.deepEqual(accepted.commitments[0].due,{day:2,minute:450});
 assert.deepEqual(accepted.commitments[0].revisions[1].previous,{day:1,minute:450});
 assert.deepEqual(K.originalDue(accepted,accepted.commitments[0]),{day:1,minute:450});
 const immutable=K.create(input([fixed('ship','later',{kind:'deadline',mutable:false})]),projectId);
 assert.deepEqual(K.postpone(immutable,change('ship',1,'proposed')).commitments[0].due,{day:1,minute:480});
 assert.throws(()=>K.postpone(immutable,change('ship',1)),/不可延期/);
});

test('unknown deadline bases do not borrow the current day or agreement hour',()=>{
 const state=K.create(input([
  commitment('undecided',{kind:'unknown'}),
  commitment('unknown-start',{kind:'elapsed',fromId:'unknown',days:3}),
  fixed('unknown-target','unknown')
 ]),projectId);
 assert.ok(state.commitments.every(c=>c.due.day===null&&c.due.minute===null));
 const extended=K.postpone(state,change('undecided',2));
 assert.deepEqual(extended.commitments[0].due,{day:null,minute:null});
 const unknownHour=input([fixed('morning-unspecified','early')]);unknownHour.anchors.find(a=>a.id==='early').minute=null;
 assert.deepEqual(K.create(unknownHour,projectId).commitments[0].due,{day:1,minute:null});
});

test('fixed future dates and historical scenes preserve large spans without marking plans fulfilled',()=>{
 const material=input([fixed('century-visit','century')]);
 const century=K.shift({day:0,minute:480},{years:100},material.epochDate);
 material.anchors.push(anchor('century',century.day,century.minute));
 const state=K.create(material,projectId);
 assert.equal(K.displayPoint(state,state.commitments[0].due).label,'2140-01-31 08:00');
 const flash=K.enter(state,movement('flashback',{days:-10000}),'past');
 const past=K.commit(state,flash,[{text:'合成倒叙内容。'}]);
 const returning=K.enter(past,movement('return'),'present');
 const present=K.commit(past,returning,[{text:'合成正文回到原时刻。'}]);
 assert.deepEqual(present.commitments,state.commitments);
 const future=K.enter(present,movement('cut',{days:century.day+1}),'future');
 const finished=K.commit(present,future,[{text:'合成正文跨越一百年，未记载计划履行。'}]);
 assert.equal(finished.commitments[0].status,'open');
 assert.equal(K.describe(finished).commitments[0].expired,true);
});

test('deadline input rejects ambiguous bases and missing or malformed references',()=>{
 for(const deadline of [null,{kind:'fixed',atId:'absent'},{kind:'elapsed',fromId:'absent',days:1},{kind:'elapsed',fromId:'start',days:-1},{kind:'elapsed',fromId:'start',days:1.5},{kind:'fixed',atId:'early',days:1},{kind:'unknown',atId:'unknown'}]){
  assert.throws(()=>K.create(input([commitment('bad',deadline)]),projectId));
 }
 for(const afterDays of [undefined,null,1])assert.throws(()=>K.create(input([fixed('ambiguous','early',{afterDays})]),projectId));
});

test('saved deadline validation checks occurrence, basis, due, and revision arithmetic',()=>{
 const state=K.postpone(K.create(input([fixed('arrive','early')]),projectId),change('arrive',1));
 assert.throws(()=>K.validate(state,'another-project'),/本项目/);
 for(const alter of [
  s=>{s.commitments[0].origin.minute=450;},
  s=>{s.commitments[0].deadline.atId='absent';},
  s=>{s.commitments[0].deadline.atId='later';},
  s=>{s.commitments[0].originalAfterDays=1;},
  s=>{s.commitments[0].due.minute=1260;},
  s=>{s.commitments[0].revisions[0].previous.minute=1260;},
  s=>{s.commitments[0].revisions[0].at.minute=1200;}
 ]){const forged=structuredClone(state);alter(forged);assert.throws(()=>K.validate(forged,projectId));}
 const standalone=K.originalDue(state,state.commitments[0]);standalone.minute=0;
 assert.equal(state.anchors.find(a=>a.id==='early').minute,450);
});

test('legacy duration clocks retain their persisted shape and support old scene operations',()=>{
 const legacy={id:'old',label:'合成旧约定',kind:'promise',originId:'meeting',afterDays:3,mutable:true,source};
 const state=K.create(input([legacy]),projectId),c=state.commitments[0];
 assert.equal(Object.hasOwn(c,'deadline'),false);
 assert.equal(c.originalAfterDays,3);
 assert.deepEqual(c.due,{day:3,minute:1260});
 assert.deepEqual(K.originalDue(state,c),c.due);
 assert.deepEqual(K.validate(JSON.parse(JSON.stringify(state)),projectId),state);
 const transition=K.enter(state,movement('continue'),'legacy-scene');
 const after=K.commit(state,transition,[{text:'合成旧动作：同意延期一天。',timeActions:[{type:'postpone',id:'old',days:1,elapsedMinutes:0}]}]);
 assert.deepEqual(after.commitments[0].due,{day:4,minute:1260});
 assert.equal(Object.hasOwn(after.commitments[0],'deadline'),false);
 assert.deepEqual(K.validate(after,projectId),after);
});

test('explicit background retains a positive-day memory behind the current main narrative',()=>{
 const material=input([]);material.anchors.push(anchor('present',20,600),anchor('memory',5,540));material.currentId='present';
 material.background=[{anchorId:'memory',label:'合成旧事：第五天清晨见面。'}];
 const before=structuredClone(material),state=K.create(material,projectId);
 assert.deepEqual(state.background,material.background);
 assert.equal(state.current.day,20);
 assert.equal(state.anchors.find(a=>a.id===state.background[0].anchorId).day,5);
 assert.deepEqual(K.validate(JSON.parse(JSON.stringify(state)),projectId),state);
 assert.deepEqual(material,before);
});

test('background labels remain independent when several selections share one compiled time',()=>{
 const material=input([]);material.background=[
  {anchorId:'meeting',label:'合成旧事：甲在门边等候。'},
  {anchorId:'meeting',label:'合成旧事：乙在楼上收信。'}
 ];
 const state=K.create(material,projectId);
 assert.equal(state.anchors.filter(a=>a.id==='meeting').length,1);
 assert.deepEqual(state.background,material.background);
 material.background[0].label='随后改动调用方资料';
 assert.equal(state.background[0].label,'合成旧事：甲在门边等候。');
 assert.deepEqual(K.validate(state,projectId),state);
});

test('unknown agreement time is not implicitly selected as background and old clocks gain no field',()=>{
 const material=input([fixed('notice','later',{originId:'unknown',mutable:false})]);
 const legacyShape=K.create(material,projectId);
 assert.equal(legacyShape.commitments[0].origin.day,null);
 assert.equal(Object.hasOwn(legacyShape,'background'),false);
 assert.equal(Object.hasOwn(K.validate(legacyShape,projectId),'background'),false);
 const state=K.create({...material,background:[]},projectId);
 assert.deepEqual(state.background,[]);
 assert.equal(state.commitments[0].origin.day,null);
 assert.deepEqual(K.validate(state,projectId).background,[]);
});

test('background validation rejects missing references and malformed descriptions',()=>{
 for(const background of [null,{},[{anchorId:'missing',label:'合成旧事'}],[{anchorId:'meeting',label:''}],[{anchorId:'meeting',label:'  '}],[{anchorId:'meeting',label:'合成旧事',day:0}],[{anchorId:'meeting'}]]){
  assert.throws(()=>K.create({...input([]),background},projectId),/背景时间/);
  const forged=K.create(input([]),projectId);forged.background=background;
  assert.throws(()=>K.validate(forged,projectId),/背景时间/);
 }
});
