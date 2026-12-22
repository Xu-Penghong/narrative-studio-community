const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {base}=require('./story-state-cases'),state=require('./story-domain/kernel/state'),creative=require('./story-domain/model/creative-plan'),events=require('./story-domain/model/events');
const {decodeObject}=require('./model-adapters/json'),{createNovelModel}=require('./model-adapters/novel');
test('kernel dependencies stay inside the kernel; model protocol cannot import an application or provider',()=>{
 for(const folder of ['kernel','model'])for(const file of fs.readdirSync(path.join(__dirname,'story-domain',folder)).filter(n=>n.endsWith('.js'))){const source=fs.readFileSync(path.join(__dirname,'story-domain',folder,file),'utf8');for(const [,dependency]of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)){assert.ok(dependency==='node:crypto'||dependency.startsWith('./')||folder==='model'&&dependency.startsWith('../kernel/'),folder+'/'+file+' -> '+dependency);}}
 for(const name of ['story.js','story-workflow.js','story-codec.js']){const source=fs.readFileSync(path.join(__dirname,'application',name),'utf8');assert.ok(!/require\(['"][^'"]*(?:novel-domain|legacy\/|novel-worker)/.test(source),name+' must not call the legacy engine');}
});
test('strict decoder rejects escaped duplicate keys, wrappers, truncation and non-finite values without Python',()=>{
 assert.deepEqual(decodeObject('{"text":"括号 } 与逗号 ,","list":[true,null,{"n":2}]}'),{text:'括号 } 与逗号 ,',list:[true,null,{n:2}]});
 for(const raw of ['{"a":1,"\\u0061":2}','{"x":{"a":1,"a":2}}','```json\n{}\n```','{"x":','{"n":1e999}','{} extra','{"list":[1,]}'])assert.throws(()=>decodeObject(raw));
});
test('workbench and evaluation share stage settings, capability selection and explicit usage callbacks',async()=>{
 const requests=[],client={profile:()=>({provider:'custom'}),parameters:()=>({temperature:0.65,maxTokens:8192,timeoutMs:99000}),chatCompletion:async input=>{requests.push(input);input.onUsage?.({input:20,output:8});return '{}';}},http=createNovelModel(client),evaluation=createNovelModel(client),prompt={sys:'STORY_CHAPTER_PLAN',user:'synthetic only',schema:{name:'fixture',schema:{type:'object'}}};
 await http.story(prompt);await evaluation.story(prompt);assert.deepEqual(requests[0],requests[1]);assert.equal(requests[0].jsonSchema,prompt.schema);assert.equal(requests[0].temperature,0);assert.equal(requests[0].maxTokens,8192);assert.equal(requests[0].timeoutMs,99000);
 await http.prose(prompt);assert.equal(requests[2].jsonSchema,undefined);assert.equal(requests[2].jsonObject,false);assert.equal(requests[2].temperature,0.65);
 let usage;await http.story({...prompt,onUsage:u=>usage=u});assert.deepEqual(usage,{input:20,output:8});
 const portable=createNovelModel(client,{capabilities:{structuredFormat:'json_object'}});await portable.story(prompt);assert.equal(requests.at(-1).jsonSchema,undefined);assert.equal(requests.at(-1).jsonObject,true);
 let calls=0;const failed=createNovelModel({chatCompletion:async()=>{calls++;throw Error('unsupported schema');}});await assert.rejects(failed.story(prompt),/unsupported/);assert.equal(calls,1,'no hidden fallback or retry');
 for(const script of ['server.js','scripts/evaluate-writing.cjs'])assert.match(fs.readFileSync(path.join(__dirname,script),'utf8'),/createNovelModel/);
});
test('creative choices compile exact participants and selected effects, never infer changes from intent text',()=>{
 const before=base(),digest=state.digest(before),plan={decision:'propose',title:'交接',steps:{G1:{intent:'安禾把铜钥匙交给陆青。',participants:['P1','P2'],changes:[]}}};
 let wire=creative.compile(plan,before).wire;assert.deepEqual(wire.events,[]);assert.equal(state.digest(before),digest);
 plan.steps.G1.changes=[{kind:'handover',from:'P1',to:'P2',object:'O4'}];const refs=require('./story-domain/model/references').references(before).forward;plan.steps.G1.changes[0].object=refs.get('object-key');
 wire=creative.compile(plan,before).wire;const compiled=events.readPlan(wire,before,'creative'),after=state.projectBatch(before,state.makeBatch(before,'creative',compiled.events));assert.equal(after.objects.find(o=>o.id==='object-key').custody.characterId,'person-b');assert.equal(after.objects.find(o=>o.id==='object-form').custody.characterId,'person-a');assert.deepEqual(after.characters.map(p=>p.knownFactIds),before.characters.map(p=>p.knownFactIds));
 plan.steps.G1.participants=['P1'];assert.throws(()=>creative.compile(plan,before),/未列入/);assert.equal(state.digest(before),digest);
});
test('explicit move result determines arrival without granting facts or choosing an extra actor',()=>{
 const before=base(),plan={decision:'propose',title:'去机房',steps:{G1:{intent:'安禾去机房。',participants:['P1'],changes:[{kind:'move',person:'P1',destination:'L2',result:'travelling'}]}}},refs=require('./story-domain/model/references').references(before).forward;plan.steps.G1.changes[0].destination=refs.get('machine-room');
 const execute=()=>{const parsed=events.readPlan(creative.compile(plan,before).wire,before,'move');return state.projectBatch(before,state.makeBatch(before,'move',parsed.events));};assert.equal(execute().characters[0].locationId,null);plan.steps.G1.changes[0].result='arrived';const arrived=execute();assert.equal(arrived.characters[0].locationId,'machine-room');assert.deepEqual(arrived.characters[0].knownFactIds,before.characters[0].knownFactIds);
});

test('new-introduction format excludes known positions and compiles only explicitly introduced identities',()=>{
 const declarations=require('./story-domain/model/declarations'),threads=require('./story-domain/model/threads');assert.equal(declarations.schemaFor(base()).schema.properties.positions.maxItems,0);
 const initial=state.createState({projectId:'initial-creative-fixture',characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]},{id:'b',name:'乙',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),proposal={newLocations:[{key:'room',name:'房间',kind:'scene',parent:null}],initialAppearances:[{person:'P1',location:'room'},{person:'P2',location:'room'}],newObjects:[{key:'key',name:'钥匙',kind:'physical',custodian:'P1',at:'P1'}],newFacts:[],threadActions:[],characterChanges:[],eventPlan:{decision:'propose',title:'交接',steps:{G1:{intent:'甲把钥匙交给乙',participants:['P1','P2'],changes:[{kind:'handover',from:'P1',to:'P2',object:'key'}]}}}};
 const compiled=threads.compileSetup(proposal,initial,1,[],{expectedSteps:1,protocol:'creative-v1'}),events=[...compiled.openingEvents,...compiled.preparedPlan.plan.events],after=state.projectBatch(initial,state.makeBatch(initial,'initial',events));assert.equal(after.objects.length,1);assert.equal(after.objects[0].custody.characterId,'b');assert.equal(initial.objects.length,0);
 const fake=structuredClone(proposal);fake.eventPlan.steps.G1={intent:'替换旧协议',events:[]};assert.throws(()=>threads.compileSetup(fake,initial,1,[],{protocol:'creative-v1'}),/关键变化协议/);
 const known=base(),bad={...proposal,newLocations:[],initialAppearances:[{person:'P1',location:'L2'}],newObjects:[]};assert.throws(()=>threads.compileSetup(bad,known,2,[],{protocol:'creative-v1'}),/已知位置/);
});

test('creative format offers typed existing references or declared lowercase keys, never invented ordinals',()=>{
 const current=base(),schema=creative.contract(current,{G1:'目标'}),place=schema.definitions.creativeChanges.items.anyOf.find(branch=>branch.properties.kind.enum[0]==='place').properties.place,record=schema.definitions.creativeChanges.items.anyOf.find(branch=>branch.properties.kind.enum[0]==='sign').properties.record,refs=require('./story-domain/model/references').references(current).forward;
 assert.ok(place.anyOf[0].enum.includes(refs.get('hall')));assert.ok(!place.anyOf[0].enum.includes(refs.get('person-a')));assert.ok(!new RegExp(place.anyOf[1].pattern).test(refs.get('person-a')));assert.ok(new RegExp(place.anyOf[1].pattern).test('new_shelf'));
 assert.ok(record.anyOf[0].enum.includes(refs.get('object-form')));assert.ok(!record.anyOf[0].enum.includes(refs.get('object-key')));assert.ok(!record.anyOf[0].enum.includes('O999:不存在的原件'));assert.ok(!new RegExp(record.anyOf[1].pattern).test('O999:不存在的原件'));
});
