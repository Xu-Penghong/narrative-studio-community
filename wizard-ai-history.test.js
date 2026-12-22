const test = require('node:test');
const assert = require('node:assert');
const { buildPrompt, buildHistoryBlock, buildRejectedBlock, buildContext } = require('./wizard-ai');

test('buildPrompt injects history into user prompt', () => {
  const ctx = {
    project: { name: '潮汐之城', idea: '一个失忆的侦探' },
    assets: [],
    history: [
      { action: 'generate', step: 'world', timestamp: '2026-09-15T10:00:00.000Z', optionCount: 3 },
      { action: 'accept', step: 'world', timestamp: '2026-09-15T10:01:00.000Z', chosenLabel: '雾港旧城' },
      { action: 'reject', step: 'world', timestamp: '2026-09-15T10:02:00.000Z', chosenLabel: '霓虹垂直城', note: '太赛博' }
    ]
  };
  const p = buildPrompt('character', ctx);
  assert.ok(p.user.includes('对话历史'));
  assert.ok(p.user.includes('采纳:雾港旧城'));
  assert.ok(p.user.includes('生成 3 项'));
});

test('buildPrompt injects rejected options block', () => {
  const ctx = {
    project: { name: 'X', idea: 'Y' },
    assets: [],
    rejected: [
      { label: '霓虹垂直城', summary: '未来都市', note: '太赛博' }
    ]
  };
  const p = buildPrompt('world', ctx);
  assert.ok(p.user.includes('已被创作者拒绝'));
  assert.ok(p.user.includes('霓虹垂直城'));
  assert.ok(p.user.includes('太赛博'));
});

test('buildPrompt injects user note from options', () => {
  const ctx = { project: { name: 'X', idea: 'Y' }, assets: [] };
  const p = buildPrompt('world', ctx, { note: '请突出海洋元素' });
  assert.ok(p.user.includes('创作者特别要求'));
  assert.ok(p.user.includes('请突出海洋元素'));
});

test('buildHistoryBlock returns empty when no history', () => {
  assert.equal(buildHistoryBlock(undefined), '');
  assert.equal(buildHistoryBlock([]), '');
  assert.equal(buildHistoryBlock(null), '');
});

test('buildRejectedBlock returns empty when no rejections', () => {
  assert.equal(buildRejectedBlock(undefined), '');
  assert.equal(buildRejectedBlock([]), '');
});

test('buildPrompt still works without history or rejected (backward compatible)', () => {
  const ctx = { project: { name: 'X', idea: 'Y' }, assets: [] };
  const p = buildPrompt('world', ctx);
  assert.ok(!p.user.includes('对话历史'));
  assert.ok(!p.user.includes('已被创作者拒绝'));
  assert.ok(p.user.includes('X'));
  assert.ok(p.user.includes('Y'));
});

test('AI prompt preserves project context when history present', () => {
  const ctx = {
    project: { name: '潮汐之城', idea: '一个失忆的侦探' },
    assets: [{ type: 'world', fields: { era: '2087', tone: '潮湿' } }],
    history: [{ action: 'accept', step: 'world', timestamp: '2026-09-15T10:00:00.000Z', chosenLabel: '雾港旧城' }]
  };
  const p = buildPrompt('character', ctx);
  assert.ok(p.user.includes('潮汐之城'));
  assert.ok(p.user.includes('潮湿'));
  assert.ok(p.user.includes('对话历史'));
});
