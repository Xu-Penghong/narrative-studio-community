const {test}=require('node:test');
const assert=require('node:assert/strict');
const novel=require('./novel-domain');
const {evidenceUnits,extraction,inventoryRegistry,requiredCharacterIds}=require('./novel-evidence');
const {metadataPrompt}=require('./novel-generation');

const prose='沈砚在设备间核对线路编号，尚未查明故障原因。'.repeat(35);
const oldPerson={characterId:'a',emotion:'谨慎',goal:'保管原件',relationships:{b:'同事'},knownFacts:['记录尚未核实'],possessions:['铜钥匙']};
const previousSnapshots={world:{setting:'办公室',time:'清晨',facts:['记录尚未核实']},chapter:{majorEvents:['封存记录'],openQuestions:['线路故障原因']},characters:[oldPerson]};
const registry=[{assetId:'a',name:'何岚'},{assetId:'b',name:'沈砚'},{assetId:'c',name:'陆芃'}];
const prepared={settings:{totalChapters:3,wordsPerChapter:400},context:{characterRegistry:registry,snapshots:previousSnapshots,chapterPlan:{number:2,characterIds:['b']},threads:[]}};
function state(){return {project:{id:'fixture',idea:'设备故障调查'},novelSettings:prepared.settings,assets:[
  {id:'w',type:'world',fields:{era:'近未来'},data:{era:'近未来'}},
  ...registry.map(c=>({id:c.assetId,type:'character',fields:{name:c.name},data:{name:c.name}})),
  {id:'o',type:'outline',fields:{title:'交接'},data:{title:'交接',arcs:[{units:[{chapters:[{number:2,characterIds:['b']}]}]}]}},
  {id:'ch1',type:'chapter',fields:{content:'何岚封存记录。'.repeat(60)},data:{chapterNumber:1,summary:'封存记录',snapshots:structuredClone(previousSnapshots),threads:[]}}
]};}
function delta(){return {chapterNumber:2,title:'核对',summary:'沈砚核对线路，原因仍未知',scenes:['设备间'],plotBeats:['核对编号'],snapshots:{world:{setting:'设备间',time:'清晨稍后',facts:['故障原因仍未知']},chapter:{majorEvents:['核对线路编号'],openQuestions:['故障原因']},characters:[
  {characterId:'a',emotion:oldPerson.emotion,goal:oldPerson.goal,relationships:structuredClone(oldPerson.relationships),knownFacts:[...oldPerson.knownFacts],inventoryDecisions:[{itemId:'a:1',custody:'kept',evidenceId:null}],newPossessions:[]},
  {characterId:'b',emotion:'专注',goal:'排查故障',relationships:{a:'同事'},knownFacts:['线路编号已核对，故障原因未查明'],inventoryDecisions:[],newPossessions:[]}
]},threadUpdates:[],newThreads:[]};}
function parse(data,extra={}){return novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'多人物增量',data}]}),prose,evidenceUnits:evidenceUnits(prose),previousSnapshots,previousThreads:[],chapterNumber:2,settings:prepared.settings,characterIds:registry.map(c=>c.assetId),characters:registry,requiredCharacterIds:requiredCharacterIds(prepared.context),...extra});}

test('required snapshots are the union of tracked and currently planned people, without forcing an unseen registered person',async()=>{
  const p=await novel.worker({action:'prepare',step:'chapter',state:state(),chapterNumber:2});
  assert.deepEqual(p.context.requiredCharacterIds,['a','b']);
  assert.deepEqual(p.metadataSchema.snapshots.characters.map(c=>c.characterId),['a','b']);
  const schema=extraction(p,prose).schema.schema.properties.candidates.items.properties.data.properties.snapshots.properties.characters;
  assert.equal(schema.minItems,2);assert.equal(schema.maxItems,3);assert.match(schema.description,/"a","b"/);
  assert.match(metadataPrompt(p,prose).user,/离场人物没有本章新事件/);
  assert.doesNotMatch(JSON.stringify(p.context.requiredCharacterIds),/"c"/);
});

test('omitting an offstage tracked person or the planned person is rejected rather than losing their state',async()=>{
  const withoutA=delta();withoutA.snapshots.characters=withoutA.snapshots.characters.filter(c=>c.characterId!=='a');await assert.rejects(parse(withoutA),/人物快照遗漏.*a/);
  const withoutB=delta();withoutB.snapshots.characters=withoutB.snapshots.characters.filter(c=>c.characterId!=='b');await assert.rejects(parse(withoutB),/人物快照遗漏.*b/);
});

test('the model must explicitly retain offstage inventory and the resulting registry survives into the next chapter',async()=>{
  const result=(await parse(delta())).candidates[0].data;
  const a=result.snapshots.characters.find(c=>c.characterId==='a');
  assert.deepEqual(a.possessions,['铜钥匙']);assert.deepEqual(a.knownFacts,oldPerson.knownFacts);assert.deepEqual(a.relationships,oldPerson.relationships);
  assert.deepEqual(a.custodyChanges,[{item:'铜钥匙',custody:'kept',evidence:''}]);
  assert.deepEqual(inventoryRegistry({snapshots:result.snapshots}).find(c=>c.characterId==='a').items,[{id:'a:1',name:'铜钥匙'}]);
  assert.deepEqual(requiredCharacterIds({snapshots:result.snapshots,chapterPlan:{number:3,characterIds:['a']}}),['a','b']);
  assert.equal(result.snapshots.characters.some(c=>c.characterId==='c'),false);
  const missingDecision=delta();missingDecision.snapshots.characters[0].inventoryDecisions=[];await assert.rejects(parse(missingDecision),/全部前章持有物/);
});

test('an item decision cannot cross owners even when both characters are present',async()=>{
  const data=delta();data.snapshots.characters[1].inventoryDecisions=[{itemId:'a:1',custody:'kept',evidenceId:null}];await assert.rejects(parse(data),/物品编号未知或重复/);
});

test('whole-state edits and local repairs enforce the same snapshot coverage as delta extraction',async()=>{
  const whole=(await parse(delta())).candidates[0].data;whole.snapshots.characters=whole.snapshots.characters.filter(c=>c.characterId!=='a');
  await assert.rejects(parse(whole,{prose:undefined,evidenceUnits:undefined}),/人物快照遗漏.*a/);
  const priorOnly=delta();priorOnly.snapshots.characters=priorOnly.snapshots.characters.filter(c=>c.characterId!=='a');await assert.rejects(parse(priorOnly,{requiredCharacterIds:undefined}),/人物快照遗漏.*a/);
  await assert.rejects(parse(delta(),{requiredCharacterIds:['foreign']}),/必需人物不属于当前项目/);
});
