const F=require('./story-domain/model/writing-focus');
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('./story-domain/kernel/clock'),P=require('./story-domain/model/story-clock'),D=require('./story-domain/model/chapter-draft');
const source={sourceId:'fixture',quote:'合成开场及约定。'};
function clock(){return K.create({epochDate:'2024-02-29',anchors:[{id:'start',day:0,minute:1430,label:'开场',source},{id:'old',day:null,minute:null,label:'百年前，日期未知',source}],currentId:'start',commitments:[{id:'reply',kind:'promise',label:'甲向乙答复',originId:'start',afterDays:1,mutable:true,source},{id:'return',kind:'deadline',label:'归还',originId:'start',afterDays:3,mutable:false,source}]},'synthetic');}
function spec(){return {version:1,state:require('./story-domain/kernel/state').createState({projectId:'synthetic',characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'模拟',chapterIntent:'延期、完整回忆、回到当下。',minimumCharacters:1,targetCharacters:2000,storyClock:clock()};}
test('deadline reference preserves leap-day arithmetic without projecting the legacy narrative cursor or background',()=>{
 const input=clock(),before=structuredClone(input),card=P.writingContext(input);
 assert.equal(card.agreements[0].originalDue,'2024-03-01 23:50');assert.equal(card.agreements[0].due,'2024-03-01 23:50');assert.equal(card.agreements[1].due,'2024-03-03 23:50');
 assert.deepEqual(card.calendar,[{relativeDay:0,date:'2024-02-29'},{relativeDay:1,date:'2024-03-01'},{relativeDay:3,date:'2024-03-03'}]);
 // The kernel still knows how to advance and preserve unknown history. The
 // writing aid no longer declares either a current cursor or a background map.
 assert.equal(K.displayPoint(input,K.shift(input.current,{days:2})).date,'2024-03-02');
 const past=K.displayPoint(input,input.anchors.find(a=>a.id==='old'));assert.equal(past.day,null);assert.equal(past.date,undefined);
 assert.equal(Object.hasOwn(card,'sourceMoment'),false);assert.equal(Object.hasOwn(card,'background'),false);
 assert.ok(card.agreements.every(c=>!Object.hasOwn(c,'kind')&&!Object.hasOwn(c,'status')));assert.deepEqual(input,before);
 assert.equal(P.compileResponse,undefined);assert.equal(P.render,undefined);
});
test('writer has exactly two output fields and the chapter request survives all length hints',()=>{
 const prepared=D.prepare(spec()),p=D.draftPrompt(prepared,null,{segments:[{content:'合成正文。'.repeat(600)}],index:2,storyClock:clock()}),body=JSON.parse(p.user);
 assert.deepEqual(p.schema.required,['content','chapterComplete']);assert.deepEqual(Object.keys(p.schema.properties),['content','chapterComplete']);
 assert.equal(body.task.chapterRequest,prepared.material.chapterIntent);assert.equal(body.task.localSuggestion,undefined);assert.ok(!JSON.stringify(p.schema).includes('anyOf'));assert.ok(!p.user.includes('[[due.'));
});
test('short and long chapters retain scene-sized targets independent of token capacity',()=>{
 const s=spec();s.targetCharacters=2200;const short=D.prepare(s);
 const full=JSON.parse(D.draftPrompt(short,null,{maxTokens:8192}).user);assert.equal(full.scene.targetCharacters,734);
 s.targetCharacters=10000;const long=JSON.parse(D.draftPrompt(D.prepare(s),null,{maxTokens:4096}).user);assert.equal(long.scene.targetCharacters,800);assert.equal(long.continuation.targetCharacters,10000);
});
test('actual prose alone crosses scenes; read-only clock is never emitted as an updated snapshot',async()=>{
 const input=spec(),before=structuredClone(input.storyClock),seen=[];const texts=['午夜过后，甲提出顺延，乙同意答复改到三月二日。','三十年前的回忆结束，甲回到当下；新答复日仍是三月二日。'];
 const result=await require('./application/chapter-writing').generate(input,{draft:async p=>{seen.push(JSON.parse(p.user));return JSON.stringify({content:texts[seen.length-1],chapterComplete:seen.length===2});}},{planning:false});
 assert.equal(result.content,texts.join('\n\n'));assert.equal(seen[1].continuity.liveScene.content,texts[0]);assert.deepEqual(input.storyClock,before);assert.equal(result.storyClock,undefined);assert.equal(result.lastScene.nextFocus,undefined);
 assert.deepEqual(seen[1].storyTime,seen[0].storyTime);assert.equal(seen[1].storyTime.agreements[0].due,'2024-03-01 23:50');
 assert.equal(Object.hasOwn(seen[1].storyTime,'sourceMoment'),false);assert.equal(Object.hasOwn(seen[1].storyTime,'background'),false);
 assert.match(seen[1].storyTime.scope,/不维护当前时刻/);assert.match(seen[1].storyTime.scope,/以原文为准/);
});

test('planning and prose share one evidence projection and calendar, without scope conflict',()=>{
 const input=spec(),prepared=D.prepare(input),plan={taskIds:['request:1'],sourceIds:[]};
 const planning=JSON.parse(D.planPrompt(prepared,[],clock()).user),writing=JSON.parse(D.draftPrompt(prepared,plan,{storyClock:clock(),maxTokens:8192}).user);
 assert.equal(planning.catalog.sources.length,0);assert.equal(writing.storyTime.agreements.length,2);
 assert.deepEqual(D.planPrompt(prepared).schema.required,['taskIds','sourceIds']);assert.deepEqual(writing.tentativePlan,F.compile(plan,prepared));
 assert.match(writing.scene.purpose,/当前一个连续场面/);
 const later=JSON.parse(D.draftPrompt(prepared,plan,{segments:[{content:'午时已过。'}],index:2,storyClock:clock()}).user);assert.deepEqual(later.tentativePlan,F.compile(plan,prepared));
 input.targetCharacters=10000;assert.equal(JSON.parse(D.draftPrompt(D.prepare(input),plan,{maxTokens:4096}).user).scene.purpose,writing.scene.purpose);
});
