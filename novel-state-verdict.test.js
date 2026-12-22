const {test}=require('node:test'),assert=require('node:assert/strict');
const {stateVerdictPrompt,parseStateVerdicts,stateVerdictVerificationPrompt,parseStateVerdictVerification}=require('./novel-state-verdict');
function fixture(){
  const context={characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[{characterId:'a',knownFacts:['旧档尚未核实'],possessions:[]},{characterId:'b',knownFacts:[],possessions:[]}]},threads:[{id:'old-thread',description:'旧问题'}]};
  const data={content:'陆青从工具包拿出钥匙。随后安禾接过钥匙，锁入自己的抽屉。陆青把手电筒扣回腰带。',summary:'安禾接收钥匙',scenes:['值班大厅'],plotBeats:['交接钥匙'],snapshots:{world:{facts:['完成钥匙交接']},chapter:{majorEvents:['安禾收下钥匙']},characters:[{characterId:'a',emotion:'谨慎',goal:'继续调查',knownFacts:['旧档尚未核实'],possessions:[]},{characterId:'b',emotion:'专注',goal:'检修',knownFacts:[],possessions:['钥匙']}]},threads:[{id:'old-thread',description:'旧问题',status:'open'},{id:'new-thread',description:'档案擦痕是否由人造成？',status:'open'}]};
  return {prepared:{context},candidates:[{data}]};
}
const supported=prompt=>({decisions:prompt.claims.map(c=>({claimId:c.id,decision:'supported',evidenceId:c.selectedEvidenceIds?.[0]||prompt.units[0].id,reason:'固定正文支持该项'}))});
test('every factual field and each complete inventory, including empty inventories, receive a claim with owner and path',()=>{
  const {prepared,candidates}=fixture(),prompt=stateVerdictPrompt(prepared,candidates),paths=prompt.claims.map(c=>c.path);
  for(const path of ['source.summary','source.scenes.0','source.plotBeats.0','source.snapshots.world.facts.0','source.snapshots.chapter.majorEvents.0','source.snapshots.characters.0.knownFacts.0','source.snapshots.characters.0.possessions','source.snapshots.characters.1.possessions','source.threads.1.description'])assert.ok(paths.includes(path),path);
  assert.ok(paths.every(p=>!p.includes('emotion')&&!p.includes('goal')));assert.ok(!paths.includes('source.threads.0.description'));
  const empty=prompt.claims.find(c=>c.path==='source.snapshots.characters.0.possessions');assert.deepEqual(empty.value,[]);assert.equal(empty.characterId,'a');assert.equal(empty.name,'安禾');
  assert.equal(prompt.schema.schema.properties.decisions.minItems,prompt.claims.length);assert.equal(prompt.schema.schema.properties.decisions.maxItems,prompt.claims.length);
});
test('explicit model verdicts on final custody compile exact empty or full field values and actual later transfer evidence',()=>{
  const {prepared,candidates}=fixture(),before=structuredClone(candidates),prompt=stateVerdictPrompt(prepared,candidates),report=supported(prompt),transfer=prompt.units.find(u=>u.text==='随后安禾接过钥匙，锁入自己的抽屉。');
  for(const claim of prompt.claims.filter(c=>c.kind==='inventory'))Object.assign(report.decisions.find(d=>d.claimId===claim.id),{decision:'contradicts_prose',evidenceId:transfer.id,reason:claim.characterId==='a'?'章末空清单漏掉后来接收并保管的物品':'初始拿出钥匙不能证明后续交出后仍由本人保管'});
  const result=parseStateVerdicts(report,prompt);assert.equal(result.issues.length,2);assert.equal(result.issues[0].evidence,'[]');assert.equal(result.issues[1].evidence,'["钥匙"]');
  assert.ok(result.issues.every(i=>i.canonEvidence===transfer.text));assert.equal(result.issues[0].evidencePath,'source.snapshots.characters.0.possessions');assert.deepEqual(candidates,before);
  assert.match(prompt.user,/最后一次相关交接/);assert.match(prompt.user,/空数组\[\]也必须核对/);assert.match(prompt.user,/手电、对讲机、钥匙/);
});
test('missing carried tools can be reported against an empty inventory without the compiler inventing replacement data',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.snapshots.characters[1].possessions=[];
  const prompt=stateVerdictPrompt(prepared,candidates),report=supported(prompt),claim=prompt.claims.find(c=>c.characterId==='b'&&c.kind==='inventory'),unit=prompt.units.find(u=>u.text==='陆青把手电筒扣回腰带。');
  Object.assign(report.decisions.find(d=>d.claimId===claim.id),{decision:'contradicts_prose',evidenceId:unit.id,reason:'完整空清单漏掉正文明确仍随身携带的工具'});
  const issue=parseStateVerdicts(report,prompt).issues[0];assert.equal(issue.evidence,'[]');assert.equal(issue.canonEvidence,unit.text);assert.deepEqual(candidates[0].data.snapshots.characters[1].possessions,[]);
});
test('prior_unchanged requires exact same-person facts or full inventory and is never a fabricated conflict quote',()=>{
  const {prepared,candidates}=fixture(),prompt=stateVerdictPrompt(prepared,candidates),report=supported(prompt);
  const fact=prompt.claims.find(c=>c.kind==='known_fact'),empty=prompt.claims.find(c=>c.characterId==='a'&&c.kind==='inventory'),changed=prompt.claims.find(c=>c.characterId==='b'&&c.kind==='inventory');
  assert.equal(fact.priorUnchangedEligible,true);assert.equal(empty.priorUnchangedEligible,true);assert.equal(changed.priorUnchangedEligible,false);
  for(const c of [fact,empty])report.decisions.find(d=>d.claimId===c.id).evidenceId='prior_unchanged';assert.deepEqual(parseStateVerdicts(report,prompt).issues,[]);
  const bad=structuredClone(report);bad.decisions.find(d=>d.claimId===changed.id).evidenceId='prior_unchanged';assert.throws(()=>parseStateVerdicts(bad,prompt),/同一人物前章/);
  const contradictory=structuredClone(report);contradictory.decisions.find(d=>d.claimId===fact.id).decision='not_established';assert.throws(()=>parseStateVerdicts(contradictory,prompt),/prior_unchanged/);
  const forged=structuredClone(prompt);forged.claims.find(c=>c.id===changed.id).priorUnchangedEligible=true;assert.throws(()=>parseStateVerdicts(bad,forged),/同一人物前章/,'eligibility is recomputed rather than trusting the exposed hint');
});
test('unknown, duplicated, omitted or unsupported evidence decisions reject the entire report',()=>{
  const {prepared,candidates}=fixture(),prompt=stateVerdictPrompt(prepared,candidates),valid=supported(prompt);
  for(const mutate of [r=>r.decisions.pop(),r=>r.decisions[0].claimId='unknown',r=>r.decisions[1].claimId=r.decisions[0].claimId,r=>r.decisions[0].evidenceId='fabricated',r=>r.decisions[0].reason='x'.repeat(161),r=>r.decisions[0].decision='maybe']){
    const bad=structuredClone(valid);mutate(bad);assert.throws(()=>parseStateVerdicts(bad,prompt));
  }
});
test('open clue premises do not require solved questions, and claims stay bound if caller buffers mutate later',()=>{
  const {prepared,candidates}=fixture(),prompt=stateVerdictPrompt(prepared,candidates),clue=prompt.claims.find(c=>c.kind==='new_thread_premise');
  assert.equal(clue.status,'open');assert.match(prompt.user,/不要求open问题已有答案/);
  assert.deepEqual(parseStateVerdicts(supported(prompt),prompt).issues,[]);
  candidates[0].data.snapshots.characters[0].possessions.push('后来修改');assert.deepEqual(prompt.claims.find(c=>c.path==='source.snapshots.characters.0.possessions').value,[]);
  const missing=fixture();delete missing.candidates[0].data.snapshots.characters[0].possessions;assert.throws(()=>stateVerdictPrompt(missing.prepared,missing.candidates),/完整持有物数组/);
});

function custodyFixture(quote='陆青把笔悬在记录本上，等待答复。'){
  const f=fixture(),d=f.candidates[0].data;d.content='安禾从柜里取出电台并放入自己的抽屉。陆青把笔悬在记录本上，等待答复。陆青说：“听到了。”';
  d.threads=[];d.summary='安禾保管电台，陆青等待答复';d.snapshots.characters[0].knownFacts=[];d.snapshots.characters[0].possessions=['电台'];
  d.snapshots.characters[0].custodyChanges=[{item:'电台',custody:'acquired',evidence:quote}];d.snapshots.characters[1].possessions=[];
  return f;
}

test('custody evidence is a separate owner-item-action claim even when the item fact is otherwise true',()=>{
  const {prepared,candidates}=custodyFixture(),before=structuredClone(candidates),prompt=stateVerdictPrompt(prepared,candidates),claim=prompt.claims.find(c=>c.kind==='custody_evidence');
  assert.equal(claim.characterId,'a');assert.equal(claim.name,'安禾');assert.equal(claim.item,'电台');assert.equal(claim.custody,'acquired');
  assert.equal(claim.selectedEvidence,'陆青把笔悬在记录本上，等待答复。');assert.equal(claim.path,'source.snapshots.characters.0.custodyChanges.0.evidence');
  const report=supported(prompt),d=report.decisions.find(d=>d.claimId===claim.id);Object.assign(d,{decision:'not_established',reason:'这份引文仅写另一人物操作笔，不支持指定人物取得电台'});
  const result=parseStateVerdicts(report,prompt);assert.equal(result.issues.length,1);assert.equal(result.issues[0].claimKind,'custody_evidence');assert.equal(result.issues[0].evidence,claim.selectedEvidence);assert.equal(result.issues[0].evidencePath,claim.path);assert.deepEqual(candidates,before);
});

test('a correct quote elsewhere cannot silently replace the saved bad custody quote in a supported verdict',()=>{
  const {prepared,candidates}=custodyFixture(),prompt=stateVerdictPrompt(prepared,candidates),claim=prompt.claims.find(c=>c.kind==='custody_evidence'),report=supported(prompt);
  report.decisions.find(d=>d.claimId===claim.id).evidenceId=prompt.units.find(u=>u.text==='安禾从柜里取出电台并放入自己的抽屉。').id;
  assert.throws(()=>parseStateVerdicts(report,prompt),/原选凭据/);assert.equal(candidates[0].data.snapshots.characters[0].custodyChanges[0].evidence,claim.selectedEvidence);
  const valid=custodyFixture('安禾从柜里取出电台并放入自己的抽屉。'),validPrompt=stateVerdictPrompt(valid.prepared,valid.candidates);
  assert.deepEqual(parseStateVerdicts(supported(validPrompt),validPrompt).issues,[]);
});

test('saved exact substrings receive their own real unit, while a quote absent from prose cannot be supported',()=>{
  const f=custodyFixture('从柜里取出电台'),prompt=stateVerdictPrompt(f.prepared,f.candidates),claim=prompt.claims.find(c=>c.kind==='custody_evidence');
  assert.ok(claim.selectedEvidenceIds.some(id=>id.startsWith('custody_quote_')));assert.deepEqual(parseStateVerdicts(supported(prompt),prompt).issues,[]);
  const missing=custodyFixture('陆青交给安禾一部电台。'),missingPrompt=stateVerdictPrompt(missing.prepared,missing.candidates),missingClaim=missingPrompt.claims.find(c=>c.kind==='custody_evidence');
  assert.deepEqual(missingClaim.selectedEvidenceIds,[]);assert.throws(()=>parseStateVerdicts(supported(missingPrompt),missingPrompt),/原选凭据/);
  const report=supported(missingPrompt);Object.assign(report.decisions.find(d=>d.claimId===missingClaim.id),{decision:'not_established',reason:'已保存引文未出现在固定正文，不能证明取得动作'});
  const issue=parseStateVerdicts(report,missingPrompt).issues[0];assert.equal(issue.evidence,missingClaim.selectedEvidence);assert.ok(missingPrompt.content.includes(issue.canonEvidence));
});

test('individual inventory items can be rejected for unsupported physical existence despite an otherwise approved whole list',()=>{
  const f=fixture(),d=f.candidates[0].data;d.content='安禾说：“请回复。”陆青说：“听到了。”';d.threads=[];d.snapshots.characters[0].possessions=['电台'];d.snapshots.characters[1].possessions=[];
  const prompt=stateVerdictPrompt(f.prepared,f.candidates),claim=prompt.claims.find(c=>c.kind==='inventory_item'&&c.characterId==='a'),report=supported(prompt);
  Object.assign(report.decisions.find(d=>d.claimId===claim.id),{decision:'not_established',reason:'通讯台词不能证明具体装置存在及归指定人物控制'});
  const issue=parseStateVerdicts(report,prompt).issues[0];assert.equal(issue.claimKind,'inventory_item');assert.equal(issue.evidence,'电台');assert.equal(issue.evidencePath,'source.snapshots.characters.0.possessions.0');assert.deepEqual(d.snapshots.characters[0].possessions,['电台']);
  assert.match(prompt.user,/远程确认目的地照明、设备状态或通道可用，不等于人物已经进入/);
});

test('individual prior inventory reuse requires the same owner and item plus an explicit kept decision',()=>{
  const f=fixture(),d=f.candidates[0].data;f.prepared.context.snapshots.characters[0].possessions=['工作证'];d.snapshots.characters[0].possessions=['工作证'];d.snapshots.characters[0].custodyChanges=[{item:'工作证',custody:'kept',evidence:''}];
  const prompt=stateVerdictPrompt(f.prepared,f.candidates),claim=prompt.claims.find(c=>c.kind==='inventory_item'&&c.characterId==='a'),report=supported(prompt);assert.equal(claim.priorUnchangedEligible,true);assert.equal(prompt.claims.filter(c=>c.kind==='custody_evidence').length,0);
  report.decisions.find(d=>d.claimId===claim.id).evidenceId='prior_unchanged';assert.deepEqual(parseStateVerdicts(report,prompt).issues,[]);
  d.snapshots.characters[0].custodyChanges[0].custody='acquired';const acquired=stateVerdictPrompt(f.prepared,f.candidates),acquiredClaim=acquired.claims.find(c=>c.kind==='inventory_item'&&c.characterId==='a'),bad=supported(acquired);assert.equal(acquiredClaim.priorUnchangedEligible,false);
  bad.decisions.find(d=>d.claimId===acquiredClaim.id).evidenceId='prior_unchanged';assert.throws(()=>parseStateVerdicts(bad,acquired),/同一人物前章/);
  d.snapshots.characters[1].possessions=['工作证'];d.snapshots.characters[1].custodyChanges=[{item:'工作证',custody:'kept',evidence:''}];const crossed=stateVerdictPrompt(f.prepared,f.candidates),crossedClaim=crossed.claims.find(c=>c.kind==='inventory_item'&&c.characterId==='b');assert.equal(crossedClaim.priorUnchangedEligible,false);
});

function negativeVerificationFixture(){
  const f=fixture(),data=f.candidates[0].data;
  data.content='安禾接过总钥匙，锁进柜中。安禾拿出交接确认单，放在桌面上。陆青只在确认单上签字。陆青随后接过手电筒，扣回腰带。安禾宣布开始核对日志。';
  data.summary='安禾启动日志核对并保管钥匙与确认单';data.scenes=['值班室'];data.plotBeats=['开始核对日志'];data.threads=[];
  data.snapshots.world.facts=['日志仍待核验'];data.snapshots.chapter.majorEvents=['安禾开始核对日志'];
  data.snapshots.characters[0].knownFacts=['日志仍待核验'];data.snapshots.characters[0].possessions=['总钥匙','交接确认单','手电筒'];data.snapshots.characters[1].possessions=['手电筒'];
  f.prepared.context.snapshots.characters[0].knownFacts=['昨日完成抄表'];f.prepared.context.snapshots.characters[0].possessions=['工作证'];
  const prompt=stateVerdictPrompt(f.prepared,f.candidates),report=supported(prompt);
  const set=(kind,value,evidenceId,reason)=>{
    const claim=prompt.claims.find(c=>c.kind===kind&&(kind==='summary'||c.characterId==='a'&&c.value===value));
    Object.assign(report.decisions.find(d=>d.claimId===claim.id),{decision:'not_established',evidenceId,reason});
  };
  set('summary',null,'s5','核对尚未完成，因此摘要中启动核对没有依据');
  set('inventory_item','总钥匙','s1','柜子未明确属于安禾，钥匙也不在手中，不能算她控制');
  set('inventory_item','交接确认单','s3','陆青签字后未明写交回，故安禾不再持有确认单');
  set('inventory_item','手电筒','s4','后来陆青已接过并随身带走，安禾章末不能仍列此物');
  return {...f,prompt,issues:parseStateVerdicts(report,prompt).issues};
}
test('all negative claim types get independent review, dismissing cabinet/signature/summary false reports while retaining a real final transfer error',()=>{
  const f=negativeVerificationFixture(),before=structuredClone(f.candidates),verification=stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,f.issues);
  assert.equal(f.issues.length,4);assert.equal(f.issues[0].claimKind,'summary');
  const verdicts=[3,0,2,1].map(index=>({index,decision:index===3?'correct_candidate':'dismiss_finding',reason:index===3?'正文已将手电筒移交陆青，安禾清单仍列此物。':'该负面报告把保管责任或已发生行动作了错误解释。'}));
  const result=parseStateVerdictVerification({verdicts},verification);
  assert.deepEqual(result.issues,[f.issues[3]]);assert.equal(result.issues[0].evidence,'手电筒');assert.deepEqual(f.candidates,before);
  assert.match(f.prompt.user,/不以柜子或桌子的产权为前提/);assert.match(f.prompt.user,/不要求正文补写一次交回/);
  assert.match(verification.user,/未移交、未失去访问权且无人接管/);assert.match(verification.user,/无须补写交回动作/);assert.match(verification.user,/不得忽略真实转移/);assert.match(verification.user,/所有类型都要复核，包括summary/);
  assert.deepEqual(verification.schema.schema.properties.verdicts.items.properties.reason,{type:'string'});
});
test('verification sends exact actual claims, owners and chosen quotes with only their own factual prior context',()=>{
  const f=negativeVerificationFixture();
  f.prepared.context.snapshots.characters[0].goal='作者未来目标哨兵';f.prepared.context.snapshots.characters[1].knownFacts=['他人旧事实哨兵'];
  f.prepared.context.snapshots.characters[1].possessions=['他人旧库存哨兵'];f.candidates[0].data.snapshots.characters[1].possessions=['他人候选库存哨兵'];
  f.prepared.context.creatorNote='审阅关注点哨兵';f.prepared.context.chapterPlan={endBelief:'作者终点哨兵'};
  f.prompt=stateVerdictPrompt(f.prepared,f.candidates);
  const verification=stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,f.issues),payload=JSON.parse(verification.user.slice(verification.user.indexOf('{"findings"')));
  assert.deepEqual(Object.keys(payload).sort(),['confirmedAssets','findings','fixedContent','priorWorld']);assert.equal(payload.fixedContent,f.candidates[0].data.content);
  assert.equal(payload.findings[0].claim.path,'source.summary');assert.equal(payload.findings[0].claim.value,f.candidates[0].data.summary);assert.equal(payload.findings[0].owner,null);assert.equal(payload.findings[0].samePersonPrior,null);
  const key=payload.findings.find(row=>row.claim.item==='总钥匙');assert.deepEqual(key.owner,{characterId:'a',name:'安禾'});assert.equal(key.selectedQuote,'安禾接过总钥匙，锁进柜中。');
  assert.deepEqual(key.samePersonPrior,{characterId:'a',knownFacts:['昨日完成抄表'],possessions:['工作证']});
  for(const sentinel of ['作者未来目标哨兵','他人旧事实哨兵','他人旧库存哨兵','他人候选库存哨兵','审阅关注点哨兵','作者终点哨兵'])assert.ok(!verification.user.includes(sentinel),sentinel);
  f.issues[0].message='之后修改';assert.notEqual(verification.issues[0].message,'之后修改');
});
test('negative verification retains a genuinely unsupported saved custody quote without using another correct quote to excuse it',()=>{
  const f=custodyFixture(),prompt=stateVerdictPrompt(f.prepared,f.candidates),report=supported(prompt),claim=prompt.claims.find(c=>c.kind==='custody_evidence');
  Object.assign(report.decisions.find(d=>d.claimId===claim.id),{decision:'not_established',reason:'选句描述另一人物操作笔，不能支持安禾取得电台。'});
  const issues=parseStateVerdicts(report,prompt).issues,verification=stateVerdictVerificationPrompt(f.prepared,f.candidates,prompt,issues);
  const payload=JSON.parse(verification.user.slice(verification.user.indexOf('{"findings"')));assert.equal(payload.findings[0].claim.selectedEvidence,claim.selectedEvidence);assert.equal(payload.findings[0].claim.item,'电台');
  const result=parseStateVerdictVerification({verdicts:[{index:0,decision:'correct_candidate',reason:'物品存在，但保存的原凭据没有支持此人取得动作。'}]},verification);assert.deepEqual(result.issues,issues);assert.match(verification.user,/不能用另一处正确引文洗白/);
});
test('negative verification includes immutable confirmed world context without profiles or author future plans',()=>{
  const f=negativeVerificationFixture();
  f.prepared.context.snapshots.world={setting:'北堤值班站',time:'前日十七时',facts:['备用闸门按双人交接制度管理']};
  f.prepared.context.confirmedAssets=[
    {assetId:'world-1',type:'world',revision:3,data:{rules:['停机前必须完成双人交接'],secret:'旧事故仅有档案员知情'}},
    {assetId:'character-a',type:'character',data:{backstory:'人物背景哨兵',goal:'角色未来目标哨兵'}},
    {assetId:'outline-1',type:'outline',data:{endBelief:'大纲终点哨兵',chapterPlans:['未来大纲哨兵']}}
  ];
  const verification=stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,f.issues),payload=JSON.parse(verification.user.slice(verification.user.indexOf('{"findings"')));
  assert.deepEqual(payload.priorWorld,f.prepared.context.snapshots.world);assert.deepEqual(payload.confirmedAssets,[f.prepared.context.confirmedAssets[0]]);
  assert.match(verification.user,/相容且未变的旧事实不必在本章重复证明/);assert.match(verification.user,/作者层秘密不代表每个人物已经知情/);
  for(const sentinel of ['人物背景哨兵','角色未来目标哨兵','大纲终点哨兵','未来大纲哨兵'])assert.ok(!verification.user.includes(sentinel),sentinel);
  f.prepared.context.snapshots.world.facts.push('调用后变更');f.prepared.context.confirmedAssets[0].data.rules.push('调用后变更');
  assert.deepEqual(payload.priorWorld.facts,['备用闸门按双人交接制度管理']);assert.deepEqual(payload.confirmedAssets[0].data.rules,['停机前必须完成双人交接']);
});
test('negative verification requires complete unique known indices, short reasons and exact closed verdict fields',()=>{
  const f=negativeVerificationFixture(),verification=stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,f.issues);
  const valid=()=>({verdicts:f.issues.map((_,index)=>({index,decision:'dismiss_finding',reason:'原报告错误。'}))});
  for(const mutate of [r=>r.verdicts.pop(),r=>r.verdicts[0].index=99,r=>r.verdicts[1].index=0,r=>r.verdicts[0].index='0',r=>r.verdicts[0].decision='supported',r=>r.verdicts[0].reason='',r=>r.verdicts[0].reason='长'.repeat(161),r=>r.verdicts[0].extra=true,r=>r.extra=true]){
    const bad=valid();mutate(bad);assert.throws(()=>parseStateVerdictVerification(bad,verification));
  }
  const result=parseStateVerdictVerification(valid(),verification);assert.deepEqual(result.issues,[]);
  result.verdicts[0].reason='修改结果';assert.notEqual(verification.issues[0].message,'修改结果');
  const empty=stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,[]);assert.deepEqual(parseStateVerdictVerification({verdicts:[]},empty),{issues:[],verdicts:[]});
});
test('negative verification rejects forged field/owner/quote bindings, duplicate findings and stale source prompts',()=>{
  const f=negativeVerificationFixture();
  for(const mutate of [rows=>rows[1].characterId='b',rows=>rows[1].name='陆青',rows=>rows[1].evidencePath='source.summary',rows=>rows[1].evidence='另一物品',rows=>rows[1].canonEvidence='不存在的正文',rows=>rows[1].claimId='unknown',rows=>rows.push(structuredClone(rows[0]))]){
    const bad=structuredClone(f.issues);mutate(bad);assert.throws(()=>stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,bad));
  }
  f.candidates[0].data.summary='已修改摘要';assert.throws(()=>stateVerdictVerificationPrompt(f.prepared,f.candidates,f.prompt,f.issues),/当前候选/);
});
