const {randomUUID} = require('node:crypto');

function mergeProject(current, incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('Invalid project');
  for (const field of ['project', 'stages']) {
    if (incoming[field] !== undefined && (!incoming[field] || typeof incoming[field] !== 'object' || Array.isArray(incoming[field]))) throw new Error(`Invalid ${field}`);
  }
  if (Object.values(incoming.stages || {}).some(value => typeof value !== 'string')) throw new Error('Stage content must be text');
  const now = new Date().toISOString();
  return {
    ...current,
    project: {...current.project, ...incoming.project},
    stages: {...current.stages, ...incoming.stages},
    updatedAt: now,
    versions: [...(current.versions || []), {id: randomUUID(), savedAt: now, project: structuredClone(current.project || {}), stages: structuredClone(current.stages || {})}]
  };
}
module.exports = {mergeProject};
