const { randomUUID } = require('node:crypto');
const repository = require('../project-repository');
const {checkLength}=require('../model-adapters/text-policy');
const {fingerprint}=require('./source-identity');
const capabilities=require('./novel-capabilities');

const TYPES = ['world', 'character', 'outline', 'chapter'];
function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }
function refs(state) { return state.assets.map(a => ({ assetId: a.id, revision: a.revision || 1, type: a.type })); }
function chapters(state) { return state.assets.filter(a => a.type === 'chapter' && a.data?.chapterNumber).sort((a, b) => a.data.chapterNumber - b.data.chapterNumber); }
function nextChapter(list) { let number = 1; while (list.some(a => a.data.chapterNumber === number)) number++; return number; }
function preservedOutlinePrefix(state,candidate,existing){
  const scope=candidate?.outlineContinuation;if(!scope)return 0;
  if(!existing||existing.type!=='outline'||existing.stale||scope.assetId!==existing.id||scope.revision!==(existing.revision||1)||!Number.isSafeInteger(scope.throughChapter)||scope.throughChapter<1)fail('后续大纲的来源版本已变化，请重新生成。',409);
  const prior=chapters(state),refs=prior.map(a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber}));
  if(prior.some((a,i)=>a.stale||a.data.chapterNumber!==i+1)||prior.length!==scope.throughChapter||JSON.stringify(refs)!==JSON.stringify(scope.acceptedChapters))fail('正式前文已变化，不能采用后续大纲。',409);
  const protectedShape=data=>({title:data.title,arcs:(data.arcs||[]).map(a=>({id:a.id,title:a.title,units:(a.units||[]).map(u=>({id:u.id,title:u.title,chapters:(u.chapters||[]).map(c=>c.number<=scope.throughChapter?c:{number:c.number})}))}))});
  if(JSON.stringify(protectedShape(existing.data))!==JSON.stringify(protectedShape(candidate.data)))fail('后续大纲不可修改已采用章计划、书名或卷单元结构。',409);
  return scope.throughChapter;
}
function view(state) {
  const list = chapters(state);
  const valid = list.filter(a => !a.stale && (a.data?.snapshots||a.data?.storyState||a.data?.continuity?.mode==='accepted-prose'));
  return { schemaVersion: 1, chapterEngine:state.chapterEngine||'legacy',capabilities:capabilities.describe(state.chapterEngine||'legacy'),settings: state.novelSettings || { totalChapters: 3, wordsPerChapter: 1200 },
    chapters: list.map(a => ({ assetId: a.id, revision: a.revision, number: a.data.chapterNumber, title: a.fields.title, stale: Boolean(a.stale), hasSnapshots: Boolean(a.data.snapshots), hasStoryState:Boolean(a.data.storyState), hasContinuity:Boolean(a.data.snapshots||a.data.storyState||a.data.continuity?.mode==='accepted-prose'), review: a.review })),
    nextChapter: nextChapter(list), snapshots: valid.at(-1)?.data.snapshots || null,
    writingSnapshots:valid.at(-1)?.data.continuity?.snapshotCommit||null,
    storyState:valid.at(-1)?.data.storyState||null,threads: valid.at(-1)?.data.threads || [], needsReview: state.assets.some(a => a.stale) };
}
const {worker}=require('./worker-port');
function configure(body) {
  const totalChapters = Number(body.totalChapters), wordsPerChapter = Number(body.wordsPerChapter);
  if (!Number.isInteger(totalChapters) || totalChapters < 1 || totalChapters > 100 || !Number.isInteger(wordsPerChapter) || wordsPerChapter < 400 || wordsPerChapter > 6000) fail('章数需为 1–100，单章目标字数需为 400–6000。');
  const state = repository.readState();
  const narration=body.narration??state.novelSettings?.narration;
  if(narration!==undefined&&!['author-directed','first-person','third-person-limited','omniscient'].includes(narration))fail('叙述约定无效。');
  const storyDirection=body.storyDirection===undefined?state.novelSettings?.storyDirection:body.storyDirection;
  if(storyDirection!==undefined&&typeof storyDirection!=='boolean')fail('故事统筹开关无效。');
  const settings={totalChapters,wordsPerChapter,...(narration===undefined?{}:{narration}),...(storyDirection===undefined?{}:{storyDirection})};
  if (chapters(state).some(a => a.data.chapterNumber > totalChapters)) fail('目标章数不能少于已经确认的章节编号，请先整理末尾章节。');
  // Enabling future story feedback changes no adopted facts or past plans.
  const writingTargets=value=>Object.fromEntries(Object.entries(value||{}).filter(([key])=>key!=='storyDirection'));
  if (state.assets.some(a => a.type === 'outline' && a.data) && JSON.stringify(writingTargets(state.novelSettings)) !== JSON.stringify(writingTargets(settings))) {
    for (const asset of state.assets.filter(a => a.type === 'outline')) {
      asset.stale = true; asset.staleReason = '写作目标已变更，请重建分章大纲。'; invalidate(state, asset);
    }
  }
  state.novelSettings = settings; repository.writeState(state); return view(state);
}
function configureEngine(body){
 if(!['legacy','events-v2','writing'].includes(body.engine))fail('写作流程无效。');const state=repository.readState();
 if(chapters(state).length&&(state.chapterEngine||'legacy')!==body.engine)fail('已有正式章节的作品不能直接切换状态格式，请保留原流程或使用独立项目。',409);
 state.chapterEngine=body.engine;repository.writeState(state);return view(state);
}
async function generate(body, complete) {
  const step = body.step;
  if (!TYPES.includes(step)) fail('未知小说步骤。');
  if (body.candidateCount !== undefined && (step !== 'outline' || !Number.isInteger(body.candidateCount) || body.candidateCount < 1 || body.candidateCount > 3)) fail('大纲候选数量需为 1–3 的整数，仅用于大纲生成。');
  const state = repository.readState();
  capabilities.checkWritingMode(body,state.chapterEngine);
  if (!state.project.idea) fail('请先填写故事灵感。');
  const list = chapters(state), target = body.assetId ? state.assets.find(a => a.id === body.assetId && a.type === step) : null;
  if (body.assetId && !target) fail('资料不属于当前项目或步骤。', 404);
  const chapterNumber = target?.data?.chapterNumber || nextChapter(list);
  for (const type of (step === 'character' ? ['world'] : step === 'outline' ? ['world', 'character'] : [])) {
    if (!state.assets.some(a => a.type === type && a.data && !a.stale) || state.assets.some(a => a.type === type && a.stale)) fail('请先通过小说流程确认上一步资料，并修订过期资料。');
  }
  if (step === 'chapter') {
    for (const type of ['world', 'character', 'outline']) if (!state.assets.some(a => a.type === type && a.data && !a.stale) || state.assets.some(a => a.type === type && a.stale)) fail('请先确认小说流程的世界、人物和分章大纲，并修订过期资料。');
    if (state.assets.some(a => a.type === 'chapter' && !a.data?.chapterNumber)) fail('项目存在旧版章节，请先整理或删除旧章节，再开始编号续写。');
    if (list.some(a => a.data.chapterNumber < chapterNumber && (a.stale || !(a.data.snapshots||a.data.storyState||a.data.continuity?.mode==='accepted-prose')))) fail('前文有待重写或缺少状态的章节，请先修订最早的问题章节。', 409);
  }
  const baseFingerprint = fingerprint(state);
  if([body.reextractDraftId,body.rewriteDraftId,body.repairDraftId].filter(Boolean).length>1)fail('正文修订、重核和局部修复不能同时请求。');
  if(body.repairDraftId&&!['summary','state','threads'].includes(body.repairScope))fail('请选择摘要、人物与世界状态或伏笔修复范围。');
  const reuseId=body.reextractDraftId||body.repairDraftId;
  const reuseDraft = reuseId ? state.drafts.chapter?.find(d => d.id === reuseId && d.novel) : null;
  const rewriteDraft = body.rewriteDraftId ? state.drafts.chapter?.find(d => d.id === body.rewriteDraftId && d.novel) : null;
  if (reuseId && (!reuseDraft || step !== 'chapter' || reuseDraft.baseFingerprint !== baseFingerprint || reuseDraft.data.chapterNumber !== chapterNumber || (reuseDraft.targetId || null) !== (target?.id || null))) fail('待重核的章节不属于当前步骤或已过期，请重新打开候选。', 409);
  if (body.rewriteDraftId && (!rewriteDraft || step !== 'chapter' || rewriteDraft.baseFingerprint !== baseFingerprint || rewriteDraft.data.chapterNumber !== chapterNumber || (rewriteDraft.targetId || null) !== (target?.id || null))) fail('待修订草稿不属于当前项目、步骤或已过期，请重新打开候选。',409);
  const boundDraft=reuseDraft||rewriteDraft;
  if (reuseDraft) checkLength(reuseDraft.data.content, state.novelSettings.wordsPerChapter);
  if(step==='chapter'&&state.chapterEngine==='writing'){
    if(chapterNumber>(state.novelSettings?.totalChapters||3))fail('已到目标章数，请先调整大纲和写作目标。');
    return require('./manuscript').generate({state,body,target,chapterNumber,rewriteDraft,commit:(items,unchanged)=>commitDrafts(state,step,items,chapterNumber,target,baseFingerprint,unchanged)},complete);
  }
  if(step==='chapter'&&state.chapterEngine==='events-v2'){
    const unchanged=()=>{require('../novel-jobs').check();const latest=repository.readState();if(fingerprint(latest)!==baseFingerprint||boundDraft&&!latest.drafts.chapter?.some(d=>d.id===boundDraft.id&&JSON.stringify(d)===JSON.stringify(boundDraft)))fail('生成期间作品或来源草稿已变化，未覆盖新资料。',409);};
    return require('../story-novel').generate({state,body,target,chapterNumber,baseFingerprint,unchanged,commit:items=>commitDrafts(state,step,items,chapterNumber,target,baseFingerprint,unchanged)},complete);
  }
  // Writing projects reuse the structured asset compiler without inheriting
  // compatibility-engine candidate reviews merely because an adapter has them.
  return require('../legacy/novel-generation').generate({state,body,target,chapterNumber,list,baseFingerprint,boundDraft,reuseDraft,rewriteDraft},complete,{worker,commitDrafts,fingerprint,reviewStructuredCandidates:state.chapterEngine!=='writing'});
}

function commitDrafts(state,step,items,chapterNumber,target,baseFingerprint,unchanged){
  const current=repository.readState();
  unchanged();
  if (fingerprint(current) !== baseFingerprint) fail('生成期间故事资料已修改，本次结果未保存，请重新生成。', 409);
  const sourceRefs = refs(state).filter(ref => ref.type !== 'chapter' || state.assets.find(a => a.id === ref.assetId).data?.chapterNumber < chapterNumber || ref.assetId === target?.id);
  const candidates = items.map(item => ({ ...item, id: randomUUID(), novel: true, source: 'ai', baseFingerprint, sourceRefs, targetId: target?.id || null }));
  current.drafts = { ...current.drafts, [step]: candidates };
  repository.writeState(current);
  return { source: 'ai', drafts: candidates };
}
function prepareAcceptance(state, step, payload) {
  if (!payload?.novel) return null;
  const stored = (state.drafts[step] || []).find(d => d.id === payload.id && d.novel);
  if (!stored) fail('候选已过期，请重新生成。', 409);
  if (stored.baseFingerprint !== fingerprint(state)) fail('故事资料已修改，请重新生成候选。', 409);
  if (JSON.stringify(stored) !== JSON.stringify(payload)) fail('请先保存草稿修改，再确认采用。', 409);
  if(step==='outline'&&stored.outlineContinuation)preservedOutlinePrefix(state,stored,state.assets.find(a=>a.id===stored.targetId||a.id===stored.outlineContinuation.assetId));
  if(stored.data?.schemaVersion===3)require('./manuscript').validate(state,stored);
  if(stored.data?.schemaVersion===2)require('../story-novel').validateCandidate(state,stored);
  return stored;
}
function invalidate(state, changed, preservedThroughChapter=0) {
  if (!TYPES.includes(changed.type)) return;
  const order = { world: 0, character: 1, outline: 2, chapter: 3 };
  for (const asset of state.assets) {
    if (asset.id === changed.id) continue;
    if(changed.type==='outline'&&asset.type==='chapter'&&asset.data?.chapterNumber<=preservedThroughChapter)continue;
    if (!TYPES.includes(asset.type) || order[asset.type] > order[changed.type] ||
      (changed.type === 'chapter' && asset.type === 'chapter' && asset.data?.chapterNumber > changed.data?.chapterNumber)) {
      asset.stale = true; asset.staleReason = '上游资料已修改，请重新检查或生成。';
    }
  }
}
function applyAsset(state, asset, candidate, existing) {
  const preservedThroughChapter=asset.type==='outline'?preservedOutlinePrefix(state,candidate,existing):0;
  asset.schemaVersion = candidate?.data?.schemaVersion||existing?.data?.schemaVersion||1; asset.revision = (existing?.revision || (existing ? 1 : 0)) + 1;
  if (candidate) {
    asset.data = structuredClone(candidate.data); asset.sourceRefs = candidate.sourceRefs;
    asset.review = candidate.review; asset.generation = candidate.generation; asset.source = 'ai'; asset.stale = false; delete asset.staleReason;
    if(candidate.storyDirection)asset.storyDirection=structuredClone(candidate.storyDirection);
    invalidate(state, asset, preservedThroughChapter);
    state.drafts[asset.type] = [];
    if (asset.type === 'chapter') state.currentStep = 4;
  } else if (existing?.data) {
    asset.data = structuredClone(existing.data); asset.sourceRefs = existing.sourceRefs;
    // Rollback may copy the newer asset's metadata over older chapter text.
    if(asset.type==='chapter'&&asset.generation?.writingMode)delete asset.generation;
    asset.stale = true; asset.staleReason = '正文或资料已编辑，请重新生成结构化资料和故事状态。';
    if (asset.type === 'chapter') { if(asset.data.schemaVersion===3){asset.data.title=asset.fields.title;asset.data.content=asset.fields.content;delete asset.data.continuity;asset.data.draftIntroductions=[];asset.data.introductionBindings=[];asset.data.openQuestions=[];} delete asset.data.snapshots; delete asset.data.threads;if(asset.data.schemaVersion===2){asset.data.entityRegistry||=require('../story-novel').definitionRegistry(asset.data.workflow?.plan?.events||[]);delete asset.data.storyState;delete asset.data.workflow;for(const key of ['title','content','summary'])if(typeof asset.fields[key]==='string')asset.data[key]=asset.fields[key];} }
    invalidate(state, asset);
  } else if (existing) invalidate(state, asset);
  if(candidate&&asset.type==='chapter'&&asset.data?.schemaVersion===3)require('../story-domain/model/story-snapshots').commit(state,asset);
  asset.versions.at(-1).data = structuredClone(asset.data || null);
  asset.versions.at(-1).revision = asset.revision;
  if (existing && asset.versions.length > 1) asset.versions.at(-2).data = structuredClone(existing.data || null);
  return asset;
}
// This operates only on the caller's transaction state. Generation and draft
// editing never invoke it; wizard acceptance persists this and the chapter in
// one repository write, using the ordinary outline version/invalidation path.
function applyStoryDirection(state,candidate){
  if(!candidate?.storyDirection)return null;
  require('./manuscript').validate(state,candidate);
  const bundle=candidate.storyDirection,existing=state.assets.find(a=>a.type==='outline'&&a.id===bundle.outlineId);
  if(require('../story-domain/kernel/state').digest(existing.data)===require('../story-domain/kernel/state').digest(bundle.outline.data))return null;
  const proposal={...structuredClone(bundle.outline),sourceRefs:refs(state).filter(ref=>ref.assetId!==existing.id),generation:{pipeline:'story-direction',sourceFingerprint:bundle.sourceFingerprint,throughChapter:bundle.throughChapter,progress:structuredClone(bundle.progress),adjustment:bundle.adjustment}};
  preservedOutlinePrefix(state,proposal,existing);
  const now=new Date().toISOString(),fields=proposal.fields;
  const summary=String(fields.summary||'').slice(0,120);
  const asset={...structuredClone(existing),fields,summary,updatedAt:now,versions:[...(existing.versions||[]),{fields:existing.fields,summary:existing.summary,savedAt:existing.updatedAt,changeNote:'被故事统筹版本覆盖'},{fields,summary,savedAt:now,changeNote:'随新章采用故事统筹方向'}]};
  applyAsset(state,asset,proposal,existing);
  state.assets=state.assets.map(a=>a.id===asset.id?asset:a);
  // The generated chapter used the virtual future version. Its adopted
  // references must point to that same now-official outline revision.
  candidate.sourceRefs=(candidate.sourceRefs||[]).map(ref=>ref.assetId===asset.id?{...ref,revision:asset.revision}:ref);
  state.history.push({id:randomUUID(),action:'story-direction',step:'outline',timestamp:now,assetId:asset.id,assetType:'outline',revision:asset.revision,throughChapter:bundle.throughChapter,chapterNumber:candidate.data.chapterNumber,progress:structuredClone(bundle.progress),adjustment:bundle.adjustment});
  return asset;
}
async function editDraft(body) {
  const state = repository.readState(), stored = state.drafts[body.step]?.find(d => d.id === body.id && d.novel);
  if (!stored || stored.baseFingerprint !== fingerprint(state)) fail('草稿已过期。', 409);
  if(stored.data?.schemaVersion===3){const updated=require('./manuscript').edit(state,stored,body.data);state.drafts[body.step]=state.drafts[body.step].map(d=>d.id===stored.id?updated:d);repository.writeState(state);return updated;}
  if(stored.data?.schemaVersion===2){const updated=require('../story-novel').editData(stored,body.data);state.drafts[body.step]=state.drafts[body.step].map(d=>d.id===stored.id?updated:d);repository.writeState(state);return updated;}
  const previousThreads = chapters(state).filter(a => a.data.chapterNumber < stored.data.chapterNumber).at(-1)?.data.threads || [];
  const priorChapter=chapters(state).filter(a=>a.data.chapterNumber<stored.data.chapterNumber).at(-1);
  const plan=state.assets.find(a=>a.type==='outline'&&a.data)?.data.arcs?.flatMap(a=>a.units||[]).flatMap(u=>u.chapters||[]).find(c=>c.number===stored.data.chapterNumber);
  const requiredCharacterIds=body.step==='chapter'?[...new Set([...(priorChapter?.data.snapshots?.characters||[]).map(c=>c.characterId),...(plan?.characterIds||[])])]:undefined;
  const result = await worker({ action: 'parse', step: body.step, raw: JSON.stringify([{ label: stored.label, data: body.data }]), chapterNumber: stored.data.chapterNumber, settings: state.novelSettings || { totalChapters: 3, wordsPerChapter: 1200 }, previousThreads, previousSnapshots:priorChapter?.data.snapshots, requiredCharacterIds, characterIds: state.assets.filter(a => a.type === 'character').map(a => a.id) });
  const current = repository.readState();
  if (fingerprint(current) !== stored.baseFingerprint || !current.drafts[body.step]?.some(d => d.id === stored.id && JSON.stringify(d) === JSON.stringify(stored))) fail('资料已修改，请重新打开草稿。', 409);
  const updated = { ...stored, ...result.candidates[0] };
  if(body.step==='outline'&&updated.outlineContinuation)preservedOutlinePrefix(state,updated,state.assets.find(a=>a.id===stored.targetId||a.id===updated.outlineContinuation.assetId));
  updated.review.consistency = { status: 'not-run', note: '草稿已编辑，生成时的一致性结论不再适用，请重新审阅。' };
  current.drafts[body.step] = current.drafts[body.step].map(d => d.id === stored.id ? updated : d); repository.writeState(current); return updated;
}
module.exports = { TYPES, worker, view, configure, configureEngine, generate, prepareAcceptance, applyAsset, applyStoryDirection, invalidate, editDraft, fingerprint, commitDrafts };
