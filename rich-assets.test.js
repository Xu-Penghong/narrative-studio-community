const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const store = require('./wizard-store');
const generator = require('./wizard-generator');

function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-rich-'));
  const target = path.join(dir, 'project.json');
  store.setStorePath(target);
  try { fn(target); } finally {
    try { fs.unlinkSync(target); } catch {}
    store.resetStorePath();
  }
}

test('world asset includes themes, motifs, foreshadowing', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const drafts = generator.generateDrafts('world', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.themes && f.themes.length > 5, 'world must have themes');
    assert.ok(f.motifs && f.motifs.length > 5, 'world must have motifs');
    assert.ok(f.foreshadowingSeeds && f.foreshadowingSeeds.length > 5, 'world must have foreshadowingSeeds');
    assert.ok(f.keyLocations && f.keyLocations.length > 5, 'world must have keyLocations');
    assert.ok(f.culturalNotes && f.culturalNotes.length > 5, 'world must have culturalNotes');
  });
});

test('character asset includes appearance, costume, voice variants, 3 stage images', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const drafts = generator.generateDrafts('character', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.appearance && f.appearance.length > 30, 'appearance must be detailed');
    assert.ok(f.defaultCostume && f.defaultCostume.length > 30, 'costume must be detailed');
    assert.ok(f.voice && f.voice.length > 20, 'voice must be described');
    assert.ok(f.voiceVariants && f.voiceVariants.length > 30, 'voiceVariants must cover multiple emotions');
    assert.ok(f.stageEarly && f.stageMiddle && f.stageLate, 'must have 3 stage images');
    assert.ok(f.backstory && f.backstory.length > 30, 'backstory required');
    assert.ok(f.motivation && f.motivation.length > 30, 'motivation required');
    assert.ok(f.secrets && f.secrets.length > 10, 'secrets required');
    assert.ok(f.arc && f.arc.length > 10, 'arc required');
  });
});

test('outline asset includes characterArcs and foreshadowingPlan', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const drafts = generator.generateDrafts('outline', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.structure && f.structure.length > 0, 'structure required');
    assert.ok(f.summary && f.summary.length > 30, 'summary required');
    assert.ok(f.chapters && f.chapters.length > 30, 'chapters breakdown required');
    assert.ok(f.characterArcs && f.characterArcs.length > 10, 'characterArcs required');
    assert.ok(f.foreshadowingPlan && f.foreshadowingPlan.length > 10, 'foreshadowingPlan required');
    assert.ok(f.keyBeats && f.keyBeats.length > 10, 'keyBeats required');
  });
});

test('chapter asset includes plotBeats, foreshadowingPlanted, characterDevelopment', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const drafts = generator.generateDrafts('chapter', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.plotBeats && f.plotBeats.length > 10, 'plotBeats required');
    assert.ok(f.foreshadowingPlanted && f.foreshadowingPlanted.length > 5, 'foreshadowingPlanted required');
    assert.ok(f.characterDevelopment && f.characterDevelopment.length > 10, 'characterDevelopment required');
    assert.ok(f.content && f.content.length > 20, 'content must exist');
  });
});

test('screenplay references character costume and voice from character profile', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    store.setIdea('T', 'I');
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    const drafts = generator.generateDrafts('screenplay', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.charactersInScene && f.charactersInScene.includes(c[0].fields.defaultCostume.slice(0, 8)),
      'screenplay must reference character costume from profile');
    assert.ok(f.subtext, 'subtext required');
    assert.ok(f.cameraNotes, 'cameraNotes required');
    assert.ok(f.transitions, 'transitions required');
    assert.ok(f.emotionalTone, 'emotionalTone required');
    assert.ok(f.timeOfDay, 'timeOfDay required');
    assert.ok(f.sceneId, 'sceneId required');
  });
});

test('storyboard references character stage appearance', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    const drafts = generator.generateDrafts('storyboard', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.charactersInShot, 'charactersInShot required');
    assert.ok(f.lighting, 'lighting required');
    assert.ok(f.colorPalette, 'colorPalette required');
    assert.ok(f.composition, 'composition required');
    assert.ok(f.cameraMovement, 'cameraMovement required');
    assert.ok(f.duration, 'duration required');
  });
});

test('visual asset references character and costume', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    const sb = generator.generateDrafts('storyboard', store.readState());
    store.acceptDraft('storyboard', sb[0]);
    const drafts = generator.generateDrafts('visual', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.characterRefs, 'characterRefs required');
    assert.ok(f.costumeRefs, 'costumeRefs required');
    assert.ok(f.moodBoard, 'moodBoard required');
    assert.ok(f.aspectRatio, 'aspectRatio required');
  });
});

test('audio asset includes characterId, emotion, delivery variants', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    const sb = generator.generateDrafts('storyboard', store.readState());
    store.acceptDraft('storyboard', sb[0]);
    const drafts = generator.generateDrafts('audio', store.readState());
    const f = drafts[1] && drafts[1].fields.characterId !== 'narrator' ? drafts[1].fields : drafts[0].fields;
    assert.ok(f.characterId && f.characterId !== 'narrator', 'characterId (non-narrator) required');
    assert.ok(f.emotion, 'emotion required');
    assert.ok(f.delivery && f.delivery.includes(c[0].fields.voice.slice(0, 4)),
      'delivery must reference base voice from character profile');
    assert.ok(f.breathCues, 'breathCues required');
    assert.ok(f.context, 'context required');
  });
});

test('polish asset includes style, dialogue, atmosphere', () => {
  withTempStore(() => {
    store.setIdea('T', 'I');
    const w = generator.generateDrafts('world', store.readState());
    store.acceptDraft('world', w[0]);
    const c = generator.generateDrafts('character', store.readState());
    store.acceptDraft('character', c[0]);
    const ch = generator.generateDrafts('chapter', store.readState());
    store.acceptDraft('chapter', ch[0]);
    const drafts = generator.generateDrafts('polish', store.readState());
    const f = drafts[0].fields;
    assert.ok(f.style && f.style.length > 5, 'style required');
    assert.ok(f.dialogue && f.dialogue.length > 5, 'dialogue advice required');
    assert.ok(f.atmosphere && f.atmosphere.length > 5, 'atmosphere required');
  });
});
