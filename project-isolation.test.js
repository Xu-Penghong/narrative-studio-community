const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const repository = require('./project-repository');
const store = require('./wizard-store');

function isolated(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-projects-'));
  repository.setDirectory(path.join(root, 'data'), root);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('imports legacy data exactly once without overwriting the original files', t => {
  const root = isolated(t);
  const old = { project: { name: '旧故事', idea: '旧灵感' }, assets: [{ id: 'world-old', type: 'world', fields: { tone: '旧世界' }, versions: [{ fields: { tone: '旧版本' } }] }],
    drafts: { chapter: [{ label: '待选章节', fields: { content: '草稿' } }] }, rejected: { world: [{ label: '拒绝方向' }] }, history: [{ action: 'accept' }], currentStep: 4 };
  const files = { 'project.json': old, 'assets.json': [{ id: 'media-old', path: 'original.png' }], 'timeline.json': [{ id: 'clip-old', assetId: 'media-old', start: 0 }] };
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(root, name), JSON.stringify(value));
  const migrated = repository.readState();
  assert.ok(migrated.project.id);
  for (const key of ['assets', 'drafts', 'rejected', 'history', 'currentStep']) assert.deepEqual(migrated[key], old[key]);
  assert.deepEqual(migrated.mediaAssets, files['assets.json']);
  assert.deepEqual(migrated.timeline, files['timeline.json']);
  const newProject = repository.createProject('新故事', '新灵感');
  assert.notEqual(newProject.project.id, migrated.project.id);
  assert.equal(newProject.assets.length, 0);
  assert.equal(repository.listProjects().projects.length, 2);
  repository.selectProject(migrated.project.id);
  assert.deepEqual(repository.readState().assets, old.assets);
  for (const [name, value] of Object.entries(files)) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, name))), value);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'data', 'legacy-import', name))), value);
  }
});

test('same-named projects preserve separate assets, drafts, history, conversations, media and progress', t => {
  isolated(t);
  const a = repository.createProject('同名故事', '太空');
  const asset = store.upsertAsset('world', { tone: '太空设定' });
  store.saveDrafts('chapter', [{ label: '太空草稿', fields: { content: '星舰' } }]);
  repository.appendConversation({ id: 'msg-a', role: 'user', text: '太空反馈' });
  repository.patchState({ mediaAssets: [{ id: 'media-a' }], timeline: [{ id: 'clip-a' }] });
  const savedA = repository.readState();
  const b = repository.createProject('同名故事', '海底');
  assert.notEqual(a.project.id, b.project.id);
  assert.equal(b.currentStep, 1);
  assert.deepEqual(b.assets, []);
  assert.deepEqual(b.drafts, {});
  assert.deepEqual(b.history, []);
  store.upsertAsset('character', { name: '海底角色' });
  repository.appendConversation({ id: 'msg-b', role: 'ai', text: '海底对话' });
  const savedB = repository.readState();
  repository.selectProject(a.project.id);
  assert.deepEqual(repository.readState(), savedA);
  assert.equal(store.getContextForStep('chapter').assets[0].id, asset.id);
  // Reopen the store from disk, as on process restart/browser refresh.
  assert.deepEqual(repository.selectProject(b.project.id), savedB);
  assert.deepEqual(repository.readState(), savedB);
});

test('in-flight asynchronous generation stays pinned to the originating project', async t => {
  isolated(t);
  const a = repository.createProject('A', '太空');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const pending = repository.withProject(a.project.id, async () => {
    await gate;
    store.saveDrafts('world', [{ label: 'A-only', fields: { tone: '太空' } }]);
  });
  const b = repository.createProject('B', '海底');
  release(); await pending;
  assert.deepEqual(repository.readState().drafts, {});
  assert.equal(repository.readState().project.id, b.project.id);
  repository.selectProject(a.project.id);
  assert.equal(repository.readState().drafts.world[0].label, 'A-only');
});

test('editing inspiration preserves assets but clears obsolete candidates and rejects stale generation', t => {
  isolated(t);
  repository.createProject('A', '太空');
  const asset = store.upsertAsset('world', { tone: '太空' });
  store.saveDrafts('world', [{ label: '旧候选', fields: { tone: '旧' } }]);
  const revision = repository.readState().ideaRevision;
  const changed = store.setIdea('A', '海底');
  assert.equal(changed.assets[0].id, asset.id);
  assert.equal(changed.needsReview, true);
  assert.equal(changed.currentStep, 1);
  assert.deepEqual(changed.drafts, {});
  assert.throws(() => store.saveDrafts('world', [{ fields: {} }], revision), error => error.status === 409);
});

test('invalid project IDs and malformed data never reset existing projects', t => {
  const root = isolated(t);
  const a = repository.createProject('A', '太空');
  assert.throws(() => repository.selectProject('../../elsewhere'), error => error.status === 404);
  assert.equal(repository.readState().project.id, a.project.id);
  const file = path.join(root, 'data', 'projects.json');
  fs.writeFileSync(file, '{not-json');
  assert.throws(() => repository.readState());
  assert.equal(fs.readFileSync(file, 'utf8'), '{not-json');
});

test('duplicate conversation deliveries are idempotent and reset affects only its own project', t => {
  isolated(t);
  const a = repository.createProject('A', '太空');
  repository.appendConversation({ id: 'retry', role: 'user', text: '<script>plain text</script>' });
  repository.appendConversation({ id: 'retry', role: 'user', text: '<script>plain text</script>' });
  assert.equal(repository.readState().conversations.length, 1);
  const b = repository.createProject('B', '海底');
  store.clearState();
  assert.equal(repository.readState().project.id, b.project.id);
  repository.selectProject(a.project.id);
  assert.equal(repository.readState().conversations.length, 1);
  assert.equal(repository.listProjects().projects.length, 2);
});
