const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const store = require('./wizard-store');
const generator = require('./wizard-generator');

function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-wizard-'));
  const target = path.join(dir, 'project.json');
  store.setStorePath(target);
  try { fn(target); } finally {
    try { fs.unlinkSync(target); } catch {}
    store.resetStorePath();
  }
}

test('full flow: idea to world to character to outline to chapter', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市，和一个忘记自己的人。');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    assert.ok(worldDrafts.length >= 2);
    store.acceptDraft('world', worldDrafts[0]);
    const stateAfterWorld = store.readState();
    assert.ok(stateAfterWorld.currentStep >= 1);

    const charDrafts = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', charDrafts[0]);
    const outlineDrafts = generator.generateDrafts('outline', store.readState());
    store.acceptDraft('outline', outlineDrafts[0]);
    const chapterDrafts = generator.generateDrafts('chapter', store.readState());
    assert.ok(chapterDrafts.length >= 2);
    store.acceptDraft('chapter', chapterDrafts[0]);

    const finalState = store.readState();
    assert.ok(finalState.assets.find(a => a.type === 'world'));
    assert.ok(finalState.assets.find(a => a.type === 'character'));
    assert.ok(finalState.assets.find(a => a.type === 'outline'));
    assert.ok(finalState.assets.find(a => a.type === 'chapter'));
  });
});

test('asset edits update without losing other assets', () => {
  withTempStore(() => {
    store.setIdea('测试', '一句话');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', worldDrafts[0]);
    store.upsertAsset('character', { name: '测试角色', role: '主角', goal: '找回自己', arc: '成长', relationships: '无' });
    store.acceptDraft('world', worldDrafts[1]);
    const finalState = store.readState();
    assert.equal(finalState.assets.filter(a => a.type === 'world').length, 1);
    assert.equal(finalState.assets.filter(a => a.type === 'character').length, 1);
  });
});

test('invalid fields are rejected', () => {
  withTempStore(() => {
    assert.throws(() => store.upsertAsset('world', null));
    assert.throws(() => store.upsertAsset('world', { era: { bad: 'object' } }));
  });
});

test('asset removal works', () => {
  withTempStore(() => {
    store.setIdea('测试', '一句话');
    const drafts = generator.generateDrafts('world', store.readState());
    const asset = store.acceptDraft('world', drafts[0]);
    store.removeAsset(asset.id);
    const state = store.readState();
    assert.equal(state.assets.length, 0);
  });
});
