const {test}=require('node:test'),assert=require('node:assert/strict');
const {base}=require('./story-state-cases'),{validateState,digest}=require('./story-state');
const {references,packet,decodeEvents,wireState,writingCards,planningSchema}=require('./story-context');
const {planPrompt,writerPrompt,parsePlan}=require('./story-workflow');
test('scene dossiers separate observable facts, personal knowledge and physical documents',()=>{
 const state=base(),{forward}=references(state),view=packet(state),hall=view.scenes.find(s=>s.name==='大厅'),machine=view.scenes.find(s=>s.name==='机房');
 assert.equal(hall.observableHere.length,0);assert.equal(hall.peopleHere.length,2);assert.equal(machine.peopleHere[0].name,'纪遥');assert.equal(machine.observableHere.length,3);
 for(const p of hall.peopleHere){assert.deepEqual(p.alreadyKnows,[]);assert.deepEqual(p.canObserveNow,[]);assert.deepEqual(p.canSignNow,[forward.get('object-form')]);}
 assert.equal(hall.peopleHere.find(p=>p.name==='安禾').carrying.find(o=>o.name==='交接单').kind,'document');assert.equal(view.source,digest(state));
 const prompt=planPrompt(state,'交接钥匙');assert.ok(!prompt.user.includes('"fact-record"'));assert.ok(!prompt.user.includes('"person-a"'));const input=JSON.parse(prompt.user.slice(prompt.user.indexOf('{"confirmedScenes"')));assert.ok(input.eventContracts.read);assert.equal(input.eventContracts.use,undefined);assert.deepEqual(input.outputContract,prompt.schema.schema);
});
test('the planning actor field has one meaning across transfer, signature and communication',async()=>{
 const state=base(),{forward:f}=references(state),events=[{id:'give',type:'transfer',actorId:f.get('person-a'),objectId:f.get('object-key'),toId:f.get('person-b')},{id:'talk',type:'communicate',actorId:f.get('person-c'),toIds:[f.get('person-a')],factIds:[f.get('fact-trace')],channel:'radio'}];
 const parsed=await parsePlan(JSON.stringify({decision:'propose',title:'夜班',events}),state,'one');assert.equal(parsed.events[0].fromId,'person-a');assert.equal(parsed.events[1].fromId,'person-c');assert.ok(!Object.hasOwn(parsed.events[0],'actorId'));assert.ok(!Object.hasOwn(parsed,'reason'));
 const ambiguous=structuredClone(events);ambiguous[0].fromId=f.get('person-c');await assert.rejects(parsePlan(JSON.stringify({decision:'propose',reason:'字段冲突',title:'夜班',events:ambiguous}),state,'one'),/不同时提供fromId/);
 const schema=planningSchema(state);assert.ok(!schema.schema.required.includes('reason'));for(const branch of schema.schema.properties.events.items.anyOf){assert.ok(branch.required.includes('actorId'));assert.ok(!branch.required.includes('fromId'));}
});
test('wire handles resolve exactly by type and cannot infer names or invent aliases',async()=>{
 const state=base(),before=digest(state),{forward}=references(state),event={id:'one',type:'transfer',objectId:forward.get('object-key'),fromId:forward.get('person-a'),toId:forward.get('person-b')};
 const decoded=decodeEvents(state,[event]);assert.equal(decoded[0].objectId,'object-key');assert.equal(decoded[0].fromId,'person-a');assert.equal(digest(state),before);
 assert.throws(()=>decodeEvents(state,[{...event,objectId:'铜钥匙'}]),/未在本次输入登记/);assert.throws(()=>decodeEvents(state,[{...event,objectId:forward.get('person-a')}]),/类型不符/);
 assert.throws(()=>decodeEvents(state,[{...event,fromId:'P1:陆青'}]),/未在本次输入登记/,'a mismatched label never gets silently rebound to another actual person');
 const parsed=await parsePlan(JSON.stringify({decision:'propose',reason:'交接',title:'风雨',events:[event]}),state,'one');assert.deepEqual(parsed.events,decoded);
 const reordered=structuredClone(state);for(const k of ['characters','objects','facts','locations'])reordered[k].reverse();assert.deepEqual([...references(reordered).forward],[...references(state).forward]);validateState(wireState(state));
});
test('writing cards bind actor roles and custody to the validated transition rather than exposing raw model IDs',()=>{
 const state=base(),events=[{id:'give',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'},{id:'sign',type:'sign',actorId:'person-b',documentId:'object-form'}],cards=writingCards(state,events);
 assert.match(cards[0].action,/安禾把铜钥匙实际交给陆青/);assert.deepEqual(cards[0].resultingObjectChanges,[{name:'铜钥匙',custodian:'陆青',placement:'陆青随身携带'}]);assert.equal(cards[1].action,'陆青在交接单上签字');assert.match(cards[1].constraints.join(''),/签字人是陆青；文书仍由安禾保管/);assert.deepEqual(cards[1].resultingObjectChanges,[]);
 const prompt=writerPrompt(state,{title:'交接',events},'交接',600);assert.ok(!prompt.user.includes('"person-a"'));assert.ok(!prompt.user.includes('"object-form"'));assert.match(prompt.user,/eventCards/);
 assert.throws(()=>writingCards(state,[{...events[0],toId:'person-c'}]),/同场/);
});
test('literary beats do not require invented fact identities or mutate unknown state',async()=>{
 const state=base(),{forward:f}=references(state),lost=await parsePlan(JSON.stringify({decision:'propose',title:'空手',dramaticBeats:['陆青摸到空口袋，停住脚步，意识到遗失。'],events:[{id:'lost',type:'lose',actorId:f.get('person-b'),objectId:f.get('object-torch')}]}),state,'loss');assert.equal(lost.events.length,1);assert.equal(lost.events[0].type,'lose');
 const idle=await parsePlan(JSON.stringify({decision:'propose',title:'等待',dramaticBeats:['三人在原地安静等待，什么也没有发生。'],events:[]}),state,'idle');assert.deepEqual(idle.events,[]);assert.equal(state.revision,0);assert.ok(!planningSchema(state).schema.required.includes('dramaticBeats'));
});
test('observe-and-report expands only an explicitly chosen compound action and still requires physical access',async()=>{
 const state=base(),{forward:f}=references(state),raw=JSON.stringify({decision:'propose',title:'汇报',dramaticBeats:[],events:[{id:'report',type:'observe-and-report',actorId:f.get('person-c'),toIds:[f.get('person-a')],factIds:[f.get('fact-trace')],channel:'radio'}]}),plan=await parsePlan(raw,state,'one');assert.deepEqual(plan.events.map(e=>e.type),['observe','communicate']);assert.equal(plan.events[0].actorId,'person-c');assert.equal(plan.events[1].fromId,'person-c');
 await assert.rejects(parsePlan(raw.replaceAll(f.get('person-c'),f.get('person-b')),state,'one'),/离场人物/);
 const canonical=await parsePlan(JSON.stringify({decision:'propose',title:'只有转述',events:[{id:'radio',type:'communicate',actorId:f.get('person-a'),toIds:[f.get('person-b')],factIds:[f.get('fact-trace')],channel:'direct'}]}),state,'one').catch(error=>error);assert.match(canonical.message,/尚未得知/,'ordinary communication never receives an automatic observation');
});
test('single-intent reading and operating compile exactly without inventing a signature mode',async()=>{
 const state=base(),{forward:f}=references(state),raw=events=>JSON.stringify({decision:'propose',title:'查看',events});
 const plan=await parsePlan(raw([{id:'read',type:'read',actorId:f.get('person-a'),objectId:f.get('object-form')},{id:'operate',type:'operate',actorId:f.get('person-b'),objectId:f.get('object-torch')}]),state,'one');
 assert.deepEqual(plan.events.map(e=>[e.type,e.mode]),[['use','read'],['use','operate']]);
 await assert.rejects(parsePlan(raw([{id:'bad',type:'read',actorId:f.get('person-a'),objectId:f.get('object-form'),mode:'sign'}]),state,'one'),/不另设mode/);
 const prompt=writerPrompt(state,{title:'查看',events:plan.events,dramaticBeats:['不能传给正文的另一套情节']},'查看',100);assert.ok(!prompt.user.includes('不能传给正文的另一套情节'));
});
test('personal propositions need an explicit cognitive intent and cannot become public by co-location',async()=>{
 const state=base(),secret=state.facts.find(f=>f.id==='fact-guess');secret.sourceActorId='person-c';secret.locationId=null;const {forward:f}=references(state),raw=JSON.stringify({decision:'propose',title:'思考',dramaticBeats:[],events:[{id:'think',type:'think',actorId:f.get('person-c'),factId:f.get(secret.id)}]}),plan=await parsePlan(raw,state,'one');assert.equal(plan.events[0].type,'observe');assert.equal(plan.events[0].actorId,'person-c');
 await assert.rejects(parsePlan(raw.replace(f.get('person-c'),f.get('person-b')),state,'one'),/本人来源/);await assert.rejects(parsePlan(raw.replace(f.get(secret.id),f.get('fact-trace')),state,'one'),/不能靠思考/);
 const dossier=packet(state),b=dossier.scenes.flatMap(s=>s.peopleHere).find(p=>p.name==='陆青');assert.ok(!b.canObserveNow.includes(f.get(secret.id)));assert.ok(!dossier.factsWithoutScene.some(row=>row.ref===f.get(secret.id)));
});
