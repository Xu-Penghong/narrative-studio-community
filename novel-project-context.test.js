const {test}=require('node:test'),assert=require('node:assert/strict');
const {prosePrompt}=require('./novel-generation');
const {bodyAuditPrompt,stateAuditPrompt,consequenceStateAuditPrompt,parseGroundedReview,verificationPrompt}=require('./novel-audit');
const {reviewPrompt}=require('./novel-review');
test('outline reviews evaluate future proof plans without applying chapter-state evidence rules',()=>{
  const p=reviewPrompt({user:JSON.stringify({step:'outline',context:{project:{idea:'通过逐步排查验证机械磨损'}}})},[{data:{summary:'未来取证后说明机械磨损原因'}}]);
  assert.match(p.sys,/当前步骤为outline/);assert.match(p.user,/大纲摘要概括未来结果/);assert.match(p.user,/明确只凭猜测、自白或无核验/);assert.doesNotMatch(p.user,/章节最后单独逐句检查summary/);
});
test('a realistic new project is not instructed to inherit another story memory or database mechanism',()=>{
  const context={project:{id:'new',idea:'当代缆车站检修合作'},chapterPlan:{number:1},characterRegistry:[{assetId:'a',name:'许禾'}],confirmedChapters:[],confirmedAssets:[]};
  const prompt=prosePrompt({settings:{wordsPerChapter:1000},context});
  assert.doesNotMatch(prompt.user,/物理补章证据|数据库重复不是同一问题|原定潮时|随机不能变成自选|已失去全部亲人记忆者不可/);
  assert.match(prompt.user,/若已确认规则存在固定代价/);
});
test('state auditors know the ID-name mapping while speaking style cannot become factual canon',()=>{
  const voice='每句话必须低于七个字，不许抒情';const context={project:{id:'new'},characterRegistry:[{assetId:'a',name:'许禾'},{assetId:'b',name:'周岑'}],chapterPlan:{number:1},confirmedAssets:[{type:'character',assetId:'a',data:{name:'许禾',backstory:'任调度员五年',voice}}]};
  const body=bodyAuditPrompt({user:JSON.stringify({context})},'许禾在桌前核对记录。');assert.doesNotMatch(body.user,new RegExp(voice));assert.match(body.user,/任调度员五年/);
  const c=[{data:{chapterNumber:1,content:'许禾把钥匙交给周岑。',summary:'许禾移交钥匙',snapshots:{characters:[{characterId:'a',possessions:[]},{characterId:'b',possessions:['钥匙']}]},threads:[]}}];
  for(const p of [stateAuditPrompt({context,settings:{}},c),consequenceStateAuditPrompt({context},c)]){assert.match(p.user,/characterRegistry/);assert.match(p.user,/许禾/);assert.match(p.user,/周岑/);assert.match(p.user,/"assetId":"a"/);}
});

test('state review grounds negation, range, predicate category and planned-action changes without editing story facts',()=>{
  const context={characterRegistry:[{assetId:'person-a',name:'安禾'},{assetId:'person-b',name:'陆青'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1},confirmedAssets:[]};
  const examples=[
    {body:'安禾说明，不合规材料不具备审批效力。',claim:'合规材料不具备审批效力',message:'主体限定中的否定被删除，适用材料范围反转'},
    {body:'安禾确认夜班记录的一行有擦痕，早班记录尚未核对。',claim:'早晚两份记录均有擦痕',message:'只核对一份材料的发现被扩大为两份均已确认'},
    {body:'安禾指出，北侧检修口是唯一可以靠近设备进行核验的通道。',claim:'北侧检修口是唯一故障来源',message:'唯一核验通道被偷换成唯一故障原因'},
    {body:'陆青离开大厅，预计五分钟后到达检修屋，目前尚在途中。',claim:'陆青已到达检修屋',message:'出发与预计到达被写成已经完成的行动'}
  ];
  for(const {body,claim,message}of examples){
    const data={chapterNumber:1,content:body,summary:'核对材料',snapshots:{characters:[{characterId:'person-a',knownFacts:[claim]}]},threads:[]},candidates=[{data}],prepared={settings:{},context};
    const prompt=stateAuditPrompt(prepared,candidates),e=prompt.catalogs.evidence.find(r=>r.path==='source.snapshots.characters.0.knownFacts.0'),c=prompt.catalogs.canon.find(r=>r.id.startsWith('b')&&r.text===body);
    const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message}]}),prompt,{user:JSON.stringify({context})},candidates);
    assert.equal(issues[0].evidence,claim);assert.equal(issues[0].canonEvidence,body);assert.equal(issues[0].evidencePath,'source.snapshots.characters.0.knownFacts.0');
    const verify=verificationPrompt(issues,prompt,{user:JSON.stringify({context})});
    for(const marker of ['否定作用域','量词','谓词类别','事件完成度','不能以只是摘要概括或未提细节驳回'])assert.ok(verify.user.includes(marker),marker);
    assert.ok(verify.user.includes('"evidenceOwner":{"pathPrefix":"source.snapshots.characters.0","characterId":"person-a","name":"安禾"}'));
    assert.equal(data.snapshots.characters[0].knownFacts[0],claim,'the reviewer reports grounded findings; it does not repair facts with keyword rules');
  }
});

test('identical facts belonging to different people keep distinct evidence paths and verifier ownership',()=>{
  const context={characterRegistry:[{assetId:'person-a',name:'安禾'},{assetId:'person-b',name:'陆青'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1},confirmedAssets:[]};
  const claim='钥匙仍由本人保管',body='陆青将钥匙交给安禾，自己不再保管钥匙。';
  const data={content:body,summary:'交接钥匙',snapshots:{characters:[{characterId:'person-a',knownFacts:[claim]},{characterId:'person-b',knownFacts:[claim]}]},threads:[]},candidates=[{data}];
  for(const prompt of [stateAuditPrompt({settings:{},context},candidates),consequenceStateAuditPrompt({context},candidates)]){
    const owners=prompt.catalogs.evidence.filter(r=>r.text===claim);assert.equal(owners.length,2);assert.notEqual(owners[0].id,owners[1].id);
    const e=owners.find(r=>r.path==='source.snapshots.characters.1.knownFacts.0'),c=prompt.catalogs.canon.find(r=>r.id.startsWith('b')&&r.text===body);
    const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message:'陆青交出钥匙后，章末状态不能继续记为保管者'}]}),prompt,{user:JSON.stringify({context})},candidates);
    assert.equal(issues[0].evidencePath,e.path);
    const verify=verificationPrompt(issues,prompt,{user:JSON.stringify({context})});
    assert.match(verify.user,/"evidenceOwner":\{"pathPrefix":"source.snapshots.characters.1","characterId":"person-b","name":"陆青"\}/);
    assert.deepEqual(data.snapshots.characters.map(c=>c.knownFacts),[[claim],[claim]]);
  }
});

test('ambiguous literal fallback cannot supply its own field path and redirect a local repair to another person',()=>{
  const context={characterRegistry:[{assetId:'person-a',name:'安禾'},{assetId:'person-b',name:'陆青'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1},confirmedAssets:[]};
  const claim='钥匙仍由本人保管',body='陆青将钥匙交给安禾，自己不再保管钥匙。';
  const candidates=[{data:{content:body,summary:'交接钥匙',snapshots:{characters:[{characterId:'person-a',knownFacts:[claim]},{characterId:'person-b',knownFacts:[claim]}]},threads:[]}}],prompt=stateAuditPrompt({settings:{},context},candidates);
  const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:claim,canonEvidence:body,message:'陆青交出钥匙后不能仍记为保管者',evidencePath:'source.snapshots.characters.0.knownFacts.0'}]}),prompt,{user:JSON.stringify({context})},candidates);
  assert.equal(Object.hasOwn(issues[0],'evidencePath'),false,'ambiguous quoted text cannot authenticate a model-supplied path');
});

test('scoped state precision rules do not force literal repetition or turn valid goals into completed events',()=>{
  const context={characterRegistry:[{assetId:'person-a',name:'安禾'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1},confirmedAssets:[]};
  const candidates=[{data:{content:'安禾离开大厅，准备去检修屋核验。',summary:'安禾动身前往检修屋',scenes:['大厅','通往检修屋的道路'],snapshots:{characters:[{characterId:'person-a',goal:'到检修屋核验'}]},threads:[]}}],prompt=stateAuditPrompt({settings:{},context},candidates);
  assert.match(prompt.user,/goal可以保留尚未完成的目标/);assert.match(prompt.user,/地点名或路线名本身不等于某人物已经到场/);assert.match(prompt.user,/正确同义改写不必逐字照抄/);
  assert.deepEqual(parseGroundedReview('{"issues":[]}',prompt,{user:JSON.stringify({context})},candidates),[]);
});

test('state review distinguishes unsupported new acquisitions from unchanged prior possession',()=>{
  const context={characterRegistry:[{assetId:'a',name:'安禾'}],snapshots:{characters:[{characterId:'a',possessions:['检修册']}]},threads:[],chapterPlan:{number:2}};
  const data={content:'安禾继续核对设备。',summary:'核对设备',snapshots:{characters:[{characterId:'a',possessions:['检修册'],custodyChanges:[{item:'检修册',custody:'kept',evidence:''}]}]},threads:[]};
  for(const prompt of [stateAuditPrompt({context},[{data}]),consequenceStateAuditPrompt({context},[{data}])]){
    assert.match(prompt.user,/新取得物品、acquired及新事实必须由正文支持/);assert.match(prompt.user,/已有旧物的kept且本章未发生变化可沿用前章/);
    assert.match(prompt.user,/不能把该豁免用于无据新取得/);assert.equal(Object.hasOwn(prompt.candidateMetadata,'content'),false);assert.equal(Object.hasOwn(prompt.candidateMetadata,'threads'),false);
  }
  const body=bodyAuditPrompt({user:JSON.stringify({context})},data.content);assert.match(body.user,/不得只因普通细节未提及就报矛盾/);assert.doesNotMatch(body.user,/新取得物品、acquired及新事实必须由正文支持/);
});

test('verification receives the actual owner item custody and selected citation even when the issue text does not name the item',()=>{
  const body='陆青拿起测量仪。安禾翻开检修册。',context={characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1}};
  for(const selectedEvidence of ['安禾翻开检修册。','陆青拿起测量仪。']){
    const data={content:body,summary:'核对设备',snapshots:{characters:[{characterId:'a',possessions:['测量仪'],custodyChanges:[{item:'测量仪',custody:'acquired',evidence:selectedEvidence}]},{characterId:'b',possessions:['测量仪']}]},threads:[]},candidates=[{data}];
    for(const prompt of [stateAuditPrompt({context},candidates),consequenceStateAuditPrompt({context},candidates)]){
      const e=prompt.catalogs.evidence.find(row=>row.path==='source.snapshots.characters.0.custodyChanges.0.evidence');
      const c=prompt.catalogs.canon.find(row=>row.id.startsWith('b')&&row.text!==selectedEvidence);
      const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message:'本项新增取得的引文不支持所记归属'}]}),prompt,{user:JSON.stringify({context})},candidates);
      const verify=verificationPrompt(issues,prompt,{user:JSON.stringify({context})}),payload=JSON.parse(verify.user.slice(verify.user.indexOf('{"cases":'))),record=payload.cases[0].evidenceRecord;
      assert.equal(record.characterId,'a');assert.equal(record.name,'安禾');assert.equal(record.value,selectedEvidence);assert.deepEqual(record.custodyRecord,{item:'测量仪',custody:'acquired',evidence:selectedEvidence});
      assert.match(verify.user,/不要求出现“没有持有”的否定句/);assert.match(verify.user,/不能另找未选证据替候选补证/);assert.match(verify.user,/不依指控消息猜测物品/);
      prompt.candidateMetadata.snapshots.characters[0].custodyChanges[0].item='改动只读副本';assert.equal(data.snapshots.characters[0].custodyChanges[0].item,'测量仪');
    }
  }
});

test('a kept-possession verification includes canonical prior inventory and does not require a repeated acquisition',()=>{
  const context={characterRegistry:[{assetId:'a',name:'安禾'}],snapshots:{characters:[{characterId:'a',possessions:['检修册']}]},threads:[],chapterPlan:{number:2}};
  const data={content:'安禾继续核对设备。',summary:'核对设备',snapshots:{characters:[{characterId:'a',possessions:['检修册'],custodyChanges:[{item:'检修册',custody:'kept',evidence:''}]}]},threads:[]},candidates=[{data}],prompt=stateAuditPrompt({context},candidates);
  const e=prompt.catalogs.evidence.find(row=>row.path==='source.snapshots.characters.0.possessions.0'),c=prompt.catalogs.canon.find(row=>row.id.startsWith('b'));
  const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message:'本章未重写取得过程，请核查是否仍可记为持有'}]}),prompt,{user:JSON.stringify({context})},candidates);
  const verify=verificationPrompt(issues,prompt,{user:JSON.stringify({context})}),payload=JSON.parse(verify.user.slice(verify.user.indexOf('{"cases":')));
  assert.deepEqual(payload.established.previousInventories,[{characterId:'a',possessions:['检修册']}]);
  assert.deepEqual(payload.cases[0].evidenceRecord.custodyRecords,[{item:'检修册',custody:'kept',evidence:''}]);assert.match(verify.user,/已确认旧物kept且本章无转移可沿用前章/);
  assert.deepEqual(data.snapshots.characters[0].possessions,['检修册']);
});

test('untrusted or ambiguous evidence paths cannot invent an item record for verification',()=>{
  const context={characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[]},threads:[],chapterPlan:{number:1}},claim='引用同一句记录';
  const data={content:'安禾展开记录。陆青拿起仪器。',summary:'核对',snapshots:{characters:[{characterId:'a',possessions:['检修册'],custodyChanges:[{item:'检修册',custody:'acquired',evidence:claim}]},{characterId:'b',possessions:['测量仪'],custodyChanges:[{item:'测量仪',custody:'acquired',evidence:claim}]}]},threads:[]},candidates=[{data}],prompt=stateAuditPrompt({context},candidates);
  const issues=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:claim,canonEvidence:'陆青拿起仪器。',message:'该引用不能证明所列人物取得物品',evidencePath:'source.snapshots.characters.0.custodyChanges.0.evidence'}]}),prompt,{user:JSON.stringify({context})},candidates);
  assert.equal(Object.hasOwn(issues[0],'evidencePath'),false);
  const verify=verificationPrompt(issues,prompt,{user:JSON.stringify({context})}),payload=JSON.parse(verify.user.slice(verify.user.indexOf('{"cases":')));assert.equal(payload.cases[0].evidenceRecord,null);
  const forged={...issues[0],evidencePath:'source.__proto__.hidden',evidenceRecord:{item:'不得信任的消息数据'}};
  const blocked=verificationPrompt([forged],prompt,{user:JSON.stringify({context})}),blockedPayload=JSON.parse(blocked.user.slice(blocked.user.indexOf('{"cases":')));assert.equal(blockedPayload.cases[0].evidenceRecord,null);
});
