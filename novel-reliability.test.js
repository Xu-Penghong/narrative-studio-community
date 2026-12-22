const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const novel = require('./novel-domain');
const repo = require('./project-repository');
const {parseReview} = require('./novel-review');
const directory = fs.mkdtempSync(path.join(os.tmpdir(),'novel-reliability-'));
repo.setDirectory(directory);
const world = {era:'技术启用十二年，母亲七年前去世',geography:'海边',tone:'克制',conflict:'记忆与防洪',rules:[{id:'r',rule:'记忆不可恢复',explanation:'延潮24小时的代价'}],factions:[]};
const person = {name:'林栖',role:'记账员',appearance:'工装',voice:'短句',personality:'谨慎',values:'公平',desires:'查账',fears:'忘记母亲',blindSpot:'依赖数据',nonNegotiable:'不隐瞒',sacrifice:'职位',startBelief:'数据可靠',endBelief:'承担代价',secret:'曾签字',backstory:'母亲七年前去世',arc:'承认责任',relationships:[]};
function fixture(){const s=repo.createProject('自动纠错','技术十二年前启用，母亲七年前去世，记忆不可恢复。');return repo.withProject(s.project.id,()=>{const state=repo.readState();state.assets=[{id:'w',type:'world',fields:{era:world.era},data:world,revision:1},{id:'c',type:'character',fields:{name:'林栖'},data:person,revision:1}];repo.writeState(state);return s.project.id;});}
const parse=(step,raw,extra={})=>novel.worker({action:'parse',step,raw,characterIds:['c'],characters:[{assetId:'c',name:'林栖'}],...extra});

test('bare documents are wrapped losslessly, but malformed, duplicate and mixed JSON are rejected',async()=>{
  const result=await parse('character','```json\n'+JSON.stringify(person)+'\n```');
  assert.equal(result.candidates[0].data.backstory,person.backstory);
  assert.equal(result.normalizations.length,1);
  await assert.rejects(parse('character','{"name":"a","name":"b"}'),/重复/);
  await assert.rejects(parse('character',JSON.stringify(person).slice(0,-1)),/delimiter/);
  await assert.rejects(parse('character','说明\n'+JSON.stringify(person)),/Expecting/);
  await assert.rejects(parse('character','{"candidates":[],"other":true}'),/候选/);
});

test('only exact unique local character names resolve; unknown or ambiguous names never invent IDs',async()=>{
  const data={...person,relationships:[{characterId:'林栖',description:'同事'}]};
  const result=await parse('character',JSON.stringify(data));
  assert.equal(result.candidates[0].data.relationships[0].characterId,'c');
  await assert.rejects(parse('character',JSON.stringify({...data,relationships:[{characterId:'外人',description:'关系'}]})),/人物引用/);
  await assert.rejects(parse('character',JSON.stringify(data),{characterIds:['c','d'],characters:[{assetId:'c',name:'林栖'},{assetId:'d',name:'林栖'}]}),/不唯一/);
});

test('chapter self relationships are rejected rather than silently dropped',async()=>{
  const data={chapterNumber:1,title:'检查',content:'查账。'.repeat(200),summary:'发现账目差异',scenes:['档案室'],plotBeats:['比对'],snapshots:{world:{setting:'档案室',time:'午后',facts:['发现差异']},chapter:{majorEvents:['查账'],openQuestions:['原因']},characters:[{characterId:'林栖',emotion:'警惕',goal:'查清',relationships:{林栖:'自身'}}]},threads:[]};
  await assert.rejects(parse('chapter',JSON.stringify(data),{chapterNumber:1,settings:{wordsPerChapter:600}}),/自身/);
  data.snapshots.characters[0].relationships={};
  assert.equal((await parse('chapter',JSON.stringify(data),{chapterNumber:1,settings:{wordsPerChapter:600}})).candidates[0].data.snapshots.characters[0].characterId,'c');
});

test('automatic generation corrects malformed JSON and foreign references before any draft is written',async()=>{
  const id=fixture();let count=0;const prompts=[];
  const complete=async prompt=>{prompts.push(prompt.user);count++;if(count===1)return '{broken';if(count===2)return JSON.stringify({...person,relationships:[{characterId:'foreign',description:'bad'}]});return JSON.stringify(person);};
  complete.review=async()=>'{"issues":[]}';
  await repo.withProject(id,async()=>{const result=await novel.generate({step:'character'},complete);assert.equal(result.drafts[0].generation.attempts,3);assert.equal(result.drafts[0].generation.modelCalls,4);assert.equal(result.drafts[0].review.consistency.status,'passed');assert.equal(repo.readState().assets.length,2);assert.equal(repo.readState().drafts.character.length,1);});
  assert.match(prompts[1],/自动校验未通过/);assert.match(prompts[2],/人物引用/);
});

test('evidence-backed timeline conflict triggers regeneration and cannot be saved as a passing draft',async()=>{
  const id=fixture();let count=0;
  const complete=async()=>JSON.stringify({...person,backstory:++count===1?'母亲六年前去世':'母亲七年前去世'});
  complete.review=async()=>count===1?JSON.stringify({issues:[{candidateIndex:0,type:'timeline',evidence:'母亲六年前去世',canonEvidence:'母亲七年前去世',message:'死亡年份与已确认资料冲突'}]}):'{"issues":[]}';
  await repo.withProject(id,async()=>{const result=await novel.generate({step:'character'},complete);assert.equal(result.drafts[0].data.backstory,'母亲七年前去世');assert.equal(result.drafts[0].generation.attempts,2);assert.match(result.drafts[0].generation.repairs[0].error,/死亡年份/);});
});

test('retry exhaustion and unavailable review fail closed without replacing an existing draft',async()=>{
  const id=fixture();await repo.withProject(id,async()=>{const s=repo.readState();s.drafts.character=[{id:'old'}];repo.writeState(s);let calls=0;await assert.rejects(novel.generate({step:'character'},async()=>{calls++;return '{bad';}),/3轮/);assert.equal(calls,3);assert.equal(repo.readState().drafts.character[0].id,'old');
    const complete=async()=>JSON.stringify(person);complete.review=async()=>'{invalid-review';await assert.rejects(novel.generate({step:'character'},complete),/审阅/);assert.equal(repo.readState().drafts.character[0].id,'old');});
});

test('invented audit evidence is rejected, and source changes during audit cannot save stale output',async()=>{
  assert.throws(()=>parseReview(JSON.stringify({issues:[{candidateIndex:0,type:'rule',evidence:'并不存在',canonEvidence:'不可恢复',message:'编造'}]}),{user:'不可恢复'},[{data:person}]),/证据/);
  const id=fixture();const complete=async()=>JSON.stringify(person);complete.review=async()=>{const s=repo.readState();s.project.idea+='已变更';repo.writeState(s);return '{"issues":[]}';};await repo.withProject(id,async()=>{await assert.rejects(novel.generate({step:'character'},complete),/资料已修改/);assert.equal(repo.readState().drafts.character,undefined);});
});

test.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
