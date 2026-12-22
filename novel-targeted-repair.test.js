const {test}=require('node:test'),assert=require('node:assert/strict');
const {repairValues}=require('./novel-repair');
const data={chapterNumber:1,content:'陆青没有进入现场；安禾已经到达。',summary:'两人分别行动',snapshots:{characters:[{characterId:'a',knownFacts:['已进入现场']},{characterId:'b',knownFacts:['已进入现场']}]}};
const prepared={context:{characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}]}};
test('identical words in two people states are repaired only at the grounded owner path',async()=>{
  const candidates=[{data:structuredClone(data)}];let calls=0;
  const complete=async prompt=>{calls++;assert.deepEqual(Object.keys(prompt.schema.schema.properties.replacements.properties),['snapshots.characters.1.knownFacts.0']);assert.match(prompt.user,/陆青/);return JSON.stringify({replacements:{'snapshots.characters.1.knownFacts.0':'没有进入现场'}});};
  const fixed=await repairValues(candidates,'state',[{evidence:'已进入现场',evidencePath:'source.snapshots.characters.1.knownFacts.0',message:'出发不等于到达'}],prepared,complete,{modelCalls:0,repairs:[]},()=>{});
  assert.equal(calls,1);assert.equal(fixed[0].data.snapshots.characters[0].knownFacts[0],'已进入现场');assert.equal(fixed[0].data.snapshots.characters[1].knownFacts[0],'没有进入现场');assert.equal(fixed[0].data.content,data.content);assert.deepEqual(candidates[0].data,data);
});
test('an ambiguous quote cannot silently choose or modify both people',async()=>{
  let calls=0;await assert.rejects(repairValues([{data:structuredClone(data)}],'state',[{evidence:'已进入现场',message:'需核对人物'}],prepared,async()=>{calls++;return '{}';},{modelCalls:0,repairs:[]},()=>{}),/不属于可局部修复/);assert.equal(calls,0);
});
