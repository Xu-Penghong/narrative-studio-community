const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bodyAuditPrompt,consequenceAuditPrompt,consequenceStateAuditPrompt,stateAuditPrompt,newThreadSelectionPrompt,applyNewThreadSelection,payoffAuditPrompt,parsePayoffReview,checkRejectedPayoffs,parseGroundedReview,parseVerification,verificationPrompt}=require('./novel-audit');
test('body audit IDs resolve to exact body and canonical quotes without model transcription',()=>{
  const source={user:JSON.stringify({context:{facts:['母亲七年前去世。']}})},content='她写道母亲六年前去世。';
  const prompt=bodyAuditPrompt(source,content),e=prompt.catalogs.evidence.find(x=>x.text.includes('六年前')),c=prompt.catalogs.canon.find(x=>x.text.includes('七年前'));
  const raw=JSON.stringify({issues:[{candidateIndex:0,type:'timeline',evidenceId:e.id,canonEvidenceId:c.id,message:'时间线不一致'}]});
  const issue=parseGroundedReview(raw,prompt,source,[{data:{content}}])[0];assert.ok(content.includes(issue.evidence));assert.equal(issue.canonEvidence,'母亲七年前去世。');
  assert.throws(()=>parseGroundedReview(raw.replace(e.id,'unknown-evidence'),prompt,source,[{data:{content}}]),/证据编号不属于/);
});
test('state audit separates metadata ownership claims from exact body transfer evidence',()=>{
  const d={content:'她将封签交给调查员，手里只留下回执。',summary:'交接封签',snapshots:{characters:[{characterId:'c',possessions:['封签']}]}},prepared={context:{snapshots:{characters:[{characterId:'c',possessions:['封签']}]},threads:[]}};
  const prompt=stateAuditPrompt(prepared,[{data:d}]),e=prompt.catalogs.evidence.find(x=>x.path.endsWith('possessions.0')),c=prompt.catalogs.canon.find(x=>x.id.startsWith('b')&&x.text.includes('交给调查员'));
  const report={issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message:'移交后不能仍列为持有'}]};
  const result=parseGroundedReview(JSON.stringify(report),prompt,{user:JSON.stringify(prepared.context)},[{data:d}]);assert.equal(result[0].evidence,'封签');assert.ok(d.content.includes(result[0].canonEvidence));
});

test('state audit can ground an irreversible-cost conflict in accepted world rules',()=>{
  const rule='开启霜门会永久抹去被随机选中者的童年声音记忆，无法恢复。';
  const context={confirmedAssets:[{assetId:'w',type:'world',data:{rules:[{id:'r',rule}]}}],snapshots:{characters:[]},threads:[],chapterPlan:{number:2}};
  const prepared={settings:{totalChapters:2,wordsPerChapter:600},context};
  const d={content:'安禾读到旧信，却仍听不见记忆里的声音。',snapshots:{characters:[{characterId:'c',knownFacts:['童年声音的亲历记忆已恢复。']}]},threads:[]};
  const prompt=stateAuditPrompt(prepared,[{data:d}]);
  const claim=prompt.catalogs.evidence.find(x=>x.text.includes('亲历记忆已恢复'));
  const canon=prompt.catalogs.canon.find(x=>x.id.startsWith('p')&&x.text===rule);
  assert.ok(canon,'accepted world rule must reach the state audit evidence catalog');
  const issue=parseGroundedReview(JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:claim.id,canonEvidenceId:canon.id,message:'状态将外部资料误写成不可恢复记忆的恢复'}]}),prompt,{user:JSON.stringify({context})},[{data:d}])[0];
  assert.equal(issue.canonEvidence,rule);assert.equal(issue.evidence,'童年声音的亲历记忆已恢复。');
});

test('a cost-state audit binds a swapped victim claim to the exact affected person in prose',()=>{
  const context={confirmedAssets:[],snapshots:{characters:[]}};
  const d={content:'开门后父亲忘记了孩子，孩子仍认识父亲。',summary:'孩子被抹去了父亲的记忆。'};
  const p=consequenceStateAuditPrompt({context},[{data:d}]);
  const e=p.catalogs.evidence.find(x=>x.text===d.summary),c=p.catalogs.canon.find(x=>x.text===d.content);
  const report={issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:c.id,message:'提取结果将代价承受者由父亲改成孩子'}]};
  assert.equal(parseGroundedReview(JSON.stringify(report),p,{user:JSON.stringify(context)},[{data:d}])[0].evidence,d.summary);
});

test('body audit does not offer author secrets or future endpoint plans as established-fact evidence',()=>{
  const source={user:JSON.stringify({context:{confirmedAssets:[{assetId:'c',type:'character',data:{name:'安禾',backstory:'她来自山城。',secret:'她将揭露旧案。',endBelief:'未来她接受遗忘。'},fields:{secret:'旧字段中同样有计划'}},{type:'outline',data:{currentChapterPlan:{goal:'未来将完成终点'}}}],chapterPlan:{number:2,goal:'未来计划发生'}}})};
  const p=bodyAuditPrompt(source,'她尚未决定是否提交证据。');
  assert.ok(p.catalogs.canon.some(c=>c.text==='她来自山城。'));
  assert.ok(!p.catalogs.canon.some(c=>/未来|揭露旧案|旧字段/.test(c.text)));
  assert.ok(source.user.includes('未来她接受遗忘'),'audit filtering must not edit the original generation context');
});

test('audit verification requires a unique explicit decision for every finding',()=>{
  const issues=[{message:'A'},{message:'B'}];
  assert.deepEqual(parseVerification(JSON.stringify({verdicts:[{index:1,decision:'correct_candidate',reason:'两处明确冲突'},{index:0,decision:'dismiss_finding',reason:'指控颠倒了否定句'}]}),issues).map(v=>v.supported),[false,true]);
  assert.throws(()=>parseVerification('{"verdicts":[]}',issues),/逐项/);
  assert.throws(()=>parseVerification(JSON.stringify({verdicts:[{index:0,decision:'dismiss_finding',reason:'无据'},{index:0,decision:'correct_candidate',reason:'重复'}]}),issues),/编号/);
});

test('cost checks carry confirmed historical identity facts beyond the latest chapter',()=>{
  const identity='安禾的父亲名叫季衡，七年前去世。';
  const context={project:{},confirmedAssets:[],confirmedChapters:[{number:1,snapshots:{world:{facts:[identity]}}}],previousChapter:{content:'她回到办公室。'}};
  const p=consequenceAuditPrompt({context},'季衡作为新入职的档案员走进门。');
  assert.ok(p.catalogs.canon.some(c=>c.text===identity));
});

test('verification carries the original thread question so unsupported payoff evidence can be judged',()=>{
  const source={user:JSON.stringify({context:{threads:[{id:'t',description:'她是否已向同行坦白失误？',status:'open'}]}})};
  const p=stateAuditPrompt({context:{threads:[],snapshots:{}}},[{data:{content:'她仍感到沉重。',threads:[{id:'t',resolutionEvidence:'她仍感到沉重。'}]}}]);
  const v=verificationPrompt([{candidateIndex:0,type:'thread',evidence:'她仍感到沉重。',canonEvidence:'她仍感到沉重。',message:'感受不能证明已坦白'}],p,source);
  assert.match(v.user,/她是否已向同行坦白失误/);assert.match(v.user,/感受不能证明已坦白/);
});

test('payoff audit binds current resolution quotes to original questions without rejudging historical resolutions',()=>{
  const question='安禾是否已向同行坦白失误？',quote='她忘记了故乡的声音。';
  const context={threads:[{id:'t',description:question,status:'open'},{id:'old',description:'OLD_RESOLVED',status:'resolved'}],creatorNote:'AUTHOR_ONLY'};
  const d={chapterNumber:3,content:quote,threads:[{id:'t',description:question,status:'resolved',resolvedChapter:3,resolutionEvidence:quote},{id:'old',description:'OLD_RESOLVED',resolvedChapter:2,resolutionEvidence:'OLD_PROOF'}]};
  const p=payoffAuditPrompt({context},[{data:d}]);assert.doesNotMatch(p.user,/OLD_RESOLVED|OLD_PROOF|AUTHOR_ONLY/);
  const result=parsePayoffReview(JSON.stringify({decisions:[{threadId:'t',evidenceConclusion:'does_not_address_question',reason:'失忆不能证明已经坦白'}]}),p);
  assert.equal(result.issues[0].evidence,quote);assert.equal(result.issues[0].canonEvidence,question);
  assert.throws(()=>parsePayoffReview('{"decisions":[]}',p),/逐项/);
  assert.throws(()=>parsePayoffReview(JSON.stringify({decisions:[{threadId:'unknown',evidenceConclusion:'supports_affirmative_answer',reason:'无效编号'}]}),p),/编号/);
  assert.deepEqual(parsePayoffReview(JSON.stringify({decisions:[{threadId:'t',evidenceConclusion:'supports_affirmative_answer',reason:'测试明确作答'}]}),p).issues,[]);
});

test('explicitly unresolved evidence cannot close a question whereas a model-selected proven negative can',()=>{
  const p={claims:[{id:'t',resolutionEvidence:'目前无法证实直接因果，调查仍在继续。'}],questions:[{id:'t',description:'签字是否直接导致死亡？'}]},raw=evidenceConclusion=>JSON.stringify({decisions:[{threadId:'t',evidenceConclusion,reason:'根据所选原文作最终判断'}]});
  const unknown=parsePayoffReview(raw('explicitly_unresolved'),p);assert.equal(unknown.issues.length,1);assert.match(unknown.issues[0].message,/explicitly_unresolved/);assert.equal(unknown.decisions[0].evidenceConclusion,'explicitly_unresolved');
  const negative={...p,claims:[{id:'t',resolutionEvidence:'独立调查已证实并非该签字导致死亡。'}]};
  assert.equal(parsePayoffReview(raw('supports_negative_answer'),negative).issues.length,0);
  assert.throws(()=>parsePayoffReview(JSON.stringify({decisions:[{threadId:'t',evidenceConclusion:'supports_negative_answer',reason:'无法证实因果，调查仍在继续，所以否定'}]}),p),/缺证或仍在调查/);
  assert.throws(()=>parsePayoffReview(JSON.stringify({decisions:[{threadId:'t',decision:'evidence_answers_question',reason:'旧二态协议'}]}),p),/判断/);
});

test('audit evidence excludes storage identifiers while preserving story codes and facts',()=>{
  const source={user:JSON.stringify({context:{project:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'海城'},confirmedAssets:[{assetId:'w-storage',type:'world',data:{era:'借潮技术启用第12年',batch:'INK-1609-C'}}],characterRegistry:[{assetId:'c-storage',name:'安禾'}]}})};
  const p=bodyAuditPrompt(source,'她核对批次INK-1609-C。');
  assert.ok(!p.catalogs.canon.some(c=>/storage|aaaaaaaa-bbbb/.test(c.text)));
  assert.ok(p.catalogs.canon.some(c=>c.text==='INK-1609-C'));assert.ok(p.catalogs.canon.some(c=>c.text==='借潮技术启用第12年'));assert.ok(p.catalogs.canon.some(c=>c.text==='安禾'));
});

test('payoff rejections are scoped to the exact thread and question rather than banning a quote globally',()=>{
  const rejected=new Map([[JSON.stringify(['t','来源是否查明？']),new Set(['她交出了封签。'])]]);
  const check=(id,description)=>checkRejectedPayoffs([{data:{chapterNumber:2,threads:[{id,description,resolvedChapter:2,resolutionEvidence:'她交出了封签。'}]}}],rejected);
  assert.throws(()=>check('t','来源是否查明？'),/被逐项核查判定不能回答/);
  assert.doesNotThrow(()=>check('other','是否已经移交？'));
  assert.doesNotThrow(()=>check('t','本次新草稿中的另一个问题'));
});

test('state audit keeps immutable thread questions as canon and offers only new thread descriptions as mutable evidence',()=>{
  const old={id:'old',description:'IMMUTABLE_QUESTION',status:'resolved',resolvedChapter:1,resolutionEvidence:'OLD_PROOF',developments:[{chapterNumber:1,evidence:'OLD_DEVELOPMENT'}]};
  const p=stateAuditPrompt({context:{threads:[old],snapshots:{}}},[{data:{chapterNumber:2,content:'她继续核对。',threads:[old,{id:'new',description:'NEW_UNPROVEN_CLAIM',status:'open',plantedChapter:2,developments:[]}]}}]);
  assert.ok(!p.catalogs.evidence.some(r=>/IMMUTABLE_QUESTION|OLD_PROOF|OLD_DEVELOPMENT/.test(r.text)));
  assert.ok(p.catalogs.canon.some(r=>r.text==='IMMUTABLE_QUESTION'));
  assert.ok(p.catalogs.evidence.some(r=>r.text==='NEW_UNPROVEN_CLAIM'));
});

test('new-thread model selection covers every new claim without permitting removal of old history or partial mutation',()=>{
  const old={id:'old',description:'旧问题',status:'open'},fact={id:'new',description:'她已经交接',status:'open'};
  const candidates=[{data:{content:'她已经交接。',threads:[old,fact]},fields:{threads:JSON.stringify([old,fact])}}];
  const p=newThreadSelectionPrompt({context:{threads:[old]}},candidates),raw=decisions=>JSON.stringify({decisions});
  assert.throws(()=>applyNewThreadSelection(raw([]),p,candidates),/全部decisions/);
  assert.throws(()=>applyNewThreadSelection(raw([{threadId:'old',decision:'omit_completed_fact',reason:'不能删旧项'}]),p,candidates),/编号/);
  assert.equal(candidates[0].data.threads.length,2);
  applyNewThreadSelection(raw([{threadId:'new',decision:'omit_completed_fact',reason:'只是已经完成的交接事件'}]),p,candidates);
  assert.deepEqual(candidates[0].data.threads,[old]);assert.deepEqual(JSON.parse(candidates[0].fields.threads),[old]);assert.equal(candidates[0].data.content,'她已经交接。');
});

test('new-thread selection cannot call a first-chapter clue an existing question when no old IDs exist',()=>{
  const clue={id:'new-1',description:'记录差异原因仍未知',status:'open'},candidates=[{data:{content:'记录差异尚待核实。',threads:[clue]},fields:{threads:JSON.stringify([clue])}}];
  const before=structuredClone(candidates),prompt=newThreadSelectionPrompt({context:{threads:[]}},candidates),properties=prompt.schema.schema.properties.decisions.items.properties;
  assert.deepEqual(prompt.existingThreadIds,[]);assert.deepEqual(properties.decision.enum,['keep_new_thread','omit_completed_fact']);assert.deepEqual(properties.existingThreadId,{type:'null'});
  assert.ok(prompt.schema.schema.properties.decisions.items.required.includes('existingThreadId'));
  assert.throws(()=>applyNewThreadSelection(JSON.stringify({decisions:[{threadId:clue.id,decision:'omit_existing_question',existingThreadId:null,reason:'本次已经出现过'}]}),prompt,candidates),/没有已确认旧伏笔/);
  assert.deepEqual(candidates,before);
  applyNewThreadSelection(JSON.stringify({decisions:[{threadId:clue.id,decision:'keep_new_thread',existingThreadId:null,reason:'本章确实留下尚未核实的差异'}]}),prompt,candidates);
  assert.deepEqual(candidates[0].data,before[0].data);assert.deepEqual(JSON.parse(candidates[0].fields.threads),before[0].data.threads);
});

test('omitting a rephrased new clue requires an explicit real previous ID and preserves previous history',()=>{
  const old={id:'old-1',description:'门锁来源',status:'open',plantedChapter:1,developments:[{chapterNumber:1,evidence:'旧痕迹'}]},duplicate={id:'new-1',description:'门锁来自何处',status:'open'},fresh={id:'new-2',description:'新出现的票据缺页',status:'open'};
  const candidates=[{data:{content:'她核对门锁，发现另一张票据缺页。',threads:[old,duplicate,fresh]},fields:{threads:JSON.stringify([old,duplicate,fresh])}}];
  const before=structuredClone(old),prompt=newThreadSelectionPrompt({context:{threads:[old]}},candidates);
  assert.deepEqual(prompt.existingThreadIds,['old-1']);assert.deepEqual(prompt.schema.schema.properties.decisions.items.properties.existingThreadId.enum,[null,'old-1']);
  const choices=[{threadId:'new-1',decision:'omit_existing_question',existingThreadId:'old-1',reason:'同一门锁来源的问题换词'}, {threadId:'new-2',decision:'keep_new_thread',existingThreadId:null,reason:'与门锁来源不同的新增缺页异常'}];
  assert.deepEqual(applyNewThreadSelection(JSON.stringify({decisions:choices}),prompt,candidates),choices);
  assert.deepEqual(candidates[0].data.threads,[before,fresh]);assert.deepEqual(JSON.parse(candidates[0].fields.threads),[before,fresh]);
});

test('new-thread references reject self, unknown, same-batch IDs and non-null references for other actions without partial mutation',()=>{
  const old={id:'old',description:'旧问题',status:'open'},first={id:'new-1',description:'当前状态',status:'open'},second={id:'new-2',description:'新疑问',status:'open'};
  const candidates=[{data:{content:'她完成核对，又发现新疑问。',threads:[old,first,second]},fields:{threads:JSON.stringify([old,first,second])}}],before=structuredClone(candidates);
  const prompt=newThreadSelectionPrompt({context:{threads:[old]}},candidates),firstChoice={threadId:'new-1',decision:'omit_completed_fact',reason:'当前完成的动作'};
  for(const reference of [undefined,null,'unknown','new-1','new-2']){
    const secondChoice={threadId:'new-2',decision:'omit_existing_question',reason:'声称是旧问题',...(reference===undefined?{}:{existingThreadId:reference})};
    assert.throws(()=>applyNewThreadSelection(JSON.stringify({decisions:[firstChoice,secondChoice]}),prompt,candidates),/真实已确认旧伏笔|不能引用自己/);assert.deepEqual(candidates,before);
  }
  for(const decision of ['keep_new_thread','omit_completed_fact']){
    assert.throws(()=>applyNewThreadSelection(JSON.stringify({decisions:[firstChoice,{threadId:'new-2',decision,existingThreadId:'old',reason:'错误携带旧项引用'}]}),prompt,candidates),/必须null/);assert.deepEqual(candidates,before);
  }
  applyNewThreadSelection(JSON.stringify({decisions:[firstChoice,{threadId:'new-2',decision:'keep_new_thread',reason:'兼容旧协议省略null字段'}]}),prompt,candidates);
  assert.deepEqual(candidates[0].data.threads,[old,second]);
});

test('payoff decisions that explicitly advocate the opposite enum are retried as invalid reports rather than accepted or auto-flipped',()=>{
  const p={claims:[{id:'t',resolutionEvidence:'无法证实'}],questions:[{id:'t',description:'是否有直接因果？'}]};
  assert.throws(()=>parsePayoffReview(JSON.stringify({decisions:[{threadId:'t',evidenceConclusion:'does_not_address_question',reason:'最终应为supports_affirmative_answer'}]}),p),/字段与最终理由相反/);
});

test('literal provider fallback is constrained to the offered audit evidence instead of reintroducing storage IDs',()=>{
  const context={project:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',idea:'调查批次'}},content='她核对批次INK-1609-C。';
  const source={user:JSON.stringify({context})},p=bodyAuditPrompt(source,content),candidates=[{data:{content}}];
  const issue={candidateIndex:0,type:'rule',evidence:'核对批次',canonEvidence:'调查批次',message:'测试字面证据仍须来自本次目录'};
  assert.equal(parseGroundedReview(JSON.stringify({issues:[issue]}),p,source,candidates).length,1);
  issue.canonEvidence=context.project.id;assert.throws(()=>parseGroundedReview(JSON.stringify({issues:[issue]}),p,source,candidates),/不属于当前审阅目录/);
});
