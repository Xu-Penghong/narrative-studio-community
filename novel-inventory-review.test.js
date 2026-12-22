const {test}=require('node:test'),assert=require('node:assert/strict');
const {inventoryReviewPrompt,parseInventoryReview,inventoryFindingVerificationPrompt,parseInventoryFindingVerification}=require('./novel-inventory-review');
function fixture(){
  return {
    prepared:{context:{characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[{characterId:'a',possessions:['工作证']},{characterId:'b',possessions:['检验卡']}]}}},
    candidates:[{data:{content:'安禾接过检验卡，锁入自己的抽屉。安禾在记录本上填写交接时间。陆青拿起对讲机离开。',snapshots:{characters:[{characterId:'a',possessions:[]},{characterId:'b',possessions:['对讲机']}]}}}]
  };
}
const empty=()=>({carried:{checked:true,items:[]},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}});
test('the one-person prompt separately checks personal storage and work documents even against an empty list',()=>{
  const {prepared,candidates}=fixture(),prompt=inventoryReviewPrompt(prepared,candidates,'a');
  assert.equal(prompt.characterId,'a');assert.equal(prompt.characterName,'安禾');assert.deepEqual(prompt.inventory,[]);assert.equal(prompt.evidencePath,'source.snapshots.characters.0.possessions');
  assert.match(prompt.user,/锁进本人抽屉仍属其控制/);assert.match(prompt.user,/工作文件、登记簿、记录本、报告/);assert.match(prompt.user,/不能仅因当前库存为空/);assert.match(prompt.user,/普通穿着衣物、日常佩饰、眼镜、身体和家具默认不追踪/);assert.match(prompt.user,/不能扩大到正在使用的笔、工具、文书、日志或钥匙/);assert.match(prompt.user,/一个observation整体对应该准确既有名/);
  for(const bucket of ['carried','personalStorage','workDocuments']){assert.deepEqual(prompt.schema.schema.properties[bucket].properties.checked.enum,[true]);assert.deepEqual(prompt.schema.schema.properties[bucket].properties.items.items.properties.inventoryName.enum,[null]);}
});
test('null mappings report both stored items and work papers using true body quotes, without filling the original list',()=>{
  const {prepared,candidates}=fixture(),before=structuredClone(candidates),prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();
  report.personalStorage.items=[{name:'检验卡',evidenceId:'s1',inventoryName:null}];report.workDocuments.items=[{name:'记录本',evidenceId:'s2',inventoryName:null}];
  const result=parseInventoryReview(report,prompt);assert.equal(result.issues.length,2);assert.ok(result.issues.every(i=>i.evidence==='[]'&&i.evidencePath===prompt.evidencePath&&i.characterId==='a'&&i.evidenceSource==='current_prose'));
  assert.equal(result.issues[0].name,'安禾');assert.equal(result.issues[0].itemName,'检验卡');assert.equal(result.issues[0].evidenceId,'s1');assert.equal(result.issues[0].bucket,'personalStorage');
  assert.equal(result.issues[0].canonEvidence,'安禾接过检验卡，锁入自己的抽屉。');assert.equal(result.issues[1].canonEvidence,'安禾在记录本上填写交接时间。');assert.deepEqual(result.observations,report);assert.deepEqual(candidates,before);
});
test('different literal names sharing one alias pointer each remain potential omissions while duplicate observed names are rejected',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.snapshots.characters[0].possessions=['站内记录本'];const prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();
  report.workDocuments.items=[{name:'记录本',evidenceId:'s2',inventoryName:'站内记录本'}];const issues=parseInventoryReview(report,prompt).issues;assert.equal(issues.length,1);assert.equal(issues[0].itemName,'记录本');assert.equal(issues[0].claimedExistingInventoryName,'站内记录本');
  const shared=structuredClone(report);shared.carried.items=[{name:'检验卡',evidenceId:'s1',inventoryName:'站内记录本'}];const sharedIssues=parseInventoryReview(shared,prompt).issues;assert.equal(sharedIssues.length,2);assert.deepEqual(sharedIssues.map(issue=>issue.itemName),['检验卡','记录本']);assert.ok(sharedIssues.every(issue=>issue.claimedExistingInventoryName==='站内记录本'));
  assert.doesNotThrow(()=>inventoryFindingVerificationPrompt(prepared,candidates,'a',sharedIssues),'shared unverified pointers must survive rebinding for independent review');
  const duplicate=structuredClone(report);duplicate.carried.items=[{name:'记录本',evidenceId:'s2',inventoryName:'站内记录本'}];assert.throws(()=>parseInventoryReview(duplicate,prompt),/名称不能重复/);
  const guessed=structuredClone(report);guessed.workDocuments.items[0].inventoryName='相似但不相同的名称';assert.throws(()=>parseInventoryReview(guessed,prompt),/既有名称映射/);
});
test('unchanged prior omissions cite actual prior inventory with an explicit source instead of fabricating a current quote',()=>{
  const {prepared,candidates}=fixture(),prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();report.carried.items=[{name:'工作证',evidenceId:'prior_unchanged',inventoryName:null}];
  const result=parseInventoryReview(report,prompt),issue=result.issues[0];assert.equal(issue.canonEvidence,'工作证');assert.equal(issue.evidenceSource,'prior_snapshot');assert.equal(issue.canonEvidencePath,'prior.snapshots.characters.0.possessions.0');assert.equal(issue.evidence,'[]');
  const foreign=structuredClone(report);foreign.carried.items[0].name='检验卡';assert.throws(()=>parseInventoryReview(foreign,prompt),/同一人物前章/);
  const renamed=structuredClone(report);renamed.carried.items[0].name='工作身份卡';assert.throws(()=>parseInventoryReview(renamed,prompt),/逐字/);
});
test('each bucket and every item must satisfy the complete closed report shape',()=>{
  const {prepared,candidates}=fixture(),prompt=inventoryReviewPrompt(prepared,candidates,'a');
  for(const mutate of [r=>delete r.workDocuments,r=>r.carried.checked=false,r=>r.personalStorage={hasNoItems:true},r=>r.extra=[],r=>r.carried.items=[{name:'检验卡',evidenceId:'missing',inventoryName:null}],r=>r.workDocuments.items=[{name:'记录本',evidenceId:'s2',inventoryName:null,reason:'多出字段'}]]){
    const bad=empty();mutate(bad);assert.throws(()=>parseInventoryReview(bad,prompt));
  }
  assert.deepEqual(parseInventoryReview(empty(),prompt).issues,[],'all empty observations are recorded, not replaced by program guesses');
});
test('prompts and returned observations are isolated from caller mutation and do not infer private devices from dialogue',()=>{
  const {prepared,candidates}=fixture(),prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty(),result=parseInventoryReview(report,prompt);
  assert.match(prompt.user,/仅有通讯对话或附近有可用工具不能推出本人物拥有某台私人装置/);
  report.carried.items.push({name:'随意添加',evidenceId:'s1',inventoryName:null});assert.deepEqual(result.observations.carried.items,[]);
  candidates[0].data.snapshots.characters[0].possessions.push('之后修改');assert.deepEqual(prompt.inventory,[]);
  assert.throws(()=>inventoryReviewPrompt(prepared,candidates,'unknown'),/未知/);
});
test('missing names must come from true prose units rather than a focus or an inferred interface device',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.content='安禾在屏幕上按发送键，随后抬头。';
  prepared.context.creatorNote='请核对安禾的私人手机';const prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();prompt.user+='关注点：私人手机';
  report.carried.items=[{name:'私人手机',evidenceId:'s1',inventoryName:null}];assert.throws(()=>parseInventoryReview(report,prompt),/逐字.*真实正文/);
  prompt.units.push({id:'focus',text:'关注点：私人手机'});report.carried.items[0].evidenceId='focus';assert.throws(()=>parseInventoryReview(report,prompt),/固定正文/);
  report.carried.items[0].evidenceId='s1';assert.throws(()=>parseInventoryReview(report,prompt),/逐字.*真实正文/,'even an injected non-body unit cannot provide a name');
});
test('a literal name in an earlier body unit may ground a later pronoun action but an invented mapped alias is rejected',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.content='桌面放着便携测试仪。安禾接过它，放进自己的包。';
  let prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();report.carried.items=[{name:'便携测试仪',evidenceId:'s2',inventoryName:null}];
  assert.equal(parseInventoryReview(report,prompt).issues[0].itemName,'便携测试仪');
  candidates[0].data.snapshots.characters[0].possessions=['便携测试仪'];prompt=inventoryReviewPrompt(prepared,candidates,'a');
  report.carried.items=[{name:'随身检测装置',evidenceId:'s2',inventoryName:'便携测试仪'}];assert.throws(()=>parseInventoryReview(report,prompt),/逐字.*真实正文/,'mapping a fabricated observation to a real current name cannot ground the fabricated alias');
  report.carried.items=[{name:'便携测试仪',evidenceId:'s2',inventoryName:'便携测试仪'}];assert.deepEqual(parseInventoryReview(report,prompt).issues,[],'only identical grounded names are directly covered');
});
test('a pen mapped to a flashlight cannot silently pass inventory completeness and its alias guess is explicitly verified',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.content='安禾拿起签字笔，在表格上写了两行。她将手电筒放进自己的包。';candidates[0].data.snapshots.characters[0].possessions=['手电筒'];
  const before=structuredClone(candidates),prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();
  report.carried.items=[{name:'签字笔',evidenceId:'s1',inventoryName:'手电筒'}];const {issues}=parseInventoryReview(report,prompt);
  assert.equal(issues.length,1);assert.equal(issues[0].claimKind,'inventory_missing');assert.equal(issues[0].itemName,'签字笔');assert.equal(issues[0].claimedExistingInventoryName,'手电筒');
  const verification=inventoryFindingVerificationPrompt(prepared,candidates,'a',issues),payload=JSON.parse(verification.user.slice(verification.user.indexOf('{"characterId"')));
  assert.equal(payload.findings[0].claimedExistingInventoryName,'手电筒');assert.match(verification.user,/不得因该字段非空就dismiss/);
  assert.deepEqual(parseInventoryFindingVerification({verdicts:[{index:0,decision:'correct_candidate',reason:'签字笔和手电筒是不同物品，现有清单遗漏前者。'}]},verification).issues,issues);assert.deepEqual(candidates,before);
  const forged=structuredClone(issues);forged[0].claimedExistingInventoryName='不存在的库存名';assert.throws(()=>inventoryFindingVerificationPrompt(prepared,candidates,'a',forged),/准确库存成员/);
});
test('two literal key names still require independent same-object adjudication rather than automatic alias acceptance',()=>{
  const {prepared,candidates}=fixture();candidates[0].data.content='安禾将标着“总钥匙”的黄铜钥匙收进口袋。';candidates[0].data.snapshots.characters[0].possessions=['总钥匙'];
  const prompt=inventoryReviewPrompt(prepared,candidates,'a'),report=empty();report.carried.items=[{name:'黄铜钥匙',evidenceId:'s1',inventoryName:'总钥匙'}];
  const {issues}=parseInventoryReview(report,prompt);assert.equal(issues.length,1);assert.equal(issues[0].claimedExistingInventoryName,'总钥匙');
  const verification=inventoryFindingVerificationPrompt(prepared,candidates,'a',issues);
  assert.deepEqual(parseInventoryFindingVerification({verdicts:[{index:0,decision:'dismiss_finding',reason:'正文标签表明黄铜钥匙就是清单中的总钥匙。'}]},verification).issues,[]);
  const prior=empty();prior.carried.items=[{name:'工作证',evidenceId:'prior_unchanged',inventoryName:'总钥匙'}];
  const priorIssues=parseInventoryReview(prior,prompt).issues;assert.equal(priorIssues[0].claimedExistingInventoryName,'总钥匙');assert.equal(priorIssues[0].evidenceSource,'prior_snapshot');assert.doesNotThrow(()=>inventoryFindingVerificationPrompt(prepared,candidates,'a',priorIssues));
});
function missingFindings(){
  const input=fixture(),review=inventoryReviewPrompt(input.prepared,input.candidates,'a'),report=empty();
  report.personalStorage.items=[{name:'检验卡',evidenceId:'s1',inventoryName:null}];report.workDocuments.items=[{name:'记录本',evidenceId:'s2',inventoryName:null}];
  return {...input,issues:parseInventoryReview(report,review).issues};
}
test('finding verification inputs contain only the target inventory, same-person prior items and fixed evidence',()=>{
  const {prepared,candidates,issues}=missingFindings();
  prepared.context.snapshots.characters[1].possessions=['他人旧清单哨兵'];candidates[0].data.snapshots.characters[1].possessions=['他人新清单哨兵'];
  prepared.context.characterRegistry[1].possessions=['注册附加清单哨兵'];prepared.context.creatorNote='审阅关注点哨兵：私人手机';
  const prompt=inventoryFindingVerificationPrompt(prepared,candidates,'a',issues),payload=JSON.parse(prompt.user.slice(prompt.user.indexOf('{"characterId"')));
  assert.deepEqual(payload.currentInventory,[]);assert.deepEqual(payload.previousInventory,['工作证']);assert.equal(payload.characterName,'安禾');
  assert.deepEqual(payload.findings[0],{index:0,itemName:'检验卡',bucket:'personalStorage',evidenceId:'s1',quote:'安禾接过检验卡，锁入自己的抽屉。',evidenceSource:'current_prose'});
  assert.deepEqual(payload.characterRegistry,[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}]);
  for(const sentinel of ['他人旧清单哨兵','他人新清单哨兵','注册附加清单哨兵','审阅关注点哨兵'])assert.ok(!prompt.user.includes(sentinel));
  assert.equal(payload.fixedContent,candidates[0].data.content);assert.match(prompt.user,/后来已交给别人/);assert.match(prompt.user,/签名、触碰/);assert.match(prompt.user,/不需要正文另写/);assert.match(prompt.user,/同一物件已用另一名称/);
  assert.equal(prompt.schema.schema.properties.verdicts.minItems,2);assert.deepEqual(prompt.schema.schema.properties.verdicts.items.properties.index.enum,[0,1]);assert.deepEqual(prompt.schema.schema.properties.verdicts.items.properties.reason,{type:'string'});
  issues[0].itemName='之后修改';assert.equal(prompt.issues[0].itemName,'检验卡');
});
test('verification preserves only explicitly upheld original findings and never changes the candidate',()=>{
  const {prepared,candidates,issues}=missingFindings(),before=structuredClone(candidates),prompt=inventoryFindingVerificationPrompt(prepared,candidates,'a',issues);
  const report={verdicts:[{index:1,decision:'correct_candidate',reason:'记录本由本人保有且当前清单遗漏。'},{index:0,decision:'dismiss_finding',reason:'独立核对认定已有名称代表同一物件。'}]};
  const result=parseInventoryFindingVerification(JSON.stringify(report),prompt);assert.deepEqual(result.issues,[issues[1]]);assert.deepEqual(result.verdicts,report.verdicts);assert.deepEqual(candidates,before);
  result.issues[0].itemName='改动返回值';result.verdicts[0].reason='改动返回值';assert.equal(prompt.issues[1].itemName,'记录本');assert.equal(report.verdicts[0].reason,'记录本由本人保有且当前清单遗漏。');
  const dismissed=parseInventoryFindingVerification({verdicts:issues.map((_,index)=>({index,decision:'dismiss_finding',reason:'报告不足以证明末态控制与缺项。'}))},prompt);assert.deepEqual(dismissed.issues,[]);assert.deepEqual(candidates,before);
});
test('verification rejects unknown, duplicated, missing or malformed verdicts instead of accepting partial results',()=>{
  const {prepared,candidates,issues}=missingFindings(),prompt=inventoryFindingVerificationPrompt(prepared,candidates,'a',issues);
  const valid=()=>({verdicts:[0,1].map(index=>({index,decision:'dismiss_finding',reason:'末态未控制该物。'}))});
  for(const mutate of [r=>r.verdicts[1].index=2,r=>r.verdicts[1].index=0,r=>r.verdicts.pop(),r=>r.verdicts[0].index='0',r=>r.verdicts[0].decision='skip',r=>r.verdicts[0].reason='',r=>r.verdicts[0].reason='长'.repeat(161),r=>r.verdicts[0].extra=true,r=>r.extra=true,r=>r.verdicts[0]=null]){
    const bad=valid();mutate(bad);assert.throws(()=>parseInventoryFindingVerification(bad,prompt));
  }
  assert.throws(()=>parseInventoryFindingVerification('```json\n{"verdicts":[]}\n```',prompt));
  assert.throws(()=>parseInventoryFindingVerification('{"verdicts":',prompt));
});
test('verification rejects foreign or stale findings and preserves exact prior-unchanged evidence',()=>{
  const {prepared,candidates,issues}=missingFindings();
  for(const mutate of [rows=>rows[0].characterId='b',rows=>rows[0].canonEvidence='伪造引文',rows=>rows[0].evidence='["旧清单"]',rows=>rows[0].itemName='私人手机',rows=>rows[0].bucket='unknown',rows=>rows[0].evidenceId='missing']){
    const bad=structuredClone(issues);mutate(bad);assert.throws(()=>inventoryFindingVerificationPrompt(prepared,candidates,'a',bad));
  }
  const priorReport=empty();priorReport.carried.items=[{name:'工作证',evidenceId:'prior_unchanged',inventoryName:null}];
  const priorIssues=parseInventoryReview(priorReport,inventoryReviewPrompt(prepared,candidates,'a')).issues;
  const prompt=inventoryFindingVerificationPrompt(prepared,candidates,'a',priorIssues),result=parseInventoryFindingVerification({verdicts:[{index:0,decision:'correct_candidate',reason:'同一人前章工作证本章未发生交接。'}]},prompt);
  assert.equal(result.issues[0].evidenceSource,'prior_snapshot');assert.equal(result.issues[0].canonEvidencePath,'prior.snapshots.characters.0.possessions.0');assert.equal(result.issues[0].itemName,'工作证');
  const emptyPrompt=inventoryFindingVerificationPrompt(prepared,candidates,'a',[]);assert.deepEqual(parseInventoryFindingVerification({verdicts:[]},emptyPrompt),{issues:[],verdicts:[]});
});
