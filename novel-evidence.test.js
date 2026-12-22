const {test}=require('node:test');
const assert=require('node:assert/strict');
const novel=require('./novel-domain');
const {evidenceUnits}=require('./novel-evidence');
const content='安禾把蓝色封签交给调查员，并取得交接回执。原始记录证明封签来自一号库。'.repeat(25);
const previous={id:'seal',description:'蓝色封签的来源',status:'open',plantedChapter:1,resolvedChapter:null,developments:[{chapterNumber:1,evidence:'首章留下封签'}]};
function delta(){return {chapterNumber:2,title:'交接',summary:'移交封签，保留钥匙并取得回执',scenes:['档案室'],plotBeats:['核对来源'],snapshots:{world:{setting:'档案室',time:'第二天',facts:['封签被移交']},chapter:{majorEvents:['交接'],openQuestions:[]},characters:[{characterId:'c',emotion:'谨慎',goal:'调查',knownFacts:['封签来自一号库'],relationships:{},inventoryDecisions:[{itemId:'c:1',custody:'transferred',evidenceId:'s1'},{itemId:'c:2',custody:'kept',evidenceId:null}],newPossessions:[{name:'交接回执',evidenceId:'s1'}]}]},threadUpdates:[{id:'seal',resolutionDecision:'resolve_from_evidence',evidenceIds:['s2'],resolutionEvidenceId:'s2'}],newThreads:[]};}
const parse=(data,extra={})=>novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'增量',data}]}),prose:content,evidenceUnits:evidenceUnits(content),previousSnapshots:{characters:[{characterId:'c',possessions:['蓝色封签','钥匙']}]},previousThreads:[previous],chapterNumber:2,settings:{wordsPerChapter:600},characterIds:['c'],characters:[{assetId:'c',name:'安禾'}],...extra});
test('evidence selections preserve immutable history and compute inventory from explicit model decisions',async()=>{
  const d=(await parse(delta())).candidates[0].data;
  assert.equal(d.content,content);assert.deepEqual(d.snapshots.characters[0].possessions,['钥匙','交接回执']);
  assert.equal(d.snapshots.characters[0].custodyChanges[0].custody,'transferred');
  assert.equal(d.threads[0].description,previous.description);assert.deepEqual(d.threads[0].developments[0],previous.developments[0]);
  assert.equal(d.threads[0].resolvedChapter,2);assert.equal(d.threads[0].resolutionEvidence,'原始记录证明封签来自一号库。');assert.equal(previous.status,'open');
});
test('unknown evidence and attempts to rewrite thread history fail instead of inventing a quote',async()=>{
  const d=delta();d.threadUpdates[0].evidenceIds=['invented'];await assert.rejects(parse(d),/证据编号不属于本章/);
  d.threadUpdates[0]={id:'seal',resolutionDecision:'leave_open',evidenceIds:[],resolutionEvidenceId:null,description:'换一个谜题'};await assert.rejects(parse(d),/不允许重写描述或历史/);
});
test('every prior item requires a unique decision and outgoing items require body evidence',async()=>{
  const d=delta();d.snapshots.characters[0].inventoryDecisions.pop();await assert.rejects(parse(d),/全部前章持有物/);
  const d2=delta();d2.snapshots.characters[0].inventoryDecisions[0].evidenceId=null;await assert.rejects(parse(d2),/必须选择本章证据/);
});
test('new threads get noncolliding IDs and current dates with exact selected evidence',async()=>{
  const d=delta();d.newThreads=[{description:'交接回执的缺口',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null}];const t=(await parse(d)).candidates[0].data.threads[1];assert.equal(t.id,'thread-2-1');assert.equal(t.plantedChapter,2);assert.ok(content.includes(t.developments[0].evidence));
});
test('the existing unique local-name normalization still resolves the correct inventory owner',async()=>{
  const d=delta();d.snapshots.characters[0].characterId='安禾';const r=await parse(d);assert.equal(r.candidates[0].data.snapshots.characters[0].characterId,'c');assert.deepEqual(r.candidates[0].data.snapshots.characters[0].possessions,['钥匙','交接回执']);assert.equal(r.normalizations.length,1);
});
test('a payoff selects its own evidence instead of inheriting the last development quote',async()=>{
  const d=delta();d.threadUpdates[0].evidenceIds=['s2','s1'];const t=(await parse(d)).candidates[0].data.threads[0];assert.equal(t.resolutionEvidence,'原始记录证明封签来自一号库。');assert.notEqual(t.resolutionEvidence,t.developments.at(-1).evidence);
  d.threadUpdates[0].resolutionEvidenceId=null;await assert.rejects(parse(d),/证据编号不属于本章/);
});
test('quote-only punctuation is not offered as evidence and closing quotes stay with their sentence',()=>{
  const text='“甲。”\n”\n……。\n“乙。”';const units=evidenceUnits(text);assert.deepEqual(units.map(u=>u.text),['“甲。”','“乙。”']);assert.ok(units.every(u=>text.includes(u.text)));
});

test('paragraph evidence preserves the exact contiguous causal context through compilation',async()=>{
  const paragraph='她因为接受不可逆的代价，决定如实说明过失。她亲笔签署陈述并交给调查员。';
  const prose=paragraph+'\n\n'+content,units=evidenceUnits(prose),proof=units.find(u=>u.text===paragraph);
  assert.ok(proof.id.startsWith('p'));assert.ok(units.every(u=>prose.includes(u.text)));
  const d=delta();d.snapshots.characters[0].inventoryDecisions[0].custody='kept';d.snapshots.characters[0].inventoryDecisions[0].evidenceId=null;d.threadUpdates[0].evidenceIds=[proof.id];d.threadUpdates[0].resolutionEvidenceId=proof.id;
  const result=await parse(d,{prose,evidenceUnits:units});assert.equal(result.candidates[0].data.threads[0].resolutionEvidence,paragraph);
});
test('resolved source history cannot receive a different payoff during later delta extraction',async()=>{
  const old={...previous,status:'resolved',resolvedChapter:1,resolutionEvidence:'首章来源已确定'};const d=delta();d.threadUpdates[0].resolutionDecision='keep_resolved';await assert.rejects(parse(d,{previousThreads:[old]}),/不重新选择回收证据/);d.threadUpdates[0].resolutionEvidenceId=null;assert.equal((await parse(d,{previousThreads:[old]})).candidates[0].data.threads[0].resolutionEvidence,old.resolutionEvidence);
});
test('showing a document cannot serve as completed transfer evidence',async()=>{
  const shown='安禾展开蓝色封签供调查员查看。'.repeat(45);await assert.rejects(parse(delta(),{prose:shown,evidenceUnits:evidenceUnits(shown)}),/展示、展开或摊开不等于物品已移交/);
});

test('locking an item in a cabinet does not prove custody transfer while an explicit archival handoff does',async()=>{
  const locked='安禾把蓝色封签锁入档案柜，钥匙仍在自己手里。原始记录证明封签来自一号库。'.repeat(25);
  await assert.rejects(parse(delta(),{prose:locked,evidenceUnits:evidenceUnits(locked)}),/归档本身不证明已移交/);
  const kept=delta();kept.snapshots.characters[0].inventoryDecisions[0].custody='kept';kept.snapshots.characters[0].newPossessions=[];
  assert.ok((await parse(kept,{prose:locked,evidenceUnits:evidenceUnits(locked)})).candidates[0].data.snapshots.characters[0].possessions.includes('蓝色封签'));
  const handed='安禾将蓝色封签转交档案员归档，拿到了交接回执。原始记录证明封签来自一号库。'.repeat(25);
  assert.equal((await parse(delta(),{prose:handed,evidenceUnits:evidenceUnits(handed)})).candidates[0].data.snapshots.characters[0].custodyChanges[0].custody,'transferred');
});
test('a final chapter must explicitly assess each prior thread without forcing an answer',async()=>{
  const d=delta();d.threadUpdates=[];const extra={settings:{totalChapters:2,wordsPerChapter:600}};
  await assert.rejects(parse(d,extra),/末章必须逐项判断/);
  d.threadUpdates=[{id:'seal',resolutionDecision:'leave_open',evidenceIds:[],resolutionEvidenceId:null}];
  const t=(await parse(d,extra)).candidates[0].data.threads[0];assert.equal(t.status,'open');assert.deepEqual(t.developments,previous.developments);
});

test('putting an item into a work folder or evidence bag is preparation, while handing it to a recipient is transfer',async()=>{
  for(const action of ['她合上封签，将其收进工作夹深处。','她把封签装入证物袋。']){
    const prose=(action+'原始记录证明封签来自一号库。').repeat(30);
    await assert.rejects(parse(delta(),{prose,evidenceUnits:evidenceUnits(prose)}),/本身不证明已移交/);
  }
  const prose='调查员接过封签，将其放入工作夹深处。原始记录证明封签来自一号库。'.repeat(30);
  assert.equal((await parse(delta(),{prose,evidenceUnits:evidenceUnits(prose)})).candidates[0].data.snapshots.characters[0].custodyChanges[0].custody,'transferred');
});

test('final extraction may omit already resolved threads while preserving their proof and requiring open ones',async()=>{
  const closed={...previous,status:'resolved',resolvedChapter:1,resolutionEvidence:'首章来源已确定'};
  const d=delta();d.threadUpdates=[];const r=await parse(d,{previousThreads:[closed],settings:{totalChapters:2,wordsPerChapter:600}});
  assert.deepEqual(r.candidates[0].data.threads[0],closed);
  await assert.rejects(parse(d,{previousThreads:[previous],settings:{totalChapters:2,wordsPerChapter:600}}),/全部未解伏笔/);
});

test('thread resolution uses explicit actions and rejects booleans or an unearned keep-resolved shortcut',async()=>{
  const d=delta();d.threadUpdates[0].resolutionDecision=true;await assert.rejects(parse(d),/resolutionDecision必须选择/);
  d.threadUpdates[0].resolutionDecision='keep_resolved';await assert.rejects(parse(d),/未解伏笔不能用keep_resolved/);
  const old={...previous,status:'resolved',resolvedChapter:1,resolutionEvidence:'首章来源已确定'};
  d.threadUpdates[0].resolutionDecision='leave_open';d.threadUpdates[0].resolutionEvidenceId=null;
  await assert.rejects(parse(d,{previousThreads:[old]}),/已回收伏笔必须使用keep_resolved/);
});

test('separate model deltas are compiled together without accepting competing or foreign thread decisions',async()=>{
  const d=delta(),updates=d.threadUpdates;delete d.threadUpdates;
  const result=(await parse(d,{threadUpdatesOverride:updates})).candidates[0].data;
  assert.equal(result.threads[0].status,'resolved');assert.equal(result.threads[0].resolutionEvidence,'原始记录证明封签来自一号库。');assert.ok(!('threadUpdates'in d));
  await assert.rejects(parse(delta(),{threadUpdatesOverride:updates}),/核心状态不得返回threadUpdates/);
  await assert.rejects(parse(d,{threadUpdatesOverride:[{id:'foreign-project',resolutionDecision:'leave_open',evidenceIds:[],resolutionEvidenceId:null}]}),/伏笔编号未知/);
});
