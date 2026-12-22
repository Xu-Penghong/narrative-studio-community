const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mergeProject} = require('./project-store');
test('saving a chapter preserves world and previous chapter and captures old revision', () => {
  const current = {project:{name:'Novel', idea:'Memory'}, stages:{world:'Rules', chapter1:'Original'}, versions:[]};
  const saved = mergeProject(current, {project:{name:'Revised'}, stages:{chapter1:'Edited', chapter2:'New'}});
  assert.equal(saved.stages.world, 'Rules');
  assert.equal(saved.stages.chapter2, 'New');
  assert.equal(saved.project.idea, 'Memory');
  assert.equal(saved.versions[0].stages.chapter1, 'Original');
  assert.equal(current.stages.chapter1, 'Original');
});
test('invalid imports cannot replace stages with arrays or non-text values', () => {
  for (const incoming of [null, [], {stages:[]}, {stages:{world:{}}}]) assert.throws(() => mergeProject({}, incoming));
});
