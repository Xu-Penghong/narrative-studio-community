// Synthetic fixtures only. The npm wrapper runs this in its isolated source copy.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = require('./project-repository');
const service = require('./application/chapter-service');
const evaluation = require('./evaluation/project-writing');
const { cases } = require('./evaluation/project-writing-cases');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'choice-recovery-'));
repo.setDirectory(root);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const first = {
  decision: '程禾把旧磁带留在广播室。',
  consequence: '罗叔收起了原带。',
  nextScene: '程禾询问缺音那段能不能另做采访。'
};
const last = {
  decision: '罗叔答应明天接受采访。',
  consequence: '程禾在登记册上写下了明天的采访时间。',
  nextScene: null
};
const signature = 'synthetic-choice-recovery';

test('a paused choice task resumes its exact scene handoff only in its own project', async () => {
  const id = evaluation.createFixture(cases[0]);
  const other = evaluation.createFixture(cases[0]);
  const untouched = repo.withProject(other, repo.readState);
  const scenes = [
    { content: '合成场景一，程禾听到磁带缺音，按下暂停键。'.repeat(18) + first.decision + first.consequence, ...first },
    { content: '合成场景二，程禾请罗叔谈谈那段缺失的内容。'.repeat(18) + last.decision + last.consequence, ...last }
  ];
  const requests = [];
  const model = {
    draft: async prompt => {
      assert.equal(prompt.template.id, 'choice-draft');
      const body = JSON.parse(prompt.user);
      requests.push(body);
      return JSON.stringify(scenes[body.scene.index - 1]);
    },
    story: async prompt => {
      assert.equal(prompt.template.id, 'state-register');
      const { chapter } = JSON.parse(prompt.user);
      assert.deepEqual(chapter.paragraphs.map(p => p.text), scenes.map(s => s.content));
      return JSON.stringify({ world: [], characters: [], chapter: [] });
    }
  };
  await repo.withProject(id, async () => {
    const before = repo.readState();
    const job = service.start({ step: 'chapter', writingMode: 'choice', maxCalls: 2 }, model, signature);
    const paused = await service.wait(job.id);
    assert.equal(paused.status, 'paused', paused.error);
    assert.equal(paused.writingMode, 'choice');
    assert.equal(paused.completedScenes, 1);
    assert.deepEqual(requests.map(r => r.scene.index), [1]);
    assert.deepEqual(repo.readState(), before);
    repo.withProject(other, () => {
      assert.throws(() => service.resume(job.id, 3, model, signature), { status: 404 });
    });

    service.resume(job.id, 3, model, signature);
    const done = await service.wait(job.id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(done.writingMode, 'choice');
    assert.deepEqual(done.calls.map(c => c.stage), ['chapter-scene-1', 'chapter-scene-2', 'chapter-state']);
    assert.deepEqual(requests.map(r => r.scene.index), [1, 2]);
    assert.deepEqual(requests[1].scene.previousChoice, first);
    assert.equal(requests[1].continuity.liveScene.content, scenes[0].content);
    const [draft] = service.result(done).drafts;
    assert.equal(draft.generation.writingMode, 'choice');
    assert.deepEqual(draft.generation.choiceTrail, [first, last]);
    assert.equal(draft.data.content, scenes.map(s => s.content).join('\n\n'));
    assert.deepEqual(repo.readState().assets, before.assets);
    repo.withProject(other, () => assert.throws(() => service.accept(draft), /候选/));
  });
  assert.deepEqual(repo.withProject(other, repo.readState), untouched);
});

test('retrying rejected registration reuses choice prose and records only the corrected state delta', async () => {
  const id = evaluation.createFixture(cases[0]);
  const content = '合成场景，程禾关掉了录音机，取出了磁带。'.repeat(36) + first.decision + first.consequence;
  const choice = { ...first, nextScene: null };
  let writes = 0;
  const registrations = [];
  const model = {
    draft: async prompt => {
      writes++;
      assert.equal(prompt.template.id, 'choice-draft');
      return JSON.stringify({ content, ...choice });
    },
    story: async prompt => {
      assert.equal(prompt.template.id, 'state-register');
      registrations.push(JSON.parse(prompt.user));
      return JSON.stringify({
        world: [{ key: 'tape', kind: 'object', subjectIds: [], status: 'established',
          value: first.consequence, paragraph: registrations.length === 1 ? 999 : 1 }],
        characters: [], chapter: []
      });
    }
  };
  await repo.withProject(id, async () => {
    const before = repo.readState();
    const job = service.start({ step: 'chapter', writingMode: 'choice', maxCalls: 2 }, model, signature);
    const failed = await service.wait(job.id);
    assert.equal(failed.status, 'failed');
    assert.match(failed.error, /段落不存在/);
    assert.deepEqual(repo.readState(), before);

    service.resume(job.id, 3, model, signature);
    const done = await service.wait(job.id);
    assert.equal(done.status, 'completed', done.error);
    assert.equal(done.restartFrom.stage, 'chapter-state');
    assert.deepEqual(done.calls.map(c => c.stage), ['chapter-scene-1', 'chapter-state', 'chapter-state']);
    assert.equal(writes, 1);
    assert.equal(registrations.length, 2);
    assert.deepEqual(registrations[1], registrations[0]);
    assert.deepEqual(registrations[1].chapter.paragraphs, [{ number: 1, text: content }]);
    const [draft] = service.result(done).drafts;
    assert.equal(draft.data.content, content);
    assert.equal(draft.generation.writingMode, 'choice');
    assert.deepEqual(draft.generation.choiceTrail, [choice]);
    assert.equal(draft.data.continuity.stateChanges.world[0].quote, content);
    assert.deepEqual(repo.readState().assets, before.assets);
  });
});
