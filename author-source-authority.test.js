const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = require('./project-repository');
const novel = require('./application/novel');
const store = require('./wizard-store');
const chapterContext = require('./application/chapter-context');
const chapterDraft = require('./story-domain/model/chapter-draft');

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'author-source-authority-'));
repo.setDirectory(workspace);

const brief = '📎 只有查验员决定是否放行。\n  实习员只能转告查验结果。';
const note = '新人物面对延误时先问清原因。';
const generatedDirective = '任何人都不许放行。';
const personalStance = '遇到不确定的记录愿意多等片刻。';
const worldRule = { id: 'validity', rule: '通行凭条当天有效。', explanation: '次日需重新查验。' };
const landing = '查验员第一次主动请另一人核对。';

function person(name, nonNegotiable) {
  return {
    name, role: '站内查验员', appearance: '旧雨衣', voice: '说话简短', personality: '仔细',
    values: '愿意承担判断的结果', desires: '恢复查验通道', fears: '漏掉一页记录', blindSpot: '容易独自承担',
    nonNegotiable, sacrifice: '愿意延后下班', startBelief: '自己核对最省事', endBelief: '分担能够更稳',
    secret: '旧凭条还留在口袋', backstory: '已在站内查验两年', arc: '从独自核对到主动请人核对', relationships: [],
  };
}

function fixture() {
  const id = repo.createProject('合成权限来源', brief).project.id;
  repo.withProject(id, () => {
    const state = repo.readState();
    state.chapterEngine = 'writing';
    state.novelSettings = { totalChapters: 1, wordsPerChapter: 800 };
    state.assets = [
      { id: 'world', type: 'world', revision: 1, source: 'ai', fields: { rules: JSON.stringify([worldRule]) }, data: { rules: [worldRule], conflict: '记录缺页。' } },
      { id: 'generated', type: 'character', revision: 1, source: 'ai', fields: { name: '陆苇' }, data: person('陆苇', generatedDirective) },
      { id: 'authored', type: 'character', revision: 1, fields: { name: '任平' }, data: person('任平', personalStance) },
      { id: 'outline', type: 'outline', revision: 1, fields: { title: '凭条' }, data: { title: '凭条', summary: '等待查验。', arcs: [{ units: [{ chapters: [{ number: 1, title: '核对', goal: '查验员发现记录有缺页。', plotPoints: [], characterIds: ['generated'] }] }] }] } },
    ];
    repo.writeState(state);
  });
  return id;
}

test('writing setup uses the explicit author input once and keeps procedural wording out of a generated character source', async () => {
  await repo.withProject(fixture(), async () => {
    const before = repo.readState();
    const requests = [];
    const model = Object.assign(async prompt => {
      requests.push(prompt);
      return JSON.stringify({ candidates: [{ label: '合成人物候选', data: person('江溪', '愿意暂缓决定，等搭档把话说完。') }] });
    }, { review: async () => { throw Error('Writing setup should not invoke a compatibility review'); } });
    const result = await novel.generate({ step: 'character', note }, model);
    assert.equal(requests.length, 1);
    const request = requests[0];
    const text = request.user.split('按职责组织的创作资料：\n')[1].split('\n返回对象必须符合本次JSON Schema')[0];
    const context = JSON.parse(text);
    assert.deepEqual(context.authorIntent, { brief: before.project.idea, request: note });
    assert.equal(context.project.idea, undefined);
    assert.equal(context.creatorNote, undefined);
    assert.equal(request.user.split(note).length - 1, 1);
    assert.ok(context.sourceAuthority.authorIntent.includes('行为主体'));
    const world = context.confirmedAssets.find(asset => asset.id === 'world' || asset.assetId === 'world');
    assert.deepEqual(world.data.rules, [worldRule]);
    assert.equal(world.fields, undefined);
    assert.equal(context.confirmedAssets.find(asset => asset.assetId === 'generated').data.nonNegotiable, undefined);
    assert.equal(context.confirmedAssets.find(asset => asset.assetId === 'authored').data.nonNegotiable, personalStance);
    assert.equal(result.drafts[0].review.consistency.status, 'not-run');
    assert.doesNotMatch(result.drafts[0].review.note, /另做模型/);
    assert.deepEqual(repo.readState().assets, before.assets);
  });
});

test('world setup binds author references to original spans and projects operational conditions separately', async () => {
  await repo.withProject(fixture(), async () => {
    const conditions = [{ id: worldRule.id, condition: worldRule.rule, consequence: worldRule.explanation }];
    const native = { era: '当代', geography: '港区查验处', tone: '平实', conflict: '等待补齐记录。', factions: [], operationalConditions: conditions, authorActionRefs: ['brief-2', 'brief-1'] };
    const requests = [];
    const result = await novel.generate({ step: 'world' }, async prompt => {
      requests.push(prompt);
      return JSON.stringify({ candidates: [{ label: '合成世界候选', data: native }] });
    });
    assert.equal(requests.length, 1);
    const request = requests[0];
    const text = request.user.split('按职责组织的创作资料：\n')[1].split('\n返回对象必须符合本次JSON Schema')[0];
    const context = JSON.parse(text);
    const worldSchema = request.schema.schema.properties.candidates.items.properties.data.properties;
    assert.deepEqual(worldSchema.authorActionRefs.items.enum, ['brief-1', 'brief-2']);
    assert.equal(worldSchema.rules, undefined);
    const source = repo.readState().project;
    for (const row of context.authorActionCatalog) assert.equal(source.idea.slice(row.start, row.end), row.text);
    assert.deepEqual(result.drafts[0].data.rules, [worldRule]);
    assert.equal(result.drafts[0].data.authorActionRefs, undefined);
    assert.deepEqual(result.drafts[0].data.authorActionAuthority.spans.map(row => row.id), native.authorActionRefs);
    const world = store.acceptDraft('world', result.drafts[0]);
    const state = repo.readState();
    const { spec } = chapterContext.build(state, 1);
    assert.deepEqual(spec.authorContext.authorActionRefs, {
      sourceId: 'brief', assetId: world.id, revision: world.revision, spans: world.data.authorActionAuthority.spans,
    });
    assert.ok(spec.authorContext.authorActionRefs.spans.every(span => !Object.hasOwn(span, 'text')));
    assert.deepEqual(spec.authorContext.world[0].data.operationalConditions, conditions);
    assert.equal(spec.authorContext.world[0].data.authorActionAuthority, undefined);
    assert.equal(spec.authorContext.world[0].data.rules, undefined);
    const edited = structuredClone(state);
    edited.project.idea += '新增一句原始要求。';
    assert.equal(chapterContext.build(edited, 1).spec.authorContext.authorActionRefs, undefined);
    const foreign = structuredClone(state);
    foreign.project.id = 'another-project';
    assert.equal(chapterContext.build(foreign, 1).spec.authorContext.authorActionRefs, undefined);
    const altered = structuredClone(state);
    altered.assets.find(asset => asset.type === 'world').data.authorActionAuthority.spans[0].end--;
    assert.equal(chapterContext.build(altered, 1).spec.authorContext.authorActionRefs, undefined);
    const raw = JSON.stringify({ candidates: [{ label: '越界编号', data: { ...native, authorActionRefs: ['outside-brief'] } }] });
    await assert.rejects(novel.worker({ action: 'parse', step: 'world', raw, authorActionSource: { projectId: source.id, text: source.idea } }), /原句编号/);
  });
});

test('the writer retains adopted world facts and manual character disposition without reusing generated rule text', () => {
  repo.withProject(fixture(), () => {
    const state = repo.readState();
    const before = structuredClone(state);
    const { spec } = chapterContext.build(state, 1, { note, storyDirection: { chapterLandings: { 1: landing } } });
    const packet = JSON.parse(chapterDraft.draftPrompt(chapterDraft.prepare(spec), null).user);
    const people = packet.material.canon.characters;
    assert.equal(packet.task.authorBrief.text, state.project.idea);
    assert.equal(packet.task.chapterRequest, note);
    assert.equal(spec.chapterScope.landing, landing);
    assert.ok(spec.authorContext.authority.authorRequest.includes('行动权限'));
    assert.equal(people.find(person => person.ref === 'generated').authorProfile.nonNegotiable, undefined);
    assert.equal(people.find(person => person.ref === 'generated').authorProfile.backstory, '已在站内查验两年');
    assert.equal(people.find(person => person.ref === 'authored').authorProfile.nonNegotiable, personalStance);
    assert.deepEqual(JSON.parse(packet.continuity.world[0].content).rules, [worldRule]);
    assert.deepEqual(state, before);
  });
});
