const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const store = require('./wizard-store');
const generator = require('./wizard-generator');

function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-context-'));
  const target = path.join(dir, 'project.json');
  store.setStorePath(target);
  try { fn(target); } finally {
    try { fs.unlinkSync(target); } catch {}
    store.resetStorePath();
  }
}

test('history records every generate action', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const drafts = generator.generateDrafts('world', store.readState());
    store.saveDrafts('world', drafts);
    const history = store.getHistory({ step: 'world', action: 'generate' });
    assert.ok(history.length >= 1);
    assert.equal(history[history.length - 1].action, 'generate');
    assert.equal(history[history.length - 1].step, 'world');
    assert.ok(history[history.length - 1].contextSnapshot);
    assert.ok(history[history.length - 1].contextSnapshot.project.name === '潮汐之城');
  });
});

test('rejected options persist and can be listed', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const drafts = generator.generateDrafts('world', store.readState());
    store.saveDrafts('world', drafts);
    store.rejectOption('world', 1, '太赛博了');
    const ctx = store.getContextForStep('world');
    assert.equal(ctx.rejected.length, 1);
    assert.equal(ctx.rejected[0].label, drafts[1].label);
    assert.equal(ctx.rejected[0].note, '太赛博了');
    assert.equal(ctx.rejectedCount, 1);
  });
});

test('rejectOption is idempotent on the same option', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const drafts = generator.generateDrafts('world', store.readState());
    store.saveDrafts('world', drafts);
    store.rejectOption('world', 0, '第一次拒绝');
    store.rejectOption('world', 0, '第二次拒绝');
    const ctx = store.getContextForStep('world');
    assert.equal(ctx.rejected.length, 1);
  });
});

test('asset edit creates a version that can be rolled back', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const drafts = generator.generateDrafts('world', store.readState());
    const firstAsset = store.acceptDraft('world', drafts[0]);
    store.upsertAsset('world', { ...firstAsset.fields, tone: '更新过的基调' }, '调整基调');
    const updated = store.readState().assets.find(a => a.id === firstAsset.id);
    assert.ok(updated.versions.length >= 2);
    const oldTone = firstAsset.fields.tone;
    assert.notEqual(updated.fields.tone, oldTone);
    const original = updated.versions[0].fields;
    const rolled = store.rollbackAsset(updated.id, 0);
    assert.equal(rolled.fields.tone, oldTone);
    const finalState = store.readState();
    const finalAsset = finalState.assets.find(a => a.id === updated.id);
    assert.ok(finalAsset.versions.length > updated.versions.length);
  });
});

test('history captures rollback as a distinct action', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const drafts = generator.generateDrafts('world', store.readState());
    const asset = store.acceptDraft('world', drafts[0]);
    store.upsertAsset('world', { ...asset.fields, tone: 'v2' });
    store.rollbackAsset(asset.id, 0);
    const history = store.getHistory({ action: 'rollback' });
    assert.equal(history.length, 1);
    assert.equal(history[0].assetId, asset.id);
    assert.equal(history[0].restoredVersion, 0);
  });
});

test('history captures delete actions', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const drafts = generator.generateDrafts('character', store.readState());
    const asset = store.acceptDraft('character', drafts[0]);
    store.removeAsset(asset.id);
    const history = store.getHistory({ action: 'delete' });
    assert.equal(history.length, 1);
    assert.equal(history[0].assetType, 'character');
  });
});

test('contextSnapshot includes referenced assets', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '一座会记忆的城市');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    const world = store.acceptDraft('world', worldDrafts[0]);
    const charDrafts = generator.generateDrafts('character', store.readState());
    store.saveDrafts('character', charDrafts);
    const history = store.getHistory({ step: 'character', action: 'generate' });
    const snap = history[history.length - 1].contextSnapshot;
    assert.ok(snap.refs.find(r => r.type === 'world'));
    assert.ok(snap.assetCount >= 1);
  });
});

test('dependency chain includes all steps', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', worldDrafts[0]);
    const chain = store.buildDependencyChain();
    assert.ok(chain.length === 11);
    const worldStep = chain.find(c => c.step === 'world');
    assert.equal(worldStep.refs.length, 0);
    const characterStep = chain.find(c => c.step === 'character');
    assert.ok(characterStep.refs.includes('world'));
    const finalStep = chain.find(c => c.step === 'final');
    assert.ok(finalStep.refs.includes('visual'));
  });
});

test('history can be filtered by since timestamp', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    store.saveDrafts('world', worldDrafts);
    const before = new Date().toISOString();
    store.rejectOption('world', 0, '刚拒绝');
    const history = store.getHistory({ since: before });
    assert.ok(history.length >= 1);
    assert.equal(history[history.length - 1].action, 'reject');
  });
});

test('limit filters to last N history entries', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const worldDrafts = generator.generateDrafts('world', store.readState());
    for (let i = 0; i < 5; i++) {
      store.saveDrafts('world', worldDrafts);
    }
    const history = store.getHistory({ limit: 2 });
    assert.equal(history.length, 2);
  });
});

test('rejected options survive new draft generation', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const drafts1 = generator.generateDrafts('world', store.readState(), 0, 0);
    store.saveDrafts('world', drafts1);
    store.rejectOption('world', 0, '第一个不要');
    const drafts2 = generator.generateDrafts('world', store.readState(), 1, 1);
    store.saveDrafts('world', drafts2);
    const ctx = store.getContextForStep('world');
    assert.equal(ctx.rejected.length, 1);
    assert.equal(ctx.rejected[0].note, '第一个不要');
  });
});

test('asset id remains stable across upserts (singleton world)', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const drafts = generator.generateDrafts('world', store.readState());
    const a = store.acceptDraft('world', drafts[0]);
    const b = store.upsertAsset('world', { era: '新纪元', tone: '更新' });
    assert.equal(a.id, b.id);
    const state = store.readState();
    assert.equal(state.assets.filter(x => x.type === 'world').length, 1);
  });
});

test('additive asset (character) creates new id each accept', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const drafts = generator.generateDrafts('character', store.readState());
    const a = store.acceptDraft('character', drafts[0]);
    const b = store.acceptDraft('character', drafts[1]);
    assert.notEqual(a.id, b.id);
    const state = store.readState();
    assert.equal(state.assets.filter(x => x.type === 'character').length, 2);
  });
});

test('history is bounded to 500 entries to prevent unbounded growth', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    for (let i = 0; i < 600; i++) {
      store.recordAction('world', 'manual', { idx: i });
    }
    const history = store.getHistory();
    assert.ok(history.length <= 500);
  });
});

test('upsertAsset without changeNote still records edit history', () => {
  withTempStore(() => {
    store.setIdea('潮汐之城', '城市');
    const drafts = generator.generateDrafts('world', store.readState());
    const asset = store.acceptDraft('world', drafts[0]);
    store.upsertAsset('world', { ...asset.fields, tone: 'x' });
    const history = store.getHistory({ action: 'edit' });
    assert.equal(history.length, 1);
    assert.equal(history[0].changeNote, '手动编辑');
  });
});
