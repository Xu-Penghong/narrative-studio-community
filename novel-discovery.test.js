const {test}=require('node:test');
const assert=require('node:assert/strict');
const novel=require('./novel-domain');
const {discoveryPrompt,parseDiscovery,inventoryDiscoveryPrompt,parseInventoryDiscovery,newThreadDiscoveryPrompt,parseNewThreadDiscovery}=require('./novel-discovery');
const {evidenceUnits}=require('./novel-evidence');

const prose='何岚把总控钥匙交给沈砚。沈砚接过钥匙，又拿起手电筒和对讲机。陆芃把检修记录摊在桌上，并未交出。记录中的时间差异仍待核对。'.repeat(20);
const registry=[{assetId:'a',name:'何岚'},{assetId:'b',name:'沈砚'},{assetId:'c',name:'陆芃'},{assetId:'d',name:'尚未登场者'}];
const previousSnapshots={characters:[{characterId:'a',possessions:['总控钥匙']},{characterId:'b',possessions:['工具包']},{characterId:'c',possessions:['检修记录']}]};
const prepared={settings:{totalChapters:3,wordsPerChapter:400},context:{chapterPlan:{number:2,characterIds:['a','b','c']},snapshots:previousSnapshots,characterRegistry:registry,threads:[]}};
function core(){return {chapterNumber:2,title:'交接',summary:'CORE_BAD_FACT不应进入独立发现输入',scenes:['调度室'],plotBeats:['核对'],snapshots:{world:{setting:'调度室',time:'夜间',facts:['记录待核查']},chapter:{majorEvents:['交接钥匙'],openQuestions:['记录差异原因']},characters:[
  {characterId:'a',emotion:'谨慎',goal:'核实',knownFacts:['差异待核查'],relationships:{b:'同事'}},
  {characterId:'b',emotion:'专注',goal:'排查',knownFacts:['差异待核查'],relationships:{a:'同事'}},
  {characterId:'c',emotion:'冷静',goal:'记录',knownFacts:['差异待核查'],relationships:{}}
]}};}
function discovery(){return {inventories:[
  {characterId:'a',inventoryDecisions:[{itemId:'a:1',custody:'transferred',evidenceId:'s1'}],newPossessions:[]},
  {characterId:'b',inventoryDecisions:[{itemId:'b:1',custody:'kept',evidenceId:null}],newPossessions:[{name:'总控钥匙',evidenceId:'s2'},{name:'手电筒',evidenceId:'s2'},{name:'对讲机',evidenceId:'s2'}]},
  {characterId:'c',inventoryDecisions:[{itemId:'c:1',custody:'kept',evidenceId:'s3'}],newPossessions:[]}
],newThreads:[{description:'检修记录中的时间差异原因仍待核对',status:'open',evidenceIds:['s4'],resolutionEvidenceId:null}]};}
function parse(data=core(),override=discovery(),extra={}){return novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'分工提取',data}]}),prose,evidenceUnits:evidenceUnits(prose),previousSnapshots,previousThreads:[],threadUpdatesOverride:[],discoveryOverride:override,chapterNumber:2,settings:prepared.settings,characterIds:registry.map(c=>c.assetId),characters:registry,requiredCharacterIds:['a','b','c'],...extra});}

test('focused discovery binds selected snapshot IDs and names without inheriting core facts or future unused people',()=>{
  const source=core(),prompt=discoveryPrompt(prepared,prose,{candidates:[{label:'核心',data:source}]});
  assert.deepEqual(prompt.characterIds,['a','b','c']);assert.match(prompt.user,/何岚/);assert.match(prompt.user,/沈砚/);assert.match(prompt.user,/陆芃/);assert.doesNotMatch(prompt.user,/CORE_BAD_FACT|尚未登场者/);
  assert.equal(prompt.schema.strict,true);const branches=prompt.schema.schema.properties.inventories.items.anyOf;
  assert.deepEqual(branches[0].properties.inventoryDecisions.items.properties.itemId.enum,['a:1']);
  assert.deepEqual(branches[1].properties.inventoryDecisions.items.properties.itemId.enum,['b:1']);
  assert.doesNotMatch(JSON.stringify(prompt.schema),/"pattern"|"minLength"|"maxLength"/);
  const named=core();named.snapshots.characters[0].characterId='何岚';assert.deepEqual(discoveryPrompt(prepared,prose,named).characterIds,['a','b','c']);assert.equal(named.snapshots.characters[0].characterId,'何岚');
});

test('discovery selections compile actual transfer, retained tools and a new unanswered clue without changing prose or core state',async()=>{
  const data=core(),before=structuredClone(data),selection=discovery(),prompt=discoveryPrompt(prepared,prose,data);
  const decoded=await novel.worker({action:'decode',raw:JSON.stringify(selection)});const accepted=parseDiscovery(decoded,prompt);assert.deepEqual(accepted,selection);assert.notEqual(accepted,decoded);
  const out=(await parse(data,accepted)).candidates[0].data;
  assert.equal(out.content,prose);assert.equal(out.summary,before.summary);assert.deepEqual(out.snapshots.world,before.snapshots.world);
  assert.deepEqual(out.snapshots.characters[0].possessions,[]);assert.deepEqual(out.snapshots.characters[1].possessions,['工具包','总控钥匙','手电筒','对讲机']);assert.deepEqual(out.snapshots.characters[2].possessions,['检修记录']);
  for(let i=0;i<3;i++){assert.equal(out.snapshots.characters[i].characterId,before.snapshots.characters[i].characterId);assert.deepEqual(out.snapshots.characters[i].knownFacts,before.snapshots.characters[i].knownFacts);}
  assert.equal(out.threads[0].id,'thread-2-1');assert.equal(out.threads[0].status,'open');assert.equal(out.threads[0].description,selection.newThreads[0].description);assert.equal(out.threads[0].developments[0].evidence,'记录中的时间差异仍待核对。');
  assert.deepEqual(data,before);assert.deepEqual(selection,discovery());
});

test('core and discovery cannot compete for new clues or per-character inventory',async()=>{
  const clue=core();clue.newThreads=[];await assert.rejects(parse(clue),/核心状态不得返回newThreads/);
  const inventory=core();inventory.snapshots.characters[0].inventoryDecisions=[];await assert.rejects(parse(inventory),/核心人物状态不得返回inventoryDecisions/);
  const acquired=core();acquired.snapshots.characters[0].newPossessions=[];await assert.rejects(parse(acquired),/核心人物状态不得返回inventoryDecisions/);
  const threads=core();threads.threadUpdates=[];await assert.rejects(parse(threads),/核心状态不得返回threadUpdates/);
});

test('missing, extra, repeated or foreign discovery people are rejected rather than filled with defaults',async()=>{
  const prompt=discoveryPrompt(prepared,prose,core());
  const missing=discovery();missing.inventories.pop();assert.throws(()=>parseDiscovery(missing,prompt),/全部人物/);await assert.rejects(parse(core(),missing),/遗漏核心人物/);
  const extra=discovery();extra.inventories.push({characterId:'d',inventoryDecisions:[],newPossessions:[]});await assert.rejects(parse(core(),extra),/只能逐项覆盖核心人物/);
  const repeated=discovery();repeated.inventories[2]=structuredClone(repeated.inventories[1]);assert.throws(()=>parseDiscovery(repeated,prompt),/重复/);await assert.rejects(parse(core(),repeated),/重复/);
  const foreign=discovery();foreign.inventories[0].characterId='foreign';assert.throws(()=>parseDiscovery(foreign,prompt),/未知/);await assert.rejects(parse(core(),foreign),/跨项目/);
});

test('discovery enforces each owners old item choices and genuine current-body evidence',async()=>{
  const prompt=discoveryPrompt(prepared,prose,core());
  const crossed=discovery();crossed.inventories[1].inventoryDecisions[0].itemId='a:1';assert.throws(()=>parseDiscovery(crossed,prompt),/跨人物/);await assert.rejects(parse(core(),crossed),/物品编号未知/);
  const omitted=discovery();omitted.inventories[0].inventoryDecisions=[];assert.throws(()=>parseDiscovery(omitted,prompt),/全部旧物品/);await assert.rejects(parse(core(),omitted),/全部前章持有物/);
  const unsupported=discovery();unsupported.inventories[0].inventoryDecisions[0].evidenceId=null;assert.throws(()=>parseDiscovery(unsupported,prompt),/必须选择正文证据/);await assert.rejects(parse(core(),unsupported),/必须选择本章证据/);
  const invented=discovery();invented.inventories[1].newPossessions[0].evidenceId='invented';assert.throws(()=>parseDiscovery(invented,prompt),/不属于固定正文/);await assert.rejects(parse(core(),invented),/证据编号不属于/);
});

test('strict JSON decoding precedes discovery and ambiguous core identities never trigger discovery',async()=>{
  assert.throws(()=>discoveryPrompt(prepared,prose,JSON.stringify(core())),/严格JSON解码/);
  assert.throws(()=>parseDiscovery(JSON.stringify(discovery()),discoveryPrompt(prepared,prose,core())),/严格JSON解码/);
  await assert.rejects(novel.worker({action:'decode',raw:'{"inventories":[],"inventories":[],"newThreads":[]}'}),/重复/);
  const missing=core();missing.snapshots.characters.pop();assert.throws(()=>discoveryPrompt(prepared,prose,missing),/遗漏/);
  const foreign=core();foreign.snapshots.characters[0].characterId='unknown';assert.throws(()=>discoveryPrompt(prepared,prose,foreign),/不属于当前项目/);
  const named=core();named.snapshots.characters[0].characterId='同名';const ambiguous=structuredClone(prepared);ambiguous.context.characterRegistry[0].name='同名';ambiguous.context.characterRegistry[1].name='同名';assert.throws(()=>discoveryPrompt(ambiguous,prose,named),/姓名不唯一/);
});

test('a newly seen item can pass from its first actor to a final keeper while the first actor retains a different tool',async()=>{
  const content='甲从包里取出检验卡。甲把检验卡递给乙。乙接过检验卡，锁进自己控制的柜子。甲随后拿起对讲机离开。'.repeat(20);
  const settings={totalChapters:3,wordsPerChapter:400},context={chapterPlan:{number:1,characterIds:['a','b']},characterRegistry:[{assetId:'a',name:'甲'},{assetId:'b',name:'乙'}],threads:[]};
  const data=core();data.chapterNumber=1;data.snapshots.characters=data.snapshots.characters.slice(0,2);
  const prompt=discoveryPrompt({settings,context},content,data);
  assert.match(prompt.user,/按全文时间顺序/);assert.match(prompt.user,/先取得后又交出/);assert.match(prompt.user,/最终接收者或最终控制者/);
  assert.match(prompt.user,/不能选择其他人更早取得物品的句子/);assert.match(prompt.user,/不能因曾使用就认定仍持有/);
  assert.doesNotMatch(prompt.user,/许禾|周岑|陶宁|总控钥匙/);
  const selected={inventories:[{characterId:'a',inventoryDecisions:[],newPossessions:[{name:'对讲机',evidenceId:'s4'}]},
    {characterId:'b',inventoryDecisions:[],newPossessions:[{name:'检验卡',evidenceId:'s3'}]}],newThreads:[]};
  const result=(await novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'末时点',data}]}),prose:content,evidenceUnits:evidenceUnits(content),previousThreads:[],threadUpdatesOverride:[],discoveryOverride:parseDiscovery(selected,prompt),chapterNumber:1,settings,characterIds:['a','b'],characters:context.characterRegistry,requiredCharacterIds:['a','b']})).candidates[0].data;
  assert.deepEqual(result.snapshots.characters[0].possessions,['对讲机']);assert.deepEqual(result.snapshots.characters[1].possessions,['检验卡']);
  assert.equal(result.snapshots.characters[1].custodyChanges[0].evidence,'乙接过检验卡，锁进自己控制的柜子。');
  assert.equal(result.content,content);assert.equal(result.summary,data.summary);assert.deepEqual(selected.inventories[0].newPossessions,[{name:'对讲机',evidenceId:'s4'}]);
});

test('one-person inventory requests bind only that owners old IDs while retaining other names for transfer disambiguation',()=>{
  const prompt=inventoryDiscoveryPrompt(prepared,prose,'a'),properties=prompt.schema.schema.properties;
  assert.equal(prompt.characterId,'a');assert.deepEqual(prompt.characterIds,['a']);assert.deepEqual(prompt.inventory,[{characterId:'a',items:[{id:'a:1',name:'总控钥匙'}]}]);
  assert.deepEqual(Object.keys(properties),['inventoryDecisions','controlledObjects']);assert.deepEqual(properties.inventoryDecisions.items.properties.itemId.enum,['a:1']);
  assert.deepEqual(properties.controlledObjects.items.properties.controlMode.enum,['carried','personal_storage','work_documents']);
  assert.match(prompt.user,/何岚/);assert.match(prompt.user,/沈砚/);assert.match(prompt.user,/陆芃/);
  assert.match(prompt.user,/钥匙锁入自己的可控制柜子后仍由本人控制/);assert.match(prompt.user,/不能仅从通话、答话/);assert.match(prompt.user,/不能因不是核心工具而漏掉记录本、日志.*交接单/);
  assert.doesNotMatch(JSON.stringify(prompt.schema),/"pattern"|"minLength"|"maxLength"/);
  assert.throws(()=>inventoryDiscoveryPrompt(prepared,prose,'foreign'),/不属于当前项目/);
});

test('explicit carried stored and work-document choices compile to possessions without dropping controlled documents or adding modes to story data',async()=>{
  const content='何岚接过检修册，锁进自己控制的抽屉。何岚拿起对讲机，挂在腰侧。何岚在交接单签字后将其放回自己的工作夹。'.repeat(20);
  const prompt=inventoryDiscoveryPrompt(prepared,content,'a'),decoded={inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[
    {name:'检修册',evidenceId:'s1',controlMode:'personal_storage'}, {name:'对讲机',evidenceId:'s2',controlMode:'carried'}, {name:'交接单',evidenceId:'s3',controlMode:'work_documents'}
  ]},before=structuredClone(decoded),row=parseInventoryDiscovery(decoded,prompt);
  assert.deepEqual(row,{characterId:'a',inventoryDecisions:decoded.inventoryDecisions,newPossessions:[{name:'检修册',evidenceId:'s1'},{name:'对讲机',evidenceId:'s2'},{name:'交接单',evidenceId:'s3'}]});
  const choices={inventories:[row,{characterId:'b',inventoryDecisions:[{itemId:'b:1',custody:'kept',evidenceId:null}],newPossessions:[]},{characterId:'c',inventoryDecisions:[{itemId:'c:1',custody:'kept',evidenceId:null}],newPossessions:[]}],newThreads:[]};
  const data=core();data.summary='何岚保管工作材料并携带通讯工具';
  const out=(await parse(data,choices,{prose:content,evidenceUnits:evidenceUnits(content)})).candidates[0].data;
  assert.deepEqual(out.snapshots.characters[0].possessions,['总控钥匙','检修册','对讲机','交接单']);
  assert.equal(out.snapshots.characters[0].custodyChanges[1].evidence,'何岚接过检修册，锁进自己控制的抽屉。');
  assert.equal(Object.hasOwn(out.snapshots.characters[0],'controlMode'),false);assert.equal(Object.hasOwn(out.snapshots.characters[0],'controlledObjects'),false);
  assert.deepEqual(decoded,before,'validated control modes remain available unchanged for generation provenance');assert.equal(out.content,content);
});

test('independent inventory parsing rejects missing old choices foreign item IDs invalid modes and invented evidence without manufacturing defaults',()=>{
  const content='何岚拿起检修记录，放回自己的文件夹。',prompt=inventoryDiscoveryPrompt(prepared,content,'a'),base={inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[{name:'检修记录',evidenceId:'s1',controlMode:'work_documents'}]};
  assert.throws(()=>parseInventoryDiscovery({...base,inventoryDecisions:[]},prompt),/全部旧物品/);
  const cross=structuredClone(base);cross.inventoryDecisions[0].itemId='b:1';assert.throws(()=>parseInventoryDiscovery(cross,prompt),/跨人物/);
  const mode=structuredClone(base);mode.controlledObjects[0].controlMode='not_carried';assert.throws(()=>parseInventoryDiscovery(mode,prompt),/控制方式无效/);
  const invented=structuredClone(base);invented.controlledObjects[0].evidenceId='not-in-body';assert.throws(()=>parseInventoryDiscovery(invented,prompt),/不属于固定正文/);
  const duplicate=structuredClone(base);duplicate.controlledObjects[0].name='总控钥匙';assert.throws(()=>parseInventoryDiscovery(duplicate,prompt),/属于旧物/);
  assert.throws(()=>parseInventoryDiscovery({...base,characterId:'b'},prompt),/仅允许字段/);assert.throws(()=>parseInventoryDiscovery(JSON.stringify(base),prompt),/严格JSON解码/);
  assert.deepEqual(base.controlledObjects,[{name:'检修记录',evidenceId:'s1',controlMode:'work_documents'}]);
});

test('new-thread discovery is independent of inventory output and retains strict clue evidence rules',()=>{
  const prompt=newThreadDiscoveryPrompt(prepared,prose),decoded={newThreads:discovery().newThreads};
  assert.deepEqual(Object.keys(prompt.schema.schema.properties),['newThreads']);assert.match(prompt.user,/不能因为答案未知就漏掉正文明确的主线差异/);assert.match(prompt.user,/本次正文刚出现的问题不属于旧库/);
  assert.doesNotMatch(JSON.stringify(prompt.schema),/"pattern"|"minLength"|"maxLength"/);
  assert.deepEqual(parseNewThreadDiscovery(decoded,prompt),decoded);assert.deepEqual(parseNewThreadDiscovery({newThreads:[]},prompt),{newThreads:[]});
  assert.throws(()=>parseNewThreadDiscovery({...decoded,inventories:[]},prompt),/仅允许字段/);
  const invalid=structuredClone(decoded);invalid.newThreads[0].evidenceIds=['unknown'];assert.throws(()=>parseNewThreadDiscovery(invalid,prompt),/不属于固定正文/);
  assert.throws(()=>parseNewThreadDiscovery(JSON.stringify(decoded),prompt),/严格JSON解码/);
});

test('per-person discovery cannot invent a device from an unnamed sending control and never rewrites the selected name',()=>{
  const prompt=inventoryDiscoveryPrompt(prepared,'何岚按下发送键，等待回音。','a'),selected={inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[{name:'私人手机',evidenceId:'s1',controlMode:'carried'}]},before=structuredClone(selected);
  assert.match(prompt.user,/完整名称须出现在任一真实证据单元/);
  assert.throws(()=>parseInventoryDiscovery(selected,prompt),/名称未逐字出现在本章正文/);assert.deepEqual(selected,before);
  const exact=inventoryDiscoveryPrompt(prepared,'何岚拿起发报终端。','a'),spaced=structuredClone(selected);spaced.controlledObjects[0].name=' 发报终端';
  assert.throws(()=>parseInventoryDiscovery(spaced,exact),/名称未逐字出现在本章正文/);assert.equal(spaced.controlledObjects[0].name,' 发报终端');
});

test('a literal object name in another sentence permits a later pronoun receipt or storage citation',()=>{
  const content='何岚取出发报终端。她将它锁进自己控制的抽屉。',prompt=inventoryDiscoveryPrompt(prepared,content,'a');
  const selected={inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[{name:'发报终端',evidenceId:'s2',controlMode:'personal_storage'}]};
  assert.ok(!prompt.units.find(unit=>unit.id==='s2').text.includes('发报终端'));
  assert.deepEqual(parseInventoryDiscovery(selected,prompt),{characterId:'a',inventoryDecisions:selected.inventoryDecisions,newPossessions:[{name:'发报终端',evidenceId:'s2'}]});
});

test('old registered objects can remain kept without being named again and the legacy combined protocol is unchanged',()=>{
  const prompt=inventoryDiscoveryPrompt(prepared,'何岚继续等待联络。','a');
  const selected={inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[]};
  assert.deepEqual(parseInventoryDiscovery(selected,prompt),{characterId:'a',inventoryDecisions:selected.inventoryDecisions,newPossessions:[]});
  const combined=discoveryPrompt(prepared,prose,core()),legacy=discovery();legacy.inventories[1].newPossessions.push({name:'旧协议名称兼容项',evidenceId:'s2'});
  assert.deepEqual(parseDiscovery(legacy,combined),legacy);
});
