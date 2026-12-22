const {test}=require('node:test'),assert=require('node:assert/strict');
const {inventoryAdjudicationPrompt,parseInventoryAdjudication}=require('./novel-inventory-adjudication');
const {inventoryReviewPrompt}=require('./novel-inventory-review');
function fixture(content='安禾将应急钥匙锁入值守柜，继续负责保管。\n\n安禾从陆青手中取走签字笔。\n\n安禾拿起手电筒。\n\n安禾按下录音键。',inventory=['应急钥匙','手电筒','录音键']){
  return {prepared:{context:{characterRegistry:[{assetId:'a',name:'安禾'},{assetId:'b',name:'陆青'}],snapshots:{characters:[{characterId:'a',possessions:['工作证']},{characterId:'b',possessions:['工具包']}]}}},candidates:[{data:{content,summary:'保持原文的摘要',snapshots:{characters:[{characterId:'a',possessions:inventory,custodyChanges:[]},{characterId:'b',possessions:['工具包'],custodyChanges:[]}]},threads:[{id:'thread-a',description:'仍待核对'}]}}]};
}
function finding(input,name='签字笔',evidenceId='s2',extra={}){
  const p=inventoryReviewPrompt(input.prepared,input.candidates,'a'),unit=p.units.find(unit=>unit.id===evidenceId);
  return {candidateIndex:0,type:'state',claimKind:'inventory_missing',characterId:'a',name:'安禾',itemName:name,evidenceId,bucket:'carried',evidencePath:p.evidencePath,evidence:JSON.stringify(p.inventory),canonEvidence:unit.text,evidenceSource:'current_prose',message:'尚未核实的遗漏报告',...extra};
}
const keep=(index,evidenceId,basis='actual_control',entityKind='physical_object')=>({index,decision:'keep',basis,entityKind,evidenceId,reason:'全文显示由本人继续实际控制。'});
const repair=(index,evidenceId,basis='interface_only',entityKind='installed_control')=>({index,decision:'repair',basis,entityKind,evidenceId,reason:'界面操作不能证明取得一件器物。'});
const add=index=>({index,decision:'add_missing',matchedItem:null,basis:'actual_control',identityBasis:null,identityEvidenceId:null,reason:'本人实际取走并保有，但当前清单缺少。'});
const covered=(index,matchedItem,identityBasis='literal_name_variant',identityEvidenceId=null)=>({index,decision:'covered',matchedItem,basis:'existing_same_object',identityBasis,identityEvidenceId,reason:'原文证明同一物件已用此准确名称登记。'});

test('all current items and findings receive explicit judgments, preserving a stored key and reporting a button and a pen separately',()=>{
  const input=fixture(),raw=finding(input,'签字笔','s2',{claimedExistingInventoryName:'手电筒'}),before=structuredClone(input),prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[raw]);
  const decoded={current:[keep(0,'s1'),keep(1,'s3'),repair(2,'s4')],findings:[add(0)]},result=parseInventoryAdjudication(decoded,prompt);
  assert.equal(prompt.schema.schema.properties.current.minItems,3);assert.equal(prompt.schema.schema.properties.findings.minItems,1);assert.deepEqual(prompt.schema.schema.properties.findings.items.properties.matchedItem,{type:['string','null']});
  assert.doesNotMatch(JSON.stringify(prompt.schema),/"minLength"|"pattern"/);assert.match(prompt.user,/不要求家具产权/);assert.match(prompt.user,/不能照抄claimedExistingInventoryName/);assert.match(prompt.user,/操作按钮、界面/);
  assert.equal(result.issues.length,2);assert.equal(result.issues[0].evidencePath,'source.snapshots.characters.0.possessions.2');assert.equal(result.issues[0].evidence,'录音键');assert.equal(result.issues[0].canonEvidence,'安禾按下录音键。');assert.equal(result.issues[0].characterId,'a');assert.deepEqual(result.issues[1],raw);
  assert.deepEqual(result.verdicts,decoded);assert.deepEqual(input,before);assert.deepEqual(decoded.current[0],keep(0,'s1'),'stored control is not rewritten');
  result.verdicts.current[0].reason='改返回值';result.issues[1].itemName='改返回值';assert.equal(decoded.current[0].reason,'全文显示由本人继续实际控制。');assert.equal(raw.itemName,'签字笔');
});

test('an unrelated pen-to-torch mapping cannot be called covered by a claimed alias or separate source sentences',()=>{
  const input=fixture(),raw=finding(input,'签字笔','s2',{claimedExistingInventoryName:'手电筒'}),prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[raw]),current=[keep(0,'s1'),keep(1,'s3'),repair(2,'s4')];
  assert.throws(()=>parseInventoryAdjudication({current,findings:[covered(0,'手电筒')]},prompt),/完整原名包含关系/);
  for(const id of ['s2','s3','missing'])assert.throws(()=>parseInventoryAdjudication({current,findings:[covered(0,'手电筒','explicit_alias_equivalence',id)]},prompt),/同一真实单元|真实固定正文/);
  assert.equal(parseInventoryAdjudication({current,findings:[add(0)]},prompt).issues.at(-1).itemName,'签字笔');
});

test('a real explicit same-object alias needs one true unit containing both names, while literal variants remain model selections',()=>{
  const input=fixture('安禾拿起便携工作灯，大家把这件同一器物称为检验灯。',['便携工作灯']),raw=finding(input,'检验灯','s1',{claimedExistingInventoryName:'便携工作灯'}),prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[raw]);
  assert.deepEqual(parseInventoryAdjudication({current:[keep(0,'s1')],findings:[covered(0,'便携工作灯','explicit_alias_equivalence','s1')]},prompt).issues,[]);
  const variant=finding(input,'工作灯','s1'),p=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[variant]);
  assert.deepEqual(parseInventoryAdjudication({current:[keep(0,'s1')],findings:[covered(0,'便携工作灯')]},p).issues,[]);
  const notAuto=parseInventoryAdjudication({current:[keep(0,'s1')],findings:[add(0)]},p);assert.equal(notAuto.issues[0].itemName,'工作灯','a similar name never causes program-selected covered');
});

test('unchanged prior requires the same persons exact prior name and an explicit kept custody entry',()=>{
  const input=fixture('安禾等待回复。',['工作证']);input.candidates[0].data.snapshots.characters[0].custodyChanges=[{item:'工作证',custody:'kept',evidence:''}];
  const prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[]);assert.equal(prompt.current[0].priorUnchangedEligible,true);
  assert.deepEqual(parseInventoryAdjudication({current:[keep(0,'prior_unchanged','unchanged_prior')],findings:[]},prompt).issues,[]);
  assert.throws(()=>parseInventoryAdjudication({current:[keep(0,'prior_unchanged')],findings:[]},prompt),/真实固定正文/);
  input.candidates[0].data.snapshots.characters[0].custodyChanges=[];const noKept=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[]);assert.throws(()=>parseInventoryAdjudication({current:[keep(0,'prior_unchanged','unchanged_prior')],findings:[]},noKept),/同名且明确kept/);
  input.candidates[0].data.snapshots.characters[0].possessions=['工具包'];input.candidates[0].data.snapshots.characters[0].custodyChanges=[{item:'工具包',custody:'kept',evidence:''}];const foreignPrior=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[]);assert.equal(foreignPrior.current[0].priorUnchangedEligible,false);
});

test('a genuine later transfer produces a repair issue without deleting the current list',()=>{
  const input=fixture('安禾拿出检验卡。安禾把检验卡递给陆青，陆青接过后收好。',['检验卡']),before=structuredClone(input.candidates),prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[]);
  const result=parseInventoryAdjudication({current:[repair(0,'s2','relinquished','document')],findings:[]},prompt);assert.equal(result.issues[0].itemName,'检验卡');assert.equal(result.issues[0].canonEvidence,'安禾把检验卡递给陆青，陆青接过后收好。');assert.deepEqual(input.candidates,before);
});

test('indices evidence and mutually exclusive bases must be consistent or the whole report is rejected',()=>{
  const input=fixture(),prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[finding(input)]),valid=()=>({current:[keep(0,'s1'),keep(1,'s3'),repair(2,'s4')],findings:[add(0)]});
  for(const mutate of [r=>r.current.pop(),r=>r.current[1].index=0,r=>r.current[0].index=99,r=>r.current[0].evidenceId='invented',r=>r.current[0].basis='interface_only',r=>r.current[0].entityKind='furniture',r=>r.current[2].basis='actual_control',r=>r.current[2].evidenceId='prior_unchanged',r=>r.current[0].extra=true,r=>r.findings=[],r=>r.findings[0].index=1,r=>r.findings[0].basis='not_established',r=>r.findings[0].matchedItem='手电筒',r=>r.findings[0].identityBasis='literal_name_variant',r=>r.findings[0].identityEvidenceId='s2',r=>r.extra=true]){
    const bad=valid();mutate(bad);assert.throws(()=>parseInventoryAdjudication(bad,prompt));
  }
  const dismiss=valid();dismiss.findings[0]={...add(0),decision:'dismiss',basis:'not_trackable'};assert.equal(parseInventoryAdjudication(dismiss,prompt).issues.length,1);dismiss.findings[0].basis='actual_control';assert.throws(()=>parseInventoryAdjudication(dismiss,prompt),/明确负面依据/);
  const unknown=valid();unknown.findings[0]=covered(0,'不属于当前清单的名称');assert.throws(()=>parseInventoryAdjudication(unknown,prompt),/当前精确库存名/);
  assert.throws(()=>parseInventoryAdjudication(JSON.stringify(valid()),prompt),/完整返回/);
});

test('the builder binds raw findings to the actual owner list and quote and excludes other inventories or author plans',()=>{
  const input=fixture(),raw=finding(input);input.prepared.context.characterRegistry[1].possessions=['注册附加哨兵'];input.prepared.context.snapshots.characters[1].possessions=['他人前章哨兵'];input.candidates[0].data.snapshots.characters[1].possessions=['他人现章哨兵'];input.prepared.context.creatorNote='作者计划哨兵';input.prepared.context.chapterPlan={events:['未来事故哨兵']};
  const prompt=inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[raw]);for(const sentinel of ['注册附加哨兵','他人前章哨兵','他人现章哨兵','作者计划哨兵','未来事故哨兵'])assert.ok(!prompt.user.includes(sentinel));
  for(const mutate of [i=>i.characterId='b',i=>i.evidence='[]',i=>i.evidencePath='source.snapshots.characters.1.possessions',i=>i.canonEvidence='伪造引文',i=>i.evidenceId='missing',i=>i.itemName='私人手机',i=>i.claimedExistingInventoryName='外项目工具']){
    const bad=structuredClone(raw);mutate(bad);assert.throws(()=>inventoryAdjudicationPrompt(input.prepared,input.candidates,'a',[bad]));
  }
  assert.throws(()=>inventoryAdjudicationPrompt(input.prepared,input.candidates,'foreign',[]),/人物未知/);raw.message='之后修改';assert.equal(prompt.issues[0].message,'尚未核实的遗漏报告');
});
