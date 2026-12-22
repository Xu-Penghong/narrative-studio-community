const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const novel=require('./novel-domain');
const repo=require('./project-repository');
const {checkLength,checkContinuation,metadataPrompt,threadSelectionPrompt,parseThreadSelection,callModel}=require('./novel-generation');
const {parseReview}=require('./novel-review');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'novel-generation-'));
repo.setDirectory(dir);
const body='安禾查阅封签后，仍不能确定事故原因。'.repeat(40);
const metadata=()=>({candidates:[{label:'提取结果',data:{chapterNumber:1,title:'封签',summary:'安禾调查事故原因，尚未证实',scenes:['档案室'],plotBeats:['查阅'],snapshots:{world:{setting:'档案室',time:'夜间',facts:['安禾查阅封签']},chapter:{majorEvents:['安禾查阅封签'],openQuestions:['事故原因']},characters:[{characterId:'c',emotion:'谨慎',goal:'调查',relationships:{},knownFacts:['尚未查明原因'],inventoryDecisions:[],newPossessions:[{name:'封签',evidenceId:'s1'}]}]},threadUpdates:[],newThreads:[]}}]});
function fixture(){const project=repo.createProject('分阶段测试','调查事故');return repo.withProject(project.project.id,()=>{const s=repo.readState();s.novelSettings={totalChapters:1,wordsPerChapter:600};s.assets=[{id:'w',type:'world',revision:1,fields:{era:'未来'},data:{era:'未来'}},{id:'c',type:'character',revision:1,fields:{name:'安禾'},data:{name:'安禾'}},{id:'o',type:'outline',revision:1,fields:{title:'封签'},data:{title:'封签',arcs:[{units:[{chapters:[{number:1,title:'封签',goal:'调查',characterIds:['c'],plotPoints:['查阅封签'],wordTarget:600}]}]}]}}];s.drafts.chapter=[{id:'existing'}];repo.writeState(s);return project.project.id;});}
function adapter(){const complete=async()=>JSON.stringify(metadata());complete.prose=async()=>body;complete.review=async()=>'{"issues":[]}';return complete;}

test('model-selected new clues survive while explicitly classified completed facts are omitted without changing prose or filling state',async()=>{
  await repo.withProject(fixture(),async()=>{const complete=async()=>{const m=metadata();m.candidates[0].data.newThreads=[{description:'安禾已经查阅封签',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null},{description:'事故原因尚待核查',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null}];return JSON.stringify(m);};complete.prose=async()=>body;complete.review=async()=>'{"issues":[]}';complete.newThreadSelect=async p=>JSON.stringify({decisions:p.claims.map((t,i)=>({threadId:t.id,decision:i===0?'omit_completed_fact':'keep_new_thread',reason:i===0?'本章已完成的查阅事件':'正文尚未解释事故原因'}))});
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(d.data.content,body);assert.equal(d.data.threads.length,1);assert.equal(d.data.threads[0].description,'事故原因尚待核查');assert.deepEqual(JSON.parse(d.fields.threads),d.data.threads);assert.equal(d.generation.newThreadSelections[0].choices.length,2);assert.equal(d.review.newThreadSelection.status,'passed');
  });
});

test('full target is required and whitespace cannot inflate a chapter',()=>{
  assert.throws(()=>checkLength('字'.repeat(599)+'\n '.repeat(500),600),/当前599/);
  assert.equal(checkLength('字'.repeat(600),600),600);
});
test('a short prose draft is expanded by the model before metadata and bound unchanged',async()=>{
  await repo.withProject(fixture(),async()=>{let calls=0;const complete=adapter();complete.prose=async prompt=>{if(++calls===1)return '短稿。';assert.match(prompt.user,/当前3/);assert.match(prompt.user,/上一稿/);return body;};const result=await novel.generate({step:'chapter'},complete);const d=result.drafts[0];assert.equal(d.data.content,body);assert.equal(d.generation.proseGenerations,2);assert.equal(d.generation.modelCalls,4);assert.equal(repo.readState().assets.length,3);});
});
test('invalid metadata retries without regenerating or changing valid prose',async()=>{
  await repo.withProject(fixture(),async()=>{let proseCalls=0,metaCalls=0;const complete=async prompt=>{assert.match(prompt.sys,/METADATA/);assert.match(prompt.user,/fixedContent/);return ++metaCalls===1?'{broken':JSON.stringify(metadata());};complete.prose=async()=>{proseCalls++;return body;};complete.review=async()=>'{"issues":[]}';const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(proseCalls,1);assert.equal(metaCalls,2);assert.equal(d.data.content,body);assert.equal(d.generation.metadataGenerations,2);});
});
test('metadata cannot supply a replacement body or invented partial state',async()=>{
  await repo.withProject(fixture(),async()=>{const complete=async()=>{const m=metadata();m.candidates[0].data.content='替换正文';return JSON.stringify(m);};complete.prose=async()=>body;await assert.rejects(novel.generate({step:'chapter'},complete),/不得返回或修改content/);assert.equal(repo.readState().drafts.chapter[0].id,'existing');});
});
test('short prose exhaustion preserves prior drafts and never calls metadata',async()=>{
  await repo.withProject(fixture(),async()=>{let proseCalls=0,metaCalls=0;const complete=async()=>{metaCalls++;return '{}';};complete.prose=async()=>{proseCalls++;return '字'.repeat(599);};await assert.rejects(novel.generate({step:'chapter'},complete),/未达完整目标/);assert.equal(proseCalls,4);assert.equal(metaCalls,0);assert.equal(repo.readState().drafts.chapter[0].id,'existing');});
});
test('metadata-only audit conflicts are corrected against the same prose',async()=>{
  await repo.withProject(fixture(),async()=>{let round=0,proseCalls=0;const complete=async()=>{const m=metadata();if(++round===1)m.candidates[0].data.summary='已证明事故原因。';return JSON.stringify(m);};complete.prose=async()=>{proseCalls++;return body;};complete.review=async()=>'{"issues":[]}';complete.stateReview=async()=>round===1?JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:'已证明事故原因。',canonEvidence:'仍不能确定事故原因',message:'推断不可写成定论'}]}):'{"issues":[]}';const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(proseCalls,1);assert.equal(d.data.content,body);assert.match(d.data.summary,/尚未证实/);});
});
test('transient failures retry identical requests with backoff; permanent failures do not',async()=>{
  let calls=0;const delays=[];const stats={modelCalls:0,transportRetries:0,repairs:[]};const prompt={user:'same'};const fn=async p=>{assert.equal(p,prompt);if(++calls<3)throw Object.assign(new Error('busy'),{retryable:true});return 'done';};assert.equal(await callModel(fn,prompt,'prose',stats,()=>{},async ms=>delays.push(ms)),'done');assert.deepEqual(delays,[500,1000]);assert.equal(stats.modelCalls,3);assert.equal(stats.transportRetries,2);
  let bad=0;await assert.rejects(callModel(async()=>{bad++;throw new Error('unauthorized');},prompt,'prose',stats,()=>{},async()=>{}),/unauthorized/);assert.equal(bad,1);
});
test('a source edit during prose generation prevents metadata calls and stale drafts',async()=>{
  await repo.withProject(fixture(),async()=>{let metaCalls=0;const complete=async()=>{metaCalls++;return JSON.stringify(metadata());};complete.prose=async()=>{const s=repo.readState();s.project.idea+='变更';repo.writeState(s);return body;};await assert.rejects(novel.generate({step:'chapter'},complete),/资料已修改/);assert.equal(metaCalls,0);assert.equal(repo.readState().drafts.chapter[0].id,'existing');});
});
test('explicit schema incompatibility falls back once without rewriting prose or skipping validation',async()=>{
  const stats={modelCalls:0,transportRetries:0,repairs:[]};let count=0;
  const fn=async prompt=>{if(++count===1){assert.ok(prompt.schema);throw Object.assign(new Error('json_schema unsupported'),{unsupportedFormat:true});}assert.equal(prompt.schema,undefined);return '{"candidates":[]}';};
  assert.equal(await callModel(fn,{user:'metadata',schema:{name:'test'}},'metadata',stats,()=>{}),'{"candidates":[]}');assert.equal(stats.modelCalls,2);assert.equal(stats.repairs[0].kind,'format-fallback');
  const prompt={user:'metadata',schema:{name:'test'}};let failures=0;await assert.rejects(callModel(async()=>{failures++;throw Object.assign(new Error('unsupported'),{unsupportedFormat:true});},prompt,'metadata',stats,()=>{}),/unsupported/);assert.equal(failures,2);
});
test('custody audit removes an already handed-over item through model extraction while preserving prose',async()=>{
  await repo.withProject(fixture(),async()=>{
    const prose='安禾把封签交给调查员保管，只留下交接回执。'.repeat(40);let round=0,proseCalls=0;
    const complete=async()=>{const m=metadata();m.candidates[0].data.snapshots.characters[0].newPossessions=[{name:++round===1?'封签':'交接回执',evidenceId:'s1'}];return JSON.stringify(m);};
    complete.prose=async()=>{proseCalls++;return prose;};complete.review=async()=>'{"issues":[]}';
    complete.stateReview=async()=>round===1?JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:'封签',canonEvidence:'安禾把封签交给调查员保管',message:'封签已由调查员保管，不能仍列为安禾持有'}]}):'{"issues":[]}';
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(proseCalls,1);assert.equal(d.data.content,prose);assert.deepEqual(d.data.snapshots.characters[0].possessions,['交接回执']);assert.equal(d.review.stateCustody.status,'passed');assert.equal(d.generation.metadataGenerations,2);assert.equal(d.generation.modelCalls,6);
  });
});
test('rechecking an existing draft reuses its saved prose and rejects edits during extraction',async()=>{
  await repo.withProject(fixture(),async()=>{
    const complete=adapter();const first=(await novel.generate({step:'chapter'},complete)).drafts[0];
    complete.prose=async()=>{throw new Error('must not rewrite');};complete.stateReview=async()=>'{"issues":[]}';
    const next=(await novel.generate({step:'chapter',reextractDraftId:first.id},complete)).drafts[0];assert.equal(next.data.content,body);assert.equal(next.generation.proseGenerations,0);assert.equal(next.generation.reusedDraftId,first.id);assert.equal(next.review.stateCustody.status,'passed');
    const changing=async()=>{const s=repo.readState();s.drafts.chapter[0].data.summary='并发修改';repo.writeState(s);return JSON.stringify(metadata());};changing.prose=complete.prose;
    await assert.rejects(novel.generate({step:'chapter',reextractDraftId:next.id},changing),/来源草稿发生变化/);assert.equal(repo.readState().drafts.chapter[0].data.summary,'并发修改');
  });
});
test('an existing prose recheck cannot silently rewrite a body conflict',async()=>{
  await repo.withProject(fixture(),async()=>{const complete=adapter();const first=(await novel.generate({step:'chapter'},complete)).drafts[0];complete.prose=async()=>{throw new Error('must not rewrite');};complete.review=async()=>JSON.stringify({issues:[{candidateIndex:0,type:'continuity',evidence:'仍不能确定事故原因',canonEvidence:'调查事故',message:'测试正文冲突'}]});await assert.rejects(novel.generate({step:'chapter',reextractDraftId:first.id},complete),/正文存在需修订/);assert.equal(repo.readState().drafts.chapter[0].id,first.id);assert.equal(repo.readState().drafts.chapter[0].data.content,body);});
});
test('transferred items cannot be hidden in possession annotations while receipts remain valid',async()=>{
  const parse=possessions=>{const d=metadata().candidates[0].data;d.content=body;d.threads=[];d.snapshots.characters[0].possessions=possessions;return novel.worker({action:'parse',step:'chapter',raw:JSON.stringify({candidates:[{label:'测试',data:d}]}),chapterNumber:1,settings:{wordsPerChapter:600},characterIds:['c']});};
  await assert.rejects(parse(['封签（原件已移交）']),/当前持有物不能/);
  assert.deepEqual((await parse(['封签移交回执'])).candidates[0].data.snapshots.characters[0].possessions,['封签移交回执']);
});
test('unbounded audit commentary cannot drive repeated chapter rewrites',()=>{
  const report={issues:[{candidateIndex:0,type:'state',evidence:'封签',canonEvidence:'调查',message:'讨论'.repeat(121)}]};
  assert.throws(()=>parseReview(JSON.stringify(report),{user:'调查'},[{data:{content:'封签'}}]),/message超过240/);
});

test('an explicitly consistent finding is rejected as an invalid issue instead of driving a rewrite',()=>{
  const issue={candidateIndex:0,type:'rule',evidence:'代价不可逆',canonEvidence:'代价不可逆',message:'表述与设定一致，非矛盾；此处无实质冲突。'};
  for(const message of [issue.message,'正文与元数据对应，无误。','正文已经接收，状态一致。'])assert.throws(()=>parseReview(JSON.stringify({issues:[{...issue,message}]}),{user:'代价不可逆'},[{data:{content:'代价不可逆'}}]),/无冲突结论列入issues/);
});

test('identical evidence cannot be presented as two conflicting statements',()=>{
  const issue={candidateIndex:0,type:'state',evidence:'旧记录仍待核查',canonEvidence:'旧记录仍待核查',message:'两处记载存在冲突'};
  assert.throws(()=>parseReview(JSON.stringify({issues:[issue]}),{user:'旧记录仍待核查'},[{data:{content:'旧记录仍待核查'}}]),/同一引文与自身/);
});
test('semantic corrections can use the remaining extraction budget without regenerating prose',async()=>{
  await repo.withProject(fixture(),async()=>{let round=0,proseCalls=0;const complete=async prompt=>{round++;if(round>=3){assert.match(prompt.user,/需要继续核对状态1/);assert.match(prompt.user,/需要继续核对状态2/);}return JSON.stringify(metadata());};complete.prose=async()=>{proseCalls++;return body;};complete.review=async()=>'{"issues":[]}';complete.stateReview=async()=>round<4?JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:'尚未查明原因',canonEvidence:'仍不能确定事故原因',message:'需要继续核对状态'+round}]}):'{"issues":[]}';const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(proseCalls,1);assert.equal(d.generation.metadataGenerations,4);assert.equal(d.generation.attempts,4);assert.equal(d.review.stateCustody.status,'passed');});
});
test('rewritten prose starts fresh evidence extraction without stale metadata instructions',async()=>{
  await repo.withProject(fixture(),async()=>{let proseCalls=0,metadataCalls=0;const complete=async prompt=>{metadataCalls++;if(proseCalls===2)assert.doesNotMatch(prompt.user,/待纠正的上一轮输出/);return JSON.stringify(metadata());};complete.prose=async()=>{proseCalls++;return proseCalls===1?body:body.replaceAll('查阅','重新查阅');};complete.review=async()=>proseCalls===1?JSON.stringify({issues:[{candidateIndex:0,type:'continuity',evidence:'仍不能确定事故原因',canonEvidence:'调查事故',message:'需要改正文源句'}]}):'{"issues":[]}';const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(d.generation.proseGenerations,2);assert.equal(d.data.content,body.replaceAll('查阅','重新查阅'));assert.equal(metadataCalls,1);});
});
test('a dedicated consequence conflict rewrites prose before state extraction and cannot rewrite a reused draft',async()=>{
  await repo.withProject(fixture(),async()=>{
    let proseCalls=0,metadataCalls=0;
    const bad='霜门选中了安禾，代价却落在弟弟身上。'.repeat(40),good='霜门选中了弟弟，他失去了对安禾的记忆。'.repeat(40);
    const complete=adapter();complete.prose=async()=>++proseCalls===1?bad:good;
    const extract=complete;const wrapped=async p=>{metadataCalls++;return extract(p);};Object.assign(wrapped,complete);
    wrapped.consequenceReview=async p=>p.user.includes(bad)?JSON.stringify({issues:[{candidateIndex:0,type:'rule',evidence:'代价却落在弟弟身上',canonEvidence:'霜门选中了安禾',message:'代价承受者与被选中者不一致'}]}):'{"issues":[]}';
    const d=(await novel.generate({step:'chapter'},wrapped)).drafts[0];
    assert.equal(d.data.content,good);assert.equal(proseCalls,2);assert.equal(metadataCalls,1);assert.equal(d.review.consequences.status,'passed');assert.ok(d.generation.repairs.some(x=>x.stage==='consequence-review'));
    wrapped.consequenceReview=async()=>JSON.stringify({issues:[{candidateIndex:0,type:'rule',evidence:'霜门选中了弟弟',canonEvidence:'调查事故',message:'测试代价冲突不得静默重写来源正文'}]});
    await assert.rejects(novel.generate({step:'chapter',reextractDraftId:d.id},wrapped),/正文存在需修订/);assert.equal(repo.readState().drafts.chapter[0].data.content,good);assert.equal(proseCalls,2);
  });
});
test('a retelling of prior chapters is rejected despite punctuation edits, while new scenes may quote short passages',()=>{
  const old='安禾走进仓库，发现传感器在雪中结霜。她打开记录器，核对昨日的读数。'.repeat(25);
  assert.throws(()=>checkContinuation(old.replaceAll('，','').replaceAll('。',''),[{content:old}]),/重述已确认前章内容过多/);
  const fresh='天亮后季衡驾驶救援艇穿过冰河，向远处的信号塔发出应答。'.repeat(35)+old.slice(0,100);
  assert.doesNotThrow(()=>checkContinuation(fresh,[{content:old}]));
});
test('independent verification drops unsupported audit claims but preserves supported conflicts for rewriting',async()=>{
  for(const supported of [false,true])await repo.withProject(fixture(),async()=>{
    let proseCalls=0,verifyCalls=0;const complete=adapter();complete.prose=async()=>{proseCalls++;return body;};
    complete.review=async()=>proseCalls===1?JSON.stringify({issues:[{candidateIndex:0,type:'causality',evidence:'仍不能确定事故原因',canonEvidence:'调查事故',message:'测试审阅指控'}]}):'{"issues":[]}';
    complete.auditVerification=async()=>{verifyCalls++;return JSON.stringify({verdicts:[{index:0,decision:supported?'correct_candidate':'dismiss_finding',reason:supported?'测试证据支持，应重写':'测试指控无据，不应改写正文'}]});};
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(proseCalls,supported?2:1);assert.equal(verifyCalls,1);
    assert.equal(d.generation.repairs.some(x=>x.kind==='unsupported-finding'),!supported);assert.equal(d.data.content,body);
  });
});
test('creator guidance is explicit for prose but future plans and author secrets cannot fill extracted facts',async()=>{
  await repo.withProject(fixture(),async()=>{
    const s=repo.readState();s.assets.find(a=>a.type==='character').data.secret='AUTHOR_SECRET_ONLY';s.assets.find(a=>a.type==='character').data.endBelief='AUTHOR_ENDPOINT_ONLY';s.assets.find(a=>a.type==='outline').data.arcs[0].units[0].chapters[0].plotPoints=['FUTURE_PLAN_ONLY'];repo.writeState(s);
    const complete=async p=>{assert.doesNotMatch(p.user,/FEEDBACK_ONLY|AUTHOR_SECRET_ONLY|AUTHOR_ENDPOINT_ONLY|FUTURE_PLAN_ONLY/);return JSON.stringify(metadata());};
    complete.prose=async p=>{assert.match(p.user,/FEEDBACK_ONLY/);assert.match(p.user,/AUTHOR_SECRET_ONLY/);const start=p.user.indexOf('{"chapterNumber"');const end=p.user.indexOf('\n',start);const payload=JSON.parse(p.user.slice(start,end));assert.equal(payload.context.creatorNote,undefined);return body;};
    complete.review=async()=>'{"issues":[]}';
    const d=(await novel.generate({step:'chapter',note:'FEEDBACK_ONLY'},complete)).drafts[0];assert.equal(d.data.content,body);
  });
});
test('state extraction receives compact prior facts instead of old full bodies or stale revision text',()=>{
  const prepared={settings:{totalChapters:2,wordsPerChapter:600},context:{project:{id:'p',name:'书',idea:'AUTHOR_GOAL'},characterRegistry:[{assetId:'c',name:'安禾'}],confirmedAssets:[{type:'world',data:{rules:[{rule:'代价不可逆'}]}}],chapterPlan:{number:2,goal:'FUTURE_ONLY'},confirmedChapters:[{number:1,content:'OLD_BODY_ONLY',snapshots:{world:{facts:['父亲名为季衡。']}}}],previousChapter:{content:'PREVIOUS_BODY_ONLY'},revisionTarget:{content:'STALE_REVISION_ONLY'},previousChapterSummaries:[{number:1,summary:'已确认前章摘要'}],threads:[],snapshots:{characters:[]}}};
  const p=metadataPrompt(prepared,'安禾在今晨提交证据。');assert.doesNotMatch(p.user,/OLD_BODY_ONLY|PREVIOUS_BODY_ONLY|STALE_REVISION_ONLY|AUTHOR_GOAL|FUTURE_ONLY/);assert.match(p.user,/父亲名为季衡/);assert.match(p.user,/已确认前章摘要/);assert.match(p.user,/安禾在今晨提交证据/);assert.equal(prepared.context.confirmedChapters[0].content,'OLD_BODY_ONLY');
});
test('a dedicated payoff conflict reextracts metadata against unchanged prose instead of forcing an unsupported resolution',async()=>{
  await repo.withProject(fixture(),async()=>{
    let rounds=0,proseCalls=0,payoffCalls=0;
    const complete=async()=>{const m=metadata();m.candidates[0].data.newThreads=[{description:'安禾是否已坦白失误？',status:++rounds===1?'resolved':'open',evidenceIds:['s1'],resolutionEvidenceId:rounds===1?'s1':null}];return JSON.stringify(m);};
    complete.prose=async()=>{proseCalls++;return body;};complete.review=async()=>'{"issues":[]}';
    complete.threadReview=async prompt=>{payoffCalls++;return JSON.stringify({decisions:[{threadId:prompt.claims[0].id,evidenceConclusion:'does_not_address_question',reason:'未查明原因不能证明已经坦白失误'}]});};
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(d.data.content,body);assert.equal(proseCalls,1);assert.equal(rounds,2);assert.equal(payoffCalls,1);assert.equal(d.data.threads[0].status,'open');assert.equal(d.review.threadPayoffs.status,'not-needed');assert.ok(d.generation.repairs.some(r=>r.error?.includes('伏笔回收证据不对应')));
  });
});

test('rejected payoff quotes cannot oscillate back into the same question and semantic retries omit rejected JSON',async()=>{
  await repo.withProject(fixture(),async()=>{
    let rounds=0,proseCalls=0,payoffCalls=0;
    const complete=async prompt=>{rounds++;if(rounds>1){assert.doesNotMatch(prompt.user,/REJECTED_OUTPUT_ANCHOR/);assert.match(prompt.user,/固定正文/);}const m=metadata();if(rounds<3)m.candidates[0].data.summary='REJECTED_OUTPUT_ANCHOR';m.candidates[0].data.newThreads=[{description:'安禾是否已坦白失误？',status:rounds<3?'resolved':'open',evidenceIds:['s1'],resolutionEvidenceId:rounds<3?'s1':null}];return JSON.stringify(m);};
    complete.prose=async()=>{proseCalls++;return body;};complete.review=async()=>'{"issues":[]}';
    complete.threadReview=async prompt=>{payoffCalls++;return JSON.stringify({decisions:[{threadId:prompt.claims[0].id,evidenceConclusion:'does_not_address_question',reason:'所选引文无法证明已经坦白'}]});};
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(rounds,3);assert.equal(payoffCalls,1);assert.equal(proseCalls,1);assert.equal(d.data.content,body);assert.equal(d.data.threads[0].status,'open');assert.ok(d.generation.repairs.some(r=>r.error?.includes('不要重复提交被否决')));
  });
});

test('feedback rewrites the selected pending prose without promoting it to confirmed history',async()=>{
  await repo.withProject(fixture(),async()=>{
    const complete=adapter();const first=(await novel.generate({step:'chapter'},complete)).drafts[0];
    const revised=body+'\n她在本次陈述表上签下姓名。';
    complete.prose=async prompt=>{assert.match(prompt.user,/修正本次签字动作/);assert.ok(prompt.user.includes(JSON.stringify({prior:body})));const i=prompt.user.indexOf('{"chapterNumber"'),j=prompt.user.indexOf('\n',i);const context=JSON.parse(prompt.user.slice(i,j)).context;assert.equal(context.confirmedChapters.length,0);return revised;};
    const next=(await novel.generate({step:'chapter',rewriteDraftId:first.id,note:'修正本次签字动作'},complete)).drafts[0];
    assert.equal(next.data.content,revised);assert.equal(next.generation.rewriteDraftId,first.id);assert.equal(next.generation.rewriteFromProseHash,require('node:crypto').createHash('sha256').update(body).digest('hex'));assert.equal(next.generation.proseGenerations,1);assert.notEqual(next.id,first.id);assert.equal(repo.readState().assets.length,3);
  });
});

test('pending prose rewrites reject foreign drafts, mixed recheck modes and concurrent edits',async()=>{
  let first;
  await repo.withProject(fixture(),async()=>{
    const complete=adapter();first=(await novel.generate({step:'chapter'},complete)).drafts[0];
    await assert.rejects(novel.generate({step:'chapter',rewriteDraftId:first.id,reextractDraftId:first.id},complete),/不能同时请求/);
    complete.prose=async()=>{const s=repo.readState();s.drafts.chapter[0].data.summary='并发修改';repo.writeState(s);return body;};
    await assert.rejects(novel.generate({step:'chapter',rewriteDraftId:first.id,note:'修订'},complete),/来源草稿发生变化/);assert.equal(repo.readState().drafts.chapter[0].data.summary,'并发修改');
  });
  await repo.withProject(fixture(),async()=>{await assert.rejects(novel.generate({step:'chapter',rewriteDraftId:first.id,note:'修订'},adapter()),/不属于当前项目/);assert.equal(repo.readState().drafts.chapter[0].id,'existing');});
});

test('focused thread selection owns only thread updates and leaves the legacy metadata schema intact',()=>{
  const prepared={settings:{totalChapters:2,wordsPerChapter:600},context:{chapterPlan:{number:2},characterRegistry:[{assetId:'c',name:'安禾'}],confirmedAssets:[],threads:[{id:'t',description:'是否已坦白？',status:'open',developments:[{chapterNumber:1,evidence:'她仍在逃避。'}]}],snapshots:{characters:[]}}};
  const p=metadataPrompt(prepared,'她签下了姓名。','',true),legacy=metadataPrompt(prepared,'她签下了姓名。');
  assert.equal(p.schema.schema.properties.candidates.items.properties.data.properties.threadUpdates,undefined);
  assert.ok(legacy.schema.schema.properties.candidates.items.properties.data.properties.threadUpdates);
  const t=threadSelectionPrompt(prepared,'她签下了姓名。');assert.equal(t.schema.schema.properties.threadUpdates.minItems,1);assert.match(t.user,/她仍在逃避/);assert.match(t.user,/是否已坦白/);assert.match(t.user,/她签下了姓名/);
  assert.deepEqual(parseThreadSelection('{"threadUpdates":[]}'),[]);
  assert.throws(()=>parseThreadSelection('{"threadUpdates":[]}',prepared.context.threads),/逐项判断全部未解旧ID/);
  assert.throws(()=>parseThreadSelection('{"threadUpdates":[],"newThreads":[]}'),/只返回对象/);
});

test('focused schema excludes a rejected payoff only for its original question and leaves model-selected open decisions available',()=>{
  const prepared={settings:{totalChapters:2},context:{chapterPlan:{number:2},characterRegistry:[{assetId:'c'}],threads:[{id:'a',description:'是否坦白？',status:'open'},{id:'b',description:'是否离开？',status:'open'}],snapshots:{characters:[]}}};
  const rejected=new Map([[JSON.stringify(['a','是否坦白？']),new Set(['她离开了。'])]]);
  const p=threadSelectionPrompt(prepared,'她离开了。她签下陈述。','',rejected),branches=p.schema.schema.properties.threadUpdates.items.anyOf;
  const branch=(id,decision)=>branches.find(x=>x.properties.id.enum[0]===id&&x.properties.resolutionDecision.enum[0]===decision);
  assert.ok(!branch('a','resolve_from_evidence').properties.resolutionEvidenceId.enum.includes('s1'));
  assert.ok(branch('b','resolve_from_evidence').properties.resolutionEvidenceId.enum.includes('s1'));
  assert.ok(branch('a','resolve_from_evidence').properties.resolutionEvidenceId.enum.includes('p1'));
  assert.equal(branch('a','leave_open').properties.resolutionEvidenceId.type,'null');
});

test('a focused model supplies old-thread decisions while the core model supplies snapshots and the compiler preserves history',async()=>{
  await repo.withProject(fixture(),async()=>{
    const first=(await novel.generate({step:'chapter'},adapter())).drafts[0];
    const old={id:'t',description:'安禾是否会向调查员坦白过失？',status:'open',plantedChapter:1,resolvedChapter:null,developments:[{chapterNumber:1,evidence:'她仍在逃避。'}]};
    const s=repo.readState();s.novelSettings.totalChapters=2;s.assets.find(a=>a.type==='outline').data.arcs[0].units[0].chapters.push({number:2,title:'坦白',goal:'说明过失',characterIds:['c'],plotPoints:['签署陈述'],wordTarget:600});
    s.assets.push({id:'accepted-1',type:'chapter',revision:1,data:{...first.data,threads:[old]},fields:{...first.fields,threads:JSON.stringify([old])}});s.drafts.chapter=[];repo.writeState(s);
    const previous=JSON.stringify(s.assets.at(-1));const prose='天亮后，安禾在审查室向调查员承认自己当年的错误，并亲手签下陈述表。'.repeat(35);let selections=0;
    const complete=async prompt=>{assert.match(prompt.sys,/NOVEL_CORE_METADATA/);const m=metadata(),d=m.candidates[0].data;d.chapterNumber=2;d.summary='安禾向调查员承认过失并签署陈述';d.scenes=['审查室'];d.plotBeats=['承认过失','签署'];d.snapshots.world={setting:'审查室',time:'次日清晨',facts:['安禾已经签署陈述']};d.snapshots.chapter={majorEvents:['如实坦白'],openQuestions:[]};d.snapshots.characters[0].inventoryDecisions=[{itemId:'c:1',custody:'kept',evidenceId:null}];d.snapshots.characters[0].newPossessions=[];delete d.threadUpdates;return JSON.stringify(m);};
    complete.prose=async()=>prose;complete.review=async()=>'{"issues":[]}';complete.threadSelect=async prompt=>{selections++;assert.match(prompt.user,/她仍在逃避/);return JSON.stringify({threadUpdates:[{id:'t',resolutionDecision:'resolve_from_evidence',evidenceIds:['s1'],resolutionEvidenceId:'s1'}]});};complete.threadReview=async prompt=>JSON.stringify({decisions:prompt.claims.map(t=>({threadId:t.id,evidenceConclusion:'supports_affirmative_answer',reason:'本章已经如实坦白并签署'}))});
    const d=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(d.data.content,prose);assert.equal(selections,1);assert.equal(d.generation.threadGenerations,1);assert.equal(d.generation.threadExtractionMode,'focused-model');assert.equal(d.data.threads[0].status,'resolved');assert.deepEqual(d.data.threads[0].developments[0],old.developments[0]);assert.equal(JSON.stringify(repo.readState().assets.at(-1)),previous);
  });
});

test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
