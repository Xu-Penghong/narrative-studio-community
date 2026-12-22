const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const store = require('./wizard-store');
const generator = require('./wizard-generator');

function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-multichap-'));
  const target = path.join(dir, 'project.json');
  store.setStorePath(target);
  try { fn(target); } finally {
    try { fs.unlinkSync(target); } catch {}
    store.resetStorePath();
  }
}

test('multi-chapter workflow: accept 3 chapters, each becomes a separate asset', () => {
  withTempStore(() => {
    store.setIdea('雾港', '失忆者寻回过去');
    const world = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', world[0]);
    const character = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', character[0]);

    const c1 = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', c1[0]);
    const c2 = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', c2[1] || c2[0]);
    const c3 = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', c3[0]);

    const chapters = store.readState().assets.filter(a => a.type === 'chapter');
    assert.equal(chapters.length, 3, 'should have 3 chapter assets');
    assert.ok(chapters.every(c => c.fields && c.fields.content), 'all chapters must have content');
  });
});

test('chapter is additive while world and outline remain singleton', () => {
  withTempStore(() => {
    store.setIdea('x', 'y');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    store.acceptDraft('world', w[1]);
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    store.acceptDraft('chapter', ch[0]);
    const state = store.readState();
    assert.equal(state.assets.filter(a => a.type === 'world').length, 1, 'world must remain singleton');
    assert.equal(state.assets.filter(a => a.type === 'chapter').length, 2, 'chapter should accumulate');
  });
});

test('latestAssetByType picks most recent chapter for context', () => {
  withTempStore(() => {
    store.setIdea('z', 'w');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const ch1 = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch1[0]);
    const ch2 = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch2[1] || ch2[0]);
    const state = store.readState();
    const chapters = state.assets.filter(a => a.type === 'chapter');
    assert.equal(chapters.length, 2);
    const polishDrafts = generator.generateDrafts('polish', state);
    const targetChapterId = chapters[1].id;
    const polishRefersToLatest = polishDrafts.some(d => d.fields && d.fields.chapterId === targetChapterId);
    assert.ok(polishRefersToLatest, 'polish should reference the latest chapter');
  });
});
