const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const novel = require('./novel-domain');
const repo = require('./project-repository');
const {parseReview,reviewPrompt} = require('./novel-review');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'novel-continuity-'));
repo.setDirectory(dir);
const evidence='安禾把蓝色封签锁进柜子。';
const thread={id:'seal',description:'蓝色封签的来源',status:'open',plantedChapter:1,resolvedChapter:null};
function data(n=2){return {chapterNumber:n,title:'续章',content:evidence.repeat(60),summary:'安禾保存封签，尚未查明来源',scenes:['档案室'],plotBeats:['保管'],snapshots:{world:{setting:'档案室',time:'第二天',facts:['封签锁在柜里']},chapter:{majorEvents:['保存封签'],openQuestions:['来源']},characters:[{characterId:'c',emotion:'警惕',goal:'查明来源',relationships:{},knownFacts:['封签在柜内'],possessions:['柜子钥匙']}]},threads:[structuredClone(thread)]};}
const parse=(d,old=[thread])=>novel.worker({action:'parse',step:'chapter',raw:JSON.stringify([{label:'模型草稿',data:d}]),chapterNumber:d.chapterNumber,settings:{totalChapters:4,wordsPerChapter:600},characterIds:['c'],previousThreads:old});
function state(){return {project:{name:'测试',idea:'调查封签'},novelSettings:{totalChapters:4,wordsPerChapter:600},assets:[{id:'w',type:'world',fields:{era:'未来'},data:{era:'未来'}},{id:'c',type:'character',fields:{name:'安禾'},data:{name:'安禾'}},{id:'o',type:'outline',fields:{title:'封签',summary:'未来秘密不应泄露'},data:{title:'封签',summary:'未来秘密不应泄露',arcs:[{units:[{chapters:[1,2,3,4].map(n=>({number:n,title:n===4?'终章机密':'计划'+n,goal:'调查',characterIds:['c'],wordTarget:600,plotPoints:[n===4?'未来凶手是天外来客':'推进']}))}]}]}},...[1,2,4].map(n=>({id:'ch'+n,type:'chapter',revision:1,fields:{title:'章'+n,content:n===1?'首章陈素的封签编号A-731':n===4?'未来正文机密':'第二章封签仍在柜里'},data:{...data(n),summary:'摘要'+n}}))]};}

test('chapter context preserves every prior body and state but excludes future chapters and outline spoilers',async()=>{
  const result=await novel.worker({action:'prepare',step:'chapter',state:state(),chapterNumber:3});
  assert.equal(result.context.confirmedChapters.length,2);
  assert.equal(result.context.confirmedChapters[0].content,'首章陈素的封签编号A-731');
  assert.equal(result.context.confirmedChapters[1].snapshots.characters[0].possessions[0],'柜子钥匙');
  assert.equal(result.context.chapterPlan.number,3);
  assert.doesNotMatch(result.prompt.user,/终章机密|未来正文机密|未来凶手是天外来客|未来秘密不应泄露/);
  assert.match(result.prompt.user,/优先于大纲计划/);
  const schemaText=result.prompt.user.split('创作者灵感与已确认资料')[0];
  assert.match(schemaText,/"id": "seal"/);
  assert.match(schemaText,/"plantedChapter": 1/);
  assert.match(schemaText,/"developments": \[\]/);
  assert.doesNotMatch(schemaText,/"id": "thread-1"/);
});

test('thread identity cannot be reused for a different mystery or retconned into an earlier chapter',async()=>{
  const changed=data();changed.threads[0].description='另一人的失踪';
  await assert.rejects(parse(changed),/描述不能改写/);
  const added=data();added.threads.push({...thread,id:'invented-old'});
  await assert.rejects(parse(added),/新增伏笔只能埋设在本章/);
  const backdated=data();Object.assign(backdated.threads[0],{status:'resolved',resolvedChapter:1,resolutionEvidence:evidence});
  await assert.rejects(parse(backdated),/不能倒填/);
});

test('a payoff requires an exact current-body quote and prior payoff history cannot change',async()=>{
  const d=data();Object.assign(d.threads[0],{status:'resolved',resolvedChapter:2,resolutionEvidence:'并未发生的回收'});
  await assert.rejects(parse(d),/回收证据/);
  d.threads[0].resolutionEvidence=evidence;
  assert.equal((await parse(d)).candidates[0].data.threads[0].resolvedChapter,2);
  const old=structuredClone(d.threads[0]);const next=data(3);next.threads=[{...old,resolutionEvidence:'改写旧证据'}];
  await assert.rejects(parse(next,[old]),/证据不能改写/);
  next.threads[0]={...old,status:'open',resolvedChapter:null};
  await assert.rejects(parse(next,[old]),/不能重新开放/);
});

test('thread development is append-only and new entries must be witnessed in this chapter',async()=>{
  const prior={...thread,developments:[{chapterNumber:1,evidence:'旧事实'}]};
  const d=data();d.threads[0]={...prior,developments:[...structuredClone(prior.developments),{chapterNumber:2,evidence}]};
  assert.equal((await parse(d,[prior])).candidates[0].data.threads[0].developments.length,2);
  d.threads[0].developments[0].evidence='偷偷改写旧事实';
  await assert.rejects(parse(d,[prior]),/不能改写或丢失/);
  d.threads[0].developments=[...prior.developments,{chapterNumber:1,evidence}];
  await assert.rejects(parse(d,[prior]),/只能记录本章/);
});

test('audit evidence can cite decoded quoted or multiline prior facts',()=>{
  const prior='陈素说：“保留封签”。\n编号为“A-731”。';
  const report={issues:[{candidateIndex:0,type:'continuity',evidence:'编号改为B-7',canonEvidence:prior,message:'前章编号不能无事件依据改写'}]};
  assert.equal(parseReview(JSON.stringify(report),{user:JSON.stringify({context:{confirmedChapters:[{content:prior}]}})},[{data:{content:'编号改为B-7'}}]).length,1);
});

test('a continuity structural failure is automatically corrected without editing prior chapters',async()=>{
  const p=repo.createProject('续写测试','调查封签');let calls=0;
  await repo.withProject(p.project.id,async()=>{const s=repo.readState();s.novelSettings=state().novelSettings;s.assets=state().assets.filter(a=>a.id!=='ch2'&&a.id!=='ch4');repo.writeState(s);const before=JSON.stringify(s.assets.find(a=>a.id==='ch1'));const complete=async prompt=>{assert.match(prompt.user,/首章陈素的封签编号A-731/);const d=data();if(++calls===1)d.threads[0].description='换成另一个问题';return JSON.stringify(d);};complete.review=async()=>'{"issues":[]}';const result=await novel.generate({step:'chapter'},complete);assert.equal(result.drafts[0].generation.attempts,2);assert.equal(result.drafts[0].data.threads[0].description,thread.description);assert.equal(JSON.stringify(repo.readState().assets.find(a=>a.id==='ch1')),before);});
});
test('an uncertain cause promoted to a state fact triggers complete automatic regeneration',async()=>{
  const project=repo.createProject('推断与事实','调查事故，不提前定责');
  await repo.withProject(project.project.id,async()=>{
    const s=repo.readState();s.novelSettings=state().novelSettings;s.assets=state().assets.filter(a=>a.id!=='ch2'&&a.id!=='ch4');repo.writeState(s);let round=0;
    const complete=async()=>{const d=data();d.content+='她怀疑签字可能导致事故。';d.summary=++round===1?'签字已被证实导致事故。':'她怀疑签字可能导致事故，尚未查明。';return JSON.stringify(d);};
    complete.review=async prompt=>{assert.match(prompt.user,/逐句检查summary/);return round===1?JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:'签字已被证实导致事故。',canonEvidence:'她怀疑签字可能导致事故。',message:'推断不能升级为已证实因果'}]}):'{"issues":[]}';};
    const result=await novel.generate({step:'chapter'},complete);assert.equal(result.drafts[0].generation.attempts,2);assert.match(result.drafts[0].data.summary,/尚未查明/);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,1);
  });
});

test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
