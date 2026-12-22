const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');

const scopes = new AsyncLocalStorage();
let directory = process.env.NARRATIVE_DATA_DIR || path.join(__dirname, 'data');
let legacyDirectory = __dirname;

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(temporary, file);
}

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

function blankState(id, name = '', idea = '') {
  return {
    project: { id, name: String(name).slice(0, 200), idea: String(idea).slice(0, 2000) },
    assets: [], drafts: {}, rejected: {}, history: [], conversations: [],
    mediaAssets: [], timeline: [], stages: {}, versions: [],
    currentStep: idea ? 1 : 0, ideaRevision: 0,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
}

function database() {
  const file = path.join(directory, 'projects.json');
  const existing = readJSON(file, null);
  if (existing) {
    if (existing.schemaVersion !== 1 || !existing.projects || typeof existing.projects !== 'object' || Array.isArray(existing.projects)) {
      throw new Error('项目库格式无效，请从备份恢复；未重置现有数据。');
    }
    return existing;
  }
  const result = { schemaVersion: 1, activeProjectId: null, projects: {} };
  const old = readJSON(path.join(legacyDirectory, 'project.json'), null);
  const media = readJSON(path.join(legacyDirectory, 'assets.json'), []);
  const timeline = readJSON(path.join(legacyDirectory, 'timeline.json'), []);
  if (old || media.length || timeline.length) {
    const id = randomUUID();
    const state = { ...blankState(id), ...(old || {}) };
    state.project = { ...(old?.project || {}), id };
    state.mediaAssets = media;
    state.timeline = timeline;
    state.conversations = Array.isArray(state.conversations) ? state.conversations : [];
    result.projects[id] = state;
    result.activeProjectId = id;
    // Keep an immutable copy, and never write to the original legacy files.
    for (const name of ['project.json', 'assets.json', 'timeline.json']) {
      const source = path.join(legacyDirectory, name);
      const target = path.join(directory, 'legacy-import', name);
      if (fs.existsSync(source) && !fs.existsSync(target)) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      }
    }
    result.importedLegacyAt = new Date().toISOString();
  }
  atomicWrite(file, result);
  return result;
}

function save(db) { atomicWrite(path.join(directory, 'projects.json'), db); }
function requireProject(db, id) {
  if (!id || !Object.hasOwn(db.projects, id)) {
    const error = new Error('项目不存在，请刷新项目列表。');
    error.status = 404;
    throw error;
  }
  return db.projects[id];
}
function currentId() {
  const pinned = scopes.getStore()?.projectId;
  const db = database();
  if (pinned) { requireProject(db, pinned); return pinned; }
  if (db.activeProjectId) { requireProject(db, db.activeProjectId); return db.activeProjectId; }
  return createProject().project.id;
}
function readState() { const id = currentId(); return structuredClone(requireProject(database(), id)); }
function writeState(state) {
  const id = currentId();
  const db = database();
  requireProject(db, id);
  state.project = { ...state.project, id };
  state.updatedAt = new Date().toISOString();
  db.projects[id] = state;
  save(db);
  return state;
}
function patchState(patch) { return writeState({ ...readState(), ...patch }); }
function createProject(name = '', idea = '') {
  const db = database();
  const state = blankState(randomUUID(), name, idea);
  db.projects[state.project.id] = state;
  db.activeProjectId = state.project.id;
  save(db);
  return state;
}
function selectProject(id) {
  const db = database();
  const state = requireProject(db, id);
  db.activeProjectId = id;
  save(db);
  return structuredClone(state);
}
function listProjects() {
  const db = database();
  return { activeProjectId: db.activeProjectId, projects: Object.values(db.projects).map(state => ({
    ...state.project, currentStep: state.currentStep || 0, assetCount: state.assets?.length || 0,
    updatedAt: state.updatedAt, needsReview: Boolean(state.needsReview)
  })) };
}
function appendConversation(message) {
  if (!['user', 'ai'].includes(message.role) || typeof message.text !== 'string' || !message.id || message.id.length > 80) {
    throw new Error('无效的对话消息');
  }
  const state = readState();
  state.conversations ||= [];
  if (!state.conversations.some(item => item.id === message.id)) {
    state.conversations.push({ id: message.id, role: message.role, text: message.text.slice(0, 20000), createdAt: new Date().toISOString() });
    writeState(state);
  }
  return { saved: true };
}
function withProject(id, callback) {
  requireProject(database(), id);
  return scopes.run({ projectId: id }, callback);
}

module.exports = { readState, writeState, patchState, createProject, selectProject, listProjects,
  currentId, withProject, appendConversation, blankState,
  jobDirectory() { return path.join(directory, 'generation-jobs', currentId()); },
  bindCallback(id, callback, receiver) { return (...args) => scopes.run({ projectId: id }, () => callback.apply(receiver, args)); },
  setDirectory(value, legacy = value) { directory = value; legacyDirectory = legacy; } };
