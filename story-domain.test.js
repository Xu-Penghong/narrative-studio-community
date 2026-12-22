const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const D=require('./story-domain'),{base,cases}=require('./story-state-cases');
const payload=prompt=>JSON.parse(prompt.user.slice(prompt.user.indexOf('{"confirmedScenes"')));
test('domain library has no application, filesystem, provider or persistence dependency',()=>{
 const dir=path.join(__dirname,'story-domain');for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.js'))){const source=fs.readFileSync(path.join(dir,name),'utf8');for(const [,dependency]of source.matchAll(/require\(['"]([^'"]+)['"]\)/g))assert.ok(dependency==='node:crypto'||dependency.startsWith('./')&&!dependency.includes('..'),name+' imports '+dependency);}
 assert.equal(require('./story-state').projectBatch,D.state.projectBatch);assert.equal(require('./story-context').planningSchema,D.events.planningSchema);
});
test('schema and advertised actions derive the same fields, choices and nonempty message constraints',()=>{
 for(const state of [base(),D.state.createState({projectId:'empty',characters:[],locations:[],objects:[],facts:[]})]){
  const {schema,contracts}=D.events.planningContract(state),branches=schema.schema.properties.events.items.anyOf||[];
  assert.deepEqual(Object.keys(contracts),branches.map(b=>b.properties.type.enum[0]));
  for(const branch of branches){const type=branch.properties.type.enum[0],contract=contracts[type];assert.deepEqual(branch.required,['id','type',...contract.fields]);assert.equal(branch.properties.id.type,'string');
   for(const field of contract.fields){const rule=contract.fieldRules[field],property=branch.properties[field];assert.equal(property.type,rule.type);if(rule.choices)assert.deepEqual(property.enum,rule.choices);if(rule.type==='array'){assert.equal(property.minItems,rule.minItems);assert.equal(property.uniqueItems,true);}}
  }
 }
 const prompt=D.tasks.planPrompt(base(),'交接'),input=payload(prompt);assert.ok(input.eventContracts.read);assert.equal(input.eventContracts.read.fields,undefined);assert.deepEqual(input.outputContract,prompt.schema.schema);assert.equal(input.eventContracts.think,undefined);
});
for(const example of cases.filter(c=>c.expected.decision==='propose'))test('preflight and projection agree with independent state fixture '+example.id,()=>{
 const before=D.state.digest(example.input.state);assert.equal(D.inspectSequence(example.input.state,example.referenceEvents).allowed,true);
 const projected=D.state.projectBatch(example.input.state,D.state.makeBatch(example.input.state,'library-fixture',example.referenceEvents),{sourceText:example.input.text});assert.deepEqual(D.state.semanticState(projected),D.state.semanticState(example.expected.state));assert.equal(D.state.digest(example.input.state),before);
});
test('missing knowledge reports source and actual knowers without inserting acquisition or changing state',()=>{
 const state=base(),event={id:'report',type:'communicate',fromId:'person-a',toIds:['person-b'],factIds:['fact-trace'],channel:'radio'},before=D.state.digest(state),result=D.inspectSequence(state,[event]);
 assert.equal(result.allowed,false);assert.equal(result.issues[0].code,'sender_knowledge_required');assert.equal(result.issues[0].details.sourceLocationId,'machine-room');assert.deepEqual(result.issues[0].details.knownBy,['person-c']);assert.equal(result.issues[0].step.index,0);
 let thrown;try{D.state.projectBatch(state,D.state.makeBatch(state,'invalid',[event]));}catch(error){thrown=error.domainIssue;}assert.deepEqual(result.issues[0],thrown);assert.equal(D.state.digest(state),before);assert.equal(event.type,'communicate');
 const prompt=D.tasks.planPrompt(state,'报告','原始失败方案',result.issues[0]),input=JSON.parse(prompt.user.slice(prompt.user.indexOf('{"confirmedScenes"'),prompt.user.indexOf('\n上次方案'))),refs=D.references.references(state).forward;
 assert.equal(input.failedPrecondition.details.actorId,refs.get('person-a'));assert.equal(input.failedPrecondition.details.sourceLocationId,refs.get('machine-room'));assert.ok(!prompt.user.includes('[object Object]'));
});
test('explicit author-planned prerequisites unlock an action while empty or duplicate messages stay invalid',()=>{
 const state=base(),events=[{id:'leave',type:'depart',actorId:'person-a',destinationId:'machine-room'},{id:'arrive',type:'arrive',actorId:'person-a',locationId:'machine-room'},{id:'learn',type:'observe',actorId:'person-a',factId:'fact-trace'},{id:'report',type:'communicate',fromId:'person-a',toIds:['person-b'],factIds:['fact-trace'],channel:'radio'}];assert.equal(D.inspectSequence(state,events).allowed,true);
 for(const patch of [{factIds:[]},{toIds:[]},{toIds:['person-b','person-b']}]){const bad={...events[3],fromId:'person-c',...patch};assert.equal(D.inspectAction(state,bad).issues[0].code,'nonempty_message_required');}
});
test('available sources and signing targets use the exact action preconditions',()=>{
 const state=base(),privateFact=state.facts.find(f=>f.id==='fact-guess');privateFact.sourceActorId='person-c';privateFact.locationId=null;const packet=D.context.packet(state),refs=D.references.references(state).forward;
 for(const person of state.characters){const view=[...packet.scenes.flatMap(s=>s.peopleHere),...packet.peopleWithUnknownLocationOrInTransit].find(p=>p.ref===refs.get(person.id));
  for(const fact of state.facts)assert.equal(view.canObserveNow.includes(refs.get(fact.id)),D.inspectAction(state,{id:'probe',type:'observe',actorId:person.id,factId:fact.id}).allowed);
  for(const object of state.objects)assert.equal(view.canSignNow.includes(refs.get(object.id)),D.inspectAction(state,{id:'probe',type:'sign',actorId:person.id,documentId:object.id}).allowed);
 }
 assert.equal(D.inspectAction(state,{id:'read-mind',type:'observe',actorId:'person-a',factId:'fact-guess'}).issues[0].code,'personal_source_required');
});
test('task compiler keeps future plans out of opening and event inputs while preserving full prose context',()=>{
 const context={idea:'合成故事',chapterPlan:{number:1,goal:'当前目标'},world:[{rule:'世界规则'}],characters:[{ref:'P1:甲',name:'甲',role:'值守',secret:'人物秘密'}],confirmedChapters:[{number:0,summary:'已确认历史'}],fullOutline:{future:'未来答案'},previousFullChapter:'前章完整正文',creatorNote:'作者要求'};
 const opening=D.tasks.taskContext('opening',JSON.stringify(context)),events=D.tasks.taskContext('events',JSON.stringify(context));assert.equal(opening.currentChapter.goal,'当前目标');assert.equal(opening.fullOutline,undefined);assert.equal(events.previousFullChapter,undefined);assert.equal(events.characters[0].secret,undefined);assert.deepEqual(events.world,context.world);assert.equal(events.creatorNote,'作者要求');assert.deepEqual(D.tasks.taskContext('prose',JSON.stringify(context)),context);assert.equal(D.tasks.taskContext('events','普通上下文'),'普通上下文');
});
test('preflight rejects missing references, duplicate IDs and invalid registrations without partial projection',()=>{
 const state=base(),before=D.state.digest(state),unknown=D.inspectSequence(state,[{id:'one',type:'sign',actorId:'P1',documentId:'O999'}],{planning:true});assert.equal(unknown.issues[0].code,'unknown_reference');
 const repeated={id:'duplicate',type:'sign',actorId:'person-b',documentId:'object-form'};assert.equal(D.inspectSequence(state,[repeated,repeated]).allowed,false);
 assert.equal(D.inspectAction(state,{id:'bad-location',type:'register-location',location:{id:'new-place',name:'新地点'}}).allowed,false);assert.equal(D.state.digest(state),before);
});
test('initial thread actions and vocabulary are isolated immutable domain definitions',()=>{
 const prompt=D.tasks.setupPrompt(base(),'当前目标',1,[]);assert.deepEqual(prompt.schema.schema.properties.eventPlan.anyOf[0].properties.scenes.items.properties.threadActions.items.properties.action.enum,['plant']);assert.throws(()=>D.threads.compileThreadActions([{action:'develop',threadRef:'T0',description:null,development:'不存在历史',resolution:null}],[],'synthetic',1),error=>error.domainIssue.code==='invalid_thread_change'&&error.domainIssue.details.availableRefs.length===0);
 const state=base(),digest=D.state.digest(state);assert.ok(Object.isFrozen(D.actions));assert.ok(Object.isFrozen(D.vocabulary.custody));D.events.planningSchema(state);assert.equal(D.state.digest(state),digest);
});
test('source snapshots include the library and preserve dependency paths while excluding configuration and data',()=>{
 const os=require('node:os'),{evaluationSourceFiles,snapshot}=require('./scripts/source-snapshot.cjs'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'domain-source-')),source=path.join(dir,'source'),destination=path.join(dir,'snapshot');
 try{for(const [name,content]of Object.entries({'app.js':'module.exports=1;','story-domain/rules.js':'module.exports=2;','novel_engine/worker.py':'# synthetic','scripts/eval.cjs':'// synthetic','.env':'FAKE_KEY=fixture','runtime-config.json':'{"fakeKey":"fixture"}','data/projects.json':'{"fixture":true}'})){const file=path.join(source,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);}
  const files=evaluationSourceFiles(source);assert.deepEqual(files,['app.js','novel_engine/worker.py','scripts/eval.cjs','story-domain/rules.js']);snapshot(source,destination,files);assert.equal(require(path.join(destination,'story-domain/rules.js')),2);assert.equal(fs.existsSync(path.join(destination,'.env')),false);assert.equal(fs.existsSync(path.join(destination,'data')),false);
 }finally{if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('domain-source-'))fs.rmSync(dir,{recursive:true,force:true});}
});

test('ordinary JSON providers receive the same executable output contract in every structured task',()=>{
 const state=base(),proposal={title:'查看',events:[]};
 const prompts=[D.tasks.declarationPrompt(state,'目标',1),D.tasks.setupPrompt(state,'目标',1,[]),D.tasks.planPrompt(state,'目标'),D.tasks.alignmentPrompt(state,proposal,'目标','正文'),D.tasks.extractionPrompt({state,text:'所有人物原地等待。'})];
 for(const prompt of prompts){const marker=prompt.user.indexOf('{\"domainVersion\"')>=0?'{\"domainVersion\"':prompt.user.indexOf('{\"confirmedScenes\"')>=0?'{\"confirmedScenes\"':prompt.user.indexOf('{\"startingScenes\"')>=0?'{\"startingScenes\"':'{\"custodyStates\"';const input=JSON.parse(prompt.user.slice(prompt.user.indexOf(marker)));assert.deepEqual(input.outputContract,prompt.schema.schema);}
 assert.throws(()=>D.events.readPlan({decision:'propose',title:'查看',events:[{id:'e1',type:'sign',fields:{actorId:'P1',documentId:'O1'}}]},state,'bad'),/字段/);
});

test('learning uses one source-checked intent and communicates only after explicit acquisition',()=>{
 const state=base(),fact=state.facts.find(f=>f.id==='fact-guess');fact.sourceActorId='person-c';fact.locationId=null;state.characters.find(p=>p.id==='person-c').knownFactIds=state.characters.find(p=>p.id==='person-c').knownFactIds.filter(id=>id!==fact.id);
 const refs=D.references.references(state).forward,flow=D.context.knowledgeFlow(state).find(f=>f.factId===refs.get(fact.id));assert.deepEqual(flow.canLearnNow,[refs.get('person-c')]);assert.deepEqual(flow.alreadyKnownBy,[]);
 const plan=D.events.readPlan({decision:'propose',title:'获知并报告',events:[{id:'get',type:'learn',actorId:refs.get('person-c'),factId:refs.get(fact.id)},{id:'tell',type:'communicate',actorId:refs.get('person-c'),toIds:[refs.get('person-a')],factIds:[refs.get(fact.id)],channel:'radio'}]},state,'knowledge');assert.deepEqual(plan.events.map(e=>e.type),['observe','communicate']);assert.equal(state.characters[2].knownFactIds.includes(fact.id),false);
 assert.throws(()=>D.events.readPlan({decision:'propose',title:'错误取知',events:[{id:'get',type:'learn',actorId:refs.get('person-a'),factId:refs.get(fact.id)}]},state,'wrong'),/个人认识/);
 const advertised=Object.keys(D.events.planningContract(state).contracts);assert.ok(advertised.includes('learn'));assert.ok(!advertised.includes('think'));assert.ok(!advertised.includes('observe'));
});

test('one creative proposal resolves only its own exact keys and validates actions against its declared opening',()=>{
 const state=D.state.createState({projectId:'joint-fixture',characters:[{id:'one',name:'甲',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]});const proposal={locations:[{key:'room',name:'房间',kind:'scene',parent:null}],positions:[{person:'P1',location:'room'}],objects:[],facts:[{key:'mark',text:'墙上有一道墨痕',kind:'verified',source:'room'}],threadActions:[],characterChanges:[],eventPlan:{decision:'propose',title:'观察',events:[{id:'see',type:'learn',actorId:'P1',factId:'mark'}]}};
 const compiled=D.threads.compileSetup(proposal,state,1,[]);assert.equal(compiled.preparedPlan.plan.events[0].type,'observe');assert.equal(state.facts.length,0);const wrong=structuredClone(proposal);wrong.eventPlan.events[0].factId='nonexistent';assert.throws(()=>D.threads.compileSetup(wrong,state,1,[]),/未在本次输入登记/);
 const prompt=D.tasks.setupPrompt(state,'当前目标',1,[]);assert.ok(prompt.schema.schema.required.includes('eventPlan'));assert.ok(prompt.schema.schema.properties.eventPlan.anyOf[0].properties.scenes.items.properties.information.properties.readSilently);
});

test('writing receives declared opening custody and explicit before/after transitions',()=>{
 const state=D.state.createState({projectId:'opening-custody',characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]},{id:'b',name:'乙',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),proposal={locations:[{key:'room',name:'房间',kind:'scene',parent:null}],positions:[{person:'P1',location:'room'},{person:'P2',location:'room'}],objects:[{key:'key',name:'钥匙',kind:'physical',custodian:'P1',at:'P1'}],facts:[]},opening=D.declarations.compileDeclarations(proposal,state,1),start=D.state.projectBatch(state,D.state.makeBatch(state,'opening-preview',opening)),key=start.objects[0].id,view=D.context.writingView(state,{openingEventCount:opening.length,events:[...opening,{id:'give',type:'transfer',fromId:'a',toId:'b',objectId:key}]});assert.equal(view.startingScenes.scenes[0].peopleHere.find(p=>p.name==='甲').carrying[0].name,'钥匙');assert.equal(view.eventCards.length,1);assert.deepEqual(view.eventCards[0].objectTransitions,[{object:'钥匙',before:{custodian:'甲',placement:'甲随身携带'},after:{custodian:'乙',placement:'乙随身携带'}}]);
});
test('alignment source references bind only unchanged contiguous original text',()=>{
 const content='甲把钥匙交给乙。\n\n乙收好钥匙。',plan={events:[{id:'give'}]},reply={goalStatus:'satisfied',summary:'完成交接',events:[{id:'give',status:'supported',evidence:{from:'Q1',to:'Q2'}}],unplannedChanges:[],notes:[]};const result=D.alignment.readAlignment(reply,plan,content);assert.equal(result.events[0].evidence,content);assert.deepEqual(reply.events[0].evidence,{from:'Q1',to:'Q2'});reply.events[0].evidence={from:'Q999',to:'Q999'};assert.throws(()=>D.alignment.readAlignment(reply,plan,content),/本次正文/);
});

test('fixed-control intent cannot hide a physical placement behind a no-change operation',()=>{
 const state=base(),refs=D.references.references(state).forward;const bad={decision:'propose',title:'挂牌',events:[{id:'use',type:'operate-control',actorId:refs.get('person-a'),objectId:refs.get('object-key')}]};assert.throws(()=>D.events.readPlan(bad,state,'bad-control'),error=>error.domainIssue.code==='control_interface_required');const view=D.context.writingView(state,{events:[{id:'give',type:'transfer',fromId:'person-a',toId:'person-b',objectId:'object-key'}]});assert.equal(view.expectedChapterEnd.scenes[0].peopleHere.find(p=>p.name==='陆青').carrying.some(o=>o.name==='铜钥匙'),true);
});

test('new declarations never renumber the request bindings of existing cross-chapter entities',()=>{
 const state=base(),refs=D.references.references(state).forward,proposal={locations:[{key:'newroom',name:'新场景',kind:'scene',parent:null}],positions:[],objects:[{key:'newtool',name:'新工具',kind:'physical',custodian:'unassigned',at:'newroom'}],facts:[],threadActions:[],characterChanges:[],eventPlan:{decision:'propose',title:'继续交接',events:[{id:'give',type:'transfer',actorId:refs.get('person-a'),objectId:refs.get('object-key'),toId:refs.get('person-b')}]}};const compiled=D.threads.compileSetup(proposal,state,2,[]);assert.equal(compiled.preparedPlan.plan.events[0].objectId,'object-key');assert.equal(compiled.preparedPlan.plan.events[0].fromId,'person-a');assert.equal(state.objects.some(o=>o.name==='新工具'),false);
});

test('creative correction remains one typed request with the original complete output contract',()=>{const issue={code:'sender_knowledge_required',details:{factId:'mark'}},prompt=D.tasks.setupPrompt(base(),'目标',1,[],{issue,previousReply:'原始回复'}),input=JSON.parse(prompt.user.slice(prompt.user.indexOf('{\"domainVersion\"')));assert.deepEqual(input.correction,{issue,previousReply:'原始回复'});assert.deepEqual(input.outputContract,prompt.schema.schema);assert.ok(input.outputContract.required.includes('eventPlan'));});

test('a fixed interface may have a responsible custodian without becoming portable property',()=>{const state=base(),button=state.objects.find(o=>o.kind==='interface');button.custody={status:'known',characterId:'person-a'};D.state.validateState(state);assert.equal(D.inspectAction(state,{id:'use',type:'use',actorId:'person-b',objectId:button.id,mode:'operate'}).allowed,true);assert.equal(D.inspectAction(state,{id:'take',type:'take',actorId:'person-a',objectId:button.id}).allowed,false);assert.equal(D.inspectAction(state,{id:'give',type:'transfer',fromId:'person-a',toId:'person-b',objectId:button.id}).allowed,false);});

test('one correction receives all detectable sequence problems without any partial story or invented prerequisite',()=>{
 const state=base(),before=D.state.digest(state),events=[{id:'bad-source',type:'observe',actorId:'person-a',factId:'fact-trace'},{id:'bad-report',type:'communicate',fromId:'person-a',toIds:['person-b'],factIds:['fact-trace'],channel:'radio'},{id:'good-sign',type:'sign',actorId:'person-b',documentId:'object-form'}];
 const issues=D.events.sequenceProblems(state,events);assert.deepEqual(issues.map(i=>i.eventId),['bad-source','bad-report']);assert.equal(issues[1].code,'sender_knowledge_required');assert.deepEqual(issues[1].precedingInvalidEvents,['bad-source']);assert.equal(D.state.digest(state),before);
 const refs=D.references.references(state).forward,wire=events.map(e=>Object.fromEntries(Object.entries(e).map(([k,v])=>[k,k==='fromId'?v:Array.isArray(v)?v.map(x=>refs.get(x)||x):refs.get(v)||v])));wire[1].actorId=refs.get(wire[1].fromId);delete wire[1].fromId;
 assert.throws(()=>D.events.readPlan({decision:'propose',title:'合成错误',events:wire},state,'reject-all'),error=>error.domainIssue.sequenceProblems.length===2);assert.equal(D.state.digest(state),before);
});

test('typed outline steps use the same event contract and flatten in outline order without filling missing actions',()=>{
 const state=base(),context=JSON.stringify({chapterPlan:{plotPoints:['交接钥匙','原地等待']}}),prompt=D.tasks.setupPrompt(state,context,1,[]),schema=prompt.schema.schema.properties.eventPlan;assert.deepEqual(schema.anyOf[0].properties.scenes.items.properties.goalRefs.items.enum,['G1','G2']);assert.equal(schema.anyOf[0].properties.events,undefined);
 const refs=D.references.references(state).forward,event={id:'give',type:'transfer',actorId:refs.get('person-a'),toId:refs.get('person-b'),objectId:refs.get('object-key')},reply={decision:'propose',title:'交接',steps:{G2:{intent:'等待',events:[]},G1:{intent:'交接钥匙',events:[event]}}},plan=D.events.readPlan(reply,state,'stepped');assert.equal(plan.events.length,1);assert.equal(plan.events[0].type,'transfer');assert.equal(plan.events[0].toId,'person-b');assert.deepEqual(reply.steps.G1.events,[event]);delete reply.steps.G1;assert.throws(()=>D.events.readPlan(reply,state,'missing'),/完整连续/);
});

test('document facts follow their stable physical source while reading never silently grants knowledge',()=>{
 const state=base(),fact={id:'document-report',text:'文书记载一次异常读数',kind:'claim',locationId:null,sourceObjectId:'object-form'};state.facts.push(fact);D.state.validateState(state);
 assert.equal(D.inspectAction(state,{id:'offsite',type:'observe',actorId:'person-c',factId:fact.id}).allowed,false);
 const moved=D.state.projectBatch(state,D.state.makeBatch(state,'move-document',[{id:'leave',type:'depart',actorId:'person-a',destinationId:'machine-room'},{id:'arrive',type:'arrive',actorId:'person-a',locationId:'machine-room'}]));
 assert.equal(D.inspectAction(moved,{id:'now-offsite',type:'observe',actorId:'person-b',factId:fact.id}).allowed,false);assert.equal(D.inspectAction(moved,{id:'onsite',type:'observe',actorId:'person-c',factId:fact.id}).allowed,true);
 const read=D.state.projectBatch(moved,D.state.makeBatch(moved,'read-only',[{id:'read',type:'use',actorId:'person-c',objectId:'object-form',mode:'read'}]));assert.equal(read.characters.find(p=>p.id==='person-c').knownFactIds.includes(fact.id),false);
 const learned=D.state.projectBatch(read,D.state.makeBatch(read,'explicit-learning',[{id:'learn',type:'observe',actorId:'person-c',factId:fact.id}]));assert.equal(learned.characters.find(p=>p.id==='person-c').knownFactIds.includes(fact.id),true);assert.equal(learned.facts.find(f=>f.id===fact.id).kind,'claim');
 const packet=D.context.packet(learned),refs=D.references.references(learned).forward;assert.equal(packet.objectSources.find(f=>f.ref===refs.get(fact.id)).sourceObject,refs.get('object-form'));
 const invalid=structuredClone(state);invalid.facts.at(-1).sourceObjectId='foreign-document';assert.throws(()=>D.state.validateState(invalid),/文书来源/);invalid.facts.at(-1).sourceObjectId='object-key';assert.throws(()=>D.state.validateState(invalid),/文书来源/);
});
