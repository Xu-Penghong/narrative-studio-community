const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const novel = require('./novel-domain');
const ai = require('./wizard-ai');
const base = 'http://127.0.0.1:' + process.env.TEST_PORT;
async function req(route, id, body) {
  const r = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(id ? { 'X-Project-Id': id } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
}
const world = { era: '远未来', geography: '卫星基地', tone: '克制', conflict: '能源与信任', rules: [{ id: 'rule-1', rule: '能源有限', explanation: '交易有代价' }], factions: [] };
const character = { name: '安禾', role: '工程师', appearance: '灰衣', voice: '短句', personality: '谨慎', values: '诚实', desires: '救人', fears: '失约', blindSpot: '过度承担', nonNegotiable: '不伤害他人', sacrifice: '职位', startBelief: '独行', endBelief: '协作', secret: '曾误判', backstory: '远航', arc: '学会信任', relationships: [] };

test('novel accepts an exact candidates envelope without weakening validation', async()=>{
  const parse = value => novel.worker({action:'parse',step:'character',raw:JSON.stringify(value),characterIds:[]});
  const result = await parse({candidates:[{label:'原始人物',data:character}]});
  assert.equal(result.candidates[0].data.name,character.name);
  assert.equal((await parse({label:'单个候选',data:character})).candidates.length,1);
  await assert.rejects(parse({label:'无效',data:{name:'缺少必填'}}), /必须|不能为空/);
  await assert.rejects(parse({candidates:[{label:'无效',data:{name:'缺少必填'}}]}), /必须|不能为空/);
  await assert.rejects(parse({candidates:[],extra:true}), /候选/);
});
function outline(cid) { return { title: '灯塔', summary: '修复基地', arcs: [{ id: 'arc-1', title: '归航', units: [{ id: 'unit-1', title: '修复', chapters: [1,2,3].map(number => ({ number, title: '测试章' + number, goal: '修复' + number, plotPoints: ['推进'], characterIds: [cid], wordTarget: 600 })) }] }] }; }
function expectedChapterInventory(number){return number>=2?['样本']:[];}
function chapter(number, cid) { return { chapterNumber: number, title: '第' + number + '章', content: ({1:'安禾检查了第1层的电路，记录发现并与同伴商量。',2:'救援艇驶过冰河，季衡根据示踪信号调整航向。安禾在码头接应，清点取回的样本。',3:'灯塔送回失踪船队的导航记录。安禾将核验结论交给值班员，协作完成搜救任务。'}[number]).repeat(40), summary: '安禾修复第' + number + '层，承诺继续检查。', scenes: ['基地'], plotBeats: ['修复'], snapshots: { world: { setting: '第' + number + '层', time: '第' + number + '天', facts: ['修复' + number + '层'] }, chapter: { majorEvents: ['修复'], openQuestions: ['失踪的船'] }, characters: [{ characterId: cid, emotion: '镇定', goal: '找到船', relationships: {}, possessions:number>=2?['样本']:[] }] }, threads: [{ id: 'missing-ship', description: '失踪的船', status: number === 3 ? 'resolved' : 'open', plantedChapter: 1, resolvedChapter: number === 3 ? 3 : null, resolutionEvidence: number === 3 ? '灯塔送回失踪船队的导航记录' : '' }] }; }

test('novel worker validates exact outline counts, foreign character refs and full chapter length', async () => {
  const parse = (step, data, extra = {}) => novel.worker({ action: 'parse', step, raw: JSON.stringify([{ label: '测试', data }]), chapterNumber: 1, settings: { totalChapters: 3, wordsPerChapter: 600 }, characterIds: ['c1'], ...extra });
  assert.equal((await parse('outline', outline('c1'))).candidates[0].data.arcs[0].units[0].chapters.length, 3);
  await assert.rejects(parse('outline', outline('c1'), { settings: { totalChapters: 2, wordsPerChapter: 600 } }), /章数/);
  await assert.rejects(parse('outline', outline('foreign')), /人物引用/);
  await assert.rejects(parse('chapter', { ...chapter(1, 'c1'), content: '太短' }), /400/);
  const data = chapter(1, 'c1'); data.content += '结尾关键事实'.repeat(4000);
  const result = await parse('chapter', data);
  assert.equal(result.candidates[0].fields.content, data.content);
  await assert.rejects(parse('chapter', { ...chapter(1, 'c1'), threads: [] }, { previousThreads: [{ id: 'missing-ship', status: 'open', plantedChapter: 1 }] }), /伏笔遗漏/);
  await assert.rejects(parse('chapter', chapter(2, 'c1'), { chapterNumber: 2, previousThreads: [{ id: 'missing-ship', status: 'resolved', plantedChapter: 1, resolvedChapter: 1 }] }), /不能重新开放/);
});

test('context preserves full rules and refuses oversized context instead of silently truncating', async () => {
  const long = '规则'.repeat(500) + '末尾不可丢失';
  assert.match(ai.buildContext({ assets: [{ type: 'world', fields: { rules: long } }] }), /末尾不可丢失/);
  assert.throws(() => ai.buildContext({ assets: [{ type: 'world', fields: { rules: 'x'.repeat(100001) } }] }), /预算/);
  const state = { project: { idea: '新星球' }, assets: [{ id: 'w', type: 'world', fields: { rules: long } }] };
  const prepared = await novel.worker({ action: 'prepare', step: 'world', state, chapterNumber: 1 });
  assert.match(prepared.prompt.user, /末尾不可丢失/);
  assert.doesNotMatch(prepared.prompt.user, /妖怪小区|林栖|潮汐夜市/);
});

test('novel HTTP three-chapter review/accept/revise cycle remains isolated and persists references', async t => {
  let cid, selectedStep = 'world', number = 1, responseOverride, release, arrived, busyProse = true, schemaUnavailable = true;
  const prompts = [], bodyAuditPrompts = [], eventPrompts=[], verificationPrompts=[];
  const provider = http.createServer(async (request, response) => {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const requestData = JSON.parse(raw);
    const proseRequest=requestData.messages[0]?.content.includes('NOVEL_CHAPTER_PROSE');
    const metadataRequest=requestData.messages[0]?.content.includes('NOVEL_CHAPTER_METADATA');
    const coreMetadataRequest=requestData.messages[0]?.content.includes('NOVEL_CORE_METADATA');
    const discoverySeparated=requestData.messages[0]?.content.includes('NOVEL_SEPARATE_DISCOVERY');
    const discoveryRequest=requestData.messages[0]?.content.includes('NOVEL_CHAPTER_DISCOVERY');
    const threadRequest=requestData.messages[0]?.content.includes('NOVEL_THREAD_SELECTION');
    const payoffRequest=requestData.messages[0]?.content.includes('NOVEL_PAYOFF_REVIEW');
    const newThreadRequest=requestData.messages[0]?.content.includes('NOVEL_NEW_THREAD_SELECTION');
    const verdictRequest=requestData.messages[0]?.content.includes('NOVEL_STATE_VERDICTS');
    const eventRequest=requestData.messages[0]?.content.includes('NOVEL_PERSON_INVENTORY_EVENTS');
    const verdictVerificationRequest=requestData.messages[0]?.content.includes('NOVEL_STATE_VERDICT_VERIFICATION');
    const rootProperties=requestData.response_format?.json_schema?.schema?.properties||{};
    const source=firstKey=>{
      const user=requestData.messages.at(-1).content,start=user.indexOf('{"'+firstKey+'"');assert.ok(start>=0,'known fixture prompt payload: '+firstKey);
      return JSON.parse(user.slice(start).split('\n已发现需保持修复的问题：')[0]);
    };
    const expectedInventory=()=>chapter(number,cid).snapshots.characters[0].possessions;
    if(requestData.messages[0]?.content.match(/REVIEW|VERIFICATION/))assert.equal(requestData.max_tokens,8192,'review uses the configured larger budget');
    if(metadataRequest)assert.equal(requestData.temperature,0,'fixed-prose state extraction uses deterministic model settings');
    if(proseRequest) assert.equal(requestData.response_format,undefined);
    else if(metadataRequest && requestData.response_format.type==='json_schema'){
      assert.deepEqual(requestData.response_format.json_schema.schema.properties.candidates.items.properties.data.properties.snapshots.properties.characters.items.properties.characterId.enum,[cid]);
      if(schemaUnavailable){schemaUnavailable=false;response.writeHead(400,{'Content-Type':'application/json'});return response.end(JSON.stringify({error:{message:'response_format json_schema is not supported'}}));}
    }else if(rootProperties.controlledObjects){
      assert.equal(requestData.max_tokens,8192);assert.equal(requestData.response_format.json_schema.strict,true);
      const p=source('chapterNumber');assert.equal(p.targetCharacter.characterId,cid);assert.equal(p.fixedContent,chapter(number,cid).content);
      const previous=p.targetInventory.items,controlledObjects=expectedInventory().filter(name=>!previous.some(item=>item.name===name)).map(name=>{
        const unit=p.evidenceUnits.find(unit=>unit.id.startsWith('s')&&unit.text==='安禾在码头接应，清点取回的样本。');assert.ok(unit,'sample acquisition is present in the fixture prose');assert.ok(unit.text.includes(name));
        return {name,evidenceId:unit.id,controlMode:'carried'};
      });
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({inventoryDecisions:previous.map(item=>({itemId:item.id,custody:'kept',evidenceId:null})),controlledObjects})}}]}));
    }else if(rootProperties.carried&&rootProperties.personalStorage&&rootProperties.workDocuments){
      assert.equal(requestData.max_tokens,8192);
      const p=source('characterId');assert.equal(p.characterId,cid);assert.deepEqual(p.currentInventory,expectedInventory());
      const items=expectedInventory().map(name=>{const unit=p.evidenceUnits.find(unit=>unit.id.startsWith('s')&&unit.text==='安禾在码头接应，清点取回的样本。');if(!unit)assert.ok(p.previousInventory.includes(name),'unmentioned old sample is kept by the same person');return {name,inventoryName:name,evidenceId:unit?.id||'prior_unchanged'};});
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({carried:{checked:true,items},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}})}}]}));
    }else if(eventRequest){
      assert.equal(requestData.max_tokens,8192);assert.equal(requestData.response_format.json_schema.name,'novel_person_inventory_events');assert.equal(requestData.response_format.json_schema.strict,true);
      const p=source('targetCharacter');assert.equal(p.targetCharacter.characterId,cid);assert.equal(p.fixedContent,chapter(number,cid).content);assert.deepEqual(p.currentInventory,expectedInventory());eventPrompts.push(p);
      const checks=p.evidenceUnits.map(unit=>({evidenceId:unit.id,controlledObjects:number===2&&unit.text==='安禾在码头接应，清点取回的样本。'?[{name:'样本',inventoryName:'样本',bucket:'carried'}]:[]}));
      assert.deepEqual(checks.map(check=>check.evidenceId),requestData.response_format.json_schema.schema.properties.checks.items.properties.evidenceId.enum);
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({checks})}}]}));
    }else if(verdictVerificationRequest){
      assert.equal(requestData.response_format.json_schema.name,'novel_state_verdict_verification');
      const p=source('findings');assert.equal(p.fixedContent,chapter(number,cid).content);verificationPrompts.push(p);
      const verdicts=p.findings.map(finding=>{
        assert.equal(finding.claim.kind,'inventory');assert.equal(finding.owner.characterId,cid);assert.deepEqual(finding.claim.value,expectedInventory());assert.match(finding.reportedConclusion,/隔离夹具故意误报/);
        return {index:finding.index,decision:'dismiss_finding',reason:'合成夹具的完整库存正确；样本在第二章取得，第三章未移交，空首章无受控物品。'};
      });
      assert.deepEqual(verdicts.map(verdict=>verdict.index),requestData.response_format.json_schema.schema.properties.verdicts.items.properties.index.enum);
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({verdicts})}}]}));
    }else if(rootProperties.newThreads&&!rootProperties.inventories){
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({newThreads:number===1?[{description:'失踪的船',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null}]:[]})}}]}));
    }else if(discoveryRequest){
      assert.equal(requestData.max_tokens,8192);
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({inventories:[{characterId:cid,inventoryDecisions:[],newPossessions:[]}],newThreads:number===1?[{description:'失踪的船',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null}]:[]})}}]}));
    }else if(verdictRequest){
      assert.equal(requestData.max_tokens,8192);
      const config=requestData.response_format.json_schema;
      assert.equal(config.name,'novel_state_verdicts');
      const ids=config.schema.properties.decisions.items.properties.claimId.enum;
      const evidenceId=config.schema.properties.decisions.items.properties.evidenceId.enum[0];
      const p=source('characterRegistry');assert.deepEqual(p.claims.map(claim=>claim.id),ids);
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({decisions:p.claims.map(claim=>({claimId:claim.id,decision:claim.kind==='inventory'?'not_established':'supported',evidenceId:claim.selectedEvidenceIds?.[0]||(claim.kind!=='inventory'&&claim.priorUnchangedEligible?'prior_unchanged':evidenceId),reason:claim.kind==='inventory'?'隔离夹具故意误报完整库存，以验证独立复核。':'隔离夹具逐项返回显式决定'}))})}}]}));
    }else if(threadRequest){
      assert.equal(requestData.max_tokens,8192);
      const threadUpdates=number>1?[{id:'thread-1-1',resolutionDecision:number===3?'resolve_from_evidence':'leave_open',evidenceIds:number===3?['s1']:[],resolutionEvidenceId:number===3?'s1':null}]:[];
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({threadUpdates})}}]}));
    }else if(newThreadRequest){
      assert.equal(requestData.max_tokens,8192);
      const ids=requestData.response_format.json_schema.schema.properties.decisions.items.properties.threadId.enum;
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({decisions:ids.map(threadId=>({threadId,decision:'keep_new_thread',existingThreadId:null,reason:'隔离夹具保留真正的新问题'}))})}}]}));
    }else if(payoffRequest){
      const ids=requestData.response_format.json_schema.schema.properties.decisions.items.properties.threadId.enum;
      return response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({decisions:ids.map(threadId=>({threadId,evidenceConclusion:'supports_affirmative_answer',reason:'隔离夹具明确作答'}))})}}]}));
    }else if(requestData.response_format?.type==='json_schema'){
      const config=requestData.response_format.json_schema;
      if(config.name.startsWith('novel_')&&config.name.endsWith('_candidates')){
        assert.equal(config.strict,true);assert.equal(config.schema.properties.candidates.items.additionalProperties,false);
        if(selectedStep==='outline')assert.deepEqual(config.schema.properties.candidates.items.properties.data.properties.arcs.items.properties.units.items.properties.chapters.items.properties.characterIds.items.enum,[cid]);
      }else assert.equal(config.schema.properties.issues.type,'array');
    }else assert.deepEqual(requestData.response_format, {type:'json_object'}, 'structured generation and review must request JSON objects');
    prompts.push(requestData.messages.at(-1).content);
    if(requestData.messages[0]?.content.includes('NOVEL_CHAPTER_BODY_REVIEW')) bodyAuditPrompts.push(requestData.messages.at(-1).content);
    if (requestData.messages[0]?.content.match(/NOVEL_CONSISTENCY_REVIEW|NOVEL_STATE_CUSTODY_REVIEW|NOVEL_CONSEQUENCE_REVIEW/)) return response.end(JSON.stringify({choices:[{message:{content:'{"issues":[]}'}}]}));
    if (arrived) { arrived(); await new Promise(resolve => { release = resolve; }); arrived = null; }
    if(proseRequest && busyProse){busyProse=false;response.writeHead(503,{'Content-Type':'text/html'});return response.end('<html>temporarily busy</html>');}
    if(proseRequest) return response.end(JSON.stringify({choices:[{message:{content:chapter(number,cid).content}}]}));
    const data = structuredClone(responseOverride || (selectedStep === 'world' ? world : selectedStep === 'character' ? character : selectedStep === 'outline' ? outline(cid) : chapter(number, cid)));
    if(metadataRequest){
      delete data.content;delete data.threads;
      data.snapshots.characters.forEach(p=>{p.knownFacts=p.knownFacts||[];delete p.possessions;p.inventoryDecisions=[];p.newPossessions=[];});
      data.threadUpdates=number>1?[{id:'thread-1-1',resolutionDecision:number===3?'resolve_from_evidence':'leave_open',evidenceIds:number===3?['s1']:[],resolutionEvidenceId:number===3?'s1':null}]:[];
      if(coreMetadataRequest)delete data.threadUpdates;
      data.newThreads=number===1?[{description:'失踪的船',status:'open',evidenceIds:['s1'],resolutionEvidenceId:null}]:[];
      if(discoverySeparated){delete data.newThreads;for(const p of data.snapshots.characters){delete p.inventoryDecisions;delete p.newPossessions;}}
    }
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify([{ label: '模型草稿', data }]) } }] }));
  });
  provider.listen(0, '127.0.0.1'); await once(provider, 'listening');
  t.after(async () => { release?.(); await fetch(base + '/api/config', { method: 'DELETE' }); provider.close(); });
  const a = (await req('/api/projects', null, { name: '新星球A', idea: '废弃卫星站的救援' })).data.project.id;
  const b = (await req('/api/projects', null, { name: '海底B', idea: '海底侦探' })).data.project.id;
  await fetch(base + '/api/config', { method: 'DELETE' });
  assert.equal((await req('/api/novel/generate', a, { step: 'world' })).status, 503);
  await req('/api/config', null, { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:' + provider.address().port + '/v1', openaiApiKey: 'test-only', openaiModel: 'mock', maxTokens: 8192 });
  assert.equal((await req('/api/novel/settings', a, { totalChapters: 3, wordsPerChapter: 600 })).status, 200);
  const generate = async (step, extra = {}) => { selectedStep = step; const r = await req('/api/novel/generate', a, { step, ...extra }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data.drafts[0]; };
  const accept = async (step, draft) => { const r = await req('/api/wizard/accept', a, { step, draft }); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
  await accept('world', await generate('world'));
  cid = (await accept('character', await generate('character'))).id;
  await accept('outline', await generate('outline'));
  const invalidOutline = await generate('outline');
  const altered = structuredClone(invalidOutline); altered.data.title = '未保存篡改';
  assert.equal((await req('/api/wizard/accept', a, { step: 'outline', draft: altered })).status, 409);
  // Old index clients must still go through novel candidate validation and metadata.
  const viaIndex = await req('/api/wizard/accept', a, { step: 'outline', draft: 0 });
  assert.equal(viaIndex.status, 200); assert.ok(viaIndex.data.data.arcs);
  const first = [];
  for (number = 1; number <= 3; number++) {
    let draft = await generate('chapter');
    assert.equal(draft.review.stateVerdicts.status,'passed');assert.ok(draft.generation.stateVerdicts.at(-1).decisions.length);
    assert.equal(draft.review.inventoryCompleteness.status,'passed');assert.equal(draft.generation.discoveryExtractionMode,'per-person-controlled-objects');
    assert.deepEqual(draft.data.snapshots.characters[0].possessions,expectedChapterInventory(number));
    const event=draft.generation.inventoryReviews.at(-1).eventObservations;assert.equal(event.checks.length,eventPrompts.at(-1).evidenceUnits.length);assert.equal(event.observations.carried.items.length,number===2?1:0);
    assert.ok(draft.generation.stateVerdictVerifications.at(-1).verdicts.every(verdict=>verdict.decision==='dismiss_finding'));assert.ok(verificationPrompts.length>=number);
    if(number===1){assert.equal(draft.generation.transportRetries,1);assert.equal(draft.generation.proseGenerations,1);assert.equal(draft.generation.pipeline,'prose-then-state');assert.ok(draft.generation.repairs.some(r=>r.kind==='format-fallback'));}
    assert.equal((await req('/api/novel/state', a)).data.chapters.length, number - 1, 'generation must not accept chapters');
    if (number === 1) {
      const changed = structuredClone(draft.data); changed.content += '创作者补充的结尾。'; changed.summary += '补充结尾。';
      const edited = await req('/api/novel/draft', a, { step: 'chapter', id: draft.id, data: changed });
      assert.equal(edited.status, 200); draft = edited.data;
      assert.equal((await req('/api/wizard/accept', b, { step: 'chapter', draft })).status, 409);
    }
    first.push(await accept('chapter', draft));
    assert.equal((await req('/api/wizard/accept', a, { step: 'chapter', draft })).status, 409, 'double accept must not duplicate chapter');
  }
  const summary = (await req('/api/novel/state', a)).data;
  assert.equal(summary.chapters.length, 3); assert.equal(summary.snapshots.world.setting, '第3层'); assert.equal(summary.threads[0].status, 'resolved');
  assert.deepEqual((await req('/api/novel/state', b)).data.chapters, []);
  assert.match(bodyAuditPrompts.at(-1), /安禾修复第1层/); assert.match(bodyAuditPrompts.at(-1), /安禾修复第2层/);
  assert.ok(first[2].sourceRefs.some(ref => ref.assetId === first[1].id && ref.revision === 1));
  const edited = await req('/api/wizard/asset', a, { type: 'chapter', assetId: first[0].id, fields: { ...first[0].fields, content: first[0].fields.content + '手动修改。' } });
  assert.equal(edited.status, 200);
  assert.equal((await req('/api/wizard/state', a)).data.currentStep, 4, 'editing a novel chapter must remain in chapter writing');
  const after = (await req('/api/novel/state', a)).data;
  assert.ok(after.chapters.every(ch => ch.stale)); assert.equal(after.snapshots, null);
  assert.equal((await req('/api/novel/generate', a, { step: 'chapter' })).status, 409);
  number = 1; const revision = await generate('chapter', { assetId: first[0].id });
  const revised = await accept('chapter', revision);
  assert.equal(revised.id, first[0].id); assert.equal(revised.revision, 3);
  assert.equal((await req('/api/novel/state', a)).data.chapters.length, 3);
  assert.ok((await req('/api/wizard/state', a)).data.assets.find(x => x.id === first[0].id).versions.some(v => v.data?.snapshots));
  // In-flight generation cannot be saved after a change to accepted facts.
  selectedStep = 'chapter'; number = 2;
  const seen = new Promise(resolve => { arrived = resolve; });
  const pending = req('/api/novel/generate', a, { step: 'chapter', assetId: first[1].id });
  await seen;
  await req('/api/wizard/asset', a, { type: 'chapter', assetId: revised.id, fields: { ...revised.fields, content: revised.fields.content + '又改一次。' } });
  release(); assert.equal((await pending).status, 409);
  // Provider output with a foreign person must fail, with no template fallback.
  responseOverride = outline('foreign'); selectedStep = 'outline';
  assert.equal((await req('/api/novel/generate', a, { step: 'outline' })).status, 400);
});
