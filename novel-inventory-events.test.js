const {test}=require('node:test'),assert=require('node:assert/strict');
const {inventoryEventPrompt,parseInventoryEvents}=require('./novel-inventory-events');
const {inventoryReviewPrompt,parseInventoryReview,inventoryFindingVerificationPrompt}=require('./novel-inventory-review');
function fixture(content='安禾从陆青手中取走签字笔。安禾填写值班记录。陆青等待回复。'){
  return {prepared:{context:{characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[{characterId:'a',possessions:['工作证']},{characterId:'b',possessions:['工具包']}]}}},candidates:[{data:{content,snapshots:{characters:[{characterId:'a',possessions:[]},{characterId:'b',possessions:['工具包']}]}}}]};
}
const empty=()=>({carried:{checked:true,items:[]},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}});
const report=prompt=>({checks:prompt.units.map(unit=>({evidenceId:unit.id,controlledObjects:[]}))});
const add=(report,id,name,bucket='carried',inventoryName=null)=>report.checks.find(check=>check.evidenceId===id).controlledObjects.push({name,inventoryName,bucket});

test('the event prompt requires every source sentence and limits context to the chosen person',()=>{
  const {prepared,candidates}=fixture();prepared.context.characterRegistry[1].inventory=['不得泄入他人清单'];prepared.context.creatorNote='不得泄入创作要求';
  const prompt=inventoryEventPrompt(prepared,candidates,'a'),schema=prompt.schema.schema;
  assert.ok(prompt.units.every(unit=>unit.id.startsWith('s')));assert.equal(schema.properties.checks.minItems,prompt.units.length);assert.equal(schema.properties.checks.maxItems,prompt.units.length);
  assert.deepEqual(schema.properties.checks.items.properties.evidenceId.enum,prompt.units.map(unit=>unit.id));assert.deepEqual(schema.properties.checks.items.properties.controlledObjects.items.properties.name,{type:'string'});
  assert.deepEqual(schema.properties.checks.items.properties.controlledObjects.items.properties.inventoryName.enum,[null]);assert.doesNotMatch(JSON.stringify(schema),/"pattern"|"minLength"/);
  const payload=JSON.parse(prompt.user.slice(prompt.user.indexOf('{"targetCharacter"')));assert.deepEqual(payload.targetCharacter,{characterId:'a',name:'安禾'});assert.deepEqual(payload.currentInventory,[]);assert.deepEqual(payload.previousInventory,['工作证']);assert.equal(payload.fixedContent,candidates[0].data.content);
  assert.doesNotMatch(prompt.user,/不得泄入/);assert.match(prompt.user,/不能跳句/);assert.match(prompt.user,/不要求家具产权/);assert.match(prompt.user,/临时签署/);assert.match(prompt.user,/实际取走的笔/);assert.match(prompt.user,/按发送键、录音键/);
});

test('a sentence-level pen finding catches an omission even when the whole-bucket report was empty',()=>{
  const {prepared,candidates}=fixture(),before=structuredClone(candidates),prompt=inventoryEventPrompt(prepared,candidates,'a'),decoded=report(prompt);
  assert.deepEqual(parseInventoryReview(empty(),inventoryReviewPrompt(prepared,candidates,'a')).issues,[]);
  add(decoded,'s1','签字笔');const result=parseInventoryEvents(decoded,prompt);
  assert.equal(result.issues.length,1);assert.equal(result.issues[0].claimKind,'inventory_missing');assert.equal(result.issues[0].itemName,'签字笔');assert.equal(result.issues[0].bucket,'carried');assert.equal(result.issues[0].canonEvidence,'安禾从陆青手中取走签字笔。');assert.equal(result.issues[0].evidencePath,'source.snapshots.characters.0.possessions');
  assert.doesNotThrow(()=>inventoryFindingVerificationPrompt(prepared,candidates,'a',result.issues));assert.deepEqual(candidates,before);
  assert.deepEqual(result.observations.carried.items,[{name:'签字笔',inventoryName:null,evidenceId:'s1'}]);
});

test('model-selected stored custody does not require ownership of the cabinet or fabricate a handoff',()=>{
  const {prepared,candidates}=fixture('安禾接过应急钥匙。安禾将它锁进值守柜，继续负责保管。'),prompt=inventoryEventPrompt(prepared,candidates,'a'),decoded=report(prompt);
  add(decoded,'s2','应急钥匙','personalStorage');const before=structuredClone(decoded),result=parseInventoryEvents(decoded,prompt);
  assert.equal(result.issues[0].itemName,'应急钥匙');assert.equal(result.issues[0].canonEvidence,'安禾将它锁进值守柜，继续负责保管。');assert.deepEqual(decoded,before);assert.deepEqual(candidates[0].data.snapshots.characters[0].possessions,[]);
});

test('later transfer is represented only by the models final-owner selections without program inference',()=>{
  const {prepared,candidates}=fixture('安禾拿出检验卡。安禾把检验卡递给陆青。陆青接过检验卡收进随身包。');
  const first=inventoryEventPrompt(prepared,candidates,'a');assert.deepEqual(parseInventoryEvents(report(first),first).issues,[],'no automatic addition to the earlier holder');
  const last=inventoryEventPrompt(prepared,candidates,'b'),selected=report(last);add(selected,'s3','检验卡');const result=parseInventoryEvents(selected,last);
  assert.equal(result.issues[0].characterId,'b');assert.equal(result.issues[0].canonEvidence,'陆青接过检验卡收进随身包。');assert.deepEqual(candidates[0].data.snapshots.characters[1].possessions,['工具包']);
});

test('only repeated exact names with the same mapping deduplicate without merging distinct aliases',()=>{
  const {prepared,candidates}=fixture('安禾拿起签字笔。安禾把签字笔插进衣袋。安禾收好笔。'),prompt=inventoryEventPrompt(prepared,candidates,'a'),selected=report(prompt);
  add(selected,'s1','签字笔');add(selected,'s2','签字笔');add(selected,'s3','笔');selected.checks.reverse();
  const result=parseInventoryEvents(selected,prompt);assert.deepEqual(result.issues.map(issue=>issue.itemName),['签字笔','笔']);assert.equal(result.issues[0].evidenceId,'s1');assert.equal(result.observations.carried.items.length,2);
  candidates[0].data.snapshots.characters[0].possessions=['签字工具'];const mappedPrompt=inventoryEventPrompt(prepared,candidates,'a'),mapped=report(mappedPrompt);add(mapped,'s1','签字笔','carried','签字工具');add(mapped,'s3','笔','carried','签字工具');
  const known=parseInventoryEvents(mapped,mappedPrompt);assert.deepEqual(known.issues.map(issue=>issue.itemName),['签字笔','笔']);assert.equal(known.observations.carried.items.length,2);assert.ok(known.observations.carried.items.every(item=>item.inventoryName==='签字工具'));
  assert.deepEqual(candidates[0].data.snapshots.characters[0].possessions,['签字工具']);
});

test('two distinct literal objects sharing one existing mapping retain the missing object in either source order',()=>{
  for(const content of ['安禾拿起手电筒。安禾取走签字笔。安禾收好签字笔。','安禾取走签字笔。安禾拿起手电筒。安禾收好签字笔。']){
    const {prepared,candidates}=fixture(content);candidates[0].data.snapshots.characters[0].possessions=['手电筒'];
    const prompt=inventoryEventPrompt(prepared,candidates,'a'),decoded=report(prompt),before=structuredClone(candidates);
    for(const unit of prompt.units){const name=unit.text.includes('手电筒')?'手电筒':'签字笔';add(decoded,unit.id,name,'carried','手电筒');}
    decoded.checks.reverse();const result=parseInventoryEvents(decoded,prompt);
    assert.deepEqual(result.issues.map(issue=>issue.itemName),['签字笔']);assert.equal(result.observations.carried.items.length,2);
    assert.ok(result.observations.carried.items.some(item=>item.name==='手电筒'));assert.ok(result.observations.carried.items.some(item=>item.name==='签字笔'&&item.inventoryName==='手电筒'));
    assert.equal(result.issues[0].canonEvidence,prompt.units.find(unit=>unit.text.includes('签字笔')).text);assert.deepEqual(candidates,before);
  }
});

test('the same literal name with conflicting mappings is rejected rather than choosing an earlier alias',()=>{
  const {prepared,candidates}=fixture('安禾拿起签字笔。安禾收好签字笔。');candidates[0].data.snapshots.characters[0].possessions=['签字笔','手电筒'];
  const prompt=inventoryEventPrompt(prepared,candidates,'a');
  for(const [first,last]of [['签字笔','手电筒'],['手电筒','签字笔'],[null,'签字笔'],['签字笔',null]]){
    const decoded=report(prompt);add(decoded,'s1','签字笔','carried',first);add(decoded,'s2','签字笔','carried',last);assert.throws(()=>parseInventoryEvents(decoded,prompt),/映射冲突/);
  }
  const exact=report(prompt);add(exact,'s1','签字笔','carried','签字笔');add(exact,'s2','签字笔','carried','签字笔');
  const result=parseInventoryEvents(exact,prompt);assert.deepEqual(result.issues,[]);assert.deepEqual(result.observations.carried.items,[{name:'签字笔',inventoryName:'签字笔',evidenceId:'s1'}]);
});

test('missing duplicate foreign or malformed sentence checks never pass as a complete review',()=>{
  const {prepared,candidates}=fixture(),prompt=inventoryEventPrompt(prepared,candidates,'a');
  for(const mutate of [r=>r.checks.pop(),r=>r.checks=[],r=>r.checks[1].evidenceId='s1',r=>r.checks[0].evidenceId='foreign',r=>r.checks[0].evidenceId='p1',r=>r.checks[0].controlledObjects=null,r=>r.checks[0].characterId='b',r=>r.extra=true]){
    const bad=report(prompt);mutate(bad);assert.throws(()=>parseInventoryEvents(bad,prompt));
  }
  assert.throws(()=>parseInventoryEvents(JSON.stringify(report(prompt)),prompt),/完整返回/);assert.throws(()=>inventoryEventPrompt(prepared,candidates,'foreign'),/人物未知/);
  const ambiguous=structuredClone(candidates);ambiguous[0].data.snapshots.characters.push(structuredClone(ambiguous[0].data.snapshots.characters[0]));assert.throws(()=>inventoryEventPrompt(prepared,ambiguous,'a'),/重复/);
});

test('event objects reuse literal source and exact inventory mapping checks and cannot mutate input',()=>{
  const {prepared,candidates}=fixture('安禾按下发送键。安禾等待回复。'),prompt=inventoryEventPrompt(prepared,candidates,'a');
  for(const item of [{name:'私人手机',inventoryName:null,bucket:'carried'},{name:' 发送键',inventoryName:null,bucket:'carried'},{name:'发送键',inventoryName:'外项目通讯器',bucket:'carried'},{name:'发送键',inventoryName:null,bucket:'private_device'},{name:'发送键',inventoryName:null,bucket:'carried',characterId:'b'}]){
    const bad=report(prompt);bad.checks[0].controlledObjects.push(item);assert.throws(()=>parseInventoryEvents(bad,prompt));
  }
  const blank=report(prompt),result=parseInventoryEvents(blank,prompt);assert.deepEqual(result.issues,[]);result.observations.carried.items.push({name:'返回后新增'});assert.deepEqual(blank,report(prompt));assert.deepEqual(candidates[0].data.snapshots.characters[0].possessions,[]);
  candidates[0].data.snapshots.characters[0].possessions=['手电筒'];const mappedPrompt=inventoryEventPrompt(prepared,candidates,'a'),invented=report(mappedPrompt);add(invented,'s1','私人手机','carried','手电筒');
  assert.throws(()=>parseInventoryEvents(invented,mappedPrompt),/逐字|原名|正文/,'a known mapping cannot make an unnamed device literal');
});
