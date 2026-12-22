const {test}=require('node:test');
const assert=require('node:assert/strict');
const novel=require('./application/worker-port');
const {repairInventories}=require('./novel-repair');

function fixture(){
  const content='何岚把检验卡交给沈砚。沈砚接过检验卡，锁进自己控制的抽屉。沈砚从何岚手里接过签字笔。何岚翻开自己的值班记录。';
  const prepared={settings:{totalChapters:3,wordsPerChapter:400},context:{chapterPlan:{number:2,characterIds:['a','b']},characterRegistry:[{assetId:'a',name:'何岚'},{assetId:'b',name:'沈砚'}],snapshots:{characters:[{characterId:'a',possessions:['工作证']},{characterId:'b',possessions:['工具箱']}]},threads:[]}};
  const candidates=[{label:'保持正文的候选',fields:{content,summary:'字段映射待普通校验重建'},data:{chapterNumber:2,title:'交接以后',content,summary:'两人在站内核对材料',scenes:['调度室'],plotBeats:['移交检验卡'],snapshots:{world:{setting:'站内',time:'午后',facts:['正在核对']},chapter:{majorEvents:['完成交接'],openQuestions:['记录差异待核对']},characters:[
    {characterId:'a',emotion:'谨慎',goal:'核查',knownFacts:['交接已完成'],relationships:{b:'同事'},possessions:['工作证','值班记录'],custodyChanges:[{item:'工作证',custody:'kept',evidence:''},{item:'值班记录',custody:'acquired',evidence:'何岚翻开自己的值班记录。'}]},
    {characterId:'b',emotion:'专注',goal:'保管材料',knownFacts:['检验卡已接收'],relationships:{a:'同事'},possessions:['工具箱','检验卡'],custodyChanges:[{item:'工具箱',custody:'kept',evidence:''},{item:'检验卡',custody:'acquired',evidence:'沈砚接过检验卡，锁进自己控制的抽屉。'}]}
  ]},threads:[{id:'thread-1-1',description:'时间差异从何而来',status:'open',plantedChapter:1,developments:[{chapterNumber:1,evidence:'此前时间存在差异'}]}]}}];
  const issues=[{candidateIndex:0,type:'state',characterId:'b',evidencePath:'source.snapshots.characters.1.possessions',evidence:'["工具箱","检验卡"]',message:'待核对沈砚是否遗漏签字笔'},
    {candidateIndex:0,type:'state',characterId:'a',evidencePath:'source.snapshots.characters.0.possessions',evidence:'["工作证","值班记录"]',message:'另一人物的库存关注点'},
    {candidateIndex:0,type:'state',characterId:'b',evidencePath:'source.snapshots.characters.1.knownFacts.0',evidence:'检验卡已接收',message:'库存范围以外的知情问题'}];
  return {prepared,candidates,issues,stats:{modelCalls:0,transportRetries:0,repairs:[],reviewFocus:'核查工具归属；这条关注点不是已经发生的事实'}};
}
const bSelection=()=>({inventoryDecisions:[{itemId:'b:1',custody:'kept',evidenceId:null}],controlledObjects:[{name:'检验卡',evidenceId:'s2',controlMode:'personal_storage'},{name:'签字笔',evidenceId:'s3',controlMode:'carried'}]});
const aSelection=()=>({inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],controlledObjects:[{name:'值班记录',evidenceId:'s4',controlMode:'work_documents'}]});

test('inventory repair changes only the chosen persons inventory and custody with grounded old IDs and fixed prose',async()=>{
  const {prepared,candidates,issues,stats}=fixture(),before=structuredClone(candidates);let calls=0,checks=0;
  const complete={inventoryRepair:async prompt=>{
    calls++;assert.equal(prompt.characterId,'b');assert.equal(prompt.schema.name,'novel_inventory_discovery');
    assert.deepEqual(prompt.schema.schema.properties.inventoryDecisions.items.properties.itemId.enum,['b:1']);
    assert.doesNotMatch(JSON.stringify(prompt.schema),/"pattern"|"minLength"/);
    assert.match(prompt.sys,/NOVEL_LOCAL_INVENTORY_REPAIR/);assert.match(prompt.user,/保留有原文支持的正确对象与去向/);assert.match(prompt.user,/关注点不是已经发生的事实/);
    assert.match(prompt.user,/待核对沈砚是否遗漏签字笔/);assert.doesNotMatch(prompt.user,/另一人物的库存关注点|库存范围以外的知情问题/);
    const tail=JSON.parse(prompt.user.slice(prompt.user.lastIndexOf('以下currentUnconfirmedInventory')+prompt.user.slice(prompt.user.lastIndexOf('以下currentUnconfirmedInventory')).indexOf('{')));
    assert.deepEqual(tail.currentUnconfirmedInventory,{characterId:'b',possessions:before[0].data.snapshots.characters[1].possessions,custodyChanges:before[0].data.snapshots.characters[1].custodyChanges});
    return JSON.stringify(bSelection());
  }};
  const out=await repairInventories(candidates,['b'],issues,prepared,complete,stats,()=>checks++),expected=structuredClone(before);
  expected[0].data.snapshots.characters[1].possessions.push('签字笔');expected[0].data.snapshots.characters[1].custodyChanges.push({item:'签字笔',custody:'acquired',evidence:'沈砚从何岚手里接过签字笔。'});
  assert.equal(calls,1);assert.ok(checks>=3);assert.deepEqual(out,expected);assert.equal(JSON.stringify(candidates),JSON.stringify(before));
  assert.equal(out[0].data.content,before[0].data.content);assert.deepEqual(out[0].fields,before[0].fields);
  assert.deepEqual(stats.localRepairs,[{scope:'inventory',characterIds:['b'],paths:['snapshots.characters.1.possessions','snapshots.characters.1.custodyChanges'],changedPaths:['snapshots.characters.1.possessions','snapshots.characters.1.custodyChanges']}]);
});

test('multiple requested people are repaired independently and a supported unchanged inventory is allowed',async()=>{
  const {prepared,candidates,issues,stats}=fixture(),seen=[];
  const out=await repairInventories(candidates,['a','b'],issues,prepared,{inventoryRepair:async prompt=>{seen.push(prompt.characterId);return JSON.stringify(prompt.characterId==='a'?aSelection():bSelection());}},stats,()=>{});
  assert.deepEqual(seen,['a','b']);assert.deepEqual(out[0].data.snapshots.characters[0],candidates[0].data.snapshots.characters[0]);
  assert.deepEqual(stats.localRepairs[0].characterIds,['a','b']);assert.deepEqual(stats.localRepairs[0].changedPaths,['snapshots.characters.1.possessions','snapshots.characters.1.custodyChanges']);
  const same=fixture();await repairInventories(same.candidates,['a'],[],same.prepared,{inventoryRepair:async()=>JSON.stringify(aSelection())},same.stats,()=>{});assert.deepEqual(same.stats.localRepairs[0].changedPaths,[]);
});

test('unknown absent duplicate and ambiguous target people fail before any model call or fallback',async()=>{
  const base=fixture();let calls=0;const complete=async()=>{calls++;throw new Error('generic fallback must not run');};complete.inventoryRepair=async()=>{calls++;return '{}';};
  for(const ids of [['a','foreign'],['b','b'],[],['']])await assert.rejects(repairInventories(base.candidates,ids,[],base.prepared,complete,base.stats,()=>{}),/人物/);
  const missing=fixture();missing.candidates[0].data.snapshots.characters.pop();await assert.rejects(repairInventories(missing.candidates,['b'],[],missing.prepared,complete,missing.stats,()=>{}),/未知、缺失或重复/);
  const repeated=fixture();repeated.candidates[0].data.snapshots.characters.push(structuredClone(repeated.candidates[0].data.snapshots.characters[1]));await assert.rejects(repairInventories(repeated.candidates,['b'],[],repeated.prepared,complete,repeated.stats,()=>{}),/未知、缺失或重复/);
  const registry=fixture();registry.prepared.context.characterRegistry.push({assetId:'b',name:'重复档案'});await assert.rejects(repairInventories(registry.candidates,['b'],[],registry.prepared,complete,registry.stats,()=>{}),/未知、缺失或重复/);
  const generic=async()=>{calls++;return '{}';};await assert.rejects(repairInventories(base.candidates,['b'],[],base.prepared,generic,base.stats,()=>{}),/专用逐人修复能力/);assert.equal(calls,0);
});

test('out-of-scope model fields and duplicate JSON are reasked at most twice without changing any candidate',async()=>{
  const {prepared,candidates,issues,stats}=fixture(),before=structuredClone(candidates);let calls=0;
  await assert.rejects(repairInventories(candidates,['b'],issues,prepared,{inventoryRepair:async prompt=>{
    calls++;if(calls===1)return JSON.stringify({...bSelection(),summary:'越界重写摘要',characterId:'a'});assert.match(prompt.user,/上次格式错误/);return '{"inventoryDecisions":[],"inventoryDecisions":[],"controlledObjects":[]}';
  }},stats,()=>{}),/库存局部修复格式不合格/);
  assert.equal(calls,2);assert.deepEqual(candidates,before);assert.equal(stats.localRepairs,undefined);
});

test('a format retry can repair an invalid selection but cannot invent names or use another owners old IDs',async()=>{
  const {prepared,candidates,issues,stats}=fixture();let calls=0;
  const out=await repairInventories(candidates,['b'],issues,prepared,{inventoryRepair:async prompt=>{
    if(++calls===1){const bad=bSelection();bad.inventoryDecisions[0].itemId='a:1';return JSON.stringify(bad);}assert.match(prompt.user,/跨人物/);return JSON.stringify(bSelection());
  }},stats,()=>{});assert.equal(calls,2);assert.deepEqual(out[0].data.snapshots.characters[1].possessions,['工具箱','检验卡','签字笔']);
  const invented=fixture();let rejectedCalls=0;await assert.rejects(repairInventories(invented.candidates,['b'],[],invented.prepared,{inventoryRepair:async()=>{rejectedCalls++;const bad=bSelection();bad.controlledObjects.push({name:'私人手机',evidenceId:'s3',controlMode:'carried'});return JSON.stringify(bad);}},invented.stats,()=>{}),/名称未逐字出现在本章正文/);assert.equal(rejectedCalls,2);
});

test('processor failures at decoding or inventory compilation are rethrown without asking the model again',async()=>{
  const original=novel.worker;
  try{for(const action of ['decode','inventory']){
    const {prepared,candidates,issues,stats}=fixture(),before=structuredClone(candidates),fault=Object.assign(new Error('synthetic processor outage'),{workerFailure:true});let calls=0;
    novel.worker=async payload=>{if(payload.action===action)throw fault;return original(payload);};
    await assert.rejects(repairInventories(candidates,['b'],issues,prepared,{inventoryRepair:async()=>{calls++;return JSON.stringify(bSelection());}},stats,()=>{}),error=>error===fault);
    assert.equal(calls,1);assert.deepEqual(candidates,before);assert.equal(stats.localRepairs,undefined);
  }}finally{novel.worker=original;}
});

test('pause model failure and a processor response for the wrong person never trigger format retries',async()=>{
  for(const flag of ['jobControl','modelFailure']){
    const {prepared,candidates,stats}=fixture(),fault=Object.assign(new Error('synthetic '+flag),{[flag]:true});let calls=0;
    await assert.rejects(repairInventories(candidates,['b'],[],prepared,{inventoryRepair:async()=>{calls++;throw fault;}},stats,()=>{}),error=>error===fault);assert.equal(calls,1);
  }
  const original=novel.worker;
  try{
    const {prepared,candidates,stats}=fixture();let calls=0;
    novel.worker=async payload=>payload.action==='inventory'?{characterId:'a',possessions:[],custodyChanges:[]}:original(payload);
    await assert.rejects(repairInventories(candidates,['b'],[],prepared,{inventoryRepair:async()=>{calls++;return JSON.stringify(bSelection());}},stats,()=>{}),error=>error.workerFailure&&/指定人物/.test(error.message));assert.equal(calls,1);
  }finally{novel.worker=original;}
});
